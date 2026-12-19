// Technique notes describe contact and silhouette, never a routine.
// The planner chooses phrasing and adapts the movement to the performer.
const flare = 'Thomas Flare: describe one uninterrupted, fast, wide circle of both feet around the planted hands. Only the arms support the high hips from takeoff until the full return. The torso faces the audience. Both straight legs fly through a broad straddle in FRONT as the chest leans back, then the near hand lifts out of the sweeping leg’s path. Drive the shoulders forward over both hands as the legs pass BEHIND, still widely split. Lift the opposite hand to let the trailing leg sweep through and immediately reopen the V in front. Land only after that return. Keep the split wide and the orbit moving through every transfer.';
const headspin = 'Headspin: carry the preceding turn through the change of support. The crown (top of the cap if worn) takes the weight as the turning hips rise directly over it. The hands push and lift clear. Keep this fixed crown on one floor point as the head, shoulders, hips and high feet spin together. The hands catch after the final revolution.';
const backspin = 'Backspin: lower over the bent supporting leg onto the outside of the hip. A scissoring leg sweep rolls the weight from that hip across the back onto the shoulder blades. Pull knees and arms in, lifting the pelvis and feet. Spin flat around the same patch of upper back. Open out to brake and roll through the side before taking weight on a foot.';
const handspin = '1990: kick up into a tall handstand. The supporting arm stays straight, with shoulder, hips and ankles stacked almost vertically over one planted palm. The head stays off the floor beside that arm. The free arm stays attached at the shoulder and folds close to the ribs. Rotate around the palm with both feet above the hips until the catch.';
const stackedSpin = '2000: plant one palm, then place the other directly on top of its back. Kick up into a vertical handstand with both feet high above the head. Both forearms converge to one shared pivot under the hips. Spin upside down over the stacked hands. Show that same single contact from takeoff through the final turning beat.';
const handspinChoice = 'Handstand spin: choose either a 1990 on one palm or a 2000 with both hands stacked over one pivot. Keep the hips and legs high over that support throughout.';
const spins = [headspin, backspin, handspin, stackedSpin, handspinChoice];

function windup(cue) {
  if (cue === headspin) return 'Let a tangential push from the hands redirect the moving hips upward over the crown. Keep turning as the hands lift. On a return to footwork let the catch guide one leg down along the same arc.';
  if (cue === backspin) return 'Curve the last step down onto the outer hip. Whip the long leg low across the floor, the trailing leg chasing it as the shoulder blades roll down. Tuck only once already turning. Unfold the leading foot under the body to carry the roll into footwork.';
  if ([handspin, stackedSpin, handspinChoice].includes(cue)) return 'Wind the shoulders against the stepping hip as the palm presses down BESIDE the foot still bearing weight. Write that shared ground contact FIRST. With the pivot already loaded sweep the trailing leg in a rising arc. Only now let the last toe leave and draw both feet over the turning pivot. After the final turn let one foot catch low and the other step through on the same arc.';
  if (cue === flare) return 'Sweep one long leg low off the last step and vault the hips over the planted arm so the other leg slices high in opposition. Carry the leading foot around into the first step out.';
  if (cue.startsWith('Airflare:')) return 'Drive a wide split upward from the step. While inverted, swing the free arm across and push off the SAME loaded hand to fly directly onto the other hand, legs still overhead. Lower the feet only after the new hand bears weight.';
  if (cue.startsWith('Windmill:')) return 'A low circular leg whip lifts the hips as the supporting elbow folds. The second heel drives up past the first shoulder, carrying the roll straight through face-up onto the opposite shoulder without stopping there. The returning hands redirect that sweep into the exit.';
  if (cue.startsWith('Halo:')) return 'Sweep the legs wide as the elbows yield. Let that sweep tilt the head onto its circular path. Push the chest back up from the returning palms before the feet catch.';
  return '';
}

