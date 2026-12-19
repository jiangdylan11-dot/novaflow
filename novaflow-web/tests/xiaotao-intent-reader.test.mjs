import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {probe} from './helpers/xiaotao-route-probe.mjs';
import {CASES} from './fixtures/xiaotao-understanding-cases.mjs';
import {score,ruleReader,isRight} from './helpers/xiaotao-understanding-score.mjs';

// The brain reads the turn; the app carries the reading out. Synthetic: no account, model or network.
const source=name=>readFileSync(new URL('../renderer/'+name,import.meta.url),'utf8');
const root={};root.window=root;createContext(root);runInContext(source('xiaotao-intent-reader.js'),root);runInContext(source('xiaotao-upload.js'),root);
const reader=root.FoartXiaotaoIntent,upload=root.NovaFlowXiaotaoUpload;
test('review uses native time and distinguishes local evidence from full amplitude requests',()=>{
  const times=Array.from({length:12},(_,i)=>+(i*56/24/11).toFixed(2))
  const windows=reader.performanceWindows('0–1秒：轻摇。1–2秒：收回。',2,times)
  assert.equal(windows[1].lo,28)
  assert.equal(windows[1].hi,55)
  assert.equal(reader.performanceWindows('0–1秒：轻摇。1–2秒：收回。',2,times.map(t=>t*.75)),undefined)
  const parse=(scope,indices,phrase=2)=>reader.parseChange(JSON.stringify({answer:'change',scope,phrase,
    samples:indices.map(index=>({index,detail:'侧身'})),plan:'保持支撑。'}),times,null,windows)
  assert.equal(parse('local',[10,12]).scope.phrase,2)
  assert.equal(parse('local',[1,3],1).scope.phrase,1)
  for(const rows of [[4,7],[2,3],[10,10],[1,12]])assert.equal(parse('local',rows).answer,'ask')
  for(const kind of ['smaller','larger']){
    const edit=parse(kind,[3,9])
    assert.equal(edit.scope.kind,kind)
    assert.ok(reader.performanceChange(edit.scope,edit.plan).startsWith('只改整体动作幅度，'+(kind==='smaller'?'收小':'放大')))
    assert.match(reader.performanceChange(edit.scope,edit.plan),/成片取样观察.*侧身/)
    assert.equal(parse(kind,[3,3]).answer,'ask')
  }
  assert.equal(parse(undefined,[4,5]).answer,'ask')
})
const P='一只小猫在草地上奔跑，阳光明媚';

