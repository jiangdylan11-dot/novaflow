// GENERATED COPY - source: packages/shared/src/xiaotao-breaking-direction.mjs
// Technique notes describe contact and silhouette, never a routine.
// The planner chooses phrasing and adapts the movement to the performer.
const flare = 'Thomas Flare: start the circle with both hands planted, hips punched high and both feet already flying apart. Rock back as the legs snap into a wide straddle in FRONT, one straight leg reaching far to screen left and the other far to screen right. The leading heel slices up past its shoulder as the other leg sweeps low and wide. Lift the near hand to clear the leading leg, tip forward onto both hands as the split legs pass BEHIND, then clear the opposite hand and reopen the V in front. The feet travel continuously on opposite sides of the circle.';
const windmill = 'Windmill: a shoulder roll in a wide straddle. Let the sweeping leg pull the bent supporting arm down until the near shoulder takes weight. Let the body roll across the upper back, one shoulder blade to the other. In the face-up passage both shoulder blades slide flat along the floor, chest and face point up, hips stay lifted and the two straight legs scissor far apart above the torso. Both hands are free here. The trailing heel pulls the far shoulder under. Roll past the chest-down instant onto the next shoulder. Push up from the floor only on exit.';
const halo = 'Halo: one continuous tilted orbit. Lower the side of the head between bent arms as the legs swing apart into a high tilted V. The side and crown of the head trace a small circle along the floor, shoulders clear, hips above the head. At every chest-down pass a brief palm tap drives the next circle sideways, keeping the head skimming the same low track and the feet high. Describe the release of head contact only in the exit after the final pass.';
const airflare = 'Airflare: a traveling jump between inverted one-arm handstands. Establish the first sloping handstand BEFORE pushing off: a straight loaded arm, head hanging below the pelvis, both feet already split high above the head. Name the takeoff and receiving hands. Keep the airborne turn and catch in one sweep: throw the free arm across as the loaded hand springs away, both hands clear the ground briefly, then the opposite palm catches FIRST. Still upside down, pass the pelvis over that new shoulder with both feet high and far apart before swinging down.';
const swipe = 'Swipe: a twisting vault around the hands, from chest up to down to up again. End the approach in a raised reverse tabletop: BOTH feet flat ahead and ONE hand planted behind the hips, chest facing the ceiling, other arm reaching high. In the timed preparation name those three contacts. Check that both soles are still planted when the raised hand starts its throw. Write the entire turn in one continuous action. The free arm whips across and plants beside the first hand as the chest turns face down. Both feet push off together. Swing the hips sideways around the arms with both feet airborne together. Show the feet travelling across the frame in a single horizontal arc. The leading hand releases as the legs swing around to turn the chest up again. Catch on the feet in the raised starting shape before stepping out. The back stays clear.';
const headspin = 'Headspin: carry the preceding turn through the change of support. The crown (top of the cap if worn) takes the weight as the turning hips rise directly over it. The hands push and lift clear. Keep this fixed crown on one floor point as the head, shoulders, hips and high feet spin together. The hands catch after the final revolution.';
const backspin = 'Backspin: lower over the bent supporting leg onto the outside of the hip. A scissoring leg sweep rolls the weight from that hip across the back onto the shoulder blades. Pull knees and arms in, lifting the pelvis and feet. Spin flat around the same patch of upper back. Open out to brake and roll through the side before taking weight on a foot.';
// Hand off the moving heel to the spin. Ending the entry on a static
// supine pose can interrupt the sweep or reverse the first revolution.
const tuckedBackspin = 'Backspin: a dancer lying on their back spinning fast on the floor. Give the wind-up a visible silhouette: pivot low on a bent supporting leg, slide onto the outer hip and whip the extended heel sideways close to the floor. End this entry phrase in mid-sweep. The following leg chases the first. In the SAME timed action as the fast spin, carry that sweep down onto BOTH shoulder blades ALREADY TURNING. Lying flat face up on the floor, both feet fly above the belly. Tuck into a faster flat spin on the same patch of upper back. The tuck accelerates a turn already underway. Keep the sweep moving across the transfer, with no resting pose. Wrap both arms around both shins, hugging the knees against the chest with the soles up in the air through all the turns unless a different shape was requested. Only after the final turn open up, roll sideways onto a foot and rise.';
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

