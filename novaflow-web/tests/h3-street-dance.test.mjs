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
  ['Hip-hop','嘻哈舞',/head-nodding bounce.*pelvis catch the downbeat.*shoulders swing a fraction late/],
  ['Popping','震感舞',/precision Robot dance.*electric hits.*sliding and hinged parts.*pass motion to a different joint/],
  ['Locking','锁舞',/exuberant funk.*hinged whole-body lock.*springs free/],
  ['House','浩室舞',/rolling jack.*two simultaneous speeds/],
  ['Krump','狂派舞',/explosive challenge.*biggest release late.*wind-up and sudden acceleration/]
];
test('free briefs distinguish style mechanics without forcing a combo or count',()=>{
  for(const [style,alias,trace] of styles){
    const counted=direction('给角色做4秒12拍的'+style+'斗舞循环动画');
    assert.match(counted,trace,style);
    assert.match(counted,/consecutive parenthesized counts.*\(12\)/);
    assert.equal(styles.filter(([, ,pattern])=>pattern.test(counted)).length,1);
    assert.match(counted,/first second on mute.*Choose your own vocabulary and sequence.*new path and timing/);
    assert.doesNotMatch(counted,/Skate:|Pas de bourrée:|Loose Legs:|Shuffle:/);
    assert.doesNotMatch(counted,/requested technique\. |rooster/i);
    const free=direction('来一段'+alias+'斗舞');
    assert.match(free,trace,alias);
    assert.doesNotMatch(free,/Fit 12 counts/);
  }
});

