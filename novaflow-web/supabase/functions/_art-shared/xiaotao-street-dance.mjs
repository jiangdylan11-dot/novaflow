// GENERATED COPY - source: packages/shared/src/xiaotao-street-dance.mjs
// Physical vocabulary for the H3 writer. Offer options on open briefs and
// isolate the requested mechanics on named moves and local revisions.
export const hipHop=/嘻哈舞|\bhip[- ]?hop\b/i;
export const popping=/震感舞|震撼舞|\bpopp?ing\b/i;
const locking=/锁舞|锁定舞|锁技舞|\blocking\b/i;
const house=/浩室舞|豪斯舞|\bhouse\b/i;
const krump=/狂派舞?|克朗普舞?|\bkrump(?:ing)?\b/i;
const danceContext=/斗舞|街舞|舞蹈|舞步|舞种|跳|编舞|舞者|地板舞|地板动作|\b(?:dance\w*|dancing|battle|footwork|floorwork|choreograph\w*)\b/i;

// House and locking are common words outside dance. Ignore technical,
// soundtrack, wardrobe and negative references before inferring a genre.
export function danceStyleText(text) {
  return text
    .replace(/\b(?:locking (?:the )?(?:camera|door|focus|exposure)|(?:a|the|my|our|your) house(?!\s+danc)|house (?:plant|cat|party|door))\b/gi,'')
    .replace(/(?:听|播放|配乐|伴奏|音乐|穿着|服装|造型|字幕|文字|写着|衣服上|soundtrack|music|costume|text|caption|logo|wearing|不要再?|别用|不用|去掉|取消|不跳|without|no)\s*(?:跳|做|用|换成|改成|改为|to|[:：])?\s*(?:locking|house|krump(?:ing)?|锁定?舞|浩室舞|豪斯舞|狂派舞?)/gi,'')
    .replace(/(?:locking|house|krump(?:ing)?|锁定?舞|浩室舞|豪斯舞|狂派舞?)(?:风格|风|的)?\s*(?:配乐|音乐|伴奏|服装|穿搭|造型|music|track|soundtrack|outfit|clothing)/gi,'');
}