function connectPowerMove(cues, repair = false, freshEntry = false) {
  if (!power.some(([,cue])=>cues.has(cue))) return '';
  const linked = cues.size > 1;
  // A skill's standalone landing and the next skill's setup describe
  // the same transfer. Don't ask for a return to standing between them.
  const join = linked
    ? ' At each link describe one shared transfer in the requested order. Finish the first move on its moving support and use that momentum to load the next. Omit standalone landings, upright resets and repeated catches between moves. Respect any requested stop or reversal.'
    : '';
  // Separate the low travelling sweep from the stationary contact that
  // receives its torque. Keep the user's chosen setup for combinations.
  const approach = freshEntry && !linked && cues.has(headspin)
    ? ' In the timed action show the last dancing step flowing into a low turn around one planted hand, hips already turning as the free side counterbalances. Both hands drive that sweep straight into the first revolution without holding a headstand. Keep setup outside the spinning time. Let the top of the head take the weight at the center of the turn. From then on the head spins in place while the raised feet whip around it. Balance the limbs across that center so the accent speeds up the rotation without tipping the axis. Choose the steps and rhythm yourself.'
    : cues.has(headspin)
    ? ' When entering a headspin from steps, design a low sweeping arc from the last step. Show the hips already turning as the hands take weight. Tighten that same arc into the first revolution without holding a headstand. Keep setup outside the spinning time. Choose the footwork yourself.'
    : '';
  // Extra setup detail can displace the main move in a short first take.
  const detailed = repair || cues.has(stackedSpin);
  const setup = detailed
    ? ' Put the visible wind-up in the preceding step and the release in the following step. Adapt these mechanics to the chosen direction and anatomy: '+[...cues].map(windup).filter(Boolean).join(' ')
    : '';
  const continuous = linked || cues.has(headspin);
  const transfer = continuous
    ? ' Show which contact takes the load next and when the previous contact lifts.'
    : ' Show which joint yields, which contact takes the load next and when the previous contact lifts. Carry the same momentum across the phrase boundary.';
  const exit = (continuous ? ' When returning to steps,' : ' On exit,')+
    ' let the remaining rotation and the first foot taking weight drive the next dance accent before the body straightens.'+
    (detailed && !continuous ? ' For a linked move or a requested freeze, transfer directly to its support instead of stepping out.' : ' Avoid an unrelated jump or reset.');
  return ' For a power move inside a dance, choreograph both joins as part of the groove. The last weighted step supplies the direction and torque of the entry.'+transfer+approach+setup+exit+join+' Respect fixed time windows and a requested freeze ending. Choose the actual steps for this performer.';
}

function spinDirection(cues, request) {
  const selected = spins.filter(cue=>cues.has(cue));
  if (!selected.length) return '';
  const names = selected.map(cue=>cue.split(':')[0]).join(', ');
  const override = spinOverride.test(request);
  const speed = override ? ' Respect the requested speed and turn count.' :
    ' In the timed movement itself describe a fast launch straight into several lightning-fast full revolutions in rapid succession. Show a tight axis and sustained top speed until the final catch. A visible costume detail flashes past the same side of the frame repeatedly, with no pause between turns.';
  const facing = override ? '' : ' During rotation let the face repeatedly disappear and reappear.';
  const timing = override ? '' : ' Put the rapid revolutions in the loaded spin interval itself. Start the catch at its original boundary. For a speed-only edit, preserve the exact spin onset, catch and landing times. Increase speed by fitting more full turns inside that same interval. Leave surrounding movements unchanged.';
  return ' For '+names+' only:'+speed+timing+' Turn the head, shoulders and hips together in one direction. Reserve eye contact and expressive pauses for the entry or exit.'+facing+' Keep the actual support point stationary.';
}

