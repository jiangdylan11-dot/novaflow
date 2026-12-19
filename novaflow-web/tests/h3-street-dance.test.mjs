import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalizeXiaotaoV3VideoIntent} from '../packages/shared/src/xiaotao-video-framework-v3.mjs';

const dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aS0AAAAASUVORK5CYII=';
function direction(prompt,requirements=prompt,durationSeconds=4) {
  const references=['first_frame','last_frame'].map(key=>({key,kind:'image',sourceId:key}));
  return canonicalizeXiaotaoV3VideoIntent({mode:'video-rewrite',requestId:'street-dance',h3Mode:'first_last',
    durationSeconds,prompt,requirements,references,images:references.map(({key})=>({key,dataUrl}))},
    {visionEnabled:true}).compiled.userText;
}

const styles=[
  ['Hip-hop','嘻哈舞',/elastic connection.*pelvis.*party step/],
  ['Popping','震感舞',/local contraction.*recoil.*neighboring/],
  ['Locking','锁舞',/funk groove.*springs back/],
  ['House','浩室舞',/continuous jack.*balls of the feet/],
  ['Krump','狂派舞',/grounded call and response.*heavy plant/]
];
test('open solos select only their own mechanics without assigning a move or an unrequested count',()=>{
  for(const [style,alias,trace] of styles){
    const counted=direction('给角色做4秒12拍的'+style+'斗舞循环动画');
    assert.match(counted,trace,style);
    assert.match(counted,/consecutive parenthesized counts.*\(12\)/);
    assert.equal(styles.filter(([, ,pattern])=>pattern.test(counted)).length,1);
    assert.doesNotMatch(counted,/requested technique\. |Running Man|Fresno|Scooby Doo|Pas de bourrée|rooster/i);
    const free=direction('来一段'+alias+'斗舞');
    assert.match(free,trace,alias);
    assert.doesNotMatch(free,/Fit 12 counts/);
  }
});

const catalog=[
  ['Hip-hop','Running Man','跑男步',/standing foot scoots back/],
  ['Hip-hop','Roger Rabbit','兔子步',/Flick a heel back/],
  ['Hip-hop','Cabbage Patch','卷心菜步',/Circle the forearms/],
  ['Hip-hop','Bart Simpson','巴特步',/trailing foot in/],
  ['Popping','Hit','震点',/Tighten one visible segment/],
  ['Popping','Fresno','弗雷斯诺',/weighted side.*forearm/],
  ['Popping','Arm wave','手臂波浪',/wrist, elbow and shoulder/],
  ['Popping','Body wave','身体波浪',/abdomen, hips/],
  ['Popping','Tutting','埃及手',/right angles/],
  ['Popping','Dime stop','瞬停',/no overshoot/],
  ['Locking','Lock','锁姿',/fold forward at the hips/],
  ['Locking','Scooby Doo','史酷比步',/kick.*other foot stamps/],
  ['Locking','Wrist roll','转腕',/circle the hand/i],
  ['Locking','Point','指人',/Pick a target/],
  ['Locking','Give yourself five','自击掌',/self high-five/],
  ['House','Jack','杰克律动',/pelvis follow/],
  ['House','Pas de bourrée','后交叉三步',/behind.*sideways.*forward/],
  ['House','Loose Legs','松腿步',/Swivel the free knee/],
  ['House','Shuffle','穿梭步',/Brush a free foot/],
  ['Krump','Stomp','重踏',/yielding knee/],
  ['Krump','Chest pop','胸震',/sternum/],
  ['Krump','Arm swing','抡臂',/large curved path/],
  ['Krump','Jab','刺拳',/straight line into empty space/]
];
test('named accents are described physically in both request languages',()=>{
  for(const [style,name,alias,trace] of catalog) {
    for(const move of [name,alias]){
      const text=direction(style+'斗舞，突出'+move);
      assert.match(text,trace,style+' '+move);
      assert.doesNotMatch(text,/audition two real named/);
      assert.ok(text.includes(name+': '));
      assert.equal(catalog.filter(([,,,p])=>p.test(text)).length,1,move);
    }
  }
});

test('keep a requested join in order, respect removal, preserve unrelated actions on a local note',()=>{
  assert.match(direction('黑衣鸡跳一段Fresno'),/Popping.*Fresno:.*weighted side/);
  assert.doesNotMatch(direction('做街舞，不要Fresno'),/local contraction|Fresno:/);
  assert.doesNotMatch(direction('给拳手做一段刺拳'),/Krump|Jab:/);
  assert.match(direction('Popping斗舞，先Tutting再接Fresno'),/Tutting:.*Fresno:/);
  assert.doesNotMatch(direction('Locking斗舞，不要Point'),/Point:/);
  const draft='【画面与动作】Popping斗舞。0–2秒：他做Fresno。2–4秒：接手波。【背景音乐】House';
  const edit=direction(draft,'只改第二段，换成Tutting');
  assert.match(edit,/Tutting:.*only to the edited passage/);
  assert.doesNotMatch(edit,/Fresno:|continuous jack/);
  assert.doesNotMatch(direction(draft,'只改眼神，手波时看镜头'),/requested technique|Arm wave:/);
  assert.doesNotMatch(direction(draft,'不要把手波换成Fresno'),/Fresno:/);
  assert.match(direction(draft,'Popping 只改第二段，把手波换成 Tutting，其他拍和镜头不变'),/Tutting:.*only to the edited passage/);
  assert.doesNotMatch(direction(draft,'只改镜头，手波时镜头推进'),/requested technique/);
  assert.doesNotMatch(direction(draft,'取消Tutting'),/Tutting:/);
  assert.match(direction(draft,'把Popping换成Locking'),/funk groove/);
  assert.match(direction(draft,'把Popping换成House。'),/continuous jack/);
});

test('no dance brief from unrelated objects, music, wardrobe, waiting or another genre',()=>{
  for(const prompt of ['a house by the lake','a person locking the door','locking camera focus','听House音乐点点头',
    'Locking风格待机','Krump斗舞前的待机','服装换成Locking风格','做一段Breaking头转','跳芭蕾','普通角色眨眼',
    '听嘻哈音乐呼吸','配乐用Krump','不要跳浩室舞','做2秒的待机，配乐House']){
    assert.doesNotMatch(direction(prompt),/Choose the signature from|audition two real named|requested technique\. /,prompt);
  }
  assert.doesNotMatch(direction('坐着跳House，双脚固定'),/continuous jack|subdivide it/);
});

test('open Hip-hop and Popping leave the step to the planner and a specific request takes priority',()=>{
  for(const style of ['Hip-hop','Popping']){
    const solo=direction('用这只鸡做一段4秒12拍的'+style+'斗舞循环动画。');
    assert.match(solo,/audition two real named.*choose one yourself/i);
    assert.doesNotMatch(solo,/Running Man|Roger Rabbit|Cabbage Patch|Bart Simpson|Fresno|Tutting/);
  }
  assert.doesNotMatch(direction('Hip-hop斗舞，接Locking斗舞'),/audition two real named/);
  assert.doesNotMatch(direction('Hip-hop斗舞，第二段做Running Man'),/audition two real named/);
});