const styles=[
  [hipHop,'Hip-hop',
    'Keep an elastic connection from the sole taking weight through the pelvis to the ribs. Let the body ride behind or ahead of the feet. Develop a recognizable party step by changing its path and timing while the bounce or rock continues through the landing.',
    [
      [/\brunning[ -]man\b|奔跑步|跑男步|原地跑/i,'Running Man','Lift one knee as the standing foot scoots back. Land the lifted foot forward and draw the other knee through underneath. Exchange legs with a low spring, staying in place.'],
      [/\broger[ -]rabbit\b|兔子步|罗杰兔|兔子舞/i,'Roger Rabbit','Flick a heel back as the chest opens. Pull the other leg through as the chest folds, switching support with a buoyant backward rock.'],
      [/\bcabbage[ -]patch\b|卷心菜步|卷心菜田|磨豆浆/i,'Cabbage Patch','Circle the forearms together in front, carrying the shoulders around while the weight rocks across the feet. Let the knees absorb each side.'],
      [/\bbart[ -]simpson\b|巴特步|巴特[· ]?辛普森/i,'Bart Simpson','Travel sideways in a low sliding step. Sweep the arms and rib cage against the shifting hips, draw the trailing foot in and rebound across.'],
      [/\bsteve[ -]martin\b|史蒂夫[· ]?马丁/i,'Steve Martin','Rock onto a springy forward step, lean into the tap and swing the forearms across then out with a playful rebound.'],
      [/\bshamrock\b|三叶草步?|甩脚舞/i,'Shamrock','Switch weight under a rolling upper body. Flick the free foot sideways, arc it back under the hip and switch sides.'],
      [/\b(?:the )?prep\b|预备步|整理衣领/i,'The Prep','Rock the upper body over small weight changes, pulling the elbows back and brushing alternately past the lapels. Keep the groove even without a collar.'],
      [/\bbody[ -]roll\b|身体波浪|身体滚动/i,'Body Roll','Let the sternum rise and retreat into a rolling S through abdomen and pelvis. Let soft knees carry the curve back into the party groove.']
    ]],
  [popping,'Popping',
    'A pop is a brief local contraction and release. Set up a loose moving line, show the tiny recoil in the hit joint and instantly free it again. Let a quiet neighboring part reveal the isolation. Contrast the hit with a smooth transfer or a travelling ripple. Check that the joints move in succession, not as one rigid block.',
    [
      [/\b(?:hits?|pop)\b|震点|局部震动|肌肉震动/i,'Hit','Keep the surrounding line quiet. Tighten one visible segment for an instant, release it to show a small recoil and leave a loose interval before the next pulse.'],
      [/\bfresno\b|弗雷斯诺|弗雷斯諾/i,'Fresno','Rock between the feet. On the weighted side rotate the forearm into a short hit, then relax as the weight passes across. Keep the other side loose.'],
      [/\b(?:arm|hand)[ -]wav(?:e|ing)\b|(?<!body[ -])\bwaving\b|手臂波浪|手波|电流手?/i,'Arm wave','A single crest travels from the extremity through wrist, elbow and shoulder, across the chest and out the opposite limb. Each joint drops as its neighbor rises.'],
      [/\bbody[ -]wav(?:e|ing)\b|身体波浪|身波/i,'Body wave','Pass a visible curve through chest, abdomen, hips and bent knees. Each part recedes as the next advances.'],
      [/\b(?:tutting|king[ -]?tut)\b|埃及手|几何折?手/i,'Tutting','Fold forearms into clear right angles. Pivot one segment around a still elbow or wrist to redraw the frame, keeping the corners crisp.'],
      [/\bdime[ -]?stop\b|瞬停|急停(?!转向)/i,'Dime stop','Carry a smooth moving line into an exact sudden stop with no overshoot, then restart from that very edge.'],
      [/\b(?:robot|botting)\b|机械舞/i,'Robot','Move one rigid segment around a distinct joint, brake sharply, then unlock the next segment while the rest of the structure stays still.'],
      [/\bglid(?:ing|e)\b|滑步|滑行步/i,'Gliding','Raise one heel and load that forefoot. Slide the unloaded flat foot smoothly across the floor and exchange supports without bobbing.'],
      [/\bmoon[ -]?walk\b|太空步|太空漫步/i,'Moonwalk','Raise one heel and load its forefoot. Slide the opposite flat foot backward, swap the raised heel and glide the other foot back at the same height.'],
      [/\banimation[ -](?:style|technique|dance)\b|(?:做|接|来个|突出|用|改成|换成|转为)\s*animation\b|动画舞|逐帧定格/i,'Animation','Break a single continuous path into measured small pose increments with crisp holds, like stop motion. Keep the camera and playback cadence steady.']
    ]],
  [locking,'Locking',
    'Use a buoyant funk groove with outgoing, playful address. A loose swing suddenly catches in a distinct bent silhouette, readable for a moment, then springs back into motion. Vary the duration of the catches and the target of the attention. A lock needs the loose movement on both sides.',
    [
      [/(?<!up[ -])\b(?:campbell[ -]?)?lock\b(?!\s*(?:the )?(?:camera|focus|framing|view))|锁姿|锁住(?:动作)?|基础定格/i,'Lock','Rock up loosely, fold forward at the hips with knees soft and elbows bent into a compact lock, then release upright on the rebound.'],
      [/\bscooby[ -]?doo\b|史酷比步/i,'Scooby Doo','Sink into bent knees with the elbows caught. Split the arm lines fore and aft, spring up into a low forward kick, retract it as the other foot stamps and rebound.'],
      [/\b(?:wrist[ -]rolls?|(?:wrist[ -])?twirl)\b|转腕|绕手?腕/i,'Wrist roll','Let the bent elbow lead up. Circle the hand around the wrist near the shoulder and snap out of the circle on the accent.'],
      [/\b(?:uncle sam[ -]?)?points?\b|指人|指向动作|指点步?|山姆大叔指/i,'Point','Pick a target in the scene. Shoot a long arm line toward it, aim the gaze down the same line and pull the elbow back into the groove.'],
      [/\bgive (?:yourself )?(?:a )?(?:five|5)\b|自击掌/i,'Give yourself five','Swing one palm into the waiting opposite palm as a self high-five. Let the impact send the arms apart with playful confidence.'],
      [/\b(?:up[ -]?lock|muscle[ -]?man)\b|上锁|大力士造型/i,'Up Lock','Catch the rising phase of the lock with both elbows high and bent, forearms up like a flex. Rebound down into the same funk pulse.'],
      [/\bpacing\b|挥拳|拍打/i,'Pacing','From a bent arm near the shoulder, shoot the forearm out to the side and reel it back into the swinging groove.'],
      [/\bskeeter[ -]?rabbit\b|兔子跳步/i,'Skeeter Rabbit','Link a kick and quick step with a springing hop onto the new support. Draw the trailing foot through in a shuffle. Keep the bounce across the transition.'],
      [/\bstop\s*(?:&|and|n)\s*go\b|急停转向/i,'Stop & Go','Catch a high lock, step back with a punching arm line, quarter-turn and arrest the turn. Swing out of the stop to face front.'],
      [/\bwhich[ -]?(?:a[ -]?)?way\b|钟摆步|摇摆步/i,'Which-A-Way','Swivel the knees in then out. Shift the hips across in a pendulum arc as the feet pivot and rebound to the other side.'],
      [/\bknee[ -]?drop\b|跪地|落膝/i,'Knee Drop','Fold the knees in a quick controlled descent to a kneeling accent and spring back through the feet. Keep the legs tucked under the body.'],
      [/\bjazz[ -]?split\b|爵士劈叉/i,'Jazz Split','Slide one straight leg out along the floor as the other folds beneath the hips, arrest the low split and draw the extended leg back in.']
    ]],
  [house,'House',
    'Keep a continuous jack, a rolling pulse through the ribs, spine and pelvis, while light feet subdivide it. Show quick changes of support on the balls of the feet. Let the torso float over a change of direction and keep rolling through it. Keep the feet in clear view.',
    [
      [/\bjack(?:ing)?\b|杰克律动/i,'Jack','Lead a rolling groove with the chest, let the pelvis follow under it and soften the knees as the ribs roll back into the next pulse.'],
      [/\bpas de bourr[ée]e\b|帕德布雷|后交叉三步|三步交叉/i,'Pas de bourrée','Transfer weight behind the other foot, step sideways on the free foot, then land forward on the first foot. Keep the three placements light under one rolling torso pulse.'],
      [/\bloose[ -]legs?\b|松腿步|面条腿/i,'Loose Legs','Swivel the free knee inward and outward from the hip, let the lower leg flick loosely and transfer onto it to free the other leg.'],
      [/\bshuffle\b|穿梭步|曳步|滑步/i,'Shuffle','Brush a free foot forward and back close to the floor, switch feet on a springy landing and let the shoulders ride the longer beat.'],
      [/\bfarmer\b|农夫步/i,'Farmer','Lift alternating knees over quick light plants. Let the arms swing loosely against the knees and keep the jack flowing through each change.'],
      [/\bstomps?\b|跺步|重踏|跺脚/i,'Stomp','Stamp the accent under the hips and let the other foot skim sideways or back. Spring off the plant immediately into light travelling steps.'],
      [/\bsalsa[ -]steps?\b|萨尔萨步/i,'Salsa Step','Rock a foot forward or back, replace weight on the base and draw the free foot home. Let the hips swing through the quick return.'],
      [/\bskat(?:e|ing)\b|溜冰步/i,'Skate','Push diagonally off one forefoot, coast over the opposite bent knee while the free foot trails, then bank into the other diagonal.'],
      [/\blofting\b|地板流动|洛夫特地板/i,'Lofting','Carry a continuous soft arc through bent legs down to floor level, glide across a changing support and spiral smoothly back to standing with the pulse intact.']
    ]],
  [krump,'Krump',
    'Build a personal, grounded call and response. Pressure gathers in the base and ribs, bursts outward, then recoils into a charged pocket. Contrast a heavy plant with a much faster upper-body answer. Let the dancer address the rival through an expressive change in posture. Keep the energy in dance, with no physical contact.',
    [
      [/\bstomps?\b|重踏|跺脚/i,'Stomp','Lift a foot, drive it into the floor and catch the weight through a yielding knee. Let the sudden load shoot back up the torso.'],
      [/\bchest[ -]pops?\b|爆胸|挺胸爆发|胸震|震胸/i,'Chest pop','Brace over a low base, drive the sternum sharply up and out, then pull it back in without moving the whole body as a block.'],
      [/\b(?:arm[ -])?swings?\b|抡臂|甩臂|摆臂/i,'Arm swing','Wind through the ribs and shoulder. Cast the arm on a large curved path, brake it with a change of weight and let the recoil load the next effort.'],
      [/\bjabs?\b|刺拳|直拳/i,'Jab','Shoot one arm on a short straight line into empty space and retract the elbow sharply. Keep the chest groove alive underneath.'],
      [/\bbuck\b(?![ -]?hop)|狂暴爆发|炸场/i,'Buck','Build intensity through the whole phrase. Compress into the base, then let increasingly forceful chest and arm accents burst out and reload. Keep each shape legible.'],
      [/\bkill[ -]?off\b|终结技/i,'Kill-Off','Shape a decisive climax from the previous effort. Spend the gathered force in one unmistakable finishing accent with a clear stop and a controlled release.'],
      [/\bground[ -]?moves?\b|地板动作|狂派地板/i,'Ground Move','Drop the weight to a low planted support, brace through a hand and a foot and drive the torso out of the low base with a grounded chest burst.'],
      [/\bwobble\b|摇晃|抖动/i,'Wobble','Keep the feet planted as alternating short loaded side rocks travel through the trunk. Build pressure for a release, keeping the camera steady.'],
      [/\bzone\b|专注蓄力/i,'Zone','Show a gathering state of focus in the gaze and compressed posture. Keep a small low pulse alive under the stillness before committing the force.'],
      [/\bbuck[ -]?hop\b|重跳步/i,'Buck Hop','Lift off one foot after the other, then stamp down in succession. Catch the two landings in a grounded base and feed the impact upward.']
    ]]
];

