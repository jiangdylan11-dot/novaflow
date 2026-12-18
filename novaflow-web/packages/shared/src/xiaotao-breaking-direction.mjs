// Technique notes describe contact and silhouette, never a routine.
// The planner chooses phrasing and adapts the movement to the performer.
const flare = 'Thomas Flare: describe one uninterrupted, fast, wide circle of both feet around the planted hands. Only the arms support the high hips from takeoff until the full return. The torso faces the audience. Both straight legs fly through a broad straddle in FRONT as the chest leans back, then the near hand lifts out of the sweeping leg’s path. Drive the shoulders forward over both hands as the legs pass BEHIND, still widely split. Lift the opposite hand to let the trailing leg sweep through and immediately reopen the V in front. Land only after that return. Keep the split wide and the orbit moving through every transfer.';
const headspin = 'Headspin: show a clear inversion with the crown planted in one place, hips above the shoulders and both feet high. The hands steady the entry and give short pushes. The inverted body turns around the fixed crown, showing changes of facing under the hips. Keep head, neck and torso connected through the rotation, catch the exit with the hands before the feet land.';
const backspin = 'Backspin: a wide scissoring leg sweep rolls the dancer onto the upper back. Pull the knees toward the chest and arms close to the ribs, lifting the pelvis and feet. Spin flat around the same patch of upper back, then open out to brake.';
const handspin = '1990: kick up into a tall handstand. Stack the hips over one shoulder, lift the other hand clear and spin around one planted palm, legs circling high overhead.';
const stackedSpin = '2000: rise into a rotating handstand, bring the second hand onto the first, both arms drawing close as the legs rise over one shared pivot. Spin over the stacked hands.';
const handspinChoice = 'Handstand spin: choose either a 1990 on one palm or a 2000 with both hands stacked over one pivot. Keep the hips and legs high over that support throughout.';
const spins = [headspin, backspin, handspin, stackedSpin, handspinChoice];

function spinDirection(cues, request) {
  const selected = spins.filter(cue=>cues.has(cue));
  if (!selected.length) return '';
  const names = selected.map(cue=>cue.split(':')[0]).join(', ');
  const override = /慢动作|慢镜头|慢放|慢速|缓慢|慢慢|放慢|减速|慢一[点些]|不要快|匀速|原速|速度不变|半圈|[零一二三四五六七八九十两\d]+\s*(?:圈|周)|\b(?:slow(?:er|ly)?|slow[- ]mo(?:tion)?|half a turn|(?:one|two|three|four|\d+) (?:turns?|revolutions?|spins?))\b/i.test(request);
  const speed = override ? ' Respect the requested speed and turn count.' :
    ' In the timed movement itself describe a fast launch straight into several lightning-fast full revolutions in rapid succession. Show a tight axis and sustained top speed until the final catch. A visible costume detail flashes past the same side of the frame repeatedly, with no pause between turns.';
  const facing = override ? '' : ' During rotation let the face repeatedly disappear and reappear.';
  const timing = override ? '' : ' For a speed-only edit, preserve the exact spin onset, catch and landing times. Increase speed by fitting more full turns inside that same interval. Leave surrounding movements unchanged.';
  return ' For '+names+' only:'+speed+timing+' Turn the head, shoulders and hips together in one direction. Reserve eye contact and expressive pauses for the entry or exit.'+facing+' Keep the actual support point stationary.';
}