test('feedback asks for the target before picking samples in one interval',()=>{
  const times=Array.from({length:12},(_,i)=>+((107/24-.001)*i/11).toFixed(2))
  const windows=reader.performanceWindows('0–1.35秒：看。1.35–2.55秒：侧身。2.55–4秒：回正。',4,times)
  const q=reader.buildChangeQuestion({message:'只改中间侧身',hasPreview:true,videoSamples:12,last:{surface:'video',windows}})
  assert.ok(q.indexOf('"phrase"')>=0&&q.indexOf('"phrase"')<q.indexOf('"samples"'))
  assert.match(q,/phrase=2 仅可选 index 5、6、7\n/)
  const mixed={answer:'change',scope:'local',phrase:2,plan:'向前递出',samples:[6,8].map(index=>({index,detail:'侧身'}))}
  assert.equal(reader.parseChange(JSON.stringify(mixed),times,null,windows).answer,'ask')
})
test('the question gives the brain what a colleague at the screen would know',()=>{
  const q=reader.buildQuestion({message:'再做一个1秒的循环动画',history:[{role:'user',content:'做一个2秒循环待机动画'},{role:'assistant',content:'已生成'}],
    page:{surface:'video',mode:'first_last',frames:['monkey.png','monkey.png'],seconds:2,prompt:P},last:{surface:'video',mode:'first_last',loop:true,request:'做一个2秒循环待机动画',outputs:['a.mp4']},pictureCount:0});
  for(const part of ['首尾帧视频','首帧位置：monkey.png','尾帧位置：monkey.png','上一个做完的任务：视频','没有带图片','再做一个1秒的循环动画','用户：做一个2秒循环待机动画'])assert.ok(q.includes(part),part);
  assert.ok(reader.buildQuestion({message:'x',pictureCount:2}).includes('2 张，按顺序是 图1 到 图2'));
});
test('a reading the app cannot carry out is no reading',()=>{
  const read=(data,pictureCount=0)=>reader.parseReading(typeof data==='string'?data:JSON.stringify(data),{pictureCount});
  assert.equal(read('好的，我来做'),null);
  assert.equal(read({kind:'dance'}),null);
  assert.equal(read({kind:'make',surface:'video',mode:'first_last',first:'new2',last:'new1'},1),null,'a picture that was not brought');
  assert.equal(read({kind:'make',surface:'video',mode:'image_video',first:'none'}),null);
  assert.equal(read({kind:'make',surface:'other',mode:''}),null);
  assert.equal(read({kind:'talk'}).kind,'talk');
  // A picture brought with the sentence is used: a reading that makes something without it is no reading.
  assert.equal(read({kind:'make',surface:'video',mode:'text_video',first:'none',last:'none'},1),null);
  assert.equal(read({kind:'make',surface:'image',mode:'txt2img'},1),null);
  assert.equal(read({kind:'make',surface:'image',mode:'img2img',first:'new1'},1).first,'new1');
  // A loop is one picture at both ends, however the brain wrote it.
  const loop=read('```json\n'+JSON.stringify({kind:'make',surface:'video',mode:'first_last',first:'new1',last:'first',seconds:2,width:null,height:null,pictures:['一只白狒狒'],brief:'白狒狒上下浮动'})+'\n```',1);
  assert.equal(loop.first,'new1');assert.equal(loop.last,'new1');assert.equal(loop.loop,true);assert.equal(loop.seconds,2);assert.equal(loop.width,null);
  assert.equal(read({kind:'make',surface:'video',mode:'text_video',first:'keep',last:'keep',seconds:99}).seconds,null);
});
test('a reading places the pictures of the turn exactly where it says',()=>{
  const files=[{kind:'image',name:'a.png'},{kind:'image',name:'b.png'}];
  const placed=reading=>upload.routeTo(files,reading).place.map(item=>item.destination.id+':'+item.name).join();
  assert.equal(placed({surface:'video',mode:'first_last',first:'new2',last:'new1'}),'first_frame:b.png,last_frame:a.png');
  assert.equal(placed({surface:'video',mode:'first_last',first:'keep',last:'new1'}),'last_frame:a.png');
  assert.equal(placed({surface:'video',mode:'first_last',first:'new1',last:'new1'}),'first_frame:a.png,last_frame:a.png');
  assert.equal(placed({surface:'video',mode:'image_video',first:'new1',last:'none'}),'image_video:a.png');
  assert.equal(placed({surface:'video',mode:'text_video',first:'none',last:'none'}),'');
  assert.equal(placed({surface:'image',mode:'img2img',first:'new1'}),'img2img:a.png,img2img:b.png');
});
test('a loop with one new picture puts that picture at both ends, whatever slot the brain kept',()=>{
  const files=[{kind:'image',name:'new.png'}];
  const read=(first,last,loop=true)=>reader.parseReading(JSON.stringify({sure:true,kind:'make',surface:'video',mode:'first_last',first,last,loop}),{pictureCount:1});
  const placed=reading=>upload.routeTo(files,reading).place.map(item=>item.destination.id+':'+item.name).join();
  for(const [first,last] of [['new1','keep'],['new1','old.png'],['old.png','first'],['keep','new1'],['keep','keep']])
    assert.equal(placed(read(first,last)),'first_frame:new.png,last_frame:new.png',first+'/'+last);
  // not a loop: changing one frame keeps the other
  assert.equal(placed(read('new1','keep',false)),'first_frame:new.png');
});