function matches([pattern,,,moves],text) {
  if (!pattern.test(text)) return false;
  if (pattern!==house && pattern!==locking) return true;
  if(danceContext.test(text) || /浩室舞|豪斯舞|锁定?舞|锁技舞|(?:locking|house)舞|^\s*(?:house|locking)\s*[。！.!]?\s*$/i.test(text))return true;
  // Short prompts such as “House / Skate” can omit the word "dance".
  const title=/^\s*(?:来一?段|做一?段)?\s*(?:\d+\s*(?:秒|拍)\s*)*(?:house|locking)\b\s*[:：/，,、-]?\s*/i.exec(text);
  if(!title)return false;
  const rest=text.slice(title[0].length);
  return !rest || moves.some(([alias])=>rest.search(alias)===0);
}

// A move can identify a style in a dance request. Only use distinctive
// names here: a punch, point, wave, shuffle or stamp alone is ambiguous.
const distinctive=new Set(['Running Man','Roger Rabbit','Cabbage Patch','Bart Simpson',
  'Fresno','Tutting','Dime stop','Scooby Doo','Loose Legs','Shamrock',
  'Up Lock','Skeeter Rabbit','Which-A-Way','Buck Hop','Lofting']);
function positiveMoves(text) {
  return text.split(/[，。；！？,;.!?\n]/)
    .filter(part=>!/(?:不要|别|不用|不许).{0,20}(?:换成|改成|改为|替换)|\b(?:never|do not|don't) replace\b/i.test(part))
    .map(part=>part.split(/换成|改为|改成|替换为|replace .+? with/i).at(-1))
    .filter(part=>!/字幕|字样|印着|写着|镜头|配乐|音效|音乐|服装|保留|不变|不要|别做|去掉|不跳|不用|不做|取消|避免|\b(?:keep|remove|without|avoid|no|skip|camera|caption|music)\b/i.test(part))
    .join(' ');
}
function selectedStyles(action) {
  const explicit=styles.filter(style=>matches(style,action));
  if(explicit.length || !danceContext.test(action) ||
      /霹雳舞|机械舞|芭蕾|\b(?:breaking|ballet|robot)\b/i.test(action)) return explicit;
  const request=positiveMoves(action);
  return styles.filter(([,,,moves])=>moves.some(([pattern,name])=>distinctive.has(name) && pattern.test(request)));
}

export const hasStreetStyle=text=>selectedStyles(text).length>0;

// Let the planner choose the steps. Named moves, edits and physical
// constraints stay on the technique path below.
const soloFocus=new Map([
  [hipHop, 'Hip-hop dance: sell the continuous head-nodding bounce and deep backward rock in the opening pitch. Choose one recognisable old-school party step yourself from this character and keep it dancing. Feel that heavy floor pulse travel up through loose knees and hips into the ribcage. Let the pelvis catch the downbeat first, the torso roll off it and the shoulders swing a fraction late. The beat hits hard because the dancer sinks into it and rebounds immediately. Build your own variation by reversing or stretching the rhythm of that same groove. Keep the elbows loose and compact near the torso so the rolling chest and shoulder rhythm own the shot. In study rehearse the torso on its own. In the actual timed actions keep it rocking through every footfall, turn and accent. If you find a held shape, let its momentum swing straight through into the next step.'],
  [popping, [
    'Popping: sell a funky, grounded groove with unmistakable percussive muscle hits.',
    'Choose a real Popping technique that fits the character and design your own rhythm and variation. Feel a continuous sideways weight transfer between two planted soles.',
    'In a Fresno for instance the arm on the loaded side jolts and relaxes with that leg while the other side stays loose.',
    'Carry that relation of weight to accent into your own choreography. Show a slow, easy transfer interrupted by a sudden, tiny burst of speed and an instant release.',
    'Let a visible segment punch out and spring back in a split second from a relaxed line. Vary a single hit with a rapid double hit without changing the pose between pulses.',
    'Make the chest and elbows legible below shoulder height.',
    'In the timed actions describe the actual line of travel, which part jolts and the return to looseness inside that same beat.',
    'Keep the hits in the foreground even as the body keeps grooving. A held pose, a big arm sweep or a squat will hide them.'
  ].join(' ')],
  [locking, 'Locking: exuberant funk with comic, audience-facing punctuation. Fast loose arm circles and a continuous elastic up-down swing are suddenly caught in a boldly bent, hinged whole-body lock. Let the audience see the crooked silhouette and the cheeky reaction before the body springs free. Use purposeful interaction, such as a sharply extended Point at a specific target with the gaze following it. Let the next catch surprise us in height, facing or duration. A lock needs speed on both sides. Write the entire solo in the bilingual action rows. A movement mentioned only in study never reaches the screen. Before moving on to sound, check that the last phrase reaches the requested total and all intervening counts are present in both languages.'],
  [house, [
    'House dance: sell a deep, continuous rolling jack above fast, featherlight footwork. Give the audience two simultaneous speeds.',
    'Compose the torso groove first, then let the feet weave through it at double time. On this body find a view where the chest and hips can be seen moving past one another.',
    'The chest scoops forward over yielding knees, the spine rounds and rolls back as the pelvis comes through, then the chest circles forward again.',
    'Keep this elastic cycle alive across every change of lead and direction.',
    'In each timed phrase write the rolling torso and the quick contacts together, showing where the chest travels while the feet cross and release.',
    'Each new foot catches the moving weight immediately. Vary the floor path with low skimming steps and let the arms ride loose.',
    'Check that the jack still reads above the waist alone, beyond simply bobbing up and down.'
  ].join(' ')],
  [krump, 'Krump: the character drives a raw, explosive challenge from a wide, deep stance. Make the energy build to the biggest release late in the round. Imagine the feet planted far apart pushing the floor away as the torso lashes violently from side to side. Choose your own Krump vocabulary, from a heavy stomp and chest pop to a massive arm swing or a jab. A swing carves an enormous arc across the body and pulls the whole torso into it. A chest pop blasts the sternum outward then caves it in. Design the contrasting speeds, with a visible wind-up and sudden acceleration through the target. Let the rebound gather into the next attack. Keep the stance wide under the most powerful changes of direction right through the climax. Let the face show pressure building before it erupts.']
]);

const robotPopping=[
  'Popping: sell a precision Robot dance with electric hits and a funky stop-start rhythm. The performer keeps the original appearance.',
  'Make the robotic illusion visible in the way joints move. Choose a bold sequence of different angular silhouettes that suits this anatomy.',
  'Both soles stay glued to the floor. Think of a rigid frame with sliding and hinged parts.',
  'Translate one part horizontally past a fixed landmark or pivot it to a clean right angle around a stationary joint.',
  'Brake sharply at the new position and immediately pass motion to a different joint. Use brief local muscle hits and releases to punctuate these transfers.',
  'Keep the shapes compact in front of the body, below shoulder level.',
  'In the timed actions show where each moving part starts and ends relative to a stationary neighbour.',
  'Give each phrase a different path, speed and attitude. Vary the handoffs rather than cycling through the same joints in order.'
].join(' ');

// Keep the loose groove available when the performer needs to travel or
// the brief explicitly rejects mechanical movement.
const rejectsRobot=/(?:不想|不要|不许|别|避免|去掉|拒绝|不用|不做|不喜欢|减少|减弱|没有)[^，。,.\n]{0,8}(?:机器人|机械|机器感)|太机械|(?:机械感|机器人感).{0,4}(?:太强|太重)|\b(?:no|without|avoid|less|not|too)\s+(?:a\s+)?(?:robot\w*|mechanical)/i;
const looseOrTravelling=/松弛|流畅连绵|脚步|走步|换脚|迈步|抬脚|行进|下地|\b(?:footwork|travel\w*|steps?|walk\w*)\b/i;

function signatureSolo([pattern],action) {
  const useRobot=pattern===popping && !rejectsRobot.test(action) && !looseOrTravelling.test(action);
  const focus=useRobot?robotPopping:soloFocus.get(pattern);
  return focus+' In the opening pitch sell that distinctive quality of motion. In study pick a signature that fits this body and decide what will identify the genre in the first second on mute. Choose your own vocabulary and sequence. In both timed tracks make that physical signature unmistakable early, then transform it later with a new path and timing. Drop any repeated lift, spread or dip that distracts from it.';
}

export function streetDirection(action, {edit='', restricted=false}={}) {
  const clauses=positiveMoves(edit || action);
  const selected=selectedStyles(action);
  if(!edit && !restricted && selected.length===1 &&
      !selected[0][3].some(([alias])=>alias.test(action))) {
    return signatureSolo(selected[0],action);
  }
  const notes=[];
  for(const [,name,feel,moves] of selected) {
    const requested=moves.filter(([alias])=>alias.test(clauses));
    if(edit && !requested.length) continue;
    if(!edit && !restricted) notes.push(name+': '+feel);
    if(requested.length) {
      requested.sort(([a],[b])=>clauses.search(a)-clauses.search(b));
      notes.push(name+' — requested technique. '+requested.map(([,label,mechanics])=>label+': '+mechanics).join(' '));
    }
  }
  if(!notes.length) return '';
  if(edit) return notes.join(' ')+' Apply this only to the edited passage. Leave other actions and timings intact.';
  return notes.join(' ')+' Choose the signature from the requested style and the character. Respect every named move, its order and the available supports. In both action tracks name the step and show its mechanics in motion. Make the accent legible from the actual anatomy. Let its release lead into a variation with a different rhythm or direction. Avoid a list of disconnected tricks.';
}