// Ambiguous names (a year, a camera effect, a verb) require dance context.
const power = [
  [/\bairfl(?:are|air)s?\b/i,
    'Airflare: tip into a slanted handstand with the hips above the head. Wide legs whip overhead. Push off one palm into a visible airborne turn, catch the tilted body on the other palm and carry the hips over the new shoulder.'],
  [/托马斯(?:全旋|旋转|动作)|(?:来|做|加|接)(?:一?个|一圈)托马斯(?!小火车|先生)|\bthomas fl(?:are|air)\b/i, flare],
  [/\bheadspin(?:s)?\b|头转(?:动作|招式|定格)|(?:(?:来|加|做|接)(?:一?个|一圈)|倒立)头转/i, headspin],
  [/托马斯(?!小火车|先生|扮演)|鞍马|\bflares?\b/i, flare, true],
  [/头转|\bhead[ -]spin\b/i, headspin, true],
  [/\bhalos?\b|光环/i,
    'Halo: enter low from bent arms. Roll obliquely across the side and crown of the head as open legs sweep overhead. Catch with both palms and return to the low tilted balance.', true],
  [/风车|\bwindmills?\b/i,
    'Windmill: lower onto one shoulder, roll across the upper back to the other shoulder. Keep the hips off the floor while long legs sweep in a wide airborne V, driving the roll back onto the hands.', true],
  [/(?:背转|背旋)(?!向|到|过|回|动|往|左|右|身)|\bback[ -]?spins?\b/i, backspin, true],
  [/倒立单手(?:或者?|还是|\/)双手旋?转/, handspinChoice],
  [/(?:单手倒立|倒立单手)旋?转|(?<!\d)1990(?!\d|年|s|ms|帧|像素|px)/i, handspin, true],
  [/(?:双手倒立|倒立双手|双手叠掌)旋?转|(?<!\d)2000(?!\d|年|s|ms|帧|像素|px)/i, stackedSpin, true],
];
const freezes = [
  [/\bbaby[ -]?freeze\b|(?<!空中)宝贝定格|基础定格/i,
    'Baby Freeze: brace one bent elbow against the side of the waist. Both palms and the side of the head form a low base. Lift the tucked knees sideways and suspend both feet.'],
  [/\bair[ -]?baby\b|空中宝贝定格/i,
    'Airbaby: perch a bent knee on the loaded upper arm, tilt forward over that palm and float the other leg back and up as the free hand lifts. Keep the head off the floor.'],
  [/\bair[ -]?chair\b|空中椅子|空椅(?!子)/i,
    'Airchair: plant one palm and wedge that elbow into the lower back. Arch sideways and back over it, knees raised as if seated in midair, head and free hand clear.'],
  [/\belbow[ -]?freeze\b|肘(?:部)?定格/i,
    'Elbow Freeze: take the weight on a grounded forearm from elbow to palm. Lift the pelvis above that shoulder and balance the legs in a clear suspended shape.'],
  [/\bhollow[ -]?back\b|拱背倒立(?:定格)?/i,
    'Hollowback: push into a handstand, shift the shoulders forward and open the chest into a deep arch. Let the hips and feet curve back across the support line.'],
  [/\bnike[ -]?freeze\b|耐克定格/i,
    'Nike Freeze: balance inverted on one hand. Extend one leg diagonally, bend the other sharply back to form a distinct angled hook and reach the free hand toward the bent foot.'],
];
const steps = [
  [/\btop[ -]?rock\b|摇滚步/i,
    'Toprock: keep the torso upright and the beat springy. Step out of the base, take weight, rebound to center and change lead. Echo each transfer through shoulders and arms.'],
  [/\bindian[ -]?step\b|印第安步/i,
    'Indian Step: spring from the base, place a foot diagonally across the front as the arms spread, recoil to center and answer on the other side.'],
  [/\bcross[ -]?step\b|交叉步/i,
    'Cross Step: cross the moving foot in front of the support, twist into the new weight, then uncross on the rebound. Keep the crossing readable at ankle level.', true],
  [/\b(?:six|6)[ -]?step\b|六步(?:舞|法|脚步)?|6步脚步/i,
    'Six-Step: show six successive foot placements around the hands in one low orbit. From a squat, plant the right hand beside the hip as the right foot crosses the left. Step the left foot back, then the right, planting the second palm to reach a wide plank. Step the left foot forward as the right palm lifts, thread the right foot beneath the left knee and sweep the left around into the squat. Mirror all sides together if needed.', true],
  [/\bCCs?\b|左右侧踢步/i,
    'CCs: pivot low over one hand and the opposite planted foot. Shoot the free leg across the front as the torso opens and the free arm counters. Retract beneath the hips, switch support and answer on the other side.', true],
  [/\bswipes?\b|刷步|腾空扫腿翻转/i,
    'Swipe: from a low face-up bridge twist shoulders and plant both hands in succession. Drive the hips high, whip both feet airborne over the turning body and catch the weight on the feet again.', true],
  [/\bkip[ -]?up\b|鲤鱼打挺/i,
    'Kip-up: rock onto the upper back with knees folded toward the chest and palms by the ears. Snap the legs up and forward as the palms push, arch clear of the ground and land on both feet with yielding knees.'],
];
const techniques = [...power, ...freezes, ...steps];
const dance = /霹雳舞|街舞|斗舞|地板舞|地板动作|(?:[单双]手倒立|倒立[单双]手|双手叠掌)旋?转|\b(?:breaking(?! (?:news|waves?|glass))|break[ -]?danc\w*|b-?(?:boy|girl)|floorwork|toprock|airflare|headspin)\b/i;
const namedSpin = /(?:^|[加做来接]一?个)\s*(?:超?高速|超?快速|连续|多圈)?(?:背转|头转|backspin)(?=$|动作|[，。！]|需要快|要快|要超快|要高速|太慢|速度|[一二三四五六七八九十两\d]+圈)/i;
const excluded = /不要|不用|不做|不加|不许|不改|别做|别加|去掉|删掉|取消|避免|保留|不动|不变|保持|去除|不需要|\b(?:no|not|without|avoid|remove|skip|keep|preserve)\b/i;