test('the turn follows the reading: a follow-up keeps its frames, talk is answered in words',async()=>{
  const made={surface:'video',mode:'first_last',loop:true,baseRequest:'做一个2秒循环待机动画',outputs:[{id:'r0',name:'a.mp4'}]};
  const generate={action:'media',operation:{action:'generate_video',target:'video',prompt:'猴子向下坠落后恢复原位'}};
  const p=await probe({page:'video',genType:'first_last',frame:{width:480,height:640},prompt:P,task:made,plans:[generate],
    reading:{kind:'make',surface:'video',mode:'first_last',first:'keep',last:'keep',loop:true,seconds:1,width:null,height:null,pictures:[],brief:'猴子向下坠落一下马上恢复原位，框子不动'}});
  p.video.referenceSlots.push({...p.video.referenceSlots[0],key:'last_frame'});
  const r=await p.say('再做一个1秒的循环动画。猴子向下坠落一下马上恢复原位，框子不动');
  assert.equal(p.questions.filter(q=>q.includes('请像人一样理解')).length,1);assert.deepEqual(r.ops,['generate_video']);
  assert.match(r.sent,/继续修改同一个视频任务[\s\S]*这句话的意思（已结合对话、页面和图片读过）：猴子向下坠落/);
  const talk=await probe({page:'video',prompt:P,task:made,reading:{kind:'talk'}});
  await talk.say('为什么变成了文生视频');
  assert.equal(talk.starts.length,0);
  const tool=await probe({page:'video',prompt:P,task:made,reading:{kind:'operate',surface:'audio'}});
  assert.deepEqual((await tool.say('打开音频')).ops,['open']);assert.equal(tool.starts.length,0);
});
test('not sure what is meant: one short question, then the answer is read together with the request',async()=>{
  const read=data=>reader.parseReading(JSON.stringify(data),{pictureCount:1});
  assert.deepEqual({...read({kind:'make',surface:'video',mode:'first_last',first:'new1',last:'keep',sure:false,ask:'这张图是换首帧还是换尾帧？'})},{kind:'ask',ask:'这张图是换首帧还是换尾帧？'});
  assert.equal(read({kind:'make',surface:'video',mode:'image_video',first:'new1',sure:false,ask:''}).kind,'make','no question written: it goes on');
  assert.equal(read({kind:'talk',sure:false,ask:'你想做什么？'}).kind,'talk');
  const again=reader.buildQuestion({message:'尾帧',asked:{original:'换一下',question:'这张图是换首帧还是换尾帧？'},pictureCount:1});
  for(const part of ['【用户原来的要求】换一下','【桃子刚才问】这张图是换首帧还是换尾帧？','【用户的回答】尾帧','sure 必须写 true'])assert.ok(again.includes(part),part);
  assert.ok(!again.includes('【用户这一句】'));
  // The turn: a question and nothing else; then the answer carries the request out, with no second question.
  const answers=[{kind:'make',surface:'video',mode:'text_video',sure:false,ask:'你要做成图片还是视频？'},
    {kind:'make',surface:'video',mode:'text_video',first:'none',last:'none',sure:false,ask:'还想再问一句？',brief:'一只猴子在跳舞'}];
  const p=await probe({page:'video',plans:[{action:'media',operation:{action:'generate_video',target:'video',prompt:'猴子跳舞'}}],reading:()=>answers.shift()});
  const asked=await p.say('做一个猴子');
  assert.equal(p.starts.length,0);assert.deepEqual(asked.ops,[]);assert.equal(asked.reply,'你要做成图片还是视频？');assert.equal(asked.error,'');
  const done=await p.say('视频，跳舞的');
  assert.equal(p.questions.length,2);assert.match(p.questions[1],/【用户原来的要求】做一个猴子[\s\S]*【用户的回答】视频，跳舞的/);
  // A second "not sure" is no reading: the rules stand in and the work is done.
  assert.deepEqual(done.ops,['generate_video']);assert.match(done.sent,/做一个猴子[\s\S]*用户回答：视频，跳舞的/);
});
test('with no usable reading the rules stand in, and the turn still runs',async()=>{
  const p=await probe({page:'video',plans:[{action:'media',operation:{action:'generate_video',target:'video',prompt:'小狗'}}],reading:()=>'not json'});
  const r=await p.say('一只小狗在海边奔跑');
  assert.deepEqual(r.ops,['generate_video']);assert.equal(r.error,'');
});
test('the rule-based reading of the understanding cases: where it stood and where it stands',()=>{
  const now=score(CASES,ruleReader({upload:source('xiaotao-upload.js'),promptSource:source('xiaotao-prompt-source.js')}));
  // 26/49 at 2.0.363, measured from that release's files. The rules are the stand-in now; they must not slip back.
  assert.ok(now.right>=40,'rules read '+now.right+'/'+now.total);
  assert.equal(isRight({kind:'make',surface:'video',mode:'first_last',first:'new2',last:'new1'},CASES.find(item=>item.id==='pair-reversed').want),true);
});

