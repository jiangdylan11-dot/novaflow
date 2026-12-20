import test from 'node:test'
import assert from 'node:assert/strict'
import '../../renderer/xiaotao-media-agent.js'

const media=globalThis.NovaFlowMediaAgent
const scope={kind:'local',phrase:1,lo:0,hi:16}
const pass={verdict:'pass',frames:[4,6],reason:'低头时眼睛睁着。'}
const missed={verdict:'fail',reason:'下沉时仍然闭眼。',frames:[4,6]}
function harness(replies){
  const calls=[],seen=[]
  let live=true
  const options={scope,source:'original',goal:{request:'保持原动作',plan:'更正局部'},current:()=>live,
    preview:async id=>({count:56,frames:[0,2,4,6,8,10,12,14],dataUrl:id,focus:[2,4,6,8,10,12],sameSource:async()=>live}),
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
test('review sends only the observed discrepancy for a fresh prompt and compares both full takes with the original',async()=>{
  const h=harness([missed,pass])
  assert.equal((await h.run()).corrected,true)
  assert.deepEqual(h.calls,[undefined,missed.reason])
  assert.deepEqual(h.seen,[['original','take1'],['original','take2']])
})
test('a failed retry cannot recurse or return the rejected receipt',async()=>{
  const h=harness([missed,missed])
  await assert.rejects(h.run(),/纠正一次后仍未通过/)
  assert.equal(h.calls.length,2)
})
test('out-of-range, uncertain and unrelated evidence cannot accept or trigger another render',async()=>{
  for(const response of [{...pass,frames:[0,14]},{...missed,frames:[4,99]},{...missed,verdict:'unsure'}]){
    const h=harness([response])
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

test('a conflicting detail check blocks acceptance without another render',async()=>{
  const h=harness([pass,missed])
  const preview=h.options.preview
  h.options.preview=async id=>({...await preview(id),detailSheet:ids=>id+':'+ids.join()})
  await assert.rejects(h.run(),/未取得一致结论/)
  assert.equal(h.calls.length,1)
  assert.match(h.seen.at(-1)[0],/^original:/)
  assert.match(h.seen.at(-1)[1],/^take1:/)
})