const circle = 'Double leg circle: a straight-body circle on the floor supported only by the hands. Knees straight and ankles touching, both feet trace ONE path together. From front support with the feet behind, shift onto one hand and lift the other just long enough for both feet to sweep through that side. Lean the shoulders back as the hips swing forward into rear support, feet extended in front of the chest. Transfer onto the other hand and clear both feet past the opposite side into front support again. The hips and heels stay off the floor through the return. In Breaking this is floorwork, with no apparatus.';
// On an isolated windmill, the shoulder drop can have its own moving phrase.
// A linked entry instead shares the preceding move's last contact.
// Making the prone instant a separate accent can turn a moving roll into
// a belly-down hold. Anchor the phrase change to the actual change of support.
const shoulderRoll = 'Windmill: a shoulder roll in a wide straddle. Give the drop into the first roll its own moving phrase. Choose a rhythmic approach that already drives a sideways sweep. End that phrase as the supporting arm folds and the near shoulder takes weight ON THE FLOOR. Open the next phrase on the face-up passage: the waist twists to roll across the upper back from one shoulder blade to the other, both shoulder blades slide on the ground as the chest turns skyward. Both hands are free, hips raised, straight legs sweeping far apart overhead. On each pass the hips lead the twist. The trailing heel draws the next shoulder under in one continuous sweep back onto the shoulder blades. Accent the face-up slide, keeping the turnover between accents. Carry this contact change into both timed tracks. Push off only after the last roll.';
// Give the two opposed support shapes distinct time in a solo circle.
// A single dense phrase tended to hold the opening support for the whole turn.
function soloCircle(shape, pass) {
  return shape + ' feet orbiting the hand supports. Describe the opposing silhouettes in successive short timed phrases, each ending in motion. Open through rear support: chest tipped UP, hands planted behind the hips, seat lifted and ' +
    pass + ' into the original rear support. Rebound into the next circle. Make each change visible from the same camera side. The hips travel around the planted hands and the feet stay airborne.';
}
const joinedCircle = soloCircle(
  'Double leg circle: the gymnastics circle on the floor, both legs locked together from knees to ankles,',
  'straight legs shooting out together in FRONT. Swing both feet low past the lifting near hand as the shoulders dive forward into front support, chest pointing DOWN with the straight legs flying out BEHIND. Sweep past the other lifting hand, the shoulders lean back and the joined feet fly forward'
);
const splitCircle = soloCircle(
  'Thomas Flare: the gymnastics straddled circle on the floor, straight legs stretched far apart,',
  'long legs shooting apart in a high V in FRONT. The leading heel cuts high beside its shoulder as the trailing leg sweeps low past the lifting near hand. The shoulders dive forward into front support, chest pointing DOWN with the legs flying out in a wide split BEHIND. Sweep past the other lifting hand, the shoulders lean back and the wide V whips forward'
);
const soloMechanics = new Map([[circle,joinedCircle],[flare,splitCircle],[windmill,shoulderRoll]]);

// A moving contact passes momentum on. Applying the fixed-axis cue here
// would turn windmills into headspins and travelling moves into holds.
const movingTurns = new Map([
  [circle,'Sweep both feet rapidly together in one continuous orbit through both hand changes.'],
  [windmill,'Show rapid successive windmills as repeated rolls along the floor. Each fast scissor of the wide V whips the chest face-up onto the shoulder blades again. Keep the torso low and both hands light until the last pass.'],
  [halo,'Sweep through fast linked halos. The next leg whip starts before the palms finish their push, all the way to the last turn.'],
  [flare,'Whip the split legs rapidly around the hands. Each heel is already accelerating past the next hand as the other hand lands.'],
  [airflare,'Snap through the airborne hand switch at speed. Let the high split legs whip past the receiving shoulder without holding a handstand.'],
  [swipe,'Make the vault a sudden burst of speed. Carry the leg whip straight through the arm transfer to the landing.'],
]);

