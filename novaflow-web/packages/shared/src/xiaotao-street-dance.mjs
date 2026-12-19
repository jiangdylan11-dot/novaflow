// Physical vocabulary for the H3 writer. Only a requested technique gets a
// movement description. Open briefs leave the choice of steps to the dancer.
export const hipHop=/嘻哈舞|\bhip[- ]?hop\b/i;
export const popping=/震感舞|震撼舞|\bpopp?ing\b/i;
const locking=/锁舞|锁定舞|锁技舞|\blocking\b/i;
const house=/浩室舞|豪斯舞|\bhouse\b/i;
const krump=/狂派舞?|克朗普舞?|\bkrump(?:ing)?\b/i;
const danceContext=/斗舞|街舞|舞蹈|舞步|舞种|跳|编舞|舞者|\b(?:dance\w*|dancing|battle|footwork|choreograph\w*)\b/i;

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
      [/\brunning[ -]man\b|奔跑步|跑男步/i,'Running Man','Lift one knee as the standing foot scoots back. Land the lifted foot forward and draw the other knee through underneath. Exchange legs with a low spring, staying in place.'],
      [/\broger[ -]rabbit\b|兔子步|罗杰兔/i,'Roger Rabbit','Flick a heel back as the chest opens. Pull the other leg through as the chest folds, switching support with a buoyant backward rock.'],
      [/\bcabbage[ -]patch\b|卷心菜步/i,'Cabbage Patch','Circle the forearms together in front, carrying the shoulders around while the weight rocks across the feet. Let the knees absorb each side.'],
      [/\bbart[ -]simpson\b|巴特步/i,'Bart Simpson','Travel sideways in a low sliding step. Sweep the arms and rib cage against the shifting hips, draw the trailing foot in and rebound across.']
    ]],
  [popping,'Popping',
    'A pop is a brief local contraction and release. Set up a loose moving line, show the tiny recoil in the hit joint and instantly free it again. Let a quiet neighboring part reveal the isolation. Contrast the hit with a smooth transfer or a travelling ripple. Check that the joints move in succession, not as one rigid block.',
    [
      [/\bhits?\b|震点|局部震动/i,'Hit','Keep the surrounding line quiet. Tighten one visible segment for an instant, release it to show a small recoil and leave a loose interval before the next pulse.'],
      [/\bfresno\b|弗雷斯诺/i,'Fresno','Rock between the feet. On the weighted side rotate the forearm into a short hit, then relax as the weight passes across. Keep the other side loose.'],
      [/\b(?:arm|hand)[ -]wav(?:e|ing)\b|手臂波浪|手波|电流手/i,'Arm wave','A single crest travels from the extremity through wrist, elbow and shoulder, across the chest and out the opposite limb. Each joint drops as its neighbor rises.'],
      [/\bbody[ -]wav(?:e|ing)\b|身体波浪|身波/i,'Body wave','Pass a visible curve through chest, abdomen, hips and bent knees. Each part recedes as the next advances.'],
      [/\btutting\b|埃及手|几何手/i,'Tutting','Fold forearms into clear right angles. Pivot one segment around a still elbow or wrist to redraw the frame, keeping the corners crisp.'],
      [/\bdime[ -]?stop\b|瞬停/i,'Dime stop','Carry a smooth moving line into an exact sudden stop with no overshoot, then restart from that very edge.']
    ]],
  [locking,'Locking',
    'Use a buoyant funk groove with outgoing, playful address. A loose swing suddenly catches in a distinct bent silhouette, readable for a moment, then springs back into motion. Vary the duration of the catches and the target of the attention. A lock needs the loose movement on both sides.',
    [
      [/\b(?:campbell[ -]?)?lock\b(?!\s*(?:the )?(?:camera|focus|framing|view))|锁姿|锁住动作/i,'Lock','Rock up loosely, fold forward at the hips with knees soft and elbows bent into a compact lock, then release upright on the rebound.'],
      [/\bscooby[ -]?doo\b|史酷比步/i,'Scooby Doo','Sink into bent knees with the elbows caught. Split the arm lines fore and aft, spring up into a low forward kick, retract it as the other foot stamps and rebound.'],
      [/\bwrist[ -]rolls?\b|转腕|绕腕/i,'Wrist roll','Let the bent elbow lead up. Circle the hand around the wrist near the shoulder and snap out of the circle on the accent.'],
      [/\b(?:uncle sam[ -]?)?points?\b|指人|指向动作|指点步/i,'Point','Pick a target in the scene. Shoot a long arm line toward it, aim the gaze down the same line and pull the elbow back into the groove.'],
      [/\bgive (?:yourself )?(?:a )?(?:five|5)\b|自击掌/i,'Give yourself five','Swing one palm into the waiting opposite palm as a self high-five. Let the impact send the arms apart with playful confidence.']
    ]],
  [house,'House',
    'Keep a continuous jack, a rolling pulse through the ribs, spine and pelvis, while light feet subdivide it. Show quick changes of support on the balls of the feet. Let the torso float over a change of direction and keep rolling through it. Keep the feet in clear view.',
    [
      [/\bjack(?:ing)?\b|杰克律动/i,'Jack','Lead a rolling groove with the chest, let the pelvis follow under it and soften the knees as the ribs roll back into the next pulse.'],
      [/\bpas de bourr[ée]e\b|帕德布雷|后交叉三步/i,'Pas de bourrée','Transfer weight behind the other foot, step sideways on the free foot, then land forward on the first foot. Keep the three placements light under one rolling torso pulse.'],
      [/\bloose[ -]legs?\b|松腿步/i,'Loose Legs','Swivel the free knee inward and outward from the hip, let the lower leg flick loosely and transfer onto it to free the other leg.'],
      [/\bshuffle\b|穿梭步/i,'Shuffle','Brush a free foot forward and back close to the floor, switch feet on a springy landing and let the shoulders ride the longer beat.']
    ]],
  [krump,'Krump',
    'Build a personal, grounded call and response. Pressure gathers in the base and ribs, bursts outward, then recoils into a charged pocket. Contrast a heavy plant with a much faster upper-body answer. Let the dancer address the rival through an expressive change in posture. Keep the energy in dance, with no physical contact.',
    [
      [/\bstomps?\b|重踏|跺脚/i,'Stomp','Lift a foot, drive it into the floor and catch the weight through a yielding knee. Let the sudden load shoot back up the torso.'],
      [/\bchest[ -]pops?\b|挺胸爆发|胸震|震胸/i,'Chest pop','Brace over a low base, drive the sternum sharply up and out, then pull it back in without moving the whole body as a block.'],
      [/\b(?:arm[ -])?swings?\b|抡臂|甩臂|摆臂/i,'Arm swing','Wind through the ribs and shoulder. Cast the arm on a large curved path, brake it with a change of weight and let the recoil load the next effort.'],
      [/\bjabs?\b|刺拳|直拳/i,'Jab','Shoot one arm on a short straight line into empty space and retract the elbow sharply. Keep the chest groove alive underneath.']
    ]]
];