// Ambiguous names (a year, a camera effect, a verb) require dance context.
const power = [
  [/\bairfl(?:are|air)s?\b/i,
    'Airflare: from a slanted handstand drive a rotating hop sideways. The loaded palm pushes away. For an instant both hands clear the floor in a visible airborne turn. The opposite palm catches FIRST, with the hips still higher than the head and both feet split overhead. Trace one taut leg leading the arc and the other following in the same wide split through the catch. Name which hand launches and which receives. Carry the hips over that new shoulder before descending. Show the launch and catch in the same movement.'],
  [/托马斯(?:全旋|旋转|动作)|(?:来|做|加|接)(?:一?个|一圈)托马斯(?!小火车|先生)|\bthomas fl(?:are|air)\b/i, flare],
  [/\bheadspin(?:s)?\b|头转(?:动作|招式|定格)|(?:(?:来|加|做|接)(?:一?个|一圈)|倒立)头转/i, headspin],
  [/托马斯(?!小火车|先生|扮演)|鞍马|\bflares?\b/i, flare, true],
  [/头转|\bhead[ -]spin\b/i, headspin, true],
  [/\bhalos?\b|光环/i,
    'Halo: start low on bent arms with the side of the head near the floor. Tip forward onto the side and crown. Sweep the open legs in a tilted circle around the head while the torso turns from facing the floor to facing up and back down. The head skims the same small circle. The palms catch the returning chest and push into the next pass. Keep the legs connected and the hips up until the hands take over.', true],
  [/风车|\bwindmills?\b/i,
    'Windmill: enter low on a bent arm. Fold the supporting arm, land on the side of the shoulder and roll across the upper back to the other shoulder. Show the fleeting face-up passage explicitly: chest to ceiling, weight across the shoulder blades, hips lifted and straight legs scissoring overhead in a wide airborne V. Let the shoulder touch before the hand releases, with the head clear. The same sweep rolls the chest back toward the floor to catch on the hands. Keep both feet clear through that return.', true],
  [/(?:背转|背旋)(?!向|到|过|回|动|往|左|右|身)|\bback[ -]?spins?\b/i, backspin, true],
  [/倒立单手(?:或者?|还是|\/)双手旋?转/, handspinChoice],
  [/(?:单手倒立|倒立单手)旋?转|(?<!\d)1990(?!\d|年|s|ms|帧|像素|px)/i, handspin, true],
  [/(?:双手倒立|倒立双手|双手叠掌)旋?转|(?<!\d)2000(?!\d|年|s|ms|帧|像素|px)/i, stackedSpin, true],
];
const freezes = [
  [/\bbaby[ -]?freeze\b|(?<!空中)宝贝定格|基础定格/i,
    'Baby Freeze: brace one bent elbow against the side of the waist. Both palms and the side of the head form a low base. Lower the cheek to floor level between the two visible hand contacts before lifting either foot. Keep those three contacts as the tucked knees lift sideways and both feet hang clear. Turn sideways to camera on the way down so the gap under the belly and the bent supporting arm remain visible in the hold.'],
  [/\bair[ -]?baby\b|空中宝贝定格/i,
    'Airbaby: plant the palm and perch a bent knee on the loaded upper arm before takeoff. Show the knee resting on the near elbow in profile, heel pulled in under the hips. Tilt forward over the palm and extend only the other leg back and up as the free hand lifts. Keep the knee touching the arm and the head off the floor.'],
  [/\bair[ -]?chair\b|空中椅子|空椅(?!子)/i,
    'Airchair: 空椅 is a one-arm balance, never a piece of furniture. Keep the original empty space. Plant one palm behind the hip and wedge that bent elbow into the lower back. Recline across the elbow as the chest and belt line turn up to face the ceiling. Lift both feet in front with knees bent. Keep this face-up shape and the free arm clear of the floor.'],
  [/\belbow[ -]?freeze\b|肘(?:部)?定格/i,
    'Elbow Freeze: take the weight on a grounded forearm from elbow to palm. Lift the pelvis above that shoulder and balance the legs in a clear suspended shape.'],
  [/\bhollow[ -]?back\b|拱背倒立(?:定格)?/i,
    'Hollowback: push into a handstand, shift the shoulders forward and open the chest into a deep arch. Let the hips and feet curve back across the support line.'],
  [/\bnike[ -]?freeze\b|耐克定格/i,
    'Nike Freeze: kick up until the pelvis is above the shoulders and the head is low beside the planted hand. Balance inverted on that hand. From this high hip position extend one leg diagonally, bend the other sharply back to form a distinct angled hook and reach the free hand toward the bent foot. Keep the pelvis high through the hold.'],
];
const steps = [
  [/\btop[ -]?rock\b|摇滚步/i,
    'Toprock: keep the torso upright and the beat springy. Step out of the base, let the pelvis travel over the landing foot as the chest rocks in counterpoint, rebound to center and change lead. Let the shoulders carry the rhythm between footfalls.'],
  [/\bindian[ -]?step\b|印第安步/i,
    'Indian Step: spring from the base and place one foot diagonally across the front as the arms spread. The toe taps past the other foot and immediately springs back to the open base in the same phrase. Answer on the other side. Keep the rebound visible between touches. Keep both touches on the floor across the center line, with ankles crossing visibly and weight returning immediately.'],
  [/\bcross[ -]?step\b|交叉步/i,
    'Cross Step: cross the moving foot in front of the support, twist into the new weight, then uncross on the rebound. Keep the crossing readable at ankle level.', true],
  [/\b(?:six|6)[ -]?step\b|六步(?:舞|法|脚步)?|6步脚步/i,
    'Six-Step: show six successive foot placements around the hands in one low orbit. From a squat, plant the right hand beside the hip as the right foot crosses the left. Step the left foot back, then the right, planting the second palm to reach a wide plank. Step the left foot forward as the right palm lifts, thread the right foot beneath the left knee and sweep the left around into the squat. Mirror all sides together if needed. Trace the feet through the outgoing and returning halves of the orbit in the movement text. The hands transfer weight between steps and do not count as footsteps. Give each foot its own landing in order, alternating feet. Make the low travel around the hands continuous, with no kick held in place.', true],
  [/\bCCs?\b|左右侧踢步/i,
    'CCs: rock low over one hand and the opposite planted foot. With the right hand and left foot planted, kick the right leg across the front and counterbalance with the left arm. Return the kicking foot under the hip, then switch support. Mirror all four roles together for the other side. Choose either side to lead. A planted limb cannot kick or counterbalance at the same instant.', true],
  [/\bswipes?\b|刷步|腾空扫腿翻转/i,
    'Swipe: drop sideways onto one hand with chest facing up and hips clear of the floor. Twist the shoulders across, reach the free hand over to plant beside the first. As the chest turns face down, drive the hips high and whip both feet airborne sideways around the planted hands. Turn chest up again and land feet first with yielding knees. The back stays clear throughout.', true],
  [/\bkip[ -]?up\b|鲤鱼打挺/i,
    'Kip-up: sink all the way to sitting and roll back. Show the loaded shape before the push: shoulder blades flat on the floor, chest facing up, knees folded toward the chest and palms by the ears. From that same grounded shape snap the legs up and forward as both palms push. Lift the chest into an arch and land on both feet with yielding knees. The landing rebound drives the following step.'],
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

function requestedMoves(source, request) {
  const inDance = dance.test(source) || dance.test(request) || namedSpin.test(request);
  const cues = new Set();
  let freeze = false;
  for (const text of request.split(/[，。；！？,;.!?\n]/)) {
    if (!inDance && /基础定格|空中椅子|空椅|头转定格/.test(text)) continue;
    if (/(?:不要|别|不用|不许|不需要)(?:把.+?)?(?:改|换)|\b(?:do not|don't|never) replace\b/i.test(text)) continue;
    const part = text.split(/改成|换成|换为|改为|改用|instead use|\breplace .+? with\b/i).at(-1).split(/替换掉?|取代/)[0];
    if (excluded.test(part) || /文字|字幕|字样|写着|印着|名叫|叫做|标志|标语|光效|特效|\b(?:logo|caption|named)\b/i.test(text)) continue;
    // A comparison can name a skill without asking the dancer to add it.
    // Keep any explicit move on either side of the aside.
    const clause = normalize(part.replace(/(?:是不是|是否是?|像不像|算不算|用不用|做不做).{1,18}?(?:并不重要|不重要|不关键|无所谓|都可以)/g, ''), inDance);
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
  return {cues, freeze};
}

const joinCue = /入招|进招|起手式|出招|衔接|wind[- ]?up|transition/i;
const spinOverride = /慢动作|慢镜头|慢放|慢速|缓慢|慢慢|放慢|减速|慢一[点些]|不要快|匀速|原速|速度不变|半圈|[零一二三四五六七八九十两\d]+\s*(?:圈|周)|\b(?:slow(?:er|ly)?|slow[- ]mo(?:tion)?|half a turn|(?:one|two|three|four|\d+) (?:turns?|revolutions?|spins?))\b/i;
const explicitEntry = /双手|双翅|不用手|无手|直接倒立|原地倒立|\b(?:both hands|hands?[- ]free|headstand)\b/i;

export function useHeadspinPhrases(brief) {
  const request = brief.split(/\n上一稿被退回的原因：|\n图\d+：/)[0];
  if ((!joinCue.test(request) && !/招牌|主打|重点|为主|\b(?:feature|signature|showcase|focus on)\b/i.test(request)) ||
    explicitEntry.test(request) || spinOverride.test(request) ||
    /逐拍|每拍|每一拍|编号|第.{1,4}拍|待机|定格|\b(?:numbered|each beat|idle|freeze)\b/i.test(request)) return false;
  const {cues} = requestedMoves(request,request);
  return cues.size===1 && cues.has(headspin);
}

export function breakingDirection(source, feedback = '', {headspinPhrases = false} = {}) {
  // A prior take is context only. Never turn a move mentioned in a previous
  // draft into a new requirement for an unrelated revision.
  const request = (feedback.trim() || source).split(/\n上一稿被退回的原因：|\n图\d+：/)[0];
  if (/【画面与动作】|integrated_multimodal_description|待机|\b(?:idle|standby)\b|(?:只|仅)(?:改|调整|修改)(?:[^，。；！？,;.!?\n]{1,24}的)?(?:眼神|表情|声音|配乐|镜头)/i.test(request)) return '';
  const {cues,freeze}=requestedMoves(source,request);
  // A floor on duration or turn count is a constraint on the join, not a
  // request to change the spin. Keep explicit changes in the normal path.
  const joinRequest = request.replace(/(?:不能|不要|不许|别|不得)[^，。！？；\n]{0,25}(?:圈数|转速|旋转时间)[^，。！？；\n]{0,5}(?:减少|缩短|变少|减慢|降低)|(?:保持|保留)?(?:旋转时间|转速|圈数)(?:和(?:旋转时间|转速|圈数))?(?:都)?(?:不变|不减|照旧|保持原样|不能减少)/g,'');
  // A note on how existing moves connect does not request a new trick.
  if (feedback && dance.test(source) &&
      /衔接|接不[上回起]|接得.{0,4}(?:硬|突兀)|进招|入招|出招|起手式|脱节|过渡.{0,4}(?:硬|突兀|自然)|(?:动作|旋转|转身|入招|出招|舞步|带着|顺着|借着|重点是)的?惯性|\b(?:transition|wind[- ]?up|link the steps|connect the spin)\b/i.test(request) &&
      !/镜头|音效|音乐|配乐|不要改|不用改|取消|删除|去掉|别改|不改动|换成|改成|转速|圈数|多转|加个|加入|\b(?:music|camera|audio|remove|replace|add|speed)\b/i.test(joinRequest)) {
    const action = source.split(/【环境声音】|overall_soundscape/)[0];
    const existing = action.split(/[，。；！？,;.!?\n]/).filter(part=>!excluded.test(part))
      .map(part=>normalize(part,true));
    const prior = new Set(power.filter(([pattern])=>existing.some(part=>pattern.test(part))).map(([,cue])=>cue));
    // A draft may describe the handstand and its spin in adjacent phrases.
    if (!prior.size && /(?:连续|高速|完整|整周).{0,12}旋转/.test(action)) {
      if (existing.some(part=>/单手倒立/.test(part))) prior.add(handspin);
      if (existing.some(part=>/双手倒立|叠掌倒立/.test(part))) prior.add(stackedSpin);
    }
    if (prior.size && [...cues].every(cue=>prior.has(cue))) {
      const target = cues.size ? cues : prior;
      const contact = target.has(backspin)
        ? ' On entry to the existing backspin keep the supporting foot down until the outside of the hip touches, then roll onto the shoulder blades in one accelerating sweep. Replace the old launch sentence entirely. Remove any backward fall or airborne jump before hip contact. On exit open out first, then uncoil through the side onto the receiving foot. Remove any second braking or landing action.'
        : target.has(stackedSpin)
        ? ' Stack the second palm directly on top of the planted palm before both feet lift. Replace any cue about hands side by side or jumping before contact. Maintain this single pivot until the last turn.'
        : target.has(handspin)
        ? ' Transfer directly from the last low step to one planted palm, bringing the pelvis over that shoulder before the spin. The free arm can help receive the landing only after the last turn.'
        : '';
      const reserve = [...target].some(cue=>spins.includes(cue))
        ? ' Reserve the entire existing spin window for full-speed turns. Preserve every original time boundary, turn count and speed cue. Finish loading the pivot inside the PRECEDING step, still moving. Launch the first revolution immediately at the opening of the spin window. Keep the last revolution at full speed up to the boundary. Catch and redirect into the next step only in the FOLLOWING phrase. No held preparation, early braking or extra poses. Write the physical action once, with no commentary about transitions.'
        : '';
      return '\n\nRepair only the transitions between the existing steps and power moves. Keep the performer, move order, spin interval and speed unchanged unless explicitly requested. Preserve the character description and unaffected actions verbatim. Keep duration in seconds. Do not infer a count from seconds or phrase boundaries. Do not insert a new trick. Rewrite the affected joins in place. Remove superseded instructions. Each contact changes once. Check the order against the support still bearing weight.'+contact+reserve+connectPowerMove(target, true);
    }
  }
  // A speed note can refer to a single spin already present in a dance draft.
  // Do not infer a new move or choose between several possible pivots.
  if (!cues.size && feedback && dance.test(source) &&
      /圈数.{0,5}(?:变多|增加|加倍|翻倍|多点|要多|更多)|多转几圈|转速.{0,4}(?:提高|加快|快点|要快|更快)|more (?:full )?(?:spins|turns)/i.test(request) &&
      !/不要|取消|不加|不变动|镜头|删掉|去掉|减少|不用|不需要|别/.test(request)) {
    const draft = normalize(source.split(/【环境声音】|overall_soundscape/)[0], true);
    const prior = new Set(power.filter(([pattern, cue])=>spins.includes(cue) && pattern.test(draft)).map(([, cue])=>cue));
    if (prior.size===1) return '\n\nRevise only the existing spin. Preserve the original performer, description and other movements verbatim. Put all added turns before the catch. Do not repeat the spin instruction in the landing phrase. Keep its support and timing. '+[...prior][0]+spinDirection(prior, request);
  }
  if (!cues.size) return '';
  const orbit = cues.has(flare) ? ' When free to choose phrase boundaries, keep a full flare revolution together in ONE timed movement, from lift through return, with the setup before it and the landing after. Describe the intermediate shapes as fleeting moments of the same sweep. Name which side leads and trace the feet continuously around the hands. Press the floor away through straight supporting arms so the pelvis stays near elbow height and both taut legs reach outward past the hips. Keep each foot visibly above the floor throughout the orbit. Keep the legs separated even behind the torso. Describe both feet at once: one foot leads past the shoulder while the other reaches out on the far side. Preserve a visible gap between the two straight legs as the hands switch.' : '';
  const finish = /最后|结尾|收尾|结束|停在|定住不动|保持到|\b(?:finish|end|close)(?:s|ing)? (?:on|in|with)\b|\bfinal (?:pose|freeze)\b/i.test(request);
  const hold = !freeze ? '' : finish
    ? ' When the requested ending is this freeze, brake sharply into it and hold the silhouette. The last timed movement must describe holding the same balance through the last frame, with the required contacts and clearance still visible. End the text there. No release, landing or rise after it. Only loose clothing can settle.'
    : ' For each requested freeze, brake sharply into the balance on the accent, hold the silhouette long enough to read, then release from that same support.';
  const freshEntry = !feedback && headspinPhrases;
  const joins = freshEntry || joinCue.test(request);
  return '\n\nNamed Breaking technique. Apply only within the requested action. Match these contacts to the actual anatomy, using wing-hands for a winged performer. In the final bilingual movement text name the requested skill and SHOW its changing silhouette and support through the action itself, even when condensed. Choose the entry, groove, timing and exit from the character and surrounding motion. Preserve all untouched phrases. ' + [...cues].join(' ') + spinDirection(cues, request) + connectPowerMove(cues, joins, freshEntry) + orbit + hold;
}