function hasTurnPaceOverride(request) {
  return spinOverride.test(request) || /慢转|慢点|慢版|放缓|降速|[一二两三四五六七八九十\d]+(?:次|转)|\b(?:once|twice|single turn|one pass)\b/i.test(request);
}

function turnPace(cues, request, revision) {
  const axis = spinDirection(cues, request);
  const rolling = [...cues].filter(cue=>movingTurns.has(cue));
  if (!rolling.length) return axis;
  const override = hasTurnPaceOverride(request);
  const names = rolling.map(cue=>cue.split(':')[0]).join(', ');
  const pace = override ? 'Respect the specified tempo and repetition count.' :
    rolling.map(cue=>movingTurns.get(cue)).join(' ')+' In both timed action tracks show the speed through the moving support and the next pass. Leave the musical phrasing to the performer.';
  const keepWindow = revision && /快|慢|速|转得|圈|旋转时间|\b(?:faster|slower|speed|turns|spins|revolutions)\b/i.test(request)
    ? ' For a speed-only revision keep the existing entry, rotation window and exit times. Fit added cycles inside that window.'
    : '';
  return axis+' For '+names+' only: '+pace+keepWindow+' Preserve requested counts, transitions and freezes.';
}

function spinDirection(cues, request) {
  const selected = spins.filter(cue=>cues.has(cue));
  if (!selected.length) return '';
  const names = selected.map(cue=>cue.split(':')[0]).join(', ');
  const override = spinOverride.test(request);
  const speed = override ? ' Respect the requested speed and turn count.' :
    ' In the timed movement itself describe a fast launch straight into several lightning-fast full revolutions in rapid succession. Show a tight axis and sustained top speed until the final catch. A visible costume detail flashes past the same side of the frame repeatedly, with no pause between turns.';
  const facing = override || selected.includes(backspin) ? '' : ' During rotation let the face repeatedly disappear and reappear.';
  const timing = override ? '' : ' Put the rapid revolutions in the loaded spin interval itself. Start the catch at its original boundary. For a speed-only edit, preserve the exact spin onset, catch and landing times. Increase speed by fitting more full turns inside that same interval. Leave surrounding movements unchanged.';
  return ' For '+names+' only:'+speed+timing+' Turn the head, shoulders and hips together in one direction. Reserve eye contact and expressive pauses for the entry or exit.'+facing+' Keep the actual support point stationary.';
}