const catalog=[
  ['Hip-hop','Steve Martin','史蒂夫·马丁',/Rock onto a springy forward step,/],
  ['Hip-hop','Shamrock','三叶草步',/Switch weight under a rolling upper/],
  ['Hip-hop','The Prep','预备步',/Rock the upper body over small/],
  ['Hip-hop','Body Roll','身体滚动',/Let the sternum rise and retreat/],
  ['Popping','Robot','机械舞',/Move one rigid segment around a/],
  ['Popping','Gliding','滑行步',/Raise one heel and load that/],
  ['Popping','Moonwalk','太空步',/Raise one heel and load its/],
  ['Popping','Animation','动画舞',/Break a single continuous path into/],
  ['Locking','Up Lock','上锁',/Catch the rising phase of the/],
  ['Locking','Pacing','挥拳',/From a bent arm near the/],
  ['Locking','Skeeter Rabbit','兔子跳步',/Link a kick and quick step/],
  ['Locking','Stop & Go','急停转向',/Catch a high lock, step back/],
  ['Locking','Which-A-Way','钟摆步',/Swivel the knees in then out/],
  ['Locking','Knee Drop','落膝',/Fold the knees in a quick/],
  ['Locking','Jazz Split','爵士劈叉',/Slide one straight leg out along/],
  ['House','Farmer','农夫步',/Lift alternating knees over quick light/],
  ['House','Stomp','跺步',/Stamp the accent under the hips/],
  ['House','Salsa Step','萨尔萨步',/Rock a foot forward or back,/],
  ['House','Skate','溜冰步',/Push diagonally off one forefoot, coast/],
  ['House','Lofting','地板流动',/Carry a continuous soft arc through/],
  ['Krump','Buck','狂暴爆发',/Build intensity through the whole phrase/],
  ['Krump','Kill-Off','终结技',/Shape a decisive climax from the/],
  ['Krump','Ground Move','狂派地板',/Drop the weight to a low/],
  ['Krump','Wobble','摇晃',/Keep the feet planted as alternating/],
  ['Krump','Zone','专注蓄力',/Show a gathering state of focus/],
  ['Krump','Buck Hop','重跳步',/Lift off one foot after the/],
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
  ['Krump','Chest pop','胸震',/drive the sternum/],
  ['Krump','Arm swing','抡臂',/large curved path/],
  ['Krump','Jab','刺拳',/straight line into empty space/]
];
test('named accents are described physically in both request languages',()=>{
  for(const [style,name,alias,trace] of catalog) {
    for(const move of [name,alias]){
      const text=direction(style+'斗舞，突出'+move);
      assert.match(text,trace,style+' '+move);
      assert.doesNotMatch(text,/alternatives or your own knowledge|first second on mute/);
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
  assert.doesNotMatch(edit,/first second on mute|Fresno:|continuous jack|two simultaneous speeds/);
  assert.doesNotMatch(direction(draft,'只改眼神，手波时看镜头'),/requested technique|Arm wave:/);
  assert.doesNotMatch(direction(draft,'不要把手波换成Fresno'),/Fresno:/);
  assert.match(direction(draft,'Popping 只改第二段，把手波换成 Tutting，其他拍和镜头不变'),/Tutting:.*only to the edited passage/);
  assert.doesNotMatch(direction(draft,'只改镜头，手波时镜头推进'),/requested technique/);
  assert.doesNotMatch(direction(draft,'取消Tutting'),/Tutting:/);
  assert.match(direction(draft,'把Popping换成Locking'),/exuberant funk/);
  assert.match(direction(draft,'把Popping换成House。'),/two simultaneous speeds/);
});

test('no dance brief from unrelated objects, music, wardrobe, waiting or another genre',()=>{
  for(const prompt of ['a house by the lake','a person locking the door','locking camera focus','听House音乐点点头',
    'Locking风格待机','Krump斗舞前的待机','服装换成Locking风格','做一段Breaking头转','跳芭蕾','普通角色眨眼',
    '听嘻哈音乐呼吸','配乐用Krump','不要跳浩室舞','做2秒的待机，配乐House']){
    assert.doesNotMatch(direction(prompt),/Choose the signature from|alternatives or your own knowledge|first second on mute|two simultaneous speeds|requested technique\. /,prompt);
  }
  assert.doesNotMatch(direction('坐着跳House，双脚固定'),/two simultaneous speeds|subdivide it/);
});

test('open Popping hands motion between joints without changing the character or prescribing a combo',()=>{
  const motor=/precision Robot dance.*electric hits.*sliding and hinged parts.*pass motion to a different joint/;
  for(const brief of ['poppin','4秒12拍poppin','Poppin’ dance','跳一段poping斗舞','poppin 像机械人一样，突出关节位移']){
    const text=direction(brief);
    assert.match(text,motor,brief);
    assert.match(text,/original appearance/,brief);
    assert.match(text,/horizontally past a fixed landmark.*right angle around a stationary joint.*below shoulder level/);
    assert.match(text,/local muscle hits? and (?:immediate )?releases?/i);
  }
  for(const brief of ['Popping斗舞，先Fresno再Tutting','跳Popping机械舞','poppin斗舞，脚固定','poppin 只做手波',
     '不要跳poppin斗舞','Poppin配乐做2秒待机','字幕写着poppin','poppin bubbles','做个街舞动画，衣服上写着Poppin']){
    assert.doesNotMatch(direction(brief),motor,brief);
  }
  const draft='【画面与动作】Popping斗舞。0–2秒：做手波。2–4秒：做Fresno。';
  assert.doesNotMatch(direction(draft,'只改眼神'),motor);
  assert.match(direction('Poppin斗舞，做机械舞'),/Robot: Move one rigid segment/);
  assert.match(direction('poppin 只做手波'),/Arm wave:/);
});

test('Popping without robot styling keeps a loose weight transfer and honors technique requests',()=>{
  const hit=/two planted soles.*loaded side jolts and relaxes.*instant release.*return to looseness inside that same beat/i;
  const free=direction('给这个角色做一段Popping斗舞，不要像机器人');
  assert.match(direction('Popping斗舞，别太机械'),hit);
  assert.match(direction('poppin斗舞，不要机械舞'),hit);
  assert.match(direction('Popping with footwork'),hit);
  assert.match(free,hit);
  assert.match(free,/other side stays loose/);
  assert.doesNotMatch(free,/\bfire\b|two simultaneous speeds/i);
  assert.doesNotMatch(direction('Popping斗舞，突出Fresno'),hit);
  const draft='【画面与动作】Popping斗舞。0–2秒：做手波。2–4秒：做Fresno。';
  assert.doesNotMatch(direction(draft,'只改第二段，换成Tutting'),hit);
});

test('open House layers rapid changes of support over a longer jack without rewriting named steps',()=>{
  const free=direction('用这只鸡做一段4秒12拍的House斗舞循环动画。');
  assert.match(free,/torso groove first.*double time.*chest scoops forward.*pelvis comes through/i);
  assert.match(free,/each timed phrase.*feet cross and release.*catches the moving weight immediately/i);
  assert.match(free,/jack still reads above the waist alone/i);
  assert.doesNotMatch(free,/party rock|head-nodding bounce|muscle hits|exuberant funk|explosive challenge|grounded display/);
  assert.doesNotMatch(direction('House斗舞，先Skate接Loose Legs'),/two simultaneous speeds/);
  const draft='【画面与动作】House斗舞。0–2秒：做Skate。2–4秒：接Shuffle。';
  const fix=direction(draft,'只改第二段，换成农夫步，第一段不变');
  assert.match(fix,/Farmer:.*only to the edited passage/);
  assert.doesNotMatch(fix,/two simultaneous speeds|Skate:|Shuffle:/);
});

test('distinguish similar names, generic video words and accents in different styles',()=>{
  assert.match(direction('House / Skate'),/Skate:.*diagonally/);
  assert.match(direction('Locking Stop and Go'),/Stop & Go:.*quarter-turn/);
  assert.doesNotMatch(direction('house by the sea with a farmer'),/Farmer:|two simultaneous speeds/);
  assert.doesNotMatch(direction('Hip-hop斗舞，接Locking斗舞'),/alternatives or your own knowledge|first second on mute/);
  assert.match(direction('锁舞，上锁再指点'),/Up Lock:.*Point:/);
  assert.doesNotMatch(direction('Locking舞步 Up Lock'),/technique\. Lock:/);
  assert.match(direction('Popping舞蹈，King Tut接太空步'),/Tutting:.*Moonwalk:/);
  assert.doesNotMatch(direction('Popping animation, 4 seconds'),/Animation:/);
  assert.match(direction('House斗舞，滑步'),/Shuffle:/);
  assert.match(direction('Popping斗舞，滑步'),/Gliding:/);
  assert.doesNotMatch(direction('House斗舞，不要Skate'),/Skate:/);
  assert.match(direction('Krump斗舞，先重踏，再爆胸，最后终结技'),/Stomp:.*Chest pop:.*Kill-Off:/);
});

test('named floorwork preserves the requested genre and stays off the standing solo path',()=>{
  const low=direction('Krump斗舞，12拍地板动作');
  assert.match(low,/Ground Move:.*grounded chest burst/);
  assert.doesNotMatch(low,/BREAKING FLOORWORK|alternatives or your own knowledge|first second on mute/);
  const loft=direction('House地板舞，12拍Lofting');
  assert.match(loft,/Lofting:.*glide across/);
  assert.doesNotMatch(loft,/BREAKING FLOORWORK|alternatives or your own knowledge|first second on mute/);
  assert.match(direction('做4秒Breaking地板舞'),/BREAKING FLOORWORK/);
});