// Resolve overlapping names before matching individual techniques.
function normalize(part, inDance) {
  const action = part.replace(/(?:背景|手里|手上|背后|身后|远处|拿着|带着|戴着|画着|闪着|出现).{0,6}?(?:风车|光环)|(?:金色|发光|头顶的)光环/g, '');
  return (inDance ? action.replace(/大风车/g, ' Airflare ') : action)
    .replace(/单手(?:或者?|还是|\/)双手倒立旋?转/g, '倒立单手或双手转')
    .replace(/(?:空中托马斯(?:全旋)?|\bair[ -]fl(?:are|air)s?\b)/gi, ' Airflare ')
    .replace(/侧风车/g, ' Halo ')
    .replace(/(?:镜头|把头|扭头|回头)转|头转(?:向|到|过|回|动|往|左|右)|\b(?:lens flare|flare effect|halo effect|head spins? to)\b/gi, '')
    .replace(/(?:采样|推理|生成|加速|默认)(?:步数)?\s*(?:用|为|设为)?\s*六步|六步采样|走六步|跑六步|\d{4}年代?|(?:19|20)\d\d\s*(?:年代|风格|[x×]|毫秒|像素|ms|px|fps)/gi, '');
}

export function breakingDirection(source, feedback = '') {
  // A prior take is context only. Never turn a move mentioned in a previous
  // draft into a new requirement for an unrelated revision.
  const request = (feedback.trim() || source).split(/\n上一稿被退回的原因：|\n图\d+：/)[0];
  if (/【画面与动作】|integrated_multimodal_description|待机|\b(?:idle|standby)\b|(?:只|仅)(?:改|调整|修改)(?:[^，。；！？,;.!?\n]{1,24}的)?(?:眼神|表情|声音|配乐|镜头)/i.test(request)) return '';
  const inDance = dance.test(source) || dance.test(request) || namedSpin.test(request);
  const cues = new Set();
  let freeze = false;
  for (const text of request.split(/[，。；！？,;.!?\n]/)) {
    if (!inDance && /基础定格|空中椅子|空椅|头转定格/.test(text)) continue;
    if (/(?:不要|别|不用|不许|不需要)(?:把.+?)?(?:改|换)|\b(?:do not|don't|never) replace\b/i.test(text)) continue;
    const part = text.split(/改成|换成|换为|改为|改用|instead use|\breplace .+? with\b/i).at(-1).split(/替换掉?|取代/)[0];
    if (excluded.test(part) || /文字|字幕|字样|写着|印着|名叫|叫做|标志|标语|光效|特效|\b(?:logo|caption|named)\b/i.test(text)) continue;
    const clause = normalize(part, inDance);
    const found = [];
    for (const entry of techniques) {
      const [pattern, cue, needsDance] = entry;
      if (needsDance && !inDance) continue;
      const pos = clause.search(pattern);
      if (pos >= 0) found.push({pos, cue, hold:freezes.includes(entry)});
    }
    for (const hit of found.sort((a,b)=>a.pos-b.pos)) {
      cues.add(hit.cue);
      if (hit.hold) freeze = true;
    }
  }
  // A speed note can refer to a single spin already present in a dance draft.
  // Do not infer a new move or choose between several possible pivots.
  if (!cues.size && feedback && dance.test(source) &&
      /圈数.{0,5}(?:变多|增加|加倍|翻倍|多点)|多转几圈|转速.{0,4}(?:提高|加快|快点)|more (?:full )?(?:spins|turns)/i.test(request) &&
      !/不要|取消|不加|不变动|镜头|删掉|去掉|减少|不用|不需要|别/.test(request)) {
    const draft = normalize(source.split(/【环境声音】|overall_soundscape/)[0], true);
    const prior = new Set(power.filter(([pattern, cue])=>spins.includes(cue) && pattern.test(draft)).map(([, cue])=>cue));
    if (prior.size===1) return '\n\nRevise only the existing spin.'+spinDirection(prior, request);
  }
  if (!cues.size) return '';
  const orbit = cues.has(flare) ? ' When free to choose phrase boundaries, keep a full flare revolution together in ONE timed movement, from lift through return, with the setup before it and the landing after. Describe the intermediate shapes as fleeting moments of the same sweep. Name which side leads and trace the feet continuously around the hands. Keep each foot visibly above the floor throughout the orbit. Keep the legs separated even behind the torso.' : '';
  const hold = freeze ? ' For each requested freeze, brake sharply into the balance on the accent, hold the silhouette long enough to read, then release from that same support.' : '';
  return '\n\nNamed Breaking technique. Apply only within the requested action. Match these contacts to the actual anatomy, using wing-hands for a winged performer. In the final bilingual movement text name the requested skill and SHOW its changing silhouette and support through the action itself, even when condensed. Choose the entry, groove, timing and exit from the character and surrounding motion. Preserve all untouched phrases. ' + [...cues].join(' ') + spinDirection(cues, request) + orbit + hold;
}