function matches(pattern,text) {
  if (!pattern.test(text)) return false;
  if (pattern!==house && pattern!==locking) return true;
  return danceContext.test(text) || /浩室舞|豪斯舞|锁定?舞|锁技舞|(?:locking|house)舞|^\s*(?:house|locking)\s*[。！.!]?\s*$/i.test(text);
}

// A move can identify a style in a dance request. Only use distinctive
// names here: a punch, point, wave, shuffle or stamp alone is ambiguous.
const distinctive=new Set(['Running Man','Roger Rabbit','Cabbage Patch','Bart Simpson',
  'Fresno','Tutting','Dime stop','Scooby Doo','Loose Legs']);
function positiveMoves(text) {
  return text.split(/[，。；！？,;.!?\n]/)
    .filter(part=>!/(?:不要|别|不用|不许).{0,20}(?:换成|改成|改为|替换)|\b(?:never|do not|don't) replace\b/i.test(part))
    .map(part=>part.split(/换成|改为|改成|替换为|replace .+? with/i).at(-1))
    .filter(part=>!/字幕|字样|印着|写着|镜头|配乐|音效|音乐|服装|保留|不变|不要|别做|去掉|不跳|不用|不做|取消|避免|\b(?:keep|remove|without|avoid|no|skip|camera|caption|music)\b/i.test(part))
    .join(' ');
}
function selectedStyles(action) {
  const explicit=styles.filter(([pattern])=>matches(pattern,action));
  if(explicit.length || !danceContext.test(action) ||
      /霹雳舞|机械舞|芭蕾|\b(?:breaking|ballet|robot)\b/i.test(action)) return explicit;
  const request=positiveMoves(action);
  return styles.filter(([,,,moves])=>moves.some(([pattern,name])=>distinctive.has(name) && pattern.test(request)));
}

export const hasStreetStyle=text=>selectedStyles(text).length>0;

// These solo briefs benefit from choosing a specific step before drafting.
// Preserve the looser phrasing for the other styles and for combinations.
const auditionStyles=new Set([hipHop,popping]);

export function streetDirection(action, {edit='', restricted=false}={}) {
  const clauses=positiveMoves(edit || action);
  const selected=selectedStyles(action);
  let audition=selected.length===1 && auditionStyles.has(selected[0][0]);
  const notes=[];
  for(const [,name,feel,moves] of selected) {
    const requested=moves.filter(([alias])=>alias.test(clauses));
    if(edit && !requested.length) continue;
    if(!edit && !restricted) notes.push(name+': '+feel);
    if(requested.length) {
      audition=false;
      requested.sort(([a],[b])=>clauses.search(a)-clauses.search(b));
      notes.push(name+' — requested technique. '+requested.map(([,label,mechanics])=>label+': '+mechanics).join(' '));
    }
  }
  if(!notes.length) return '';
  if(edit) return notes.join(' ')+' Apply this only to the edited passage. Leave other actions and timings intact.';
  const instruction=audition
    ? 'For an open solo, silently audition two real named foundational moves from this style that suit the dancer in the image. Choose one yourself. At the start of study.mechanics when present, write its established name and what makes its path unmistakable. Generic swaying, bouncing or opening the arms cannot substitute for a step. In the bilingual timed actions actually USE the chosen name at its first accent and dance through its defining support and limb path. Let a second accent answer it with different timing or direction. Preserve specified moves, order and physical limits. Judge the result with the costume and music removed.'
    : 'Choose the signature from the requested style and the character. Respect every named move, its order and the available supports. In both action tracks name the step and show its mechanics in motion. Make the accent legible from the actual anatomy. Let its release lead into a variation with a different rhythm or direction. Avoid a list of disconnected tricks.';
  return notes.join(' ')+' '+instruction;
}
