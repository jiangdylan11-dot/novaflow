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
async function delivered(h,verdict){
  const result=await h.run()
  assert.equal(result.receipt.results[0].resources[0].id,'take1')
  assert.deepEqual(h.calls,[undefined])
  if(verdict)assert.equal(result.review.verdict,verdict)
  return result.review
}
function actingHarness(replies){
  const h=harness(replies),{preview,look}=h.options
  h.options.scope={kind:'enrich',lo:0,hi:55}
  h.options.goal={request:'留住原来的起伏',plan:'新加侧看'}
  h.options.preview=async id=>({...await preview(id),enrich:true,
    observation:{image:'detail-'+id,ids:[4,6,8,10],actingOnly:true},detailSheet:()=>id})
  h.options.look=(text,pics)=>{
    if(text.includes('poses'))assert.doesNotMatch(text,/侧看|留住原来的起伏/)
    return look(text,pics)
  }
  return h
}
const poses={poses:['闭眼','向右看','视线停留','回正']}
const same={poses:['闭眼','睁眼','正面笑','正面笑']}
const absent={...missed,issue:'reaction',frames:[6,8],reason:'眼睛始终朝前。'}
test('observe before judging and bind close-ups to the actual decoded frames',async()=>{
  const h=actingHarness([poses,{...pass,frames:[6,8,12],reason:'错把回正当成侧看'}])
  const result=await h.run()
  assert.equal(result.review.verdict,'pass')
  assert.deepEqual(result.review.frames,[6,8])
  assert.equal(result.review.reason,'F6 向右看。F8 视线停留')
  assert.deepEqual(h.seen,[['detail-take1'],['original','take1']])
})
test('confirm a missing reaction for advice without another render',async()=>{
  const h=actingHarness([same,absent,absent,poses,{...pass,frames:[6,8]}])
  await delivered(h,'fail')
  assert.deepEqual(h.calls,[undefined])
  assert.deepEqual(h.seen,[['detail-take1'],['original','take1'],['detail-take1']])
})
test('an incomplete observation, misplaced claim or disputed failure cannot spend a retry',async()=>{
  for(const votes of [[{poses:['只有一格']}],[poses,{...pass,frames:[2,12]}],
    [same,absent,{...absent,issue:'support'}],[same,absent,{...pass,frames:[6,8]}]]){
    const h=actingHarness(votes)
    await delivered(h,'unsure')
    assert.equal(h.calls.length,1)
  }
})

test('a verified edit does not spend another render',async()=>{
  const h=harness([pass])
  await delivered(h,'pass')
  assert.deepEqual(h.calls,[undefined])
})
test('a missed change returns the generated video together with the review',async()=>{
  const h=harness([missed,pass])
  await delivered(h,'fail')
  assert.deepEqual(h.calls,[undefined])
  assert.deepEqual(h.seen,[['original','take1']])
})
test('preview and review failures still deliver the only take, render errors still propagate',async()=>{
  for(const field of ['preview','look']){
    const h=harness([])
    h.options[field]=async()=>{throw Error('offline')}
    await delivered(h,'unsure')
  }
  const h=harness([])
  h.options.submit=async()=>{throw Error('render error')}
  await assert.rejects(h.run(),/render error/)
})
test('out-of-range, uncertain and unrelated evidence cannot accept or trigger another render',async()=>{
  for(const response of [{...pass,frames:[0,14]},{...missed,frames:[4,99]},{...missed,verdict:'unsure'}]){
    const h=harness([response])
    await delivered(h,'unsure')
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
  assert.match((await delivered(h)).reason,/支撑动作/)
  assert.equal(h.calls.length,1)
})
test('a little timing drift within the same travel envelope does not indicate a new action',async()=>{
  const h=harness([pass])
  const preview=h.options.preview
  h.options.preview=async id=>({...await preview(id),top:id==='original'?[11,11,11,11,15,15,15,15]:[11,15,15,15,15,15,15,15]})
  await delivered(h,'pass')
})

test('a conflicting detail check blocks acceptance without another render',async()=>{
  const h=harness([pass,missed])
  const preview=h.options.preview
  h.options.preview=async id=>({...await preview(id),detailSheet:ids=>id+':'+ids.join()})
  assert.match((await delivered(h)).reason,/未取得一致结论/)
  assert.equal(h.calls.length,1)
  assert.match(h.seen.at(-1)[0],/^original:/)
  assert.match(h.seen.at(-1)[1],/^take1:/)
})

test('continued expression checks both sides of the transition even with ample early evidence',async()=>{
  const early={...pass,frames:[2,4,6,8,10]}
  const proof={...pass,frames:[2,12,17,20]}
  for(const detail of [proof,{...pass,frames:[2,12]}]){
    const h=harness([early,detail])
    const preview=h.options.preview
    h.options.preview=async id=>({...await preview(id),frames:[0,2,4,6,8,10,12,14,17,20],transition:[17,20],detailSheet:ids=>id+':'+ids.join()})
    if(detail===proof)await delivered(h,'pass')
    else assert.match((await delivered(h)).reason,/未能同时核实/)
    assert.deepEqual(h.seen.at(-1),['original:2,12,17,20','take1:2,12,17,20'])
    assert.equal(h.calls.length,1)
  }
})

test('only independently corroborated transition failures are shown as failures',async()=>{
  const detail={...missed,frames:[4,12,17,20]}
  const check={verdict:'fail',frames:[17,20],reason:'衔接时两帧只看得到闭合的眼睑。'}
  for(const answer of [check,{...check,frames:[12,17]},pass]){
    const h=harness([pass,detail,answer,pass,{...pass,frames:[4,12,17,20]}])
    const preview=h.options.preview
    h.options.preview=async id=>({...await preview(id),frames:[0,2,4,6,8,10,12,14,17,20],transition:[17,20],detailSheet:ids=>id+':'+ids.join()})
    if(answer===check){
      await delivered(h,'fail')
      assert.deepEqual(h.calls,[undefined])
    }else{
      assert.match((await delivered(h)).reason,/未取得一致结论/)
      assert.equal(h.calls.length,1)
    }
    assert.deepEqual(h.seen[2],['take1:8,12,17,20'])
  }
})

test('a local expression without a carry still needs matching close-up evidence for advice',async()=>{
  const face={poses:['睁眼','闭眼','闭眼','闭眼']}
  const yes={poses:['睁眼','睁眼','睁眼','睁眼']}
  for(const detail of [missed,pass,{...missed,frames:[8,10]}]){
    const h=harness([face,missed,detail,yes,pass,pass])
    const preview=h.options.preview
    h.options.preview=async id=>({...await preview(id),observation:{ids:[4,6,8,10],image:'face-'+id,actingOnly:true},
      detailSheet:()=>assert.fail('expected the same labelled close-ups')})
    if(detail===missed){
      await delivered(h,'fail')
      assert.deepEqual(h.calls,[undefined])
    }else{
      assert.match((await delivered(h)).reason,/未取得一致结论/)
      assert.equal(h.calls.length,1)
    }
    assert.deepEqual(h.seen.slice(0,3),[['face-take1'],['original','take1'],['face-original','face-take1']])
  }
})