test('one new picture for a 首尾帧 video fills both ends unless the other end is kept',()=>{
  const files=[{kind:'image',name:'a1.png'}];
  const placed=reading=>upload.routeTo(files,reading).place.map(item=>item.destination.id+':'+item.name).join();
  assert.equal(placed({surface:'video',mode:'first_last',first:'new1',last:'none'}),'first_frame:a1.png,last_frame:a1.png');
  assert.equal(placed({surface:'video',mode:'first_last',first:'new1',last:'keep'}),'first_frame:a1.png');
});

// Dylan 2026-12-14: feedback on a result gets a concrete change first; the video is made only after he agrees,
// from his feedback plus that change, and the finished reply offers three next changes.
test('a change to a result is proposed first and made only after the person agrees',async()=>{
  const made={surface:'video',mode:'first_last',loop:true,baseRequest:'做1秒循环动画，左边吹吸管，右边划桨',outputs:[{id:'r0',name:'a.mp4'}]};
  const generate={action:'media',operation:{action:'generate_video',target:'video',prompt:'按意见改'}};
  const answers=[{plan:'左边先鼓起腮帮猛吹两口，水纹一圈圈弹开；右边每次压桨上身一拧，饼干筏一歪。镜头和构图照旧',next:['a','b','c']},
    {answer:'change',plan:'左边轻轻吹两口，腮帮只微微鼓起；右边每次压桨上身一拧，饼干筏一歪。镜头和构图照旧',next:['水花再大一点','划桨节奏放慢','左边吹出更多泡泡']}];
  const p=await probe({page:'video',genType:'first_last',frame:{width:480,height:640},prompt:P,task:made,plans:[generate],reading:()=>answers.shift(),readingOff:true});
  p.video.referenceSlots.push({...p.video.referenceSlots[0],key:'last_frame'});
  const first=await p.say('不够生动');
  assert.equal(p.starts.length,0);assert.deepEqual(first.ops,[]);
  assert.match(first.reply,/猛吹两口[\s\S]*要按这个方向改吗？$/);
  assert.match(p.questions[0],/【用户对刚做好的成品说】不够生动/);
  assert.match(p.questions[0],/实际回执和最新反馈/);
  const other=await p.say('腮帮别那么夸张');
  assert.equal(p.starts.length,0);assert.match(other.reply,/微微鼓起[\s\S]*要按这个方向改吗？$/);
  assert.match(p.questions[1],/【用户之前的修改要求】不够生动[\s\S]*猛吹两口[\s\S]*【用户的回复】腮帮别那么夸张/);
  const yes=await p.say('可以');
  assert.deepEqual(yes.ops,['generate_video']);
  assert.match(yes.sent,/不够生动；腮帮别那么夸张[\s\S]*用户已同意的修改意见[\s\S]*微微鼓起/);
  assert.equal(p.c.state.messages.filter(m=>m.role==='user').at(-1).content,'可以');
  assert.equal(JSON.stringify(p.c.state.messages.at(-1).suggestions),JSON.stringify(['水花再大一点','划桨节奏放慢','左边吹出更多泡泡']));
  assert.equal(p.questions.length,2);
});