// Ambiguous names (a year, a camera effect, a verb) require dance context.
const power = [
  [/\bdouble[ -]leg circles?\b/i, circle],
  [/\bstraddled? circles?\b/i, flare],
  [/\bairfl(?:are|air)s?\b/i,
    airflare],
  [/托马斯(?:全旋|旋转|动作)|(?:来|做|加|接)(?:一?个|一圈)托马斯(?!小火车|先生)|\bthomas fl(?:are|air)\b/i, flare],
  [/\bheadspin(?:s)?\b|头转(?:动作|招式|定格)|(?:(?:来|加|做|接)(?:一?个|一圈)|倒立)头转/i, headspin],
  [/托马斯(?!小火车|先生|扮演)|鞍马|\bflares?\b/i, flare, true],
  [/头转|\bhead[ -]spin\b/i, headspin, true],
  [/\bhalos?\b|光环/i,
    halo, true],
  [/风车|\bwindmills?\b/i,
    windmill, true],
  [/(?:背转|背旋)(?!向|到|过|回|动|往|左|右|身)|\bback[ -]?spins?\b/i, backspin, true],
  [/倒立单手(?:或者?|还是|\/)双手旋?转/, handspinChoice],
  [/(?:单手倒立|倒立单手)旋?转|(?<!\d)1990(?!\d|年|s|ms|帧|像素|px)/i, handspin, true],
  [/(?:双手倒立|倒立双手|双手叠掌)旋?转|(?<!\d)2000(?!\d|年|s|ms|帧|像素|px)/i, stackedSpin, true],
];
const freezes = [
  [/\bbaby[ -]?freeze\b|(?<!空中)宝贝定格|基础定格/i,
    'Baby Freeze: brace one bent elbow against the side of the waist. Both palms and the side of the head form a low base. Lower the cheek to floor level between the two visible hand contacts before lifting either foot. Keep those three contacts as the tucked knees lift sideways and both feet hang clear. Turn sideways to camera on the way down so the gap under the belly and the bent supporting arm remain visible in the hold.'],
  [/\bair[ -]?baby\b|空中宝贝定格/i,
    'Airbaby: a compact crouch balanced on a bent arm. Show a side view with the near thigh folded tight to the chest. Before lifting off, tuck the near foot under the belly and hook that same knee on the loaded upper arm, directly above the bent elbow. Leave the far toes on the ground until the knee is seated. Then lean forward over the planted palm and raise only the far leg steeply up behind the back. Keep the knee touching the arm and the folded foot visible under the chest. The free hand lifts and the head stays clear. Show the contrast of one high foot and one deeply tucked foot in the final silhouette.'],
  [/\bair[ -]?chair\b|空中椅子|空椅(?!子)/i,
    'Airchair: 空椅 is a one-arm balance, never a piece of furniture. Keep the original empty space. Plant one palm behind the hip and wedge that bent elbow into the lower back. Recline across the elbow as the chest and belt line turn up to face the ceiling. Lift both feet in front with knees bent. Keep this face-up shape and the free arm clear of the floor.'],
  [/\belbow[ -]?freeze\b|肘(?:部)?定格/i,
    'Elbow Freeze: an inverted forearm balance. First set the full forearm flat on the floor from elbow to fingertips in profile. Stack the shoulder directly above the grounded elbow. Kick the pelvis up over that shoulder until both feet are suspended high above the head. Show the right angle of the bent supporting arm: upper arm vertical, grounded forearm horizontal. The face hovers just clear of the ground. Design the leg silhouette above the torso.'],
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
    swipe, true],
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
    // Consume the complete variant before the generic Flare matcher sees it.
    .replace(/\b(?:(?:virgin|legs?[ -]together|closed[ -]leg) (?:thomas )?fl(?:are|air)s?|(?:thomas )?fl(?:are|air)s? with (?:both )?legs together)\b/gi, ' Double leg circle ')
    .replace(/(?:(?:鞍马|马鞍|托马斯)式?的?)?并腿的?(?:托马斯(?:全旋)?|全旋)|(?:托马斯(?:全旋)?|鞍马全旋)(?:并腿(?:版|式)?|[双两]腿并拢)/g, ' Double leg circle ')
    .replace(/(?:(?:鞍马|马鞍|托马斯)式?的?)?分腿的?(?:托马斯(?:全旋)?|全旋)/g, ' Straddled circle ')
    .replace(/侧风车/g, ' Halo ')
    .replace(/(?:镜头|把头|扭头|回头)转|头转(?:向|到|过|回|动|往|左|右)|\b(?:lens flare|flare effect|halo effect|head spins? to)\b/gi, '')
    .replace(/(?:采样|推理|生成|加速|默认)(?:步数)?\s*(?:用|为|设为)?\s*六步|六步采样|走六步|跑六步|\d{4}年代?|(?:19|20)\d\d\s*(?:年代|风格|[x×]|毫秒|像素|ms|px|fps)/gi, '');
}

