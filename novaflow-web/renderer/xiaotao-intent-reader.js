(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FoartXiaotaoIntent = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // The brain reads the turn. One request carries what a colleague at the screen would know: the conversation,
  // what the page shows, what was just made, this turn's pictures (it sees them) and the sentence. It answers
  // with what the person wants as a small JSON, and the app carries that out. Keyword rules no longer decide
  // what a sentence means; they only stand in when this reading cannot be had.
  const KINDS = ['make', 'prompt', 'operate', 'talk'];
  const SURFACES = ['video', 'image', 'audio', 'other'];
  const MODES = {video: ['text_video', 'image_video', 'first_last', 'multi_reference'], image: ['txt2img', 'img2img'], audio: ['music', 'sfx'], other: []};
  const MODE_NAMES = {text_video: '文生视频', image_video: '图生视频', first_last: '首尾帧视频', multi_reference: '多参视频', txt2img: '文生图', img2img: '图生图'};
  const clip = (value, size) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, size);

  function describePage(page) {
    if (!page || !page.surface || page.surface === 'other') return '用户当前不在生成页面。';
    if (page.surface === 'video') {
      const frames = (page.frames || []).filter(Boolean);
      return '用户正停在视频生成页面，当前模式：' + (MODE_NAMES[page.mode] || page.mode || '未知')
        + (page.mode === 'first_last' ? '；首帧位置：' + (frames[0] || '空') + '，尾帧位置：' + (frames[1] || '空')
          : page.mode === 'image_video' ? '；参考图位置：' + (frames[0] || '空') : '')
        + (page.seconds ? '；时长 ' + page.seconds + ' 秒' : '') + (page.width && page.height ? '；尺寸 ' + page.width + '×' + page.height : '')
        + (page.prompt ? '；输入框里的提示词：' + clip(page.prompt, 900) : '；输入框里没有提示词') + '。';
    }
    if (page.surface === 'image') {
      const refs = (page.refs || []).filter(Boolean);
      return '用户正停在绘图页面，当前模式：' + (MODE_NAMES[page.mode] || page.mode || '未知') + '；参考图位置：' + (refs.length ? refs.join('、') : '空')
        + (page.prompt ? '；输入框里的提示词：' + clip(page.prompt, 300) : '；输入框里没有提示词') + '。';
    }
    return '用户正停在音频生成页面。';
  }
  function describeLast(last) {
    if (!last || !last.surface) return '这次对话里还没有做出过成品。';
    return '这次对话里上一个做完的任务：' + ({video: '视频', image: '图片', audio: '音频'}[last.surface] || last.surface)
      + (last.mode ? '（' + (MODE_NAMES[last.mode] || last.mode) + (last.loop ? '，循环' : '') + '）' : '')
      + (last.request ? '，当时的要求：' + clip(last.request, 200) : '') + (last.outputs && last.outputs.length ? '，成品：' + last.outputs.slice(-2).join('、') : '') + '。';
  }
  // asked: 小桃 already asked one question about this request ({original, question}); `message` is the person's answer.
  // facts: what 小桃 knows that the page does not show (the person's saved preferences, what has been charged), for a
  // turn that is answered in words: the reading then answers it itself and no second request is made.
  function buildQuestion({message, history = [], page = null, last = null, pictureCount = 0, asked = null, facts = ''} = {}) {
    const talk = history.slice(-6).map(item => (item.role === 'user' ? '用户：' : '桃子：') + clip(item.content, 220)).join('\n');
    return [
      '你是 Foart 里的助手桃子。下面是用户刚说的一句话，以及你作为同事坐在他屏幕前能看到的一切。请像人一样理解他真正要什么，然后只输出一个 JSON，不要解释。',
      '',
      '【页面】' + describePage(page),
      '【上一个任务】' + describeLast(last),
      talk ? '【之前的对话】\n' + talk : '【之前的对话】无',
      ...(facts ? ['【桃子知道的事实，回答时用得上才用】' + String(facts).slice(0, 2400)] : []),
      '【这一句带的图片】' + (pictureCount ? pictureCount + ' 张，按顺序是 图1' + (pictureCount > 1 ? ' 到 图' + pictureCount : '') + '，你能直接看到它们。' : '没有带图片。'),
      asked ? '【用户原来的要求】' + clip(asked.original, 1000) + '\n【桃子刚才问】' + clip(asked.question, 200) + '\n【用户的回答】' + clip(message, 600)
        : '【用户这一句】' + clip(message, 1200),
      '',
      '理解时注意：',
      '- 用户描述画面、提修改、说“再做一个/重做/开始吧”，要的是成品（make），不是只改提示词；只有他明说“提示词”或“先不要生成”才是 prompt。',
      '- 话里出现的“粒子、特效、模板、压缩”等词，如果是在描述画面内容，就只是内容，不是要去用那个工具；明确要用工具或去别的版块才是 operate。',
      '- 软件里有这些现成的工具和版块，用户要用它们就是 operate，不是生成：一键拆图（把图拆成图层）、抠图、高清放大、扩图、压缩、格式转换、图集、粒子编辑、骨骼动画编辑、音视频剪辑、导出、打开或切换版块、UI 换主题（“切换成某某主题”）。',
      '- 寒暄、道谢、提问、抱怨“怎么没出来”是 talk；但“太慢了，再快一点”这类是对上一个成品的修改，属于 make。',
      '- 没带新图而接着上一个任务说，就沿用页面上已有的图和模式（first/last 写 keep）。',
      '- 用户要的是全新的画面、和页面上留着的图无关时，用 txt2img 或 text_video，不要沿用那张旧图。',
      '- 尾帧要和首帧用同一张图时，last 写 first。',
      '- 他说的是“画”（画一只、画个、画一张、帮我画）时，要的是一张静态图片（surface 写 image），不管他正停在哪个页面；他说“动画、视频、动起来、几秒”才是视频。页面只在这句话本身分不出图片还是视频时才用来判断。',
      '- 用户要做的东西本身是一个特效（“做个金币掉落的特效”“来个爆炸特效”）时，要的是会动的视频（没有图就是 text_video），即使他正停在绘图页面。除此之外按他所在的页面和整句话的意思判断：在绘图页面描述一个画面，或者说“画/画一个/画一张/图片/海报/插画”，要的就是图片，画面里有粒子、光效、火焰飘动只是这张图的内容；同样一句画面描述出现在视频页面，要的就是视频。',
      '- 这一句带了图片，就一定要把图用上，不能读成 text_video 或 txt2img：改这张图就是 img2img（哪怕上一个任务是视频），让它动起来才是视频。',
      '- 带了新图，要判断每张图的用途：一张图做循环待机，就首帧尾帧都用它；“图1变成图2/从…到…”是 图1 首帧、图2 尾帧，顺序以用户的话为准；只说换某一帧，就只换那一帧，另一帧 keep。',
      '- 视频模式：没有图用 text_video；一张图让它动起来用 image_video；只要说了“循环”或“待机”，或者有首有尾，就用 first_last（循环待机时首帧尾帧是同一张图）。',
      '- 绘图：这一句带了图并要改图，改的就是带来的这张新图（first 写 new1），用 img2img；没带图而是改上一张成品，first 写 keep；全新画面用 txt2img。绘图没有别的模式。',
      '- 用户明说了时长、尺寸才填 seconds / width / height，没说就填 null。',
      asked ? '- 你已经问过一次，用户也回答了：把原来的要求和这次的回答合起来理解，sure 必须写 true，不要再问。'
        : '- 意思清楚，或者有合理的默认做法（尺寸、时长、线路、沿用页面上的图），就直接理解并执行，sure 写 true。画面怎么动、什么风格、什么构图这类创作细节由你自己发挥，不要问；图片内容和话里的称呼对不上也不要问，按图来做。只有不问就没法动手、猜错会白做一遍的事才把 sure 写 false，并在 ask 里用一句简短的中文问清楚：带来的图不知道该放首帧还是尾帧（页面上两处都已有图，话里又没说换哪一处）、带了两张或更多图却既没说每张图做什么用、也没说要做成什么（例如“用这两张图做个东西”；说了“图1变成图2/从…到…/第二张开头”就是清楚的，不要问）、只说“处理一下/弄一下/做个东西”却没说要做成什么、分不清要图片还是视频、话里说的“这个/那张/上次那个”找不到对应的东西。已经说清楚的事不要再确认，一次只问一个问题。用户在提问、抱怨、催进度（“怎么还没出来”“你自己不会上传吗”）时是 talk，用话回答，不是要你反问。',
      '',
      // The decision comes first: with sure/ask last, a brain had already written a mode and then called itself sure
      // (live: DeepSeek asked about "换一下" in one run and guessed in the next).
      'JSON 字段（按这个顺序写：先定 sure，再写理解）：',
      '{"sure":true|false,"ask":"sure 为 false 时要问用户的那一句话，否则留空","kind":"make|prompt|operate|talk","surface":"video|image|audio|other","mode":"text_video|image_video|first_last|multi_reference|txt2img|img2img|music|sfx|",',
      '"first":"new1|new2|new3|keep|none","last":"new1|new2|new3|keep|first|none","loop":true|false,"seconds":数字或null,"width":数字或null,"height":数字或null,',
      (pictureCount ? '"pictures":["图1里实际有什么（不超过三十字）", …],' : '') + '"brief":"不超过三十字，只写成品画面和动作；不是 make 就留空",',
      '"reply":"只有 kind 是 talk 时才写：你作为桃子直接回答用户这句话（中文，简洁，像同事说话，只说 Foart 和他的制作；不知道的数字不要编）；其他情况留空"}',
    ].join('\n');
  }

  // Reads the brain's answer. Anything outside what the app can carry out makes the whole reading void (null):
  // a half-understood turn is handed to the rules, never guessed.
  function parseReading(text, {pictureCount = 0} = {}) {
    // The first complete {...} in the answer: a brain may add a sentence, a fence or a second object after it.
    const raw = String(text || ''), start = raw.indexOf('{');
    if (start < 0) return null;
    let depth = 0, end = -1, quoted = false;
    for (let i = start; i < raw.length; i += 1) {
      const ch = raw[i];
      if (quoted) {if (ch === '\\') i += 1; else if (ch === '"') quoted = false; continue;}
      if (ch === '"') quoted = true; else if (ch === '{') depth += 1; else if (ch === '}' && --depth === 0) {end = i; break;}
    }
    if (end < 0) return null;
    let data; try {data = JSON.parse(raw.slice(start, end + 1));} catch {return null;}
    if (!data || typeof data !== 'object' || !KINDS.includes(data.kind)) return null;
    // Not sure, and it said what it needs to know: 小桃 asks that one question before doing anything.
    if (data.sure === false && data.kind !== 'talk' && clip(data.ask, 160).length > 3) return {kind: 'ask', ask: clip(data.ask, 160)};
    const reading = {kind: data.kind};
    if (data.kind === 'talk') {
      const reply = String(data.reply == null ? '' : data.reply).trim().slice(0, 2000);
      return reply ? {...reading, reply} : reading;
    }
    const surface = SURFACES.includes(data.surface) ? data.surface : 'other';
    reading.surface = surface;
    if (data.kind === 'operate') return reading;
    if (surface === 'other') return null;
    // A picture job has two modes; a brain that names another one for it still told us whether pictures are used.
    const mode = MODES[surface].includes(data.mode) ? data.mode : surface === 'image' ? (pictureCount || data.first === 'keep' ? 'img2img' : 'txt2img') : '';
    if (data.kind === 'prompt') return {...reading, mode};
    if (!mode) return null;
    reading.mode = mode;
    const slot = (value, extra) => {
      const name = String(value || 'none');
      const picked = /^new([1-9])$/.exec(name);
      if (picked) return Number(picked[1]) <= pictureCount ? name : null;
      // Anything else names what is already on the page (a brain sometimes writes the file's name): that is keep.
      return ['keep', 'none', ...extra].includes(name) ? name : /^new/i.test(name) ? null : 'keep';
    };
    // Slots only matter where the mode has them: a 文生 job that names a slot is still a 文生 job.
    const slotless = mode === 'text_video' || mode === 'txt2img';
    // A picture brought with the sentence is there to be used. A reading that makes something without it has dropped
    // it (live 2.0.393: a picture + "把背景换成海边" was made as 文生视频): no reading, the rules place the picture.
    if (slotless && pictureCount > 0 && data.kind === 'make') return null;
    const first = slotless ? 'none' : slot(data.first, []), last = slotless || mode === 'image_video' || surface === 'image' ? 'none' : slot(data.last, ['first']);
    if (first === null || last === null) return null;
    if (surface === 'video') {
      if (mode === 'text_video') {reading.first = 'none'; reading.last = 'none';}
      else if (mode === 'image_video') {if (first === 'none') return null; reading.first = first; reading.last = 'none';}
      else if (mode === 'first_last') {
        if (first === 'none') return null;
        // "first" with a kept first frame means: copy that frame to the end. With a new picture it is simply that picture.
        reading.first = first; reading.last = last === 'none' ? first : last === 'first' ? (first === 'keep' ? 'first' : first) : last;
        // A loop brought with one new picture loops that picture: both ends are it. A brain that kept a slot (or named
        // the page's old file) left the old picture in it (Dylan 2026-12-13: 上传了新图/新对话，循环动画还是带进老图).
        if (data.loop === true && pictureCount === 1) {reading.first = 'new1'; reading.last = 'new1';}
      } else {reading.first = first; reading.last = last;}
      reading.loop = data.loop === true || (mode === 'first_last' && (reading.first === reading.last || reading.last === 'first'));
    } else if (surface === 'image') {
      reading.first = mode === 'txt2img' ? 'none' : first === 'none' ? (pictureCount ? 'new1' : 'keep') : first;
    }
    const number = (value, low, high) => {const n = Number(value); return value !== null && value !== '' && Number.isFinite(n) && n >= low && n <= high ? n : null;};
    reading.seconds = number(data.seconds, 1, 30);
    reading.width = number(data.width, 64, 4096); reading.height = number(data.height, 64, 4096);
    if (reading.width === null || reading.height === null) {reading.width = null; reading.height = null;}
    reading.pictures = Array.isArray(data.pictures) ? data.pictures.slice(0, pictureCount).map(item => clip(item, 120)) : [];
    reading.brief = clip(data.brief, 600);
    return reading;
  }
  // Dylan 2026-12-14: feedback on a result is answered with a concrete change first, made only once he agrees; a finished
  // picture or video offers three next changes. One short text request: the page, the last task and the feedback.
  // previous: 桃子's last proposal ({feedback, plan}) that `message` answers. The brain judges the answer itself: any way
  // of saying yes that adds no change is a yes (Dylan 2026-12-14: 确定/好/行/改吧 all mean 可以), a new view gets a new plan.
  function buildChangeQuestion({message = '', history = [], page = null, last = null, wantPlan = true, previous = null, hasPreview = false, paired = false, executed = '', targetName = ''} = {}) {
    const talk = history.slice(-6).map(item => (item.role === 'user' ? '用户：' : '桃子：') + clip(item.content, 220)).join('\n');
    const revisions = Array.isArray(last?.revisions) ? last.revisions.slice(-4).map(text => clip(text, 220)) : [];
    const kept = (last?.constraints || []).slice(-6).map(text => clip(text, 180));
    const medium = last?.surface || page?.surface;
    const plan = [
      '一段给用户确认的修改意见，用自然简洁的中文。要求明确就说具体改动。感受模糊时，结合用途和作品细节，指出最影响观感的一处及原因，再说怎么改、保留什么。不要堆砌术语或套用固定结尾。',
      medium === 'image'
        ? '看静态画面的主体、层次、形状、材质和光色，选择与反馈相关的细节。图标要考虑缩小后是否易读。不要凭空设计动作、镜头或添加无关元素。'
        : '根据反馈选择动作、节奏、表情或镜头等真正相关的因素。动作问题说清起势、主动作或跟随关系，用户要求去掉的效果也要避免再由动作引入。',
      '用户明确不改的内容必须保留。区分已经执行的结果和还没确认的建议。只写可落实的修改，不声称已完成，不重复确认问题。'
    ].join('');

    return [
      '你是 Foart 里的助手桃子，正在帮用户做' + ({video: '视频', image: '图片'}[medium] || '作品') + '。只输出一个 JSON，不要解释。',
      '',
      '【页面】' + describePage(page),
      '【上一个任务】' + describeLast(last),
      !hasPreview ? '本轮没有成品预览，只依据用户描述和记录分析。' : medium==='video'
        ? '附图从左到右是上次成片在时长 10%、50%、90% 处的三个画面，比较主体、姿态和构图变化。只看到了三个静帧，未看到中间过程。只描述这三帧可见的变化，不得断言原视频用的是直接切换、渐变或其他转场，也不能声称核实了流畅度、声音或循环接缝。未要求改变的未知项直接省略。'
        : paired ? '图1是当前结果，图2是同一作品修改前的版本。先找与反馈有关的可见差异，分清哪些已改善、哪些没变或变差。只针对图1提出修改。若两版不足以分辨，直接说明。'
        : '附图是上次成图缩略图，结合可见细节对照用户反馈。没有修改前的图，不能声称比较过两个版本。',
      ...(targetName ? ['【本次反馈对象】' + clip(targetName, 100)] : []),
      ...(executed ? ['【本次实际生成描述节选，仅作记录，不能证明画面效果】' + clip(executed, 500)] : []),
      '结合用途判断最影响成品的一处问题，把可见事实和审美推测分开。反馈很短时先给出有依据的判断，不要让用户重新描述整件作品。若上次改法没解决问题，说明为什么，改变具体做法，不要只加重同一个形容词。用户否定的是待确认建议时，不能把建议当作已执行的改动，也不能当作同意。',
      ...(kept.length ? ['【已确认保留的要求，最新反馈优先】' + JSON.stringify(kept)] : []),
      ...(revisions.length ? ['【近期修改】' + JSON.stringify(revisions)] : []),
      '先对照原始要求、近期修改、实际回执和最新反馈，找出偏差，保留已认可部分。没有看到成品时不可声称看过，推测要说明依据。相同问题反复未解决时换一种具体做法，可建议用户自行换模型，不能代用户切换。',
      talk ? '【之前的对话】\n' + talk : '【之前的对话】无',
      ...(previous ? ['【用户之前的修改要求】' + clip(previous.feedback, 400), previous.question ? '【桃子上次追问，尚无待执行方案】' + clip(previous.question, 160) : '【桃子上一条修改意见，正在等用户确认】' + clip(previous.plan, 400), '【用户的回复】' + clip(message, 600)]
        : wantPlan ? ['【用户对刚做好的成品说】' + clip(message, 600)] : []),
      '',
      '用户只要求保留当前成品的某些特征、没有要求改动或同意执行时，answer 写 keep，plan 写一句确认保留内容的话，next 留空。不要把只要求保留当成重新生成授权。',
      ...(previous ? [previous.question ? '用户在补充反馈，结合追问和答复给出具体改法，answer 写 change。没有待执行方案，不可写 agree。说的是另一件事，写 other。' : 'answer：判断用户的回复。只是表示同意、没有提出任何新的修改（不论用什么说法），写 agree；在意见上加了、减了或改了什么，写 change，并在 plan 里把他的话合进上一条意见，重写一版完整的；说的是和这次修改无关的另一件事，写 other。',
        'plan：answer 是 change 时写，' + plan + '其他情况留空。']
        : wantPlan ? ['有实际修改时 answer 写 change，plan 针对用户这句话写' + plan] : []),
      'next：三条用户看完' + (wantPlan ? '按这个意见改出来的' : '这个') + '成品后可能想接着提的修改，每条不超过十二个字，贴合当前作品，不得与用户明确要求保留的内容冲突，像用户自己会说的话。',
      '',
      '只有缺少决定方向的关键信息、现有证据不足以提出可行新方案时，answer 写 ask，question 只问一个能区分方向的具体问题，plan 和 next 留空。其余情况省略 question。',
      '{' + (previous ? '"answer":"agree|change|other|keep|ask",' : wantPlan ? '"answer":"change|keep|ask",' : '') + (wantPlan || previous ? '"plan":"…",' : '') + '"next":["…","…","…"]}',
    ].join('\n');
  }
  function parseChange(text) {
    const raw = String(text || ''), start = raw.indexOf('{'), end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    let data; try {data = JSON.parse(raw.slice(start, end + 1));} catch {return null;}
    if (!data || typeof data !== 'object') return null;
    return {answer: ['agree', 'change', 'other', 'keep', 'ask'].includes(data.answer) ? data.answer : '', plan: clip(data.plan, 400),
      ...(data.answer==='ask'&&typeof data.question==='string'?{question:clip(data.question,160)}:{}),
      next: Array.isArray(data.next) ? data.next.map(item => clip(item, 24)).filter(item => item.length > 1).slice(0, 3) : []};
  }
  return Object.freeze({buildQuestion, parseReading, describePage, describeLast, buildChangeQuestion, parseChange});
});