test('a first video returns immediately without a speculative model call',async()=>{
  const generate={action:'media',operation:{action:'generate_video',target:'video',prompt:'小狗奔跑'}};
  const p=await probe({page:'video',plans:[generate],reading:()=>({next:['跑得再快一点','加点尘土','尾巴摇起来']}),readingOff:true});
  const r=await p.say('做一个小狗在草地上奔跑的视频');
  assert.deepEqual(r.ops,['generate_video']);
  assert.equal(p.questions.length,0);
});

// Dylan 2026-12-14 (live 2.0.610): 「确定」 was read as a new change and the same plan came back. Any yes is a yes.
test('a yes in other words makes the proposed change',async()=>{
  const made={surface:'video',mode:'first_last',loop:true,baseRequest:'做1秒循环动画',outputs:[{id:'r0',name:'a.mp4'}]};
  const generate={action:'media',operation:{action:'generate_video',target:'video',prompt:'按意见改'}};
  for(const yes of ['确定','就这么改吧','没问题，改','嗯嗯 可以的']){
    const answers=[{plan:'左边不吹泡泡，只轻轻吸着吸管；镜头和构图照旧',next:[]},{answer:'agree',plan:'',next:[]},{next:['a','b','c']}];
    const p=await probe({page:'video',genType:'first_last',frame:{width:480,height:640},prompt:P,task:made,plans:[generate],reading:()=>answers.shift(),readingOff:true});
    p.video.referenceSlots.push({...p.video.referenceSlots[0],key:'last_frame'});
    await p.say('不需要气泡吹出来');
    const r=await p.say(yes);
    assert.deepEqual(r.ops,['generate_video'],yes);
    assert.match(r.sent,/不需要气泡吹出来[\s\S]*用户已同意的修改意见[\s\S]*不吹泡泡/,yes);
  }
});


test('the default video route distinguishes an edit question from a general discussion and waits for approval',async()=>{
  const task={surface:'video',mode:'first_last',loop:true,baseRequest:'做个2秒斗舞候场待机',outputs:[{id:'r0',name:'a.mp4'}]};
  const plan='保留点头，缩小前倾幅度，双翅自然收在身侧。';
  const replies=[{kind:'review',sure:true},{answer:'change',plan},{answer:'agree'}];
  const options={page:'video',genType:'first_last',frame:{width:512,height:512},prompt:P,task,readingOff:true};
  const p=await probe({...options,plans:[{action:'media',operation:{action:'generate_video',target:'video',prompt:'按意见改'}}],reading:()=>replies.shift()});
  p.video.referenceSlots.push({...p.video.referenceSlots[0],key:'last_frame'});
  const advice=await p.say('中间探身和张开双翅的幅度太大了，有点像已经要起跳。想保留点头的节奏，让它更松弛，像在听拍等上场，首尾别停太久。你觉得怎么改？');
  assert.deepEqual(advice.ops,[]);
  assert.match(advice.reply,/保留点头[\s\S]*要按这个方向改吗/);
  assert.match(advice.reply,/重新生成整段视频/);
  assert.match(p.questions[0],/上条成片/);
  const edited=await p.say('改吧');
  assert.deepEqual(edited.ops,['generate_video']);
  assert.ok(edited.sent.includes(plan));
  const q=await probe({...options,reading:{kind:'talk',sure:true,reply:'可以从重心和节拍的关系理解。'}});
  const general=await q.say('一般来说，舞蹈里的律动是怎么体现的？');
  assert.match(general.reply,/重心和节拍/);
  assert.deepEqual(general.ops,[]);
});