function collectMoves(source, request) {
  const inDance = dance.test(source) || dance.test(request) || namedSpin.test(request);
  const cues = new Set();
  let legVariant;
  let freeze = false;
  const apparatus = !inDance && /体操|鞍马上|pommel horse|gymnastics/i.test(request);
  for (const text of request.split(/[，。；！？,;.!?\n]/)) {
    if (!inDance && /基础定格|空中椅子|空椅|头转定格/.test(text)) continue;
    if (/(?:不要|别|不用|不许|不需要)(?:把.+?)?(?:改|换)|\b(?:do not|don't|never) replace\b/i.test(text)) continue;
    const part = text.split(/改成|换成|换为|改为|改用|instead use|\breplace .+? with\b/i).at(-1).split(/替换掉?|取代/)[0];
    if (excluded.test(part) || /文字|字幕|字样|写着|印着|名叫|叫做|标志|标语|光效|特效|\b(?:logo|caption|named)\b/i.test(text)) continue;
    // A comparison can name a skill without asking the dancer to add it.
    // Keep any explicit move on either side of the aside.
    const clause = normalize(part.replace(/(?:是不是|是否是?|像不像|算不算|用不用|做不做).{1,18}?(?:并不重要|不重要|不关键|无所谓|都可以)/g, ''), inDance);
    if (/^(?:双腿并拢|两腿并拢|并腿|legs together)(?:版|的)?$/i.test(clause.trim())) legVariant = circle;
    if (/^(?:双腿分开|两腿分开|分腿|legs apart)(?:版|的)?$/i.test(clause.trim())) legVariant = flare;
    const found = [];
    for (const entry of techniques) {
      const [pattern, cue, needsDance] = entry;
      if (apparatus && (cue === circle || cue === flare)) continue;
      if (needsDance && !inDance) continue;
      const pos = clause.search(pattern);
      if (pos >= 0) found.push({pos, cue, hold:freezes.includes(entry)});
    }
    for (const hit of found.sort((a,b)=>a.pos-b.pos)) {
      cues.add(hit.cue);
      if (hit.hold) freeze = true;
    }
  }
  return {cues, freeze, legVariant};
}

function requestedMoves(source, request) {
  const {cues, freeze, legVariant} = collectMoves(source, request);
  // “改成并腿” can refine one existing circle, never a different trick or a combo.
  if (legVariant) {
    const target = cues.size ? cues : collectMoves(source, source).cues;
    if (target.size === 1 && (target.has(flare) || target.has(circle))) {
      cues.clear();
      cues.add(legVariant);
    }
  }
  return {cues, freeze};
}

// In “突出招牌” and “加入招牌” the final 招 is part of 招牌, not a transition.
const joinCue = /(?:入|进|出)招(?!牌)|起手式|衔接|wind[- ]?up|transition/i;
const spinOverride = /慢动作|慢镜头|慢放|慢速|缓慢|慢慢|放慢|减速|慢一[点些]|不要快|匀速|原速|速度不变|半圈|[零一二三四五六七八九十两\d]+\s*(?:圈|周)|\b(?:slow(?:er|ly)?|slow[- ]mo(?:tion)?|half a turn|(?:one|two|three|four|\d+) (?:turns?|revolutions?|spins?))\b/i;
const explicitEntry = /双手|双翅|不用手|无手|直接倒立|原地倒立|\b(?:both hands|hands?[- ]free|headstand)\b/i;

// Keep the musical count, but let an uninterrupted roll span several
// counts. An authored timeline, combo or requested numbering takes priority.
export function useWindmillPhrases(brief) {
  if (spinOverride.test(brief) || /逐拍|每拍|每一拍|编号|第.{1,4}拍|定格|停顿|\b(?:numbered|each (?:count|beat)|freeze|hold)\b/i.test(brief)) return false;
  const {cues}=requestedMoves(brief,brief);
  return cues.size===1 && cues.has(windmill);
}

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
  // The bilingual planner also renders "Double leg circle" as 双腿全旋.
  // Resolve it only from explicit leg contact in the same movement sentence.
  if (feedback && dance.test(source) && source.includes('双腿全旋')) {
    source = source.split(/【环境声音】|【背景音乐】|overall_soundscape/)[0]
      .replace(/[^。！？；\n]+/g, sentence => {
        if (!sentence.includes('双腿全旋') || /分腿|张开双腿|双腿分开|不要并拢|不并拢/.test(sentence)) return sentence;
        return /(?:双腿|双脚|脚踝)(?:并拢|相并)|并拢(?:伸直)?的双腿/.test(sentence)
          ? sentence.replaceAll('双腿全旋','并腿全旋') : sentence;
      });
  }
  const {cues,freeze}=requestedMoves(source,request);
  // A floor on duration or turn count is a constraint on the join, not a
  // request to change the spin. Keep explicit changes in the normal path.
  const joinRequest = request.replace(/(?:不能|不要|不许|别|不得)[^，。！？；\n]{0,25}(?:圈数|转速|旋转时间)[^，。！？；\n]{0,5}(?:减少|缩短|变少|减慢|降低)|(?:保持|保留)?(?:旋转时间|转速|圈数)(?:和(?:旋转时间|转速|圈数))?(?:都)?(?:不变|不减|照旧|保持原样|不能减少)/g,'');
  const reversedEntry = /(?:起手式?|入招|起势|起转|扫腿).{0,8}(?:反了|反向|方向不对|方向错|转反|反着)/.test(request);
  // A note on how existing moves connect does not request a new trick.
  if (feedback && dance.test(source) &&
      (reversedEntry || joinCue.test(request) || /接不[上回起]|接得.{0,4}(?:硬|突兀)|脱节|过渡.{0,4}(?:硬|突兀|自然)|(?:动作|旋转|转身|舞步|带着|顺着|借着|重点是)的?惯性|\b(?:link the steps|connect the spin)\b/i.test(request)) &&
      !/镜头|音效|音乐|配乐|不要改|不用改|取消|删除|去掉|别改|不改动|换成|改成|转速|圈数|多转|加个|加入|\b(?:music|camera|audio|remove|replace|add|speed)\b/i.test(joinRequest)) {
    const action = source.split(/【环境声音】|overall_soundscape/)[0];
    const existing = action.split(/[，。；！？,;.!?\n]/).filter(part=>!excluded.test(part))
      .map(part=>normalize(part,true));
    const prior = new Set(techniques.filter(([pattern,cue])=>
      (spins.includes(cue) || movingTurns.has(cue)) && existing.some(part=>pattern.test(part))
    ).map(([,cue])=>cue));
    // A draft may describe the handstand and its spin in adjacent phrases.
    if (!prior.size && /(?:连续|高速|完整|整周).{0,12}旋转/.test(action)) {
      if (existing.some(part=>/单手倒立/.test(part))) prior.add(handspin);
      if (existing.some(part=>/双手倒立|叠掌倒立/.test(part))) prior.add(stackedSpin);
    }
    if (prior.size && [...cues].every(cue=>prior.has(cue))) {
      const target = cues.size ? cues : prior;
      if (reversedEntry && target.size === 1 && target.has(backspin)) {
        return '\n\nCorrect only the wind-up of the existing backspin. Keep the established spin direction, support, timing, turn count and exit unchanged. Trace the first revolution back to the last planted foot. Match the initial pivot and low heel sweep to that direction. Let the trailing leg chase the heel onto the shoulder blades already turning, with no reversal or pause. Preserve every unaffected phrase.';
      }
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
      const rolling = [...target].some(cue=>movingTurns.has(cue)) ? ' Keep each rolling or passing turn at its existing speed for its full original window. Never pause mid-transfer to prepare an exit.' : '';
      return '\n\nRepair only the transitions between the existing steps and power moves. Keep the performer, move order, spin interval and speed unchanged unless explicitly requested. Preserve the character description and unaffected actions verbatim. Keep duration in seconds. Do not infer a count from seconds or phrase boundaries. Do not insert a new trick. Rewrite the affected joins in place. Remove superseded instructions. Each contact changes once. Check the order against the support still bearing weight.'+contact+reserve+rolling+connectPowerMove(target, true);
    }
  }
  // A short pace complaint may use the family name even for a closed-leg
  // circle. Preserve the actual variant, rather than re-defining the trick.
  if (feedback && dance.test(source) &&
      /^(?:这个|这段)?(?:托马斯(?:全旋)?|全旋|双腿全旋|并腿全旋|分腿全旋|flare)\s*(?:转得?|动作|速度|转速)?(?:有点慢|有些慢|偏慢|太慢了?|快一点|快点)[啊吧了。！.!\s]*$/i.test(request.trim())) {
    const prior = requestedMoves(source,source.split(/【环境声音】|【背景音乐】|overall_soundscape/)[0]).cues;
    const turns = [...prior].filter(cue=>movingTurns.has(cue) || spins.includes(cue));
    if (turns.length === 1 && (turns[0] === flare || turns[0] === circle)) {
      return '\n\nRevise only the existing spin. Keep its leg shape, support changes, travel direction, entry and exit verbatim wherever possible. Fit more full circles between the same first hand plant and final catch by linking the passing shapes faster. Preserve the duration and all other actions.';
    }
  }
  // A speed note can refer to a single spin already present in a dance draft.
  // Do not infer a new move or choose between several possible pivots.
  if (!cues.size && feedback && dance.test(source) &&
      /圈数.{0,5}(?:变多|增加|加倍|翻倍|多点|要多|更多)|多转几圈|转速.{0,4}(?:提高|加快|快点|要快|更快|太慢)|转得.{0,3}(?:太慢|快点|快些)|旋转速度.{0,4}(?:太慢|加快|提高)|more (?:full )?(?:spins|turns)/i.test(request) &&
      !/不要|取消|不加|不变动|镜头|删掉|去掉|减少|不用|不需要|别/.test(request)) {
    const draft = normalize(source.split(/【环境声音】|overall_soundscape/)[0], true);
    const prior = new Set([...requestedMoves(draft,draft).cues].filter(cue=>spins.includes(cue) || movingTurns.has(cue)));
    if (prior.size===1) return '\n\nRevise only the existing spin. Preserve the original performer, description and other movements verbatim. Put all added turns before the catch. Do not repeat the spin instruction in the landing phrase. Keep its support and timing. '+[...prior][0]+turnPace(prior, request, true);
  }
  if (!cues.size) return '';
  const solo = !feedback && cues.size === 1 && !spinOverride.test(request);
  const orbit = !solo && cues.has(flare) ? ' In ONE timed movement describe an uninterrupted circle of the feet around the hands. Choose the leading side. Give the two feet distinct paths in the action text, with the hips suspended and the legs stretched apart even at the hand switches. Carry the sweep through the return before landing. Keep the musical setup and release in adjoining phrases.' : '';
  const finish = /最后|结尾|收尾|结束|停在|定住不动|保持到|\b(?:finish|end|close)(?:s|ing)? (?:on|in|with)\b|\bfinal (?:pose|freeze)\b/i.test(request);
  const hold = !freeze ? '' : finish
    ? ' When the requested ending is this freeze, brake sharply into it and hold the silhouette. The last timed movement must describe holding the same balance through the last frame, with the required contacts and clearance still visible. End the text there. No release, landing or rise after it. Only loose clothing can settle.'
    : ' For each requested freeze, brake sharply into the balance on the accent, hold the silhouette long enough to read, then release from that same support.';
  const freshEntry = !feedback && headspinPhrases;
  const joins = freshEntry || joinCue.test(request);
  const mechanics = [...cues].map(cue=>solo ? soloMechanics.get(cue) ?? cue : cue).join(' ');
  const technique = solo && cues.has(backspin)
    ? tuckedBackspin + ' For Backspin only: Describe several lightning-fast full revolutions while lying flat on the floor, spinning like a top on the upper back. Keep the feet overhead and the hold tight until the last turn. Reserve eye contact for the entry or exit. Keep the spin interval unchanged on a speed-only edit.'
    : mechanics + turnPace(cues, request, !!feedback);
  return '\n\nNamed Breaking technique. Apply only within the requested action. Match these contacts to the actual anatomy, using wing-hands for a winged performer. In the final bilingual movement text name the requested skill and SHOW its changing silhouette and support through the action itself, even when condensed. Choose the entry, groove, timing and exit from the character and surrounding motion. Preserve all untouched phrases. ' + technique + connectPowerMove(cues, joins, freshEntry) + orbit + hold;
}
