import test from 'node:test'
import assert from 'node:assert/strict'
import '../../renderer/xiaotao-media-agent.js'

const media=globalThis.NovaFlowMediaAgent
const scope={kind:'local',phrase:1,lo:0,hi:16}
const pass={verdict:'pass',frames:[4,6],reason:'低头时眼睛睁着。'}
const hold={verdict:'fail',reason:'低头时仍然闭眼。',frames:[4,6],issue:[4,6],usable:[0,2,8],remedy:'hold'}
const eyes={box:[24,24,48,34],left:[30,28],right:[42,28]}
const redraw={verdict:'fail',frames:[4,6],reason:'没有抬手。',remedy:'redraw',
  action:'The free hand rises to the side of the face.'}
const confirm={seen:false,frames:[4,6]}
function harness(replies){
  const calls=[],seen=[]
  let live=true
  const options={scope,source:'original',goal:{request:'保持原动作',plan:'更正局部'},current:()=>live,
    preview:async id=>({count:56,frames:[0,2,4,6,8,10,12,14],dataUrl:id,grid:'positions',sameSource:async()=>live}),
    look:async(_,pics)=>{seen.push(pics);return JSON.stringify(replies.shift())},status:()=>{},
    submit:async repair=>{
      calls.push(repair)
      return {results:[{action:'generate_video',resources:[{id:'take'+calls.length}]}]}
    }}
  return {run:()=>media.reviewedRetake(options),calls,seen,options,stop:()=>{live=false}}
}
test('a verified edit does not spend another render',async()=>{
  const h=harness([pass])
  assert.equal((await h.run()).corrected,false)
  assert.deepEqual(h.calls,[undefined])
})
test('eye correction rechecks original frames, resolves missing anchors and verifies the new take',async()=>{
  const h=harness([{...hold,usable:[0,2]},hold,eyes,pass])
  assert.equal((await h.run()).corrected,true)
  assert.deepEqual(h.calls,[undefined,{kind:'hold',issue:hold.issue,usable:hold.usable,eyes,lo:0,hi:16}])
  assert.deepEqual(h.seen,[['original','take1'],['original'],['positions'],['original','take2']])
})
test('a failed retry cannot recurse or return the rejected receipt',async()=>{
  const h=harness([redraw,confirm,redraw,confirm])
  await assert.rejects(h.run(),/纠正一次后仍未通过/)
  assert.equal(h.calls.length,2)
  assert.equal(h.calls[1].action,redraw.action)
})
test('conflicting reviews, fabricated samples and unbracketed blinks cannot spend a retry',async()=>{
  for(const feedback of [[redraw,{...confirm,seen:true}],[{...pass,frames:[4,99]}],[{...hold,issue:[4,8],usable:[0,2,10]}]]){
    const h=harness(feedback)
    await assert.rejects(h.run(),/保留原片/)
    assert.equal(h.calls.length,1)
  }
})
test('a stale source invalidates the review after the async call',async()=>{
  const h=harness([])
  h.options.look=async()=>{h.stop();return JSON.stringify(pass)}
  await assert.rejects(h.run(),/已变化/)
  assert.equal(h.calls.length,1)
})
test('an unexpected jump needs review even when the object position passes',async()=>{
  const h=harness([pass])
  const preview=h.options.preview
  h.options.preview=async id=>({...await preview(id),floor:id==='original'?[84,84,84,84,84,84,84,84]:[84,84,82,76,78,84,84,84]})
  await assert.rejects(h.run(),/支撑动作/)
  assert.equal(h.calls.length,1)
})
test('a little timing drift within the same travel envelope does not indicate a new action',async()=>{
  const h=harness([pass])
  const preview=h.options.preview
  h.options.preview=async id=>({...await preview(id),top:id==='original'?[11,11,11,11,15,15,15,15]:[11,15,15,15,15,15,15,15]})
  assert.equal((await h.run()).corrected,false)
})

test('a corrected take cannot pass when the cited closeups contradict a full frame review',async()=>{
  const h=harness([hold,eyes,pass,{observations:[{frame:4,visible:false,fact:'眼睛仍闭着'},{frame:6,visible:false,fact:'眼睛仍闭着'}]}])
  const preview=h.options.preview
  h.options.preview=async id=>({...await preview(id),detailSheet:ids=>ids.join()})
  await assert.rejects(h.run(),/眼睛仍闭着/)
  assert.equal(h.calls.length,2)
  assert.deepEqual(h.seen.at(-1),['4,6'])
})