test('a reply to an edit offer decides what to do with the existing plan before asking for another design',async()=>{
  const plan='双脚轮流承重，双翅和头部错拍摆动，减少静止停顿，保持首尾衔接。';
  const feedback='感觉不太连贯，静态的时候太多了';
  const start=async answers=>{
    const task={surface:'video',mode:'first_last',loop:true,baseRequest:'做个2秒斗舞候场待机',outputs:[{id:'r0',name:'a.mp4'}]};
    const plans=[{action:'media',operation:{action:'generate_video',target:'video',prompt:'按意见改'}}];
    const replies=[{answer:'change',plan},...answers];
    const p=await probe({page:'video',genType:'first_last',frame:{width:512,height:512},prompt:P,task,plans,reading:()=>replies.shift(),readingOff:true});
    p.video.referenceSlots.push({...p.video.referenceSlots[0],key:'last_frame'});
    assert.match((await p.say(feedback)).reply,/要按这个方向改吗/);
    return p;
  };
  for(const message of ['改吧','按你说的方向改','麻烦替我落实到刚才那条里']){
    const p=await start([{answer:'agree',plan}]);
    const r=await p.say(message);
    assert.ok(p.questions[1].includes(plan)&&p.questions[1].includes(message));
    assert.doesNotMatch(p.questions[1],/用户明确要改时，answer=change/);
    assert.deepEqual(r.ops,['generate_video']);
    assert.ok(r.sent.includes(plan)&&r.sent.includes(feedback));
  }
  const p=await start([{answer:'explain',reply:'主要靠重心变化保持节奏。'},{answer:'resume'}]);
  assert.deepEqual((await p.say('按你说的方向改，会不会又太像跳舞了？')).ops,[]);
  const resumed=await p.say('那就落实刚才讨论的方案');
  assert.deepEqual(resumed.ops,['generate_video']);
  assert.ok(p.questions[2].includes('主要靠重心变化')&&resumed.sent.includes(plan));
  const revise=await start([{answer:'change',plan:'保持双脚不移动，调整上身律动。'}]);
  const changed=await revise.say('按你说的方向改，但双脚不能移动');
  assert.deepEqual(changed.ops,[]);
  assert.match(changed.reply,/保持双脚不移动/);
  const wait=await start([{answer:'discuss',reply:'先不动。'}]);
  assert.deepEqual((await wait.say('做出来应该不错，等我确认了再动')).ops,[]);
});

test('feedback compares only the matching output, never a different picture',async()=>{
  for(const matched of [true,false]){
    const task={surface:'image',mode:'txt2img',baseRequest:'画一只猫',revisions:['背景变暗'],outputs:[{id:'cat',name:'cat.png'}]};
    const p=await probe({page:'drawing',task,reading:()=>({plan:'保留背景，把猫的眼睛调整为绿色。',next:[]}),readingOff:true});
    p.root.__NovaFlowArtGenerate.state.results=[{id:matched?'cat':'other',imageUrl:'data:image/png;base64,AAAA'}];
    await p.say('左边那个颜色还是不对，右边别动。你看看具体错在哪，怎么改？');
    assert.match(p.questions[0],/背景变暗/);
    assert.match(p.questions[0],matched?/附图是上次成图/:/本轮没有成品预览/);
    assert.equal(p.starts.length,0);
  }
});

test('a slow feedback response survives the old cutoff and failure never starts a generation',async()=>{
  const task={surface:'image',mode:'txt2img',baseRequest:'画一只猫',outputs:[{id:'cat',name:'cat.png'}]};
  for(const success of [true,false]){
    let calls=0;
    const p=await probe({page:'drawing',task,chatHandler:async()=>{
      calls++;
      await new Promise(resolve=>setTimeout(resolve,25));
      return success?{ok:true,data:{reply:JSON.stringify({plan:'把猫的眼睛改成绿色，其他不动。',next:[]})}}:{ok:false,error:'HTTP 502'};
    }});
    p.root.setTimeout=(fn,ms)=>setTimeout(fn,ms/1000);
    const result=await p.say('眼睛改成绿色');
    assert.equal(calls,1);
    assert.equal(p.starts.length,0);
    if(success)assert.match(result.reply,/眼睛改成绿色/);
    else assert.match(result.error,/未完成/);
  }
});
