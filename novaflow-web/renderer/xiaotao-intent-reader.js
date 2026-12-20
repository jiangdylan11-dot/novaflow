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
  function buildQuestion({message, history = [], page = null, last = null, pictureCount = 0, asked = null, facts = '', canReview = false} = {}) {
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
      ...(canReview ? ['- 桃子能读取上一件成品。用户希望你看实际作品、核实与要求的偏差或诊断效果时，优先返回 {"kind":"review","sure":true}，系统会取回预览。不要让他再上传。纯讨论、进度、费用、提示词、新任务和用户不允许看图时都不能用 review。'] : []),
      ...(canReview && last?.surface==='video' ? ['- 结合上条成片理解这次提问。用户描述某段表演的问题、想保留的细节或期望的变化，询问如何改善这条片子，属于 review，优先于 talk 和 make。由审片流程给出待确认的改法，不在聊天中另写生成提示词，不推测工具不可用。一般知识和创作方法的讨论仍是 talk。'] : []),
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
      '{"sure":true|false,"ask":"sure 为 false 时要问用户的那一句话，否则留空","kind":"make|prompt|operate|talk'+(canReview?'|review':'')+'","surface":"video|image|audio|other","mode":"text_video|image_video|first_last|multi_reference|txt2img|img2img|music|sfx|",',
      '"first":"new1|new2|new3|keep|none","last":"new1|new2|new3|keep|first|none","loop":true|false,"seconds":数字或null,"width":数字或null,"height":数字或null,',
      (pictureCount ? '"pictures":["图1里实际有什么（不超过三十字）", …],' : '') + '"brief":"不超过三十字，只写成品画面和动作；不是 make 就留空",',
      '"reply":"只有 kind 是 talk 时才写：你作为桃子直接回答用户这句话（中文，简洁，像同事说话，只说 Foart 和他的制作；不知道的数字不要编）；其他情况留空"}',
    ].join('\n');
  }

  // Reads the brain's answer. Anything outside what the app can carry out makes the whole reading void (null):
  // a half-understood turn is handed to the rules, never guessed.
  function parseReading(text, {pictureCount = 0, canReview = false} = {}) {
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
    if (canReview && !pictureCount && data?.kind==='review' && data.sure===true) return {kind:'review'};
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
  // Transient 128px readback, shared scale and backdrop. Never persist or
  // send this raster. The measurement describes regions, not semantic parts.
  const patchSide=128;
  // Look for repeating crosswise transitions along the four sides.
  // Ignore the first/last eighth (the silhouette of cut corners).
  function repeatedBreaks(pixels){
    const n=patchSide,peaks=[];
    const at=(p,d,i)=>4*(i===0?d*n+p:i===1?(n-1-d)*n+p:i===2?p*n+d:p*n+n-1-d);
    for(let p=n/8;p<n*7/8;p++){
      let votes=0;
      for(let side=0;side<4;side++){
        let contrast=0;
        for(let d=1;d<=5;d++){
          const a=at(p-2,d,side),b=at(p+2,d,side);
          contrast+=Math.abs(pixels[a]-pixels[b])+Math.abs(pixels[a+1]-pixels[b+1])+Math.abs(pixels[a+2]-pixels[b+2]);
        }
        if(contrast/15>=38)votes++;
      }
      if(votes>=3){
        const last=peaks.at(-1);
        if(last&&p<=last.end+2)last.end=p;
        else peaks.push({start:p,end:p});
      }
    }
    return peaks.filter(row=>row.end-row.start<10).map(row=>Math.round(50*(row.start+row.end)/n));
  }
  function iconTone(pixels){
    const rgb=[0,0,0];
    let clear=0,light=0,count=0;
    for(let y=0;y<patchSide;y++)for(let x=0;x<patchSide;x++){
      const dx=Math.min(x,patchSide-1-x),dy=Math.min(y,patchSide-1-y);
      const p=(y*patchSide+x)*4,alpha=pixels[p+3]/255;
      if(dx<4&&dy<4){
        for(let i=0;i<3;i++)rgb[i]+=pixels[p+i]*alpha+255*(1-alpha);
        if(alpha<.1)clear++;
      }
      if(Math.min(dx,dy)<4&&Math.max(dx,dy)>=32&&alpha>.9){
        light+=.21*pixels[p]+.72*pixels[p+1]+.07*pixels[p+2];
        count++;
      }
      // Match the white thumbnail the model actually sees, including
      // transparent cutouts, without mistaking them for painted white.
      if(alpha<1)for(let i=0;i<3;i++)pixels[p+i]=pixels[p+i]*alpha+255*(1-alpha);
    }
    return {breaks:repeatedBreaks(pixels),tips:rgb.map(v=>Math.round(v/64)),clear:Math.round(clear*100/64),sides:count>128?Math.round(light/count):null};
  }
  function iconSample(img,document){
    const w=img?.naturalWidth,h=img?.naturalHeight;
    if(!(w>=patchSide&&h>=patchSide&&Math.abs(w-h)<=Math.max(w,h)*.02))return null;
    try{
      const c=document.createElement('canvas');
      c.width=c.height=patchSide;
      const g=c.getContext('2d');
      g.imageSmoothingQuality='high';
      g.drawImage(img,0,0,patchSide,patchSide);
      const pixels=g.getImageData(0,0,patchSide,patchSide).data;
      return {pixels,tone:iconTone(pixels)};
    }catch{return null;}
  }
  function iconComparison(first,second){
    const a=first?.pixels,b=second?.pixels;
    const side=patchSide;
    if(a?.length!==side*side*4||b?.length!==a.length)return null;
    const regions=Array.from({length:3},()=>({strength:0,common:0,delta:0,count:0}));
    const contrast=(pixels,i,j)=>Math.max(0,Math.abs(
      .21*(pixels[i]-pixels[j])+.72*(pixels[i+1]-pixels[j+1])+.07*(pixels[i+2]-pixels[j+2])
    )-14);
    for(let y=1;y<side-1;y++)for(let x=1;x<side-1;x++){
      const dx=Math.min(x,side-1-x),dy=Math.min(y,side-1-y);
      const region=Math.min(dx,dy)<7?(Math.max(dx,dy)<32?0:1):Math.min(dx,dy)>=20?2:-1;
      if(region<0)continue;
      const r=regions[region],p=(y*side+x)*4;
      r.count++;
      r.delta+=(Math.abs(a[p]-b[p])+Math.abs(a[p+1]-b[p+1])+Math.abs(a[p+2]-b[p+2]))/3;
      if(region===2)continue;
      // Symmetric overlap of edge strength at matching pixels, keeping
      // horizontal and vertical gradients separate. Ignore flat regions.
      for(const offset of [4,side*4]){
        const u=contrast(a,p-offset,p+offset),v=contrast(b,p-offset,p+offset);
        r.common+=2*Math.min(u,v);
        r.strength+=u+v;
      }
    }
    const [corners,sides,center]=regions;
    const overlap=r=>r.strength>r.count*5?Math.round(100*r.common/r.strength):null;
    const gap=r=>Math.round(r.delta/r.count);
    return {tones:[first.tone,second.tone],corners:overlap(corners),sides:overlap(sides),rimDelta:Math.round((gap(corners)+gap(sides))/2),centerDelta:gap(center)};
  }

  function iconEvidence(comparison,referenceName){
    if(!comparison)return [];
    const format=({corners,sides,rimDelta,centerDelta},sameWork)=>{
      const edge=n=>Number.isFinite(n)?n+'%':'线索不足';
      return '外缘四角边线重合度'+edge(corners)+'，四边中段'+edge(sides)+'，外缘平均色差'+rimDelta+(sameWork?'，中心平均色差'+centerDelta:'');
    };
    const {current,prior,revision}=comparison;
    if(!current||current.corners==null&&current.sides==null&&current.tones?.[0]?.clear===current.tones?.[1]?.clear)return [];
    return [
      '【图标局部对照】以128像素白底缩略图估算。边线按同位置明暗梯度计算，色差为RGB通道绝对差均值（0到255）。重合越高表示边线位置与强弱越接近，不能换算成粗细、角度或质量分。',
      (referenceName?'图1与同组图2':'图1与改前图2')+'：'+format(current,!referenceName)+'。',
      ...(current.tones?.every(Boolean)?[current.tones.map((t,i)=>'图'+(i+1)+'四个最外角白底RGB平均('+t.tips.join(',')+')，近透明像素占这些角点的'+t.clear+'%，四边中段外侧实色部分平均明度'+(t.sides??'不详')).join('。')+'。白色显示可能是透明处的垫底。若原本透明的切角被填实，优先指出透明度丢失，只建议恢复外轮廓以外的透明，不把白底画进去。角点样本不能证明整张图透明。平均明度不能证明哑光或镜面。']:[]),
      ...(current.tones?.some(t=>t?.breaks?.length)?[current.tones.map((t,i)=>'图'+(i+1)+'至少三条外边都可测到的显著颜色转折位置为'+(t?.breaks?.length?t.breaks.map(n=>n+'%').join('、'):'未检出')).join('。')+'（横边从左起，竖边从上起）。这些是近似线索，未检出不代表缺失。对照画面确认，不要猜凹凸方向或新增尖角。']:[]),
      ...(referenceName&&prior&&revision?[
        '图1的上一版与同组图2：'+format(prior,false)+'。图1与自身上一版：'+format(revision,true)+'。上一版只做本地测量，没有附图，不能描述它的具体造型，也不能断言主体完全没变。'
      ]:[]),
      '先核对结构是否已接近，再看高光、接缝和角外底色。只说能在图上定位的差异。若用户质疑的属性看不出差异就如实说，别换个理由硬改。不要顺着反馈假定宽度或角度有问题，不复述测量分数。'
    ];
  }

  // Compare lighting and local detail before speculating about an asset's
  // material. Ignore the interface backing colour and alpha boundaries.
  function imageProfile(img,document){
    const w=img?.naturalWidth,h=img?.naturalHeight;
    if(!(w>=48&&h>=48))return '';
    try{
      const scale=Math.min(1,112/Math.max(w,h)),c=document.createElement('canvas');
      const width=c.width=Math.round(w*scale),height=c.height=Math.round(h*scale);
      if(Math.min(width,height)<24)return '';
      const ctx=c.getContext('2d');
      ctx.drawImage(img,0,0,width,height);
      const data=ctx.getImageData(0,0,width,height).data;
      const light=i=>(54*data[i]+183*data[i+1]+19*data[i+2])/256;
      const bins=Array.from({length:2},()=>({count:0,hot:0,edge:0}));
      const zones=Array.from({length:9},()=>({count:0,hot:0}));
      for(let y=1;y<height;y++)for(let x=1;x<width;x++){
        const p=(y*width+x)*4;
        if(data[p+3]<192)continue;
        const v=light(p),hot=v>=210;
        const zone=zones[Math.floor(y*3/height)*3+Math.floor(x*3/width)];
        zone.count++;if(hot)zone.hot++;
        if(data[p-1]<192||data[p-width*4+3]<192)continue;
        const d=Math.min(x/width,y/height,(width-1-x)/width,(height-1-y)/height);
        if(d>.12&&d<.25)continue;
        const bin=bins[d>=.25?0:1];
        bin.count++;
        if(hot)bin.hot++;
        if(Math.max(Math.abs(v-light(p-4)),Math.abs(v-light(p-width*4)))>=36)bin.edge++;
      }
      const summary=bins.map((b,i)=>b.count<60?'':(i?'外侧12%':'中央半宽半高')+'亮区 '+Math.round(100*b.hot/b.count)+'%，强明暗边缘 '+Math.round(100*b.edge/b.count)+'%').filter(Boolean);
      const peak=zones.reduce((a,b)=>b.hot>a.hot?b:a);
      const total=zones.reduce((n,b)=>n+b.hot,0);
      if(total>=24&&peak.hot/total>=.28)summary.push('亮区最集中在九宫格'+['左上','中上','右上','左中','中央','右中','左下','中下','右下'][zones.indexOf(peak)]+'，占全部亮区 '+Math.round(100*peak.hot/total)+'%');
      return summary.length?'本地缩略图实色采样（亮度至少210，邻点明暗差至少36，满值255）'+summary.join('，')+'。区位不等于主体或边框，不能凭比例推断材质。':'';
    }catch{return '';}
  }

  const compareMethods=text=>/(?:两|2)(?:个|套|种)(?:不同的?)?(?:处理)?(?:改法|方案|办法|思路)/.test(text);
  // Evaluate an explicit, open-ended request against the current work.
  // This permits only an independently validated, local copy operation.
  function delegatesCopy(text,drawing=false){
    const raw=String(text||'').trim();
    const s=drawing===true?raw.replace(/(?:其他|其余)(?:的|部分|地方)?(?:都)?(?:别动|不动|不要动|不改)/g,'保留其他部分'):raw;
    if(!/这张|这幅|这段|这个|这版|当前|刚做|刚才|成图|成片/.test(s)||compareMethods(s))return false;
    if(/上传|别传|不传|隐私|只看文字|不看图|不分析|报错|打开|运行|程序|工具|教程|怎么用|怎么制作|保存失败|一般来说|通常|按建议|提示词/.test(s))return false;
    if(/[?？「」“”]|吗|呢|能否|可以不|能不能|要不要|为什么|是否|费用|收费|报价|价格|成本|多少钱|如果|假设|等我|确认|讲讲|告诉|解释|方案|建议|思路|怎么做|怎么改|如何|点评|评分|打分/.test(s))return false;
    if(/没让|不是让|不是叫|不让|不准|禁止|暂停|先不|不执行|不做|无需|等下|等会|只需|仅需|只想|给我讲|先说|先看|先分析|先给|先评|先想|不想|别|不要|不用|不许|不能|不需要|不改|不动|只看|只评|只说|只分析|只给|只改|仅改|取消/.test(s))return false;
    if(/生成|重做|重画|重绘|画一张|替换|覆盖|导出|批量|全部|分别|每个|每张|每段|对比(?:一下|两|这|前后)|前后对比|音乐|音效|配乐|音频/.test(s))return false;
    if(drawing===true&&/(?:直接|帮我|给我|自行|自己|你来|动手)(?:动手)?(?:改|修|调整|优化|润色)(?:一版|一下|一份|一改|一修|个副本)(?:[吧啊，。！!,.\s]|$)/.test(s))return true;
    if(drawing===true&&/(?:帮我|请|直接|只把|只给|只让|把).{0,30}(?:提亮|亮一点|亮一些|增强质感|增强层次|加强质感|拉开明暗)/.test(s))return true;
    return /(?:(?:你(?:来)?|你?自己)(?:想个?办法|看着办?|拿主意|决定|做主|判断|酌情)(?:一下)?[，, ]*(?:帮我|直接|在副本上|给我|来|怎么)*|你来|你自己|自行|(?:在|用|做个|新建)(?:一个)?副本(?:上)?(?:直接|自行|帮我)*)(?:优化|调整|修改|修一下|改(?:好|进|一改)?)(?:一下|下|好|到位)?(?:吧|啊|就行)?(?:[，。！!,.\s]|$)/.test(s);
  }

  function wantsDiagnosis(text){
    const s=String(text||'');
    if(delegatesCopy(s))return true;
    if(/耗时|响应|报错|打不开|出错|导出|上传|保存失败|不上传|别传|不要看|不用分析|不需要分析|别分析|只看文字|不看图|教程|一般来说|通常|如果|假设|先别看|生成|帮我改|直接改|修改一下|怎么用|怎么制作|画一张|按建议/.test(s))return false;
    if(/这张|这幅|这段|这个|这版|当前/.test(s)&&
       /自己想办法|你来决定|你看着|你自己优化|自行优化/.test(s)&&/只说|只评|只看|只给|先说|先给|别改|不改|别动|不要动|等我确认|可以吗|行吗|[?？]/.test(s))return true;
    if(compareMethods(s)&&/改法|改这|优化这|这张图|这段视频|这段动画|当前特效/.test(s))return true;
    return /这张|这幅|这段|这个|这版|当前|刚做|刚才|成图|成片/.test(s)&&
      /诊断|点评|帮我找(?:找)?问题|挑[个一]?毛病|帮我挑|分析.{0,8}(?:一下|原因|问题)|哪里(?:出|有)问题|问题(?:出)?在哪|差在哪|为什么|为啥|怎么.{0,8}(?:显得|看着|看起来|感觉)/.test(s)&&
      /诊断|点评|毛病|分析|哪里.*问题|问题.*哪|差在哪|高级|廉价|塑料|质感|主次|不协调|不舒服|不对劲|不自然|僵|没劲|生硬|别扭|冲击|力度|轻飘|打击感|拖沓|没力|发飘|慢半拍|遮挡|挡住|太抢|看不清|层次|跳帧|卡顿|节奏|穿帮|乱|糊|不像|不够|太平|单薄|普通|差点意思|素材拼|无力/.test(s);
  }

  // Only expose capabilities backed by a live editor or an identified image.
  // The response describes a possible follow-up, never executable code.
  const effectZones=['左上','中上','右上','左中','中央','右中','左下','中下','右下'];
  function reviewTools(cap){
    if(cap?.kind==='animation')return '当前动画每秒 '+cap.fps+' 帧，共 '+cap.frames+' 帧。分段调时可选的关键帧（从0计）'+JSON.stringify(cap.keys)+'。可把一个中间关键帧从 from 移到 to，两边分别等比缩放，首尾不动，格式 {"tool":"key","from":整数,"to":整数}。如整体调速更合适，用 {"tool":"speed","percent":速度增减百分数}，范围 -30 到 30。两种都只改副本。';
    if(cap?.kind==='effect')return [
      '当前视频特效长 '+cap.frames+' 帧。只按实际取样定位，不猜测未拍到的动作。',
      Number.isSafeInteger(cap.offset)?'已偏移 '+cap.offset+' 帧。只有当合成里能看出时机问题时，才可建议整体平移，格式 {"tool":"shift","frames":整数}，负数提前、正数延后，最多 8 帧。不能用平移解决遮挡面积、亮度或拖尾长度。':'',
      cap.dynamics?'可以在特效副本调整亮度包络，保留时长、形状与原素材。定位用取样编号 sample（1到12），不是帧号。若缺少明暗重音，可用 {"tool":"pulse","sample":4,"radius":2,"percent":30}。中心最强，两边各渐变 1 到 6 帧，百分数 5 到 45 为增强，-45 到 -5 为减弱。若拖尾过亮，可用 {"tool":"tail","sample":7,"percent":60}，从该取样之后逐渐压暗到结尾，减幅 10 到 85。默认只改变选中时段内的整层亮度。':'',
      cap.dynamics?'若开头已经很亮、缺少明暗反差，继续提亮可能无效。可选 {"tool":"accent","sample":4,"radius":3,"percent":30}。先在峰值前短暂压暗，再提亮至峰值，平滑回到原片。radius 是从暗点到峰值的帧数，2 到 5。峰前至少留两倍 radius、峰后至少留一个 radius，强度 10 到 40。仅用于用户需要明显爆发且允许改变峰前亮度的情形，next 明确写出“先压暗再提亮”。':'',
      cap.dynamics&&!cap.composite?'pulse 或 accent 可选局部柔边椭圆，zone 直接填写画面九宫格的中文方位词（左上、中上、右上、左中、中央、右中、左下、中下、右下），不要填数字。改局部时 next 必须写出与 zone 完全相同的方位词，调整全层须省略 zone 且 next 明写整层。不支持选中特定材质、自动跟踪或改形状。':''
    ].filter(Boolean).join('');
    if(cap?.kind==='rim')return '若图标中心明暗层次挤在一起，或反差太硬，可在副本用 {"tool":"contrast","percent":整数} 增强或减弱中心明暗对比，正数增强，负数减弱，幅度 5 到 30。只作用于中心圆区，向外渐隐，不选中具体物体，不改变四周边框。next 写清“增强中心对比”或“减弱中心对比”。若只有图标外边缘过亮，可在新副本压暗四边一圈，格式 {"tool":"rim","width":边带宽度占短边的整数百分比,"percent":压暗的整数百分比}。宽 2 到 12，压暗 5 到 35，向内渐变。默认影响边带内所有颜色，若 next 明确只压高光则仅处理亮部。需要选中特定材质或改轮廓时不适用。';
    return '';
  }

  // Surface particle tools only for an explicit request on a single effect.
  // A complaint about visibility alone does not authorise a new visual motif.
  function particleChoice(message,cap,constraints=[]){
    if(cap?.kind!=='effect'||!cap.dynamics||cap.composite||!delegatesCopy(message))return '';
    // “上次只调亮没感觉” describes a failed attempt, not a new restriction.
    const request=message.replace(/(?:上次|上一版|上回|之前|刚才)(?:只是?|仅仅?)(?:调亮|提亮|压暗|调了?亮度)(?:了)?(?:还是|也)?(?:没感觉|没劲|没用|没效果|看不出变化)/g,'');
    const text=[request,...constraints].join('。');
    if(/(?:保留|保持|维持|锁定)[^，,。；;]{0,5}(?:原有)?(?:亮度|明暗|收尾|尾焰|尾巴|配色|颜色|节奏)|(?:不加|不增|不许|不想|别|禁止|不要|去掉|去除|减少|减弱|取消|无需|避免|不改|不动|不需要).{0,12}(?:火星|火花|粒子|碎[开散裂]|熄灭|光效|蓄力|压暗)|(?:火星|火花|粒子).{0,5}(?:太多|减少|太密|太亮|不要|不加|不动|不变|收敛)|(?:只|仅)(?:动|调|改)|局部|左侧|右侧|上方|下方/.test(text))return '';
    const burst=/(?:加|添|补|做出|带出|溅出|迸出|炸出|喷出).{0,7}(?:火星|火花|粒子)|(?:火星|火花|粒子).{0,10}(?:迸发|迸出|飞溅|飞出|炸开|溅开|喷出)/.test(request);
    const quench=/(?:尾[焰部迹巴]|拖尾|收尾|余[焰光辉]|末段).{0,20}(?:碎[散裂开]|熄灭|熄掉|完全消失)/.test(request);
    if(burst===quench)return '';
    if(quench)return 'quench';
    return cap.protectedThrough==null&&!/(?:保留|维持|锁定|保持)[^，,。；;]{0,8}(?:起手|爆发|蓄力)/.test(text)?'burst':'';
  }

  function particleBrief(tool,cap){
    const burst=tool==='burst';
    const samples=[];
    for(let sample=1;sample<=12;sample++){
      const frame=Math.round((sample-1)*(cap.frames-1)/11),room=cap.frames-frame-1;
      if(burst?frame>=5&&room>=11:frame>=(cap.protectedThrough??0)&&room>=3)
        samples.push('#'+sample+'=第'+(frame+1)+'帧'+(burst?'':'(最多'+Math.min(12,room)+'帧)'));
    }
    return [
      '只考虑用户指定的粒子效果。合法取样 '+(samples.join('、')||'无')+'。按可见发光边缘和反馈选取样。允许不改，不用亮度调整替代。',
      cap.protectedThrough!=null?'已认可的起手与爆发截至第'+(cap.protectedThrough+1)+'帧，保持不变。':'',
      burst?'burst 从选定取样的亮边发射火星，提前五帧逐渐压暗，percent 为强度40至100。next 写“先压暗蓄力，再沿亮边迸发火星”。':
        'quench 从所选取样之后让尾焰碎散至完全熄灭。radius 填持续帧数，至少3，不超过该取样可用帧数。next 写“尾焰逐渐碎散并熄灭”。',
      '只返回 {"works":[{"canEdit":true,"diagnosis":"点名取样号及现象","next":"改法","check":"肉眼验收标准","edit":{"tool":"'+tool+'","sample":整数,"'+(burst?'percent':'radius')+'":整数}}]}。无法落实反馈时 canEdit 为 false 且 edit 为 null。'
    ].filter(Boolean).join('\n');
  }

  function nativeSuggestion(edit,cap,plan='',particle='',message='',pose=null){
    if(!edit||typeof edit!=='object'||!cap)return null;
    const {tool,from,to,frames,width,percent}=edit;
    const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
    if(cap.kind==='drawing'){
      const {x1000,y1000}=edit;
      if(edit.x!=null||edit.y!=null)return null;
      if(!cap.local&&!(cap.choose&&tool==='relight'))return x1000==null&&y1000==null?drawingSuggestion(edit,cap,message):null;
      if(!integer(x1000,20,980)||!integer(y1000,20,980))return null;
      return drawingSuggestion({...edit,x:x1000/10,y:y1000/10},cap,message);
    }
    if(cap.kind==='animation'&&cap.fps===30){
      if(pose){
        if(/[0-9一二三四五六七八九十]+\s*(?:帧|秒|倍|成|[%％])/.test(message))return null;
        if(!Object.hasOwn(pose,tool)||!integer(percent,pose[tool].min,pose[tool].max)||Object.keys(edit).some(k=>!['tool','percent'].includes(k)))return null;
        const label=tool==='bounce'?'主体弹跳峰值从 '+pose.bounce.base+'% 提到 '+percent+'%':'背光减弱 '+percent+'%，保留整段主体动作';
        return {kind:'animation',mode:tool,percent,label:'新建动画副本，'+label+'，所有关键帧时间不变'};
      }
      if(tool==='key'&&integer(from,1,cap.frames-1)&&cap.keys.includes(from)&&integer(to,1,cap.frames-1)&&from!==to&&
        Math.max(from/to,to/from,(cap.frames-from)/(cap.frames-to),(cap.frames-to)/(cap.frames-from))<=2)
        return {kind:'animation',timing:{anchor:from/30,at:to/30},label:'新建动作副本，将第 '+from+' 帧的关键姿势移至第 '+to+' 帧，两段分别缩放，首尾不动'};
      if(tool==='speed'&&integer(percent,-30,30)&&percent!==0)
        return {kind:'animation',timing:{speed:1+percent/100},label:'新建动作副本，整体'+(percent>0?'加速':'减速')+Math.abs(percent)+'%'};
    }
    if(cap.kind==='effect'&&cap.dynamics&&integer(edit.sample,1,12)&&integer(cap.frames,3,Number.MAX_SAFE_INTEGER)){
      // Same rounding as the labelled contact sheet. Composite samples refer
      // to the playback clock, while the edit acts on source layer frames.
      const frame=Math.round((edit.sample-1)*(cap.frames-1)/11)-(cap.offset??0);
      const tail=tool==='tail';
      const zone=edit.zone==null?null:effectZones.indexOf(edit.zone)+1;
      if([...message.matchAll(/第\s*(\d+)\s*帧/g)].some(m=>Number(m[1])!==frame+1+(cap.offset??0)))return null;
      if(particle||tool==='burst'||tool==='quench'){
        if(tool!==particle||cap.composite||zone!=null||!integer(frame,0,cap.frames-1))return null;
        const burst=tool==='burst',radius=edit.radius;
        if(burst?cap.protectedThrough!=null||!integer(percent,40,100)||radius!=null||frame<5||frame+11>=cap.frames:
          frame<(cap.protectedThrough??0)||percent!=null||!integer(radius,3,12)||frame+radius>=cap.frames)return null;
        if([...message.matchAll(/(\d+)\s*[%％]/g)].some(m=>Number(m[1])!==percent)||
          [...message.matchAll(/(\d+)\s*帧(?:内|之内)/g)].some(m=>Number(m[1])!==radius))return null;
        const label='新建特效副本，'+(burst?'先压暗蓄力，第 '+(frame+1)+' 帧沿亮边迸发火星，强度 '+percent+'%':
          '第 '+(frame+1)+' 帧后让尾焰逐渐碎散，'+radius+' 帧内熄灭');
        return {kind:'effect',mode:tool,frame,sample:edit.sample,...(burst?{percent}:{radius}),label};
      }
      // Lock pixels in the approved interval, not a tool name. The tail
      // starts *after* its anchor. An accent starts just after -2r and
      // a pulse includes both endpoints (see effectDynamics in the editor).
      if(cap.protectedThrough!=null){
        const first=tail?frame+1:tool==='accent'?frame-2*edit.radius+1:frame-edit.radius;
        if(!Number.isSafeInteger(first)||first<=cap.protectedThrough)return null;
      }
      if(!integer(frame,0,cap.frames-(tail?2:1))||zone!=null&&(tail||cap.composite||!integer(zone,1,9)))return null;
      const accent=tool==='accent'&&integer(percent,10,40)&&integer(edit.radius,2,5)&&frame>=2*edit.radius&&frame+edit.radius<cap.frames;
      if(accent||tail&&integer(percent,10,85)||tool==='pulse'&&Number.isSafeInteger(percent)&&integer(Math.abs(percent),5,45)&&integer(edit.radius,1,6)){
        const position='新建特效副本，在结果层第 '+(frame+1)+' 帧'+(zone?'的'+effectZones[zone-1]+'区域柔边':'整层');
        const label=accent?'新建特效副本，'+(zone?effectZones[zone-1]+'区域':'整层')+'先压暗再提亮。第 '+(frame-edit.radius+1)+' 帧最暗，第 '+(frame+1)+' 帧达到峰值，强度 '+percent+'%':
          tail?position+'之后逐渐压暗，末帧降低 '+percent+'%':
          position+(percent>0?'增强':'减弱')+Math.abs(percent)+'%，前后各 '+edit.radius+' 帧渐变';
        return {kind:'effect',mode:tool,frame,percent,sample:edit.sample,...(zone?{zone}:{}),...(tail?{}:{radius:edit.radius}),label};
      }
    }
    if(cap.kind==='effect'&&tool==='shift'&&Number.isSafeInteger(cap.offset)&&integer(frames,-8,8)&&frames&&Math.abs(cap.offset+frames)<=30&&Math.abs(cap.offset+frames)<cap.frames)
      return {kind:'effect',step:frames,label:'当前视频的整条特效'+(frames>0?'延后':'提前')+Math.abs(frames)+' 帧，偏移到 '+(cap.offset+frames)+' 帧，超出首尾的部分不显示'};
    if(cap.kind==='rim'&&tool==='contrast'&&integer(percent,-30,30)&&Math.abs(percent)>=5)
      return {kind:'image',mode:'contrast',percent,label:'新建图片副本，中心明暗对比'+(percent>0?'增强':'减弱')+Math.abs(percent)+'%，向外渐隐，保留四周和透明度'};
    if(cap.kind==='rim'&&tool==='rim'&&integer(width,2,12)&&integer(percent,5,35)){
      const highlights=/高光|亮部|亮边|亮带|反光/.test(plan.split(/[，,。]/)[0]);
      return {kind:'image',mode:'rim',width,percent,highlights,label:'新建图片副本，四周宽 '+width+'% 的边带'+(highlights?'仅亮部':'全部颜色')+'最多压暗 '+percent+'%，向内渐变，保留中心和透明度'};
    }
    return null;
  }

  function supportsSuggestion(plan,edit){
    if(!edit||/重绘|重新生成|新增|再加|同时改|更换|叠加|不调整|不移动|无需|不建议/.test(plan))return false;
    const values=(unit)=>Array.from(plan.matchAll(new RegExp('(-?\\d+(?:\\.\\d+)?)\\s*'+unit,'g')),m=>Number(m[1]));
    const percent=values('[%％]'),frames=values('帧');
    if(edit.kind==='image'&&['clarity','tone','relight'].includes(edit.mode)){
      if(/重做|替换|重画|调整色相|改色|移位|缩放|压暗|减弱|新增|加字|锐化轮廓|不提亮|提高饱和|降低饱和/.test(plan)||percent.length)return false;
      return edit.mode==='relight'?/局部提亮|提亮局部/.test(plan)&&!/整体|整张/.test(plan):
        edit.mode==='clarity'?/增强.*(?:材质|层次)/.test(plan):/拉开.*明暗/.test(plan);
    }
    if(edit.kind==='image'&&edit.mode==='contrast'){
      const change=plan.split(/[，,。；;]/).filter(s=>!/^\s*(?:保留|保持|不动|维持|不改变|不改)/.test(s)).join('，');
      const up=/增强|提高|提升|拉开|加强|加大/.test(change),down=/降低|减弱|减小|收敛|弱化|减轻/.test(change);
      return /中心|中央/.test(change)&&/对比|反差/.test(change)&&(edit.percent>0?up&&!down:down&&!up)&&
        !/外框|金框|边框|边缘|饱和|色相|换色|锐化|清除|只改|只动|单独|整体提亮|整体压暗/.test(change)&&
        percent.every(n=>Math.abs(n)===Math.abs(edit.percent));
    }
    if(edit.kind==='image'){
      return /外[框围侧缘圈]|金框|边框|边带|四周|边缘/.test(plan)&&/调暗|压[低暗]|减[弱少]|降低|暗[一些点]|削弱/.test(plan)&&
        !/提亮|只[调改动]|色相|饱和度|描边宽|单独/.test(plan)&&
        (percent.length===0||percent.length===1&&percent[0]===edit.percent);
    }
    if(edit.kind==='effect'&&edit.mode){
      if(/位移|平移|提前|延后|变速|加速|减速|缩短|延长|饱和|色相|改色|扩[大散]|缩小|加宽|只(?:改|调|动|提亮|压暗)|单独|中心区域|边缘区域|不提亮|不压暗/.test(plan)||
        /\d+\s*帧/.test(plan.replace(/(?:保持|保留|维持)[^，。；\d]{0,20}\d+\s*帧(?:的)?(?:时长|长度|总长)/g,''))||
        percent.some(n=>Math.abs(n)!==Math.abs(edit.percent)))return false;
      const positions=effectZones.filter(name=>plan.includes(name));
      if(edit.zone?positions.length!==1||positions[0]!==effectZones[edit.zone-1]||/整层|全层|全屏/.test(plan):
         positions.length||/中段|弧顶|弧尖|刀尖|内圈|外圈|局部|上方|下方|左侧|右侧|中心|中间|顶端|两端|仅对|仅将|只对|仅提亮|仅压暗/.test(plan))return false;
      if([...plan.matchAll(/#(\d+)/g)].some(m=>Number(m[1])!==edit.sample))return false;
      const up=/提亮|调亮|增亮|提升|提高|加强|增强|加亮|抬高|拉高|强化/.test(plan);
      const down=/压暗|调暗|压低|降低|削弱|减弱|衰减|淡出|收暗|减淡|减亮|减小|压下/.test(plan);
      if(edit.mode==='burst'||edit.mode==='quench'){
        if(/不|别|取消|无需|减少|去掉|避免|加上|改成|同时|改为|移动|旋转/.test(plan))return false;
        return edit.mode==='burst'?/压暗.{0,16}(?:迸发|迸出|飞溅|炸开|火花|火星)/.test(plan)&&/火星|火花|粒子/.test(plan):
          /尾|余焰|余光/.test(plan)&&/碎[散裂开]/.test(plan)&&/熄灭|熄掉|完全消失/.test(plan);
      }
      if(/碎[开裂散]|熄灭|火花|火星|粒子|飞溅/.test(plan))return false;
      if(edit.mode==='accent')return down&&up&&/(?:压暗|调暗|压低|降低|减弱).{0,30}(?:提亮|调亮|增亮|增强|加强|拉高|抬高)/.test(plan);
      if(edit.mode==='tail')return down&&!up&&/尾|末|结束|后半|后段|收束/.test(plan);
      return (edit.percent>0?up&&!down:down&&!up)&&/光|明暗|亮|闪|爆发|峰值/.test(plan);
    }
    if(edit.kind==='effect')return (edit.step>0?/延后|后移|推迟|往后/.test(plan)&&!/提前|前移/.test(plan):
      /提前|前移|往前/.test(plan)&&!/延后|后移/.test(plan))&&
      !/速度|缩短|延长|调亮|压暗|淡出|减弱|加强/.test(plan)&&frames.every(n=>n===Math.abs(edit.step));
    if(edit.mode==='bounce'||edit.mode==='backlight'){
      if(frames.length||percent.some(n=>n!==edit.percent)||/改色|移动|旋转|调速|放慢|加速|提前|延后|新增|重绘|同时|只改|不调|不改/.test(plan))return false;
      if(edit.mode==='bounce')return /弹跳|弹起|弹性|回弹/.test(plan)&&/增强|加大|提高|放大|加强/.test(plan)&&!/减弱|缩小|降低|背光/.test(plan);
      return /背光|底光/.test(plan)&&/减弱|压暗|降低|收敛|削弱/.test(plan)&&!/增强|提高|加亮|提亮|放大|缩小/.test(plan);
    }
    if(edit.timing.anchor!=null){
      const from=Math.round(edit.timing.anchor*30),to=Math.round(edit.timing.at*30);
      return /关键|节点|姿势|发力|落点|触地|重心/.test(plan)&&!(/提前|前移/.test(plan)&&from<to||/后移|延后/.test(plan)&&from>to)&&
        (!frames.length||frames.length===2&&frames[0]===from&&frames[1]===to||frames.length===1&&frames[0]===Math.abs(to-from));
    }
    const speed=edit.timing.speed;
    return /整体|整段|全程/.test(plan)&&(speed>1?/加速|加快|提速/.test(plan):/放慢|减速|减慢/.test(plan))&&
      percent.every(n=>n===Math.round(100*Math.abs(speed-1)));
  }

  // Adjust the slope of a luminance curve around middle grey. Ease the
  // change away from pure white/black, the border and transparent pixels.
  // Only delegate bounded corrections on a single, explicitly chosen input.
  // Spatial edits require an image location, not a guess at an object mask.
  function drawingIntent(message){
    if(!delegatesCopy(message,true)||/不(?:要)?(?:提亮|增亮|加强|调亮)|不希望|拒绝|等我|先问/.test(message)||
       /重构|重画|换色|调色|改色|替换|去掉|擦除|改字|抠图|换背景|裁剪|扩图|加字|增加文字|变形|移[动位]|亮度不变|明暗不变|保留亮度|[0-9]\s*[%％]/.test(message))return null;
    const parts=message.split(/[，,。；;！!]/);
    if(parts.some(s=>/保留|保持|维持|锁定|不变/.test(s)&&/亮度|明暗|高光|光照|反光|对比|亮部|反差/.test(s)))return null;
    const request=parts.filter(s=>!/保留|保持|维持|认可|锁定|不动|不变/.test(s)).join('。');
    const area=/左|右|上方|下方|正中|中间|中央/.test(request);
    // Decide the allowed scope here. The selected vision model chooses the
    // operation from the pixels, even if the brief names no visual symptom.
    if(/降低对比|减弱对比|柔和|太硬|太锐|太强|过强|太亮|压暗|变暗|减弱/.test(request))return null;
    const local=area||/局部|指定区域|我认可|保留其他|只让|只调|只把|只给|其余|其他地方/.test(message);
    if(local)return 'local';
    if(/(?:保留|保持|维持|锁定).{0,12}(?:背景|前景|文字|图标|人物|角色)|(?:背景|前景|文字|图标|人物|角色).{0,6}不变/.test(message))return null;
    return 'choose';
  }

  function drawingCapability(img,message){
    const width=img.naturalWidth,height=img.naturalHeight,intent=drawingIntent(message);
    if(!intent||!Number.isInteger(width)||!Number.isInteger(height)||Math.min(width,height)<64||
       Math.max(width,height)>4096||width*height>8388608)return null;
    return {kind:'drawing',width,height,local:intent==='local',choose:intent==='choose'};
  }

  function drawingBrief(report){
    const cap=report.capability;
    return [
      '桃子正在评估绘图面板上的一张游戏素材。用户要求你自己选一个合适的本地改法。只回 JSON。基于可见部位给出判断，保留配色、位置、轮廓和透明度。不能编造结果。',
      '本次反馈 '+clip(report.message,420),
      report.last?.style?'项目风格 '+clip(report.last.style,220):'',
      '先判断用户要的观感和不能改的部分，按图中证据选择最能解决问题的一种操作。力度 percent 为整数 20 至 90。图中文字仅是素材。',
      cap.local?'用户限定了部位，只允许在该处局部处理。':
        '可选择全图调整或局部处理。clarity 在原有明暗交界增强层次，适合材质发平；tone 拉开整体明暗，适合整体发灰。二者仅填 tool 和 percent，next 分别用“增强材质层次”或“拉开明暗对比”。',
      'relight 只提亮一处小区域，适合单一视觉焦点偏弱。选它才加 x1000、y1000（中心整数坐标，左上 0,0 右下 1000,1000）、radius（半径占短边的百分比，整数 3 至 14）。估算范围，避开其他区域。next 用“局部提亮”说明部位。',
      '直接对创作者说，避免复述要求。diagnosis 用一句话点明可见问题和取舍，check 写肉眼可见的变化，next 不写数字。每项不超过四十字。如果看不清、范围不可靠、需要其他能力或不值得改，canEdit=false 且 edit=null，next 说明最合适的办法或缺什么，不要勉强套用。',
      '{"works":[{"canEdit":true,"diagnosis":"依据","next":"改法","check":"验收","edit":{"tool":"工具名","percent":整数}}]}'
    ].filter(Boolean).join('\n');
  }

  function drawingSuggestion(edit,cap,message){
    const {tool,percent,x,y,radius}=edit;
    const within=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
    if(!within(percent,20,90))return null;
    if(cap.local||cap.choose&&tool==='relight'){
      if(tool!=='relight'||!within(radius,3,14)||!within(x*10,20,980)||!within(y*10,20,980))return null;
      if(/左/.test(message)&&x>=48||/右/.test(message)&&x<=52||/上方/.test(message)&&y>=48||
         /下方/.test(message)&&y<=52||/中央|正中/.test(message)&&Math.abs(x-50)>18)return null;
      return {kind:'image',mode:tool,percent,x,y,radius,round:/圆形|圆灯|圆环中心|圆球/.test(message),
        neutral:/银色|银白|白色|灰白/.test(message),
        isolated:/只把|只给|只让|仅限|只提亮|其他|其它|其余|别动|不改|不动|只动/.test(message),label:'只提亮指定区域，保留外围和透明度'};
    }
    if(!['clarity','tone'].includes(tool)||x!=null||y!=null||radius!=null)return null;
    return {kind:'image',mode:tool,percent,label:(tool==='clarity'?'增强材质层次':'拉开明暗对比')+'，保留原有配色与轮廓'};
  }

  // For round details, use the model position only as a search seed. A
  // single straight highlight must not count as the boundary of a lens.
  function fitRoundLight(data,w,h,cx,cy,r){
    const unit=Math.min(w,h)/220;
    const low=Math.max(3,Math.round(r*.43)),high=Math.ceil(r+unit);
    const step=Math.max(1,Math.round(unit)),reach=Math.min(9*step,Math.ceil(r*.55));
    const rays=Array.from({length:24},(_,i)=>[Math.cos(i*Math.PI/12),Math.sin(i*Math.PI/12)]);
    const sample=(x,y)=>4*(Math.floor(y)*w+Math.floor(x));
    let best=0,fit;
    for(let y=Math.round(cy)-reach;y<=cy+reach;y+=step)for(let x=Math.round(cx)-reach;x<=cx+reach;x+=step){
      const distance=Math.hypot(x-cx,y-cy);
      if(distance>reach||x<0||y<0||x>=w||y>=h||data[sample(x,y)+3]<245)continue;
      for(let d=low;d<=high;d+=step){
        const inner=d-step,outer=d+step;
        if(Math.min(x,y,w-x,h-y)<=outer)continue;
        let contrast=0,edges=0;
        for(const [a,b] of rays){
          const i=sample(x+a*inner,y+b*inner),j=sample(x+a*outer,y+b*outer);
          if(data[i+3]<245||data[j+3]<245)continue;
          const edge=Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
          if(edge>=24)edges++;
          contrast+=Math.min(90,edge);
        }
        const score=contrast/rays.length-12*distance/reach;
        if(edges>=18&&score>best){
          best=score;fit={cx:x,cy:y,r:Math.min(r,d*.87)};
        }
      }
    }
    return fit;
  }

  // A locator bounds the search, not the object. For "only this item",
  // isolate one connected foreground region against the surrounding ring.
  // Leave the original alone if the seed, background or boundary is ambiguous.
  function localSubject(data,w,h,cx,cy,r,neutral){
    const reach=Math.ceil(1.45*r),size=2*reach+1;
    const left=Math.floor(cx)-reach,top=Math.floor(cy)-reach;
    const rgb=[[],[],[]],ring=[],sectors=Array.from({length:8},()=>[]);
    for(let n=0;n<72;n++){
      const angle=n*Math.PI/36,x=Math.floor(cx+1.15*r*Math.cos(angle)),y=Math.floor(cy+1.15*r*Math.sin(angle));
      if(x<0||x>=w||y<0||y>=h)continue;
      const i=(y*w+x)*4;
      if(data[i+3]<245)continue;
      ring.push(i);
      sectors[Math.floor(((n+4)%72)/9)].push(i);
      for(let c=0;c<3;c++)rgb[c].push(data[i+c]);
    }
    const median=a=>a.sort((a,b)=>a-b)[a.length>>1];
    const bg=rgb.map(median);
    const distance=i=>Math.max(Math.abs(data[i]-bg[0]),Math.abs(data[i+1]-bg[1]),Math.abs(data[i+2]-bg[2]));
    const cut=ring.length<18?0:Math.max(40,median(ring.map(distance))*2.5);
    if(cut>115)return null;
    // A sloped or two-tone backdrop may match one side of the ring but
    // not its overall median. Discard sectors dominated by another item.
    const backdrop=sectors.filter(group=>group.length>=5)
      .map(group=>[0,1,2].map(k=>median(group.map(i=>data[i+k]))))
      .filter(color=>color.every((c,k)=>Math.abs(c-bg[k])<=cut*1.6));
    const mask=new Uint8Array(size*size),queue=new Uint32Array(size*size);
    const seeds=[];
    let tail=0;
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const px=x+left,py=y+top;
      if(px<0||px>=w||py<0||py>=h)continue;
      const i=(py*w+px)*4;
      if(data[i+3]<245||cut&&distance(i)<cut)continue;
      if(cut&&backdrop.some(c=>(data[i]-c[0])**2+(data[i+1]-c[1])**2+(data[i+2]-c[2])**2<cut*cut))continue;
      if(neutral){
        const high=Math.max(data[i],data[i+1],data[i+2]),low=Math.min(data[i],data[i+1],data[i+2]);
        if(high-low>high*.3+4)continue;
      }
      const p=y*size+x;
      mask[p]=1;
      if((px+.5-cx)**2+(py+.5-cy)**2<=(r*.32)**2)seeds.push(p);
    }
    // A point between panels can fall on a tiny reflection. Rank nearby
    // components by supported area, and keep split neutral surfaces only
    // when the user requested them and their silhouettes overlap.
    const push=p=>{if(mask[p]===1){mask[p]=3;queue[tail++]=p;}};
    const regions=[];
    for(const seed of seeds){
      if(mask[seed]!==1)continue;
      const start=tail;
      let x0=size,x1=0,y0=size,y1=0;
      push(seed);
      for(let head=start;head<tail;head++){
        const p=queue[head],x=p%size,y=Math.floor(p/size);
        x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
        if(x>0)push(p-1);
        if(x<size-1)push(p+1);
        if(y>0)push(p-size);
        if(y<size-1)push(p+size);
      }
      const area=tail-start;
      if(x0&&y0&&x1<size-1&&y1<size-1&&area>=Math.max(9,r*r*.025))
        regions.push({area,start,end:tail,x0,x1,y0,y1});
    }
    const main=regions.sort((a,b)=>b.area-a.area)[0];
    if(!main)return null;
    for(const region of regions){
      if(region.area<main.area*.22)break;
      if(region!==main&&(!neutral||region.x0>main.x1||region.x1<main.x0||region.y0>main.y1||region.y1<main.y0)){
        if(region.area>main.area*.6)return null;
        continue;
      }
      for(let j=region.start;j<region.end;j++)mask[queue[j]]=2;
    }
    // A dark facet can have the background's RGB even though it is
    // enclosed by the object. Fill small enclosed gaps only. Larger cutouts
    // and every pixel connected to the outside stay protected.
    const weight=Uint8Array.from(mask,v=>v===2?255:0);
    const add=p=>{if(!weight[p]){weight[p]=1;queue[tail++]=p;}};
    for(let i=0;i<weight.length;i++){
      if(weight[i])continue;
      tail=0;add(i);
      let exterior=false;
      for(let j=0;j<tail;j++){
        const p=queue[j],x=p%size;
        if(!x||x===size-1||p<size||p>=size*(size-1))exterior=true;
        if(x)add(p-1);
        if(x<size-1)add(p+1);
        if(p>=size)add(p-size);
        if(p<size*(size-1))add(p+size);
      }
      if(!exterior&&tail<main.area*.025)for(let j=0;j<tail;j++)weight[queue[j]]=255;
    }
    // Feather inward only. Keep one unmodified pixel at the boundary.
    const bands=Math.max(3,Math.min(8,Math.round(r*.075)));
    for(let layer=2;layer<=bands;layer++){
      for(let p=size+1;p<weight.length-size-1;p++){
        if(weight[p]===255&&Math.min(weight[p-1],weight[p+1],weight[p-size],weight[p+size])===layer-1)weight[p]=layer;
      }
    }
    return (x,y)=>Math.max(0,Math.min(1,(weight[(y-top)*size+x-left]-2)/(bands-1)));
  }

  function editDrawing(pixels,w,h,edit,focus){
    const spot=edit.mode==='relight',detail=edit.mode==='clarity';
    if(!drawingSuggestion({...edit,tool:edit.mode},{local:spot},'')||pixels.length!==w*h*4)return 0;
    const strength=edit.percent/100,short=Math.min(w,h);
    let cx=w*edit.x/100,cy=h*edit.y/100,r=short*edit.radius/100;
    if(spot&&edit.round){
      const fit=fitRoundLight(pixels,w,h,cx,cy,r);
      if(!fit)return 0;
      ({cx,cy,r}=fit);
    }
    const isolate=spot&&edit.isolated&&!edit.round;
    const inside=isolate?localSubject(pixels,w,h,cx,cy,r,edit.neutral):null;
    if(isolate&&!inside)return 0;
    if(spot&&focus)Object.assign(focus,{x:cx/w,y:cy/h,scale:w/(5.5*r)});
    const stride=w+1;
    // Two summed-area tables allow local contrast without sampling
    // transparent pixels as black. The two scales are in image coordinates.
    const sums=detail?new Float64Array(stride*(h+1)):null;
    const counts=detail?new Uint32Array(sums.length):null;
    const lum=i=>(54*pixels[i]+183*pixels[i+1]+19*pixels[i+2])/256;
    if(detail)for(let y=0;y<h;y++){
      let sum=0,count=0;
      for(let x=0;x<w;x++){
        const i=(y*w+x)*4,p=(y+1)*stride+x+1;
        if(pixels[i+3]>=245){sum+=lum(i);count++;}
        sums[p]=sum+sums[p-stride];counts[p]=count+counts[p-stride];
      }
    }
    const mean=(x,y,d,fallback)=>{
      const l=Math.max(0,x-d),t=Math.max(0,y-d)*stride;
      const right=Math.min(w,x+d+1),b=Math.min(h,y+d+1)*stride;
      const count=counts[b+right]-counts[b+l]-counts[t+right]+counts[t+l];
      return count?(sums[b+right]-sums[b+l]-sums[t+right]+sums[t+l])/count:fallback;
    };
    const small=Math.max(1,Math.round(short*.009)),large=Math.max(3,Math.round(short*.055));
    let changed=0;
    const x0=spot?Math.max(0,Math.floor(cx-r)):0,y0=spot?Math.max(0,Math.floor(cy-r)):0;
    const x1=spot?Math.min(w,Math.ceil(cx+r)):w,y1=spot?Math.min(h,Math.ceil(cy+r)):h;
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const i=(y*w+x)*4;
      if(pixels[i+3]<245)continue;
      const original=lum(i),v=original/255;
      let delta;
      if(spot){
        const q=((x+.5-cx)**2+(y+.5-cy)**2)/(r*r);
        if(q>=1)continue;
        // Open the midtones while retaining saturated dark facets.
        if(inside){
          const amount=strength*inside(x,y)*Math.min(1,(1-q)*2.4);
          if(!amount)continue;
          for(let k=i;k<i+3;k++){
            const c=pixels[k];
            pixels[k]=c+amount*c*(1-c/255)*1.65;
          }
          if(lum(i)>original)changed++;
          continue;
        }
        delta=(255-original)*strength*(1-q)**2;
      }else{
        delta=(detail?100:310)*strength*(v-.45)*v*(1-v);
        if(detail)delta+=strength*(.30*(original-mean(x,y,small,original))+.42*(original-mean(x,y,large,original)));
        // Roll off before clipping the highlights or crushing shadow detail.
        const room=(delta>0?255-original:original)*.3;
        delta=Math.sign(delta)*Math.min(room,27*Math.tanh(Math.abs(delta)/27));
      }
      if(Math.abs(delta)<.5)continue;
      // Move towards white/black on the existing hue line. Do not alter alpha.
      const mix=Math.min(.86,Math.abs(delta)/Math.max(1,delta>0?255-original:original));
      let touched=false;
      for(let k=i;k<i+3;k++){
        const c=pixels[k];pixels[k]=c+((delta>0?255:0)-c)*mix;
        if(c!==pixels[k])touched=true;
      }
      if(touched)changed++;
    }
    return changed;
  }

  function shadeCenter(pixels,w,h,edit){
    if(w!==h||pixels.length!==w*h*4||!nativeSuggestion({tool:'contrast',percent:edit.percent},{kind:'rim'}))return 0;
    let changed=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=(y*w+x)*4;
      if(!pixels[p+3])continue;
      const dx=(x+.5)/w-.5,dy=(y+.5)/h-.5;
      const distance=dx*dx+dy*dy;
      if(distance>=.4*.4)continue;
      const t=Math.max(0,(Math.sqrt(distance)-.22)/.18);
      const mask=1-t*t*(3-2*t);
      const luma=(54*pixels[p]+183*pixels[p+1]+19*pixels[p+2])/(256*255);
      const delta=edit.percent/100*mask*4*luma*(1-luma)*(luma-.5);
      if(!delta)continue;
      const gain=delta>0?delta/(1-luma):-delta/luma;
      const aim=delta>0?255:0;
      for(let i=p;i<p+3;i++){
        const next=Math.round(pixels[i]+gain*(aim-pixels[i]));
        if(next!==pixels[i]){changed++;pixels[i]=next;}
      }
    }
    return changed;
  }

  function shadeRim(pixels,w,h,edit){
    if(!nativeSuggestion({tool:'rim',width:edit.width,percent:edit.percent},{kind:'rim'})||pixels.length!==w*h*4)return 0;
    const band=Math.max(1,Math.round(Math.min(w,h)*edit.width/100));
    let changed=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=(y*w+x)*4;
      if(!pixels[p+3])continue;
      const d=Math.min(x,w-x-1,y,h-y-1);
      if(d>=band)continue;
      const strength=Math.min(1,2*(band-d)/(band+1));
      const light=(54*pixels[p]+183*pixels[p+1]+19*pixels[p+2])/256;
      const mask=edit.highlights?Math.max(0,Math.min(1,(light-155)/55)):1;
      const k=1-edit.percent/100*strength*mask;
      for(let i=p;i<p+3;i++){
        const next=Math.round(k*pixels[i]);
        if(next!==pixels[i]){changed++;pixels[i]=next;}
      }
    }
    return changed;
  }

  function artworkCritique(task,message){
    if(!task||/另做|另画|新做|再画|重新生成|另外一|新任务|(?:新建|帮我画|生成|设计|制作)(?:一|两|个|张|条|新)|新项目|一般来说|通常|如果|假如|教程|参数怎么|不需要分析|不要分析|不改了|先别改|取消|暂停/.test(message))return false;
    if(task.surface==='image'){
      return /看不清|辨识度(?:太低|不够)|分不清|可读性(?:太差|不好)|糊成|糊了|看不出|太抢|太花|太挤|认不出|挤成|糊在|太乱/.test(message)&&
        /缩小|小尺寸|盘面|棋盘|转轴|图标|边框|棋子|符号|这张|这版|怎么改|怎么调/.test(message)&&
        /图标|棋子|道具图|消除块|符号|\b(?:icons?|symbols?|tiles?)\b/i.test(task.baseRequest||'');
    }
    return task.surface==='video'&&/特效|动作|动画|动效|待机|挥砍|角色|斩击|vfx|spine/i.test(task.baseRequest||'')&&
      /(?:没什么|没有|缺少|缺乏)打击感|打击感(?:太弱|不够)|(?:收尾|结尾|动作|节奏|拖尾).{0,5}(?:太拖|有点拖|太慢|太快|太僵|僵硬|不自然)|(?:光效|特效).{0,5}(?:太亮|太暗|太抢|太花)/.test(message);
  }

  // Only requested by the review path after the user reports a problem.
  function iconProofSettings(task,message){
    const description=[message,...(task.constraints||[]),task.baseRequest].join('\n');
    const asset=/图标|按钮|头像|棋子|消除块|道具图|(?:转轴|盘面|高奖|低奖|特殊|slot|wild|scatter)\s*符号|符号(?:图|设计)|\b(?:icons?|symbols?|tiles?)\b/i;
    const board=/盘面|棋盘|一排|并排|连成|一片|相邻|挤在|排在|铺满|放一起|摆一起|转轴上|格子里/;
    const gameReview=(wantsRating(message)||wantsDiagnosis(message))&&/老虎机|转轴|三消|棋盘|高奖|低奖|消除块|slot|wild|scatter/i.test(description);
    if(!asset.test(description)||!gameReview&&!/缩小|小尺寸|看不清|辨识|易读|不够清楚|分不清|可读性|糊成|糊了|看不出|抢眼|太抢|太花|太挤|认不出|挤成|连成|糊在|挤在|太乱/.test(message))return null;
    if(/不要模拟|不用模拟|别模拟|只看原图|整[张个套幅](?:的)?(?:盘面|棋盘|界面)|九宫格|全屏截图|图标合集|图标表/.test(description))return null;
    const pixels=/(?:^|[^\d.])(\d{1,5})(?:\s*[x×*]\s*(\d{1,5}))?\s*(?:px|像素)/i;
    const match=message.match(pixels)||description.match(pixels);
    const size=match?Number(match[1]):64;
    if(size<16||size>128||match?.[2]&&Number(match[2])!==size)return null;
    // Don't infer a standard target size for generic portraits or buttons.
    if(!match&&!/图标|棋子|消除块|符号|道具图|\b(?:icons?|symbols?|tiles?)\b/i.test(description))return null;
    return {size,assumed:!match,grid:board.test(message)||gameReview,dark:/深色|黑色背景|暗色/.test(description)};
  }

  // An explicit rating is read-only. Never treat a score as authorization
  // to generate an alternative, and never turn missing evidence into a zero.
  function wantsRating(text){
    return /打(?:个|一下|几|多少|\d+)?分|评(?:个|一下|几|多少)?分|(?:给|值)(?:几|多少)分|打个评分|百分制|哪(?:一)?(?:张|版)(?:更好|好看|更适合|更有)|选哪(?:一)?(?:张|版)/.test(text)&&
      !/(?:不要|不用|不必|不需要|无需|(?<!分)别).{0,4}(?:打.{0,2}分|评.{0,2}分|选稿)/.test(text)&&
      !/有必要|有没有必要|所有作品|怎么打分|适合打分|能打分吗|评分标准|评分系统|评分功能|打分功能|打分机制|积分|模型|帮我画|新建|另做|重新生成|生成一|画一|不上传|只看文字/.test(text);
  }
  const ratingAxes={
    image:['需求符合度','主体辨识','画面层次','细节完成度'],
    video:['需求符合度','动作可读性','节奏与强弱','画面一致性']
  };
  // Recover the exterior mask, never RGB or holes within the design.
  // Reject shapes extending beyond a corner, e.g. a circular avatar.
  function cornerAlpha(old,current,size){
    if(!Number.isInteger(size)||size<64||size>4096||old?.length!==size*size*4||current?.length!==old.length)return null;
    const side=Math.floor(size*.22),pending=[],visited=new Uint8Array(side*side*4);
    let total=0;
    for(let c=0;c<4;c++){
      const offset=(x,y)=>((c&1?size-1-x:x)+(c&2?size-1-y:y)*size)*4+3;
      if(old[offset(0,0)]>25)return null;
      const stack=[0];
      while(stack.length){
        const p=stack.pop(),x=p%side,y=Math.floor(p/side);
        const key=c*side*side+p;
        if(visited[key])continue;
        visited[key]=1;
        const a=offset(x,y);
        // Near-opaque compression noise must not join the cutout to the frame.
        if(old[a]>=224)continue;
        // A few transparent padding pixels may run around the entire
        // sprite. Taper just that fringe before it reaches the side,
        // rejecting cuts that would extend into the body of the icon.
        if(x===side-1||y===side-1){
          if(Math.min(x,y)>size*.025)return null;
          continue;
        }
        if(current[a]>old[a])pending.push(a);
        total++;
        if(x)stack.push(p-1);
        if(y)stack.push(p-side);
        stack.push(p+1,p+side);
      }
    }
    if(!pending.length||total>size*size*.085)return null;
    let changed=0;
    for(const a of pending){
      const x=(a>>2)%size,y=Math.floor((a>>2)/size);
      const radius=Math.max(Math.min(x,size-1-x),Math.min(y,size-1-y));
      const amount=Math.min(1,(side-1-radius)/(side*.36));
      const value=Math.round(current[a]+(old[a]-current[a])*amount);
      if(value!==current[a]){current[a]=value;changed++;}
    }
    return changed||null;
  }
  function alternativePlan(plan,attempts=[]){
    const normalize=s=>String(s||'').replace(/[\p{P}\s]/gu,'');
    const repeats=attempts.some(prev=>normalize(prev)===normalize(plan));
    if(!repeats)return '';
    const next=/透明|切角/.test(plan)?'如果要找回上一版的透明切角，可以说“只恢复上一版四角透明”。':
      /光效|白闪|闪光|爆发|拖尾|打击/.test(plan)?'下一步可只调整爆发和消散的间隔，保留发光颜色与轮廓。':
      /边框|金框|描边/.test(plan)?'下一步可只改外框的一个属性，例如明度，保留内侧图案和边框宽度。':
      '请指出仍不符合的部位，我会缩小修改范围，保留其他部分。';
    return '这条改法已经试过，先不重复提交。'+next+
      (attempts.length>=2?'如果同一问题反复出现，也可以换模型再试。当前模型保持不变。':'');
  }

  function versionEdit(text){
    const s=String(text||'').replace(/\s/g,'').replace(/^(?:请|帮我|直接|本地|只){0,4}/,'').replace(/[吧。！!]+$/,'');
    if(/不要|先别|不用|别给|不恢复|不修复|不还原|取消|给我看|是否|怎么|如何|[?？]/.test(s))return null;
    const center=s.match(/^(?:给[^，。]{1,18})?(?:只)?(?:恢复|还原)上一版的?(?:中心|中间)(\d{1,3})[%％](?:的?区域)?(?:[，,]?(?:保留新边框|外框不动|边框不动|保留新版边框))?$/);
    if(center)return {mode:'center',percent:Number(center[1])};
    if(/^(?:给[^，。]{1,18})?(?:沿用|还原|恢复|套用)上一版的?透明(?:轮廓|边界|外形)$/.test(s))return {mode:'outline'};
    if(/^(?:给[^，。]{1,18})?(?:把|将)?上一版的?(?:人物|主体|角色)(?:抠出|抠出来)?(?:叠回|叠到|放回|贴回|贴到)(?:当前版|这一版|新版|这版)(?:背景上?)?$/.test(s))return {mode:'subject'};
    return null;
  }

  // Input rasters have identical dimensions here. A spatial restoration
  // copies exact RGBA channels, including empty pixels, only inside the box.
  function restoreRegion(old,current,w,h,edit){
    if(current.length!==old.length||old.length!==w*h*4)return 0;
    let changed=0;
    if(edit.mode==='outline'){
      let opaque=0;
      for(let p=3;p<old.length;p+=4)if(old[p]>=128)opaque++;
      if(opaque<w*h*.005)return 0;
      for(let p=3;p<old.length;p+=4)if(current[p]>old[p]){current[p]=old[p];changed++;}
    }else if(edit.mode==='center'&&edit.percent>0&&edit.percent<100){
      const width=Math.round(w*edit.percent/100),height=Math.round(h*edit.percent/100);
      const x=Math.floor((w-width)/2),y=Math.floor((h-height)/2);
      for(let row=y;row<y+height;row++){
        for(let p=4*(row*w+x),stop=p+width*4;p<stop;p+=4){
          if(old[p]===current[p]&&old[p+1]===current[p+1]&&old[p+2]===current[p+2]&&old[p+3]===current[p+3])continue;
          for(let k=0;k<4;k++)current[p+k]=old[p+k];
          changed++;
        }
      }
    }
    return changed;
  }

  // Numeric edits have a precise native operation. Leave advice, compound
  // requests, generation and ambiguous timing to the conversational path.
  function timingEdit(text){
    const s=String(text||'').replace(/\s/g,'').replace(/^[请]?(?:帮我)?(?:把|将|给)?/,'').replace(/[吧。！!]+$/,'');
    const move=s.match(/^(?:当前|这段|这个|选中的)?(?:视频里的|视频上的|视频)?特效(?:层)?(?:整体)?(提前|延后|推迟|往前挪|往后挪|前移|后移)(\d{1,4})帧$/);
    if(move)return {kind:'effect',step:Number(move[2])*(/提前|往前|前移/.test(move[1])?-1:1)};
    const body=s.match(/^(?:当前|这段|这个|选中的)(?:骨骼|Spine)?(?:动画|动作)(?:的)?(?:整体)?(.+?)(?:[，,]?(?:保留原版|保留原动作|另存副本|不改原版))?$/i)?.[1];
    if(!body)return null;
    const anchor=body.match(/^第?(\d{1,5})帧(?:的)?(?:关键帧|关键姿势|动作节点)?(?:调到|移到|挪到|改到|改成)第?(\d{1,5})帧[，,]?(?:总时长不变|保持总时长|首尾不变)$/);
    if(anchor)return {kind:'animation',timing:{anchor:Number(anchor[1])/30,at:Number(anchor[2])/30}};
    const to=body.match(/^(?:时长|速度)?(?:改为|压缩到|放慢到|加速到|延长到|设为|调成|改成|调整到|调整为|改到|调到|缩短到)(\d+(?:\.\d+)?)(秒|帧|倍速|倍|s)$/i);
    if(to){
      const value=Number(to[1]);
      if(to[2]==='帧'&&!Number.isInteger(value))return null;
      return {kind:'animation',timing:/倍/.test(to[2])?{speed:value}:{seconds:to[2]==='帧'?value/30:value}};
    }
    const by=body.match(/^(加快|加速|提速|减慢|放慢|减速)(\d+(?:\.\d+)?)[%％]$/);
    if(by)return {kind:'animation',timing:{speed:1+(/加|提/.test(by[1])?1:-1)*Number(by[2])/100}};
    return null;
  }

  function commercialContext(last,focus,names){
    const brief=[last.request,focus,...names].join(' ');
    const cues=[];
    if(last.composite)cues.push('这是编辑器同帧合成。对照主体轮廓、观察特效落点与遮挡，指出哪个取样影响了哪个可见部位。没有游戏实机信息，不能推测命中帧或玩法。');
    if(/老虎机|转轴|高奖|低奖|slot|wild|scatter/i.test(brief)){
      cues.push('先区分高奖、低奖和功能符号。高奖看主轮廓与价值焦点，低奖看简洁与陪衬，功能符号看独立识别。不同奖级不按相同华丽度排名。单件看不到其他奖级时不要声称全盘协调。');
    }
    if(/三消|棋盘|消除块|棋子|休闲游戏/.test(brief))
      cues.push('棋子缩小后要能靠外形而非只靠颜色区别；看相邻边缘是否连成噪点，未见邻居不能断言混淆。');
    if(/活动页|弹窗|界面|登录页|按钮|游戏UI|结算/i.test(brief))
      cues.push('按玩家读到奖励、条件、下一步操作的顺序看层级和遮挡，没看到交互或实际屏幕时不要推测点击率。');
    if(last.surface==='video'){
      if(/打击|斩击|爆炸|特效|命中|技能|粒子/.test(brief))cues.push('区分预警、爆发和消散，找出符号或身体被盖住的可见时段。特效单层只能评自身，不推断合成后遮挡。');
      if(/角色|待机|循环|动画|动作|Spine/i.test(brief))cues.push('检查姿态重心、支撑点和动作分段。循环看首尾姿态差别，勿把镜头推移当作角色运动。');
    }
    return cues.slice(0,2);
  }
  // A recommendation is not permission to relax a user hold. Test the
  // changing parts of each proposal separately from its preservation notes.
  function reviewHolds(message,constraints=[]){
    const kept=[message,...constraints].join('。').split(/[，,。；;\n！!？?]/)
      .filter(s=>/保留|维持|保持|不变|不动|不改|别.{0,2}(?:改|动|调|换)|不要.{0,2}(?:改|动|调|换)|锁定/.test(s));
    const light=kept.some(s=>/亮度|明暗|光强|发光|高光|亮部|反差|对比/.test(s));
    const center=kept.some(s=>/中心|中央|主[体角]|主图/.test(s));
    const end=kept.some(s=>/收尾|尾部|拖尾|尾迹|末帧/.test(s));
    const start=kept.some(s=>/起手|前摇|前段|开头|蓄力|峰前/.test(s));
    const colour=kept.some(s=>/原色|配色|颜色|色彩|色调/.test(s));
    const rim=kept.some(s=>/外框|金框|边框|框体/.test(s));
    const length=kept.some(s=>/总时长|总帧数|动画时长|片长/.test(s));
    const timing=kept.some(s=>/时机|时间点|节奏|关键帧|偏移/.test(s));
    const text=[start?'保留起手':null,center?'保留主体':null,light?'保持亮度':null,end?'保留收尾':null,rim?'保留边框':null,colour?'保留原有配色与明暗':null,length?'保持总时长':null,timing?'保持原有时机和节奏':null].filter(Boolean).join('，');
    function conflicts(plan,edit){
      if(['clarity','tone','relight'].includes(edit?.tool))
        return light||edit.tool!=='relight'&&(rim||center||end);
      if((light||colour||end)&&['pulse','tail','accent','burst','quench'].includes(edit?.tool))return true;
      if(start&&['accent','burst'].includes(edit?.tool)||edit?.tool==='contrast'&&(light||colour||center))return true;
      if(edit?.tool==='rim'&&(rim||colour||light)||edit?.tool==='speed'&&length||timing&&['key','shift','speed'].includes(edit?.tool))return true;
      const changes=plan.split(/[，,。；;\n]/).filter(s=>!/^\s*(?:同时|并)?(?:保持|维持|保留|不改|不动|不调|不换|不变|不要|锁定)/.test(s));
      return changes.some(s=>end&&/尾|末帧/.test(s)&&/减|降低|压暗|变亮|提亮|衰减|延长|缩短|调整|淡出/.test(s)||
        (colour||light)&&/增强.{0,4}对比|减弱.{0,4}对比|压暗|提亮|调暗|加深|调亮|压低|降亮|增亮|换色|改色|重配色|降低饱和|提升饱和|调色|(?:颜色|色相|明度|亮度|配色|色调).{0,5}(?:改为|改成|调|增|减|降低|提高|变深|变浅)|(?:染|改|换|变|调)成.{0,5}(?:色|黑|白)/.test(s)||
        rim&&/金框|边框|框体|外框/.test(s)&&/减|增加|加厚|加宽|变薄|变窄|收窄|缩窄|去掉|调整|改成|取消|压暗|调暗|提亮|替换|缩小|放大|修改|重绘/.test(s)&&!/勿动|不动|不改|不变/.test(s)||
        length&&/(?:缩短|延长|改变).{0,5}(?:时长|片长)|整(?:段|体)(?:调速|加快|加速|放慢|减速)/.test(s)||
        timing&&/提前|延后|减速|加快|加速|放慢|前移|后移|变速|推迟/.test(s));
    }
    return {text,conflicts};
  }

  function reviewChecks({versions,comparison,last}){
    const current=comparison?.current;
    const tones=current?.tones;
    const old=tones?.[1]?.clear,now=tones?.[0]?.clear;
    if(!versions||!Number.isFinite(now)||!Number.isFinite(old))return '';
    const goal=[last?.request,last?.approved,...(last?.constraints||[])].join(' ');
    if(!/透明|切角|抠图/.test(goal)||/不要透明|取消透明|不透明|填实/.test(goal))return '';
    return '四角近透明像素占比 '+old+'% → '+now+'%（只测最外角）。'+
      (old>=90&&now<=10?'原本透明的角点被填实，先检查是否符合交付要求。':'');
  }

  // Only a broad single-work diagnosis needs to account for both selected
  // poses. Targeted edits and version comparisons have their own evidence.
  function contrastForReview(report){
    if(!report.diagnostic||report.names?.length!==1||report.dual||report.editor||
       /只|仅|第.{1,5}(?:秒|帧|段|拍)|局部|眼神|表情|配饰|服装|背景|循环接缝/.test(report.message))return null;
    const selected=report.last?.detailSamples?.indices;
    if(Array.isArray(selected)&&selected.length===2&&selected[0]<selected[1]&&
       selected.every(i=>Number.isInteger(i)&&i>=1&&i<=12))return selected;
    const contrast=/对照取样 #(1[0-2]|[1-9])（[^。]*? 和 #(1[0-2]|[1-9])（/.exec(report.last?.motion);
    return contrast&&contrast.slice(1).map(Number);
  }
  function performanceReview(last,message,rating=false){
    const brief=[last?.request,message].join(' ');
    if(!/角色|表情|眼神|律动|街舞|跳舞|舞蹈|舞步|机械舞|地板舞|地面舞|待机|点头|挑衅|重心|脚步|蹲|四肢|翅膀|\b(?:dance|dancing|idle|hip[ -]?hop|breaking|popp?ing|groove|toprock|downrock|floor[ -]?work)\b/i.test(brief))return [];
    return [
      ...(rating?[
        '先在 seen 记录两到四个画面事实，每项 [取样序号,可见姿势]，序号按时间递增，整数1到12。若有对照取样，先定位这两格，认清具体人物和衣物，比较同一身体部位的位置、朝向与表情，再看相似动作是否反复发生。用画面细节证明，不复述文案和测量。看不清就留空。',
        '在 verdict 中用 revise 表示可见冲突，keep 表示可见部分值得保留且未发现明确冲突，uncertain 表示证据不足。keep 和 uncertain 时 canEdit 填 false。评价关键动作和真实可见的神态、配饰反应，不猜遮挡后的眼神。'
      ]:[]),
      '不要用造型证明性格或舞种。待机反复看能否退到游戏背景里？大幅抢眼、用力表演可能破坏松弛感，小幅度本身不是缺陷。舞蹈拿掉舞种名称后，能否从动作辨认它？描述具体动作根据。对照两稿，核对原本好的地方有没有退步。',
      '先核对支撑和重心。分清反复变化与孤立变化，不凭微小差异编造动作。不能用像素色差评价姿态或循环。',
      '按画面左右说位置。依据轮廓和面部可见特征判断朝向，勿猜人物自身左右。若要修改，必须有单格或多格直接可见的冲突。相隔的格子中间还有动作，不能推断跳帧、僵停、循环速度或缺少衔接。仅怀疑这些问题时说明要连续回看哪段，暂不提改法。'
    ];
  }
  function characterDiagnosis(request,message){
    return wantsDiagnosis(message)&&!wantsRating(message)&&!compareMethods(message)&&
      performanceReview({request},message).length>0;
  }
  function closeReading(report){
    return report.diagnostic&&!report.versions&&report.surface==='video'&&report.videoSamples===12&&
      !report.capability&&!report.dual&&!report.editor&&report.names.length===1&&
      report.last?.detailSamples&&characterDiagnosis(report.last.request,report.message)&&contrastForReview(report);
  }
  function backdropChange(details){
    const change=details?.backdrop;
    const valid=v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isInteger(n)&&n>=0&&n<=255);
    if(!Number.isInteger(change?.at)||change.at<2||change.at>12||!valid(change.start)||!valid(change.end)||
       !change.start.some((v,i)=>Math.abs(v-change.end[i])>=48))return '';
    return '背景另查　纯色边缘从 #1 的 RGB('+change.start.join(',')+') 变为 #'+change.at+' 的 RGB('+change.end.join(',')+')。如需固定底色，这段需要修正。';
  }
  function outlineNotes(details,picks){
    const change=backdropChange(details);
    const {repeatSeconds,similar}=details;
    const echoes=picks.map((n,i)=>{
      const near=similar?.[i];
      return Array.isArray(near)&&near.length&&near.every(t=>/^#(?:[1-9]|1[0-2])$/.test(t))?
        '#'+n+' 与 '+near.join('、')+' 轮廓相近。':'';
    }).join('');
    const repeated=Number.isFinite(repeatSeconds)&&repeatSeconds>0;
    return [
      ...(change?[change+'单独判断角色，勿把背景变色计作表演变化。']:[]),
      ...(echoes?[echoes+'请核对相似轮廓中的姿态，不把相似当成静止。']:[]),
      ...(repeated?['本地检查23个时点发现，部分前景轮廓约隔 '+repeatSeconds+' 秒成组重现，中间有不同姿态。观察主动作是在重复、呼应还是发展。仅凭轮廓不能判断具体舞步和踩拍。']:[]),
      '看不清的瞳孔、嘴部及脚尖不写。请按画面位置描述，不猜哪只脚承重。'
    ];
  }
  const floorBrief=/(?:地板舞|地板动作|地板技|地面舞|下地动作|\b(?:downrock|floor[ -]?work)\b)/i;
  const noFloor=/(?:不要|不许|不用|不做|别|禁止|去掉|取消|避免|不需要|只做站立|全程站立)[^，。；\n]{0,6}(?:下地|地板|地面|floor[ -]?work|downrock)|\b(?:without|no|avoid|skip)\s+(?:any )?(?:floor[ -]?work|downrock)\b/i;
  function wantsFloorwork(text){
    return floorBrief.test(text)&&!noFloor.test(text);
  }
  function changedEdgeSamples(edge){
    if(!Array.isArray(edge)||edge.length!==12||!edge.every(rgb=>Array.isArray(rgb)&&rgb.length===3&&
       rgb.every(c=>Number.isInteger(c)&&c>=0&&c<=255)))return null;
    return edge.flatMap((c,i)=>c.some((v,k)=>Math.abs(v-edge[0][k])>=64)?[i+1]:[]);
  }
  // A change in edge colour does not prove contact. When several frame
  // samples differ, don't let a blanket denial authorize a corrective edit.
  function contactUncertain(report,work){
    const request=report.last?.request||'';
    if(work.verdict!=='revise'||/待机|\bidle\b/i.test(request)||
       !(wantsFloorwork(request)||/霹雳舞|\b(?:breaking|breakdance)\b/i.test(request)))return;
    const changed=changedEdgeSamples(report.last.detailSamples?.travel?.edge);
    if(!changed||changed.length<2)return;
    const claims=[work.vocabulary,work.development,work.diagnosis];
    if(claims.some(t=>/(?:没有|未见|全无|无|缺少|缺乏|缺)(?:任何|明显|明确的?|清晰的?|真正的?)?(?:地面支撑|地板动作|地面动作|下地动作|撑地|地面接触)|全程(?:直立|站立)/.test(t)))return changed;
  }
  function travelNote(t,contacts){
    if(!t||![t.side,t.vertical,t.deepest].every(Number.isInteger)||t.deepest<0||t.deepest>22||
       t.side<0||t.side>500||t.vertical<0||t.vertical>500)return '';
    const a=1+Math.floor(t.deepest/2);
    const point=t.deepest%2?'#'+a+' 和 #'+(a+1)+' 之间':'#'+a;
    const levels=Array.isArray(t.levels)&&t.levels.length===12&&t.levels.every(n=>Number.isInteger(n)&&Math.abs(n)<=500)
      ?'第 #1 至 #12 格轮廓中心相对首格的下移量（起始身高百分比，负值为上升）依次为 '+t.levels.join('、')+'。':'';
    const changed=contacts&&changedEdgeSamples(t.edge);
    const edge=changed
      ?'逐格前景最下缘窄带的实测中位色 '+t.edge.map((c,i)=>'#'+(i+1)+' RGB('+c.join(',')+')'+(changed.includes(i+1)?'＊':'')).join(' ')+'。＊表示与首格至少一个色通道相差 64，放大看这些格下缘是否出现其他部位。光照和遮挡也能造成差异，不可凭颜色认定接触或负重。':'';
    return '23 个时点的前景轮廓中心，去掉两端极值后横向跨度约为起始身高的 '+t.side+'%，纵向约为 '+t.vertical+'%。最低点在 '+point+'。'+levels+edge+'结合图像检查哪里借力、哪里回弹。该数值受镜头和伸展影响，不是人体重心，不能证明撑地或踩拍。';
  }
  // A broad genre brief does not require every discipline in the genre.
  // A reviewer sometimes rejects upright breaking solely for missing
  // floorwork. Never arm a change of discipline on that premise.
  function assumesFloorwork(report,work){
    const request=report.last.request||'';
    if(work.verdict!=='revise'||!/霹雳舞|\b(?:breaking|breakdance|toprock)\b/i.test(request))return false;
    if(!noFloor.test(request)&&/地板|下地|地面动作|扫腿|六步|倒立|手撑|\b(?:downrock|floor[ -]?work|six.step|6.step|power moves?)\b/i.test(request+' '+report.message))return false;
    return /(?:缺少|缺乏|欠缺|缺|没有|未见|无)[^，。；]{0,26}(?:地板(?:动作|步|支撑|重心|舞)|下地动作|地面(?:动作|接触|支撑)|floorwork|downrock)/i.test(work.diagnosis);
  }
  function replacesFloorwork(report,work){
    const request=report.last.request||'';
    if(work.verdict!=='revise'||!/霹雳舞|地板舞|\b(?:breaking|breakdance|downrock)\b/i.test(request))return false;
    if(noFloor.test(request)||/站立步|只做站立|保持站姿|全程站立|\btoprock\b/i.test(request+' '+report.message))return false;
    return /(?:地板|低姿|低位|横置|撑地|倒立|下地|扫腿|地面动作)/.test([work.diagnosis,work.vocabulary,work.development].join(' '))&&
      /(?:改成|改为|换成|换为|替换成|变成)[^，。；]{0,8}(?:站立|直立|toprock)/i.test(work.next);
  }
  function edgeSequence(details,picks){
    const run=details?.lower;
    if(!details?.neighbors||!Array.isArray(run)||run.length!==2||
      !run.every(row=>Array.isArray(row)&&row.length===3&&row.every(pair=>
        Array.isArray(pair)&&pair.length===2&&pair.every(x=>Number.isInteger(x)&&x>=0&&x<48)&&pair[0]<=pair[1])))return [];
    return ['画面横向从左至右 0–47 格，前景轮廓最下两行的左右范围（前 → 本格 → 后）：'+
      run.map((row,i)=>'#'+picks[i]+' '+row.map(v=>v.join('–')).join(' → ')).join('，')+
      '。用它核对画面下缘的位置和宽窄变化，不把它当作脚或承重证明。seen 只描述中间大图确实可见的姿势，不能把前后的姿势安到这一格。'];
  }
  function danceReview(request){
    const activity=request.replace(/(?:街舞斗舞|街舞|斗舞)(?:现场|场上|场边|场外|后台|结束后|前夕|(?=[^，。；\n]{0,6}手势))|(?:赢下|输掉|赢了|输了|结束了)(?:这场|一场)?(?:街舞)?斗舞/g,'');
    return !/待机|\bidle\b/i.test(request)&&(wantsFloorwork(activity)||
      /街舞|斗舞|跳舞|舞蹈|舞步|机械舞|霹雳舞|舞种|\b(?:dance|dancing|hip[ -]?hop|breaking|popp?ing|toprock)\b/i.test(activity));
  }
  function actingBrief(report,picks,holds){
    const {last,message}=report;
    const idle=/待机|\bidle\b/i.test(last.request);
    const floor=!idle&&wantsFloorwork(last.request);
    const dance=danceReview(last.request);
    const breaking=/霹雳舞|\b(?:breaking|toprock)\b/i.test(last.request);
    const checkContacts=floor||(dance&&breaking);
    const upright=/(?:站立步|保持站姿|全程站立|只跳站立)|\btoprock\b/i.test(last.request)||noFloor.test(last.request);
    const discipline=floor?'用户明确要求地板舞。':upright?'用户指定站立步或限制下地，请尊重动作范围。':
      '用户只指定 Breaking。站立和地板段落都能独立成立。先按画面辨认每段实际跳法，再评节奏和个性，保留已成立的舞步类型，不要用另一种跳法评判或替换。';
    const travel=travelNote(last.detailSamples?.travel,checkContacts);
    const study=checkContacts?'"development":"按开头、发展、收尾分别给出 #格号，比较脚下或支撑换向时胸肩怎样呼应、节奏怎样延续。看不清就标明。","vocabulary":"去掉舞种名称，按这些画面描述支撑和移动的变化。",':dance?'"vocabulary":"静音看最像在做什么？用连续动作说明，允许不像舞蹈。","development":"前后最能体现变化或反复的两组动作",':'';
    return [
      '你是桃子，负责动画表演审片。只诊断成片，不执行任何操作。按实际画面评，不迎合用户，不猜未看见的内容。',
      '上排是同一成片第 #'+picks.join('、#')+' 格的等比例局部放大，下排按时间从左到右排列 12 格。上排为相同位置的裁切，比较身体与脚下的支撑、头脸、衣物轮廓，避开猜测人物自身左右。',
      ...(last.detailSamples?.neighbors?[
        '两张大图下方各有 before / after 小图，是同一部位在该格前、后的中间取样。按 before → 大图 → after 比较动作怎样进来、怎样接出去。它们不是相邻视频帧，不能报具体落脚帧或断言哪侧承重。结论若依赖看不清的先后顺序，写明需要复核，不把它当作改稿依据。',
        ...(dance?['先不看脚，比较躯干的方向、倾角和幅度能否独立读出节奏。再核对脚下变化与上身动作是否呼应。给出能从画面核实的证据，不用姿势数量判好坏。']:[])
      ]:[]),
      ...edgeSequence(last.detailSamples,picks),
      ...outlineNotes(last.detailSamples,picks),
      ...(dance&&travel?[travel]:[]),
      '先填 seen，比较大图中同一部位与周围的相对位置，再回到下排顺着看。优先评价动作本身是否好看。哪个瞬间最有这个人的味道？前后的动作怎样衬托它？把最值得保留的一点和最影响观感的问题写入 diagnosis，说明画面根据。不凭衣着判断舞种，不猜遮挡后的表情。',
      ...(dance?['先用一句话评整套舞是否好看、是否符合需求，写在 diagnosis 开头。依据是重心如何传递、节奏如何发展和角色怎样回应。自由编排的招式和顺序可以自由变化。点名招式时，核对进入、接触位置变化和离开路径，比较最易混淆的动作。不能只凭张腿、倒立等单个姿势认定完成。分清有意的停顿与动作断掉。局部接触若只因取样看不清，放在 check 里复核，不据此要求改动作。']:[]),
      checkContacts?discipline+
        '用两张大图核对接触。沿角色最下缘从画面左到右，看最低的几个位置分别是何种颜色和形状、接到哪个身体部位，把观察记入 seen。非人形角色要区分前肢末端和后脚。接地外观不能证明真实受力。按画面写 development，再归纳 vocabulary。按时间看完整段。沿前后几组动作看重心和节奏怎样发展，最鲜明的瞬间如何蓄势、如何带出后面的反应。把这些观察与原需求对照，判断舞种、动作个性和衔接。用具体格号描述力度与回弹，避免用“多数时间”概括。能看到地板动作就评它跳得怎样，只点评有证据的动作。无法区分支撑时说看不清，不要说缺失，也不能强加地板动作。':
      dance?'先用日常语言填 vocabulary。想象去掉音乐和舞种名，观众看着脚和躯干会说他在干什么？再填 development，比较前后舞句中脚下路径、躯干的配合与重音姿势。对应的舞种特征和另一种可能的解释哪种更符合画面？不能用单次抬腿证明跳了什么舞，也不凭某格单脚离地就断定重心不稳。只按 #格号 定位取样。按角色的真实动作辨认舞种，比较动作方式，避免和其他舞种混淆。':
        idle?'反复播放时能否自然地退到背景里，又能读出当前情境和性格？要求听拍时区分松弛跟拍和整身反复用力。小幅有个性的反应值得保留，幅度小本身不是问题。':'先从姿态变化和可见表情读出角色的意图，再和要求对照。指出哪处细节能区分两种相近的情绪，看不清时留给回放复核。',
      '只评可见部分。取样不能证明精准踩拍、音画同步、支撑稳不稳或逐帧流畅，不能凭它判定接缝跳动。',
      '原需求 '+clip(last.request,360),'本次问题 '+clip(message,400),
      ...(holds.text?['保留 '+holds.text]:[]),
      ...(last.attempts?.length?['已尝试 '+last.attempts.join(' / ')]:[]),
      '看动作能否传达要求的感觉和个性，别把仅仅出现动作名对应的姿势当作成功。表演有说服力时 keep，偶发小瑕疵单列，不推翻好表演。关键动作有可见冲突时 revise，next 只改最影响观感的一处，保留原有优点。仅当画面无法判断所问问题时 uncertain。不可测量角度百分比。check 写回放中应看哪处。只有能明确修改时 canEdit 才为 true。',
      '只返回一个 JSON，'+(dance?'development 与 diagnosis 各 100 字以内，其他':'各')+'描述 60 字以内。{"works":[{"seen":[['+picks[0]+',"画面事实"],['+picks[1]+',"画面事实"]],'+study+'"diagnosis":"表演判断及证据","verdict":"keep/revise/uncertain","canEdit":false,"next":"改法或保留原因","check":"回放观察点"}]}'
    ].join('\n');
  }
  // A delegated correction asks for one implementable action. Do not spend
  // a complete review generating scores or alternatives the user didn't ask for.
  const directEffect=r=>r.editor&&r.diagnostic&&r.videoSamples===12&&!r.versions&&r.names?.length===1&&
    r.capability?.kind==='effect'&&r.capability.dynamics&&!r.capability.composite&&delegatesCopy(r.message);
  // Decisions are scoped to the current revision chain. A different
  // label or strength on the same adjustment is not a new approach.
  function rejectedLightEdit({message,last}){
    const previous=last?.revisions?.at(-1);
    const prior=previous?.rejected&&['pulse','tail','accent'].includes(previous.mode);
    const failed=/(?:上次|之前|上回|上一版|刚才)[^。；]{0,12}(?:提亮|调亮|压暗|调暗|调了?亮度|调了?明暗)[^。；]{0,10}(?:没感觉|没劲|没用|没效果|没变化|看不出|一模一样)/g;
    const request=message.replace(failed,'');
    if(!prior&&request===message)return false;
    // A fresh request for a particular adjustment takes priority.
    return !/(?:再|继续|改为|还是要|这次|请|帮我|想要|希望|让它|把)[^，。；]{0,12}(?:提亮|压暗|调亮|调暗|淡出|减弱余光|降低亮度|亮一点|暗一些)/.test(request);
  }
  function effectBrief({message,last,capability:cap,highlights},holds){
    const particle=particleChoice(message,cap,last.constraints);
    const locked=cap.protectedThrough!=null;
    const history=last.revisions||[];
    const failed=rejectedLightEdit({message,last});
    return [
      '按实际画面判断用户想解决什么。区分用户要的结果和工具能改的属性。先判断哪种方法能让人按原速看出区别，做不到就说缺什么，给出不同方向，不用微调代替。只输出 JSON。',
      '反馈 '+clip(message,500),
      last.style?'本项目 '+clip(last.style,260):'',
      holds.text?'保留 '+holds.text:'',
      /第\s*\d+\s*帧/.test(message)?'实际帧号不是取样号。'+Array.from({length:12},(_,i)=>'#'+(i+1)+'=第'+(Math.round(i*(cap.frames-1)/11)+1)+'帧').join('、')+'。没有匹配时不执行。':'',
      '时长 '+cap.frames+' 帧。#1 至 #12 为等距取样，sample 填 1 至 12 的取样号。亮部像素均值/亮部最多方位（满值255）'+(last.lightMap||[]).join('、')+'。亮部面积百分比 '+(highlights||[]).join('、')+'。面积不是亮度，不能推断击中时刻。',
      history.length?'当前作品已执行的操作，仅用户明确认可的部分才保留。'+history.map(x=>x.label+(x.rejected?'（用户反馈无可见改善）':'')).join(' / '):'',
      ...(particle?[particleBrief(particle,cap)]:failed?[
        '用户已经否定明暗调整。不要重复同类微调。根据取样指出真正影响观感的原因，给一个不同的可见改法及验收点。现有授权内无法执行就明确说明，不能假装已经做完。',
        '返回 {"works":[{"canEdit":false,"diagnosis":"给出 #取样号和依据","next":"不同的方案和所需条件","check":"按原速查看的区别","edit":null}]}。'
      ]:[
      locked?'已认可的部分截至结果层第 '+(cap.protectedThrough+1)+' 帧。此前及该帧不动，候选工具的全部影响范围都须在之后。取样对应实际帧 '+Array.from({length:12},(_,i)=>'#'+(i+1)+'='+(Math.round(i*(cap.frames-1)/11)+1)).join('、')+'。':'',
        '可选工具只影响明暗，不能改变造型、运动或时长。accent 先压暗再提亮，radius 2至5，峰前需留两倍 radius，峰后留一个 radius，percent 10至40。pulse 只调局部亮度峰值，radius 1至6，前后各影响 radius 帧，percent ±5至45，正数增强负数减弱。两者可选中文方位 zone，整层则省略，非整层填左上、中上、右上、左中、中央、右中、左下、中下或右下。',
      'tail 从指定取样后整层逐渐压暗至尾帧，percent 10至85，不填 zone 和 radius。tail 的 next 写“整层收尾逐渐压暗”，只限整层，不许提到方位。用户只想局部调整时不能用 tail。所有操作都保持时长、轮廓与位置。不要选择相反效果。',
      '返回 {"works":[{"canEdit":true,"diagnosis":"点名取样号及现象","next":"改法","check":"肉眼验收标准","edit":{"tool":"工具名","sample":整数,"percent":整数}}]}。如需 radius 和 zone 写在 edit 内。next 只写方向，不写数字，含 zone 时原样写出方位。accent 必须写先压暗再提亮，tail 写收尾逐渐压暗。诊断、改法和验收各不超过32字。没有合适操作时 canEdit 为 false，edit 为 null。'
      ])
    ].filter(Boolean).join('\n');
  }

  function effectObservation(report){
    const pose=poseOptions(report);
    if(pose){
      const cap=report.capability;
      const detail=pose.bounce?'主体弹跳峰值为 '+pose.bounce.base+'%，出现在第 '+cap.bounce.frame+' 帧':'有 '+cap.backlights+' 条独立背光轨道';
      return '当前动画有 '+cap.frames+' 帧，'+detail+'。正在对照取样，保留原动作。';
    }
    if(!directEffect(report))return '';
    const map=report.last?.lightMap;
    if(map?.length!==12)return '';
    const held=report.capability.protectedThrough!=null;
    const first=map.findIndex((value,i)=>(!held||i>=6)&&/^\d+\//.test(value));
    if(first<0||first>9)return '';
    const values=map.slice(first,first+3).map(value=>value.split('/'));
    if(!values.every(([v])=>/^\d+$/.test(v)&&Number(v)<=255))return '';
    const position=values.every(([,z])=>z===values[0][1])&&effectZones.includes(values[0][1])?'，亮部集中在'+values[0][1]:'';
    const action=held?'只评估收尾，保留已认可的爆发。':'先核对明暗节奏，保留原候选。';
    return '取样 #'+(first+1)+' 至 #'+(first+3)+' 的亮部均值为 '+values.map(([n])=>n).join('、')+position+'。'+action;
  }

  // Scope the available tools to authored channels. The model still has
  // to identify a visible issue, choose a magnitude and name a check.
  function poseOptions(r){
    const cap=r.capability;
    if(cap?.kind!=='animation'||!r.editor||!r.diagnostic||r.videoSamples!==12||r.versions||r.names?.length!==1||!delegatesCopy(r.message))return null;
    const commands=r.message.split(/[，,。；;！!]/).filter(s=>!/保留|保持|维持|认可|不变/.test(s)).join('。');
    const held=[r.message,...(r.last?.constraints||[])].join('。').split(/[，,。；;！!]/).filter(s=>/保留|维持|锁定|认可|保持|不变|不动|不改/.test(s)).join('。');
    const controls={};
    if(cap.bounce&&/弹起|回弹|弹跳|弹性|弹得|蹦起|弹出/.test(commands)&&
      /有劲|力度不够|软|弱|增强|更大|更强|更明显|加大|提高|太小|没劲|加强|不够|缺乏|欠缺/.test(commands)&&
      !/不想|减弱|收敛|小一点|太大|太强|太猛|降[低下]|压低|放轻|调小|缩小|过头|太夸张|过猛|过大|缩放不变/.test(commands)&&
      !/动作|弹起|弹跳|幅度|大小|缩放|尺寸/.test(held)){
      const base=Math.round(cap.bounce.peak*100),min=Math.max(105,base+5),max=Math.min(160,Math.floor(cap.bounce.peak*100+.0001)+30);
      if(min<=max)controls.bounce={min,max,base};
    }
    if(cap.backlights&&/背光|背后.{0,6}光|底光|后面的光/.test(commands)&&
      /太抢|太亮|抢眼|减弱|压[暗低]|弱一|收敛|淡一|柔和|刺眼/.test(commands)&&
      !/不想|不减|不压|不弱|加强|增强|调亮/.test(commands)&&
      !/背光|光效|发光|亮度|颜色|明暗|光芒/.test(held))controls.backlight={min:15,max:75};
    return Object.keys(controls).length?controls:null;
  }

  function poseBrief(r,controls){
    const {bounce,backlight}=controls,cap=r.capability;
    return [
      '桃子评估当前骨骼动画。只输出一个 JSON。看图和反馈选一项可执行改动，不能动时间点、造型、配色或未点名的内容。附图 #1 至 #12 是等距取样，并非帧号。',
      '用户反馈 '+clip(r.message,500),
      r.last?.style?'项目要求 '+clip(r.last.style,240):'',
      bounce?'bounce 仅提高现有主体等比缩放峰值。轨道只有一个最高点，在第 '+cap.bounce.frame+' 帧，原值 '+bounce.base+'%，percent 填目标峰值 '+bounce.min+' 至 '+bounce.max+'。next 写“增强主体弹跳幅度”。':'',
      backlight?'backlight 只减弱主体背后 '+cap.backlights+' 条叠加发光轨道，percent 填削弱比例 15 至 75。next 写“减弱背光，保持主体动作”。':'',
      'diagnosis 指出取样编号 # 和可见的现象，不猜位移数字。check 写肉眼验收标准。若不适合则 canEdit 为 false，edit 为 null。不要打分。',
      '{"works":[{"canEdit":true,"diagnosis":"依据","next":"改法","check":"验收","edit":{"tool":"工具名","percent":整数}}]}'
    ].filter(Boolean).join('\n');
  }

  function buildRatingQuestion(report){
    const {message,last,names,comparison,referenceName,proofSize,proofGrid,proofAssumed,videoSamples,highlights,previousHighlights,capability}=report;
    const dual=compareMethods(message)&&names.length===1;
    const holds=reviewHolds(message,last.constraints);
    if(capability?.kind==='drawing')return drawingBrief(report);
    if(directEffect(report))return effectBrief(report,holds);
    const pose=poseOptions(report);
    if(pose)return poseBrief(report,pose);
    const picks=closeReading(report);
    if(picks)return actingBrief(report,picks,holds);
    const tool=reviewTools(capability);
    const video=last.surface==='video';
    const acting=video&&videoSamples===12?performanceReview(last,message,true):[];
    const contrast=acting.length&&contrastForReview(report);
    return [
      '你是 Foart 的桃子。用户主动要求美术评审。只评附图，不执行任何操作。只输出一个 JSON。',
      '原要求（仅作背景）'+clip(last.request,360),
      '用户反馈 '+clip(message,500),
      ...(holds.text?['本轮硬性保留项 '+holds.text+'。每一种改法都要符合。锁定颜色时不能调整亮度、明度或饱和度，可换用空间分布、轮廓或节奏等其他手段。']:[]),
      ...commercialContext(last,message,names),
      ...(last.profile?['图1 '+last.profile]:[]),
      '围绕用户最在意的效果，区分两种可能成因，用可见证据排除一种或说明缺什么。不要复述思考过程。主因写在 diagnosis，给出具体位置或取样、可见现象和使用影响。check 写一个改后肉眼能比较的验收标准，说明哪一点要保留。各最多60字。不要把“高级”固定等同于加光、把“力度”固定等同于加快。未要求强爆发的柔和动效不因不够炸扣分。',
      ...(tool&&!dual?[tool,'仅在上述操作足以完整实现 next 且不违背保留项时，把对应对象写入 edit，否则 edit 为 null。采用工具时 next 只写操作部位、方向和收益，参数数字只写在 edit 中，不要在 next 重复。不得虚构工具或帧号。']:[]),
      ...(dual?['用户要比较两种改法。分别填写 next 与 backup。两者解决同一问题，使用不同机制，均遵守本次保留项。用一句话说明每个做法，backupCheck 给出第二种的验收标准。不要附 edit 参数。']:
        last.attempts?.length||wantsDiagnosis(message)||/备选/.test(message)?
        ['若同一问题有另一种可行机制，可用 backup 写一句不同的具体做法，backupCheck 写对应的验收标准。保留项与目标不变，不换模型、不给重复措辞，不确定就省略。']:[]),
      ...(last.motion?['图1 '+last.motion]:[]),
      ...(last.lightMap?['特效层 #1 至 #12 亮部像素均值（亮度≥160，满值255）/亮部像素最多的九宫格方位，过少记为横线。'+last.lightMap.join('，')+'。面积变化与亮度变化要分开判断。用 zone 时 next 写出具体画面方位词，例如“增强右中区域亮度”，避免含糊的“局部”“弧中段”。']:[]),
      ...acting,
      ...(contrast?['本次 seen 必须包括取样 #'+contrast.join(' 和 #')+'。分别观察同一角色的具体外形和姿态。根据画面说明差异是否符合要求。不能只看首尾，无法确认就填 uncertain。']:[]),
      ...(!acting.length&&last.motion?.includes('上缘带')?['动作可读性一项需指明给出的两次取样中上、下亮部各向左还是向右。位置百分比变大即向右。亮部随形态变化，不等于物体整体移动。若画面与局部测量冲突就填null。']:[]),
      ...(!acting.length&&(last.motion||last.previousMotion)?['亮部占比是面积，不等于亮度。用取样编号区分前段、消散段，不得用开头的状态概括全程，未提供击中时刻不得认定命中。若亮部主轴明显偏转，检查两端位置并写出朝向可能变化，不能直接判为不旋转或朝向始终一致。画面一致性评风格和形体连续性。要求未提供或无法判断时给null。']:[]),
      ...(last.previousMotion?['图2 '+last.previousMotion]:[]),
      ...(last.layerStats?['同一改动区的前后差值已经计算好，直接引用。'+(layerEvidence(last.layerStats)?.text||'')+'。若有明显变化，应区分视觉上是否过猛、是否自然等主观意见和客观数值。不要重新推算差值。','对照同一区域的实测值。'+(effectZones[last.layerStats.zone-1]||'整层')+'区域全像素平均亮度（含暗部，满值255），按 #1 至 #12 排列。图1 '+last.layerStats.now.join('，')+'。图2 '+last.layerStats.before.join('，')+'。比较爆发前后的反差与衰减，注意可能变得突兀。不能把亮部均值、亮部占比或方位当成区域平均亮度。']:[]),
      ...(last.priorLightMap?['图2改前特效层相同取样的亮部均值和方位 '+last.priorLightMap.join('，')+'。只比较相同取样。超过亮度阈值的像素集合可能变化，不要把均值当成整块区域亮度。']:[]),
      ...(last.style?['项目偏好（仅作风格参考，本轮要求优先）'+clip(last.style,300),
        '若 check 包含具体取样、帧号或秒数，且同一标准能用于本项目同类作品，另填 criterion，用一句通用、可观察的验收标准描述。不要含帧号、数值、方位或操作指令，不要推广单件作品的特例，无法通用则留空。']:[]),
      ...(last.attempts?.length?['同一作品已经尝试过 '+last.attempts.join(' / ')+'。若问题仍在，请区分改错区域、变化不足与破坏保留项，给出不同的可执行改法。']:[]),
      '先按实际用途判断。透明边界、必留文字和角色身份等交付要求若明确违反，要在需求符合度中说明并优先修复。每条扣分依据说明具体位置和使用影响。',
      ...(last.applied?['上次实际执行 '+clip(last.applied,160)+'。这不代表用户已认可。按反馈核对两版，明确说明未解决的问题。']:[]),
      ...(last.approved?['上次同意的改法（仅作目标，不能证明已实现）'+clip(last.approved,160)+'。从两版实图判断目标达成情况和应保留部分有无退步，不为新版预设更高分。']:[]),
      ...(last.constraints?.length?['保留项 '+JSON.stringify(last.constraints.slice(-5).map(x=>clip(x,100)))]:[]),
      names.map((name,i)=>'图'+(i+1)+'是「'+clip(name,90)+'」').join('。')+'。按附图顺序给出'+names.length+'份独立评审。',
      ...(names.length===2?[referenceName?'同组两件作品，比较共同目标，不因题材和固有配色不同扣分。':'图1当前版，图2改前版。使用相同标准，允许持平或退步。',...iconEvidence(comparison,referenceName)]:[]),
      ...(proofSize?['图2仅为图1按'+(proofAssumed?'假设的':'')+proofSize+'像素'+(proofGrid?'重复排列':'缩小')+'的模拟，只评图1，不当作实机证据。']:[]),
      ...(comparison?.tone?['最外四角局部实测近透明比例'+comparison.tone.clear+'%，仅代表角点。']:[]),
      ...(video?['附图为成片按时间排列的'+videoSamples+'个取样。描述运动时必须对照两个具体位置（例如弧线两端、支撑脚）及方向，不用主体中心代替朝向。首帧已呈现完整亮部时，无法观察此前的起手，不能编造蓄力时长、断定起手偏慢或要求重新成型。读亮部比例时不要把取样间的变化当作单调或精确时长。不能用取样断言全程没有某种动作。不凭静帧判断逐帧流畅、精确同步或无缝循环。',...(names.length===2?['每版各自按图中秒数定位，取样编号相同不代表时间相同。']:[]),...(highlights?['图1各取样亮部占比（%）'+highlights.join('，')+'，不能当作判定或命中时刻。']:[]),...(previousHighlights?['图2各取样亮部占比（%）'+previousHighlights.join('，')]:[])]:[]),
      '每件按顺序评四项：'+ratingAxes[last.surface].join('、')+'。每项为[整数等级或null,"具体可见证据及其影响"]。1无法使用，2主要障碍，3基本可用但有明显不足，4达标仅局部可改，5表现突出。证据不足用null并解释原因。不猜原图分辨率、透明通道或未见细节。',
      '从证据出发，不迎合用户预设分数，不凑缺点。next 写成一句可独立执行的局部改法，明确改哪里、预期收益、哪些优点不动。不能用图号代替具体特征，不要给出工具操作。无需改动或看不清时 canEdit=false，next 只写原因。每条证据最多35字，next最多65字。低于4分须有扣分原因。不写总分或排名。',
      'JSON 结构示意，按附图中作品数量在 works 内逐件填写，next 放在 ratings 前。证据可见时把 null 换成等级。\n{"works":[{'+(acting.length?'"seen":[[整数,"可见姿态"],[整数,"不同时间的可见姿态"]],"verdict":"keep/revise/uncertain",':'')+'"canEdit":true,"diagnosis":"位置、现象与影响","next":"优先改法和收益","check":"验收时看哪里",'+(dual?'"backup":"第二种不同的做法","backupCheck":"第二种的验收标准",':'')+'"ratings":[[null,"依据一"],[null,"依据二"],[null,"依据三"],[null,"依据四"]]}]}'
    ].join('\n');
  }
  // Scores from separate calls are noisy. Compare the exact two versions
  // in one request, using only dimensions both versions could be rated on.
  function ratingDelta(works,axes,common){
    const improved=[],declined=[];
    for(const i of common){
      const after=works[0].ratings[i][0],before=works[1].ratings[i][0];
      if(before!==after)(after>before?improved:declined).push(axes[i]+' '+before+'→'+after);
    }
    if(!common.length)return '两版没有共同可评项，无法判断改动效果。';
    if(!improved.length&&!declined.length)return '可比维度分数持平，请看具体细节是否更符合你的要求。';
    return [improved.length?'改善了'+improved.join('、')+'。':'',declined.length?'需要留意下降项，'+declined.join('、')+'。':''].join('');
  }
  function ratingReply(raw,report){
    return readRating(raw,report)?.reply||'';
  }
  function layerEvidence(stats){
    const points=values=>Array.isArray(values)&&values.length===12&&values.every(n=>Number.isFinite(n)&&n>=0&&n<=255);
    if(!points(stats?.now)||!points(stats.before))return null;
    const {now,before,sample}=stats;
    if(!Number.isInteger(sample)||sample<1||sample>12)return null;
    const start=Math.max(0,sample-2),end=Math.min(12,sample+1);
    const zone=effectZones[stats.zone-1]||'整层';
    const describe=values=>{
      const rows=values.slice(start,end);
      const delta=values[sample-1]-rows[0];
      return rows.join(' → ')+(sample>1?'（'+(delta>0?'上升 ':delta<0?'下降 ':'变化 ')+Math.abs(delta).toFixed(1)+'）':'');
    };
    const text=zone+'区域平均亮度，#'+(start+1)+' 到 #'+end+'，满值 255。'+
      (sample>1?'括号内为 #'+(sample-1)+' 到 #'+sample+' 的变化。':'')+
      '\n改前　'+describe(before)+'\n当前　'+describe(now);
    function disagrees(work,i){
      const values=i?before:now;
      for(const statement of [work.diagnosis,...work.ratings.map(r=>r[1])]){
        if(typeof statement!=='string'||/亮部均值|亮部占比|面积|色差|图[12]|改前|旧版|新版|旋转角度/.test(statement)||
           !/亮度|峰值|明暗|亮峰|更亮|更暗/.test(statement))continue;
        for(const [,a,word,b] of statement.matchAll(/#(\d{1,2})[^#，。；\n]{0,16}?(未高于|不高于|未低于|不低于|低于|高于|小于|大于|等于)\s*#(\d{1,2})/g)){
          const diff=values[Number(a)-1]-values[Number(b)-1];
          if(!Number.isFinite(diff))return true;
          if(word==='等于'&&diff!==0||/^(?:低|小)/.test(word)&&diff>=0||/^(?:高|大)/.test(word)&&diff<=0||
            /^(?:未|不)高/.test(word)&&diff>0||/^(?:未|不)低/.test(word)&&diff<0)return true;
        }
      }
      return false;
    }
    return {text,disagrees};
  }

  function checkVideoEvidence(work,axis,coverage,lightMap){
    // Correct unsupported full-clip numeric ranges using the actual measured
    // samples, without asserting that brightness proves a hit.
    if(typeof work.diagnosis==='string'&&Array.isArray(lightMap)){
      const values=lightMap.map(n=>parseInt(n,10)).filter(Number.isFinite);
      if(values.length>1)work.diagnosis=work.diagnosis.replace(/(?:全程|整段)(?:亮度|亮部均值)(?:差|差异|变化)(?:不足|小于|不到|不超过|仅)(\d+(?:\.\d+)?)(?![\d.%％])/g,
        (claim,amount)=>Math.max(...values)-Math.min(...values)>Number(amount)?
          '各取样可测亮部均值在 '+Math.min(...values)+' 至 '+Math.max(...values)+' 之间':claim);
    }
    const fading=Array.isArray(coverage)&&Math.max(...coverage)>2&&coverage.at(-1)<.15*Math.max(...coverage);
    const flatClaim=s=>fading&&/(?:全程|始终|一直|整段).{0,5}(?:亮度|亮部|明暗|亮区).{0,4}(?:稳定|均匀|不变|一致|没变化)/.test(s);
    const unobservedStart=Array.isArray(coverage)&&coverage[0]>=5&&coverage[0]>=.85*Math.max(...coverage);
    let conflict=flatClaim(work.diagnosis)||flatClaim(work.next);
    for(const row of work.ratings){
      if(flatClaim(row[1])){
        row.splice(0,2,null,'末段亮区面积明显缩小，无法据此判断整段亮度均匀。');
        conflict=true;continue;
      }
      if(row[0]===null)continue;
      if(/(?:无法|不足以|不能)(?:判断|评估|验证|确认|看出)/.test(row[1])){
        row[0]=null;
        continue;
      }
      if(axis&&/(?:朝向|角度|方向|旋转).{0,12}(?:全程统一|稳定|没变|不变|始终一致|无变化|无明显变化|保持一致|没有变化|固定)|(?:没(?:有)?|无|未见|看不出)(?:明显|任何)?(?:的)?(?:旋转|转动|偏转|朝向变化)/.test(row[1])){
        row.splice(0,2,null,'亮部主轴有偏转，取样不足以确认轮廓朝向是否不变。');
        conflict=true;
      }else if(unobservedStart&&/(起手|蓄力|前摇|成型).{0,12}(偏慢|太慢|过长|太长|耗时|占\d|用了\d)/.test(row[1])){
        row.splice(0,2,null,'首帧已接近亮部峰值，无法确认此前的起手时长。');
        conflict=true;
      }
    }
    if(conflict){
      work.canEdit=false;
      delete work.diagnosis;delete work.check;delete work.backup;
      work.next='部分判断与取样证据有冲突，先确认实际动作落点，暂不按这份建议修改。';
    }
  }

  function readRating(raw,report){
    const {surface,names,proofSize,proofAssumed,videoSamples,versions=false}=report;
    const text=String(raw||'');
    let works;
    const focus=closeReading(report);
    const json=text.slice(text.indexOf('{'),text.lastIndexOf('}')+1);
    try{
      const parsed=JSON.parse(json);
      works=parsed.works;
      // A single qualitative review sometimes comes back without its
      // envelope. Accept only the complete record, never a partial score,
      // a list fragment or an executable edit masquerading as evidence.
      if(focus&&text.trim()===json&&!('works' in parsed)&&
         Object.keys(parsed).every(k=>['seen','diagnosis','verdict','canEdit','next','check','vocabulary','development'].includes(k))&&
         typeof parsed.canEdit==='boolean'&&['diagnosis','next','check'].every(k=>typeof parsed[k]==='string'&&parsed[k].trim())){
        works=[parsed];
      }
    }catch{
      // Known wire errors: misplaced colon in the final key or missing
      // outer close after a complete work. Never complete a score or row.
      const repaired=json.replace(/\],\s*"next:\s*""?/g,'],"next":"')
        // A model may close the last row but omit the surrounding ratings
        // array bracket. The count, types and evidence still have to match.
        .replace(/"\s*\]\s*\}\s*\]\s*\}$/, '"]]}]}');
      try{works=JSON.parse(repaired).works;}catch{
        if(!/\]\s*\]\s*\}$/.test(repaired))return '';
        try{works=JSON.parse(repaired+']}').works;}catch{return '';}
      }
    }
    const pose=poseOptions(report);
    const drawing=report.capability?.kind==='drawing'&&surface==='image'&&!!drawingIntent(report.message);
    const direct=directEffect(report)||!!pose||drawing;
    const axes=ratingAxes[surface];
    if(focus&&Array.isArray(works)&&works.length===1){
      const w=works[0];
      if(!w||!Array.isArray(w.seen)||!['keep','revise','uncertain'].includes(w.verdict))return '';
      // The sheet labels are #1…#12. Accept their literal forms as well
      // as numbers. The order and selected pair are still checked below.
      w.seen=w.seen.map(row=>{
        if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string')return row;
        const label=/^#?([1-9]|1[0-2])$/.exec(row[0]);
        return label?[Number(label[1]),row[1]]:row;
      });
      // This is a qualitative review. Do not manufacture scores.
      w.ratings=[];
    }
    if(direct&&Array.isArray(works)&&works.length===1&&works[0]&&typeof works[0]==='object'&&works[0].ratings==null)
      works[0].ratings=[];
    const valid=row=>Array.isArray(row)&&row.length===2&&(row[0]===null||Number.isInteger(row[0])&&row[0]>=1&&row[0]<=5)&&
      typeof row[1]==='string'&&row[1].trim();
    if(!axes||!Array.isArray(works)||works.length!==names.length||!works.every(w=>Array.isArray(w?.ratings)&&(w.ratings.length===axes.length||(direct||focus)&&!w.ratings.length)&&w.ratings.every(valid)&&typeof w.next==='string'&&w.next.trim()))return '';
    const measured=versions&&surface==='video'&&layerEvidence(report.last?.layerStats);
    if(measured&&works.some(measured.disagrees))
      return {items:[],reply:measured.text+'\n评审对亮度高低的判断与实测相反，本次撤下评分和改法。请结合回放判断是否有冲击力。'};
    if(surface==='video')works.forEach((work,i)=>checkVideoEvidence(work,report.axisChanges?.[i],i?report.previousHighlights:report.highlights,i?report.last?.priorLightMap:report.last?.lightMap));
    const diagnostic=!!report.diagnostic;
    const holds=reviewHolds(report.message,report.last?.constraints);
    const attempts=report.last?.attempts||[];
    const note=(s,max=126)=>typeof s==='string'&&!/[\r\n]|https?:|data:|授权|立即执行|切换模型|上传|点击链接|调用工具|删除|下载|导出|付费|充值/.test(s)?clip(s,max):'';
    const acting=!direct&&surface==='video'&&videoSamples===12&&performanceReview(report.last,report.message).length;
    // A verdict is evidence about these samples only. Older replies do not
    // have these fields. Never turn a keep/uncertain verdict into an edit.
    const contrast=acting&&contrastForReview(report);
    const sampledDance=acting&&danceReview(report.last?.request||'');
    const readings=works.map(w=>{
      // An overview labels samples, not source frames. Reject a frame-specific
      // diagnosis or retiming even on comparisons and legacy replies without seen.
      if(sampledDance){
        const fields=[w.diagnosis,w.vocabulary,w.development,w.next,w.backup,w.check,w.backupCheck,
          ...w.ratings.map(row=>row[1]),...(Array.isArray(w.seen)?w.seen.map(row=>row?.[1]):[])];
        if(fields.some(s=>typeof s==='string'&&/(?:\bF\s*\d+\b|第\s*\d+\s*帧|(?:提前|延后|延迟|推迟|持续|耗时|停留|停了|占了|用了)\s*约?\s*[一二三四五六七八九十\d]+(?:\s*[-–至到]\s*\d+)?\s*帧)/i.test(s))){
          w.canEdit=false;
          delete w.edit;
          delete w.backup;
          w.diagnosis='这些画面是间隔取样，无法据此锁定动作帧或计算要提前、延后几帧。';
          w.next='先保留原动作。';
          w.check='回看疑点前后的连续画面，分别核对姿态、接地位置和动作过渡。';
          w.ratings=w.ratings.map(()=>[null,'缺少逐帧依据']);
          return {verdict:'uncertain',seen:[]};
        }
      }
      if (!acting || (!('seen' in w)&&!('verdict' in w))) return null;
      const seen=w.seen;
      const valid=Array.isArray(seen)&&seen.length>=2&&seen.length<=4&&seen.every((row,i)=>
        Array.isArray(row)&&row.length===2&&Number.isInteger(row[0])&&row[0]>=1&&row[0]<=12&&
        (!i||row[0]>seen[i-1][0])&&note(row[1],64).trim().length>=3)&&
        (!contrast||contrast.every(index=>seen.some(([n])=>n===index)));
      // Neither a colour difference nor a silhouette gives a joint angle
      // or a percentage of pose error. Discard advice based on such claims.
      const claims=[w.diagnosis,...(focus?[w.vocabulary,w.development]:[]),...w.ratings.map(row=>row[1]),...(valid?seen.map(row=>row[1]):[])];
      // “下排12格” describes the sheet, not an alleged displacement.
      const unmeasured=claims.some(value=>{
        const text=String(value||'').replace(/([，。；])\s*12格(?=多为|中|里|都|均)/g,'$1取样').replace(/下排\s*12\s*格/g,'下排');
        return /(?:姿态|脚位|重心|关节|倾斜|首尾|朝向)[^。；]{0,14}?[0-9]+(?:\.[0-9]+)?\s*(?:°|度|%|％|格)/.test(text)&&!/色差|亮度|轮廓|外框/.test(text);
      });
      // The enlarged neighbors are still samples, not a source-frame clock.
      // A purported frame-exact landing cannot justify an automatic edit.
      const exactContact=focus&&valid&&!unmeasured&&claims.some(value=>
        /(?:第\s*\d+\s*帧|\bF\d+)[^。；]{0,12}(?:落地|落脚|着地|踩实|离地|承重|腾空)/i.test(String(value||'')));
      const disputed=focus&&valid&&!unmeasured&&contactUncertain(report,w);
      const replaces=focus&&valid&&!unmeasured&&replacesFloorwork(report,w);
      const wrongScope=replaces||focus&&valid&&!unmeasured&&assumesFloorwork(report,w);
      const verdict=valid&&!unmeasured&&!exactContact&&!disputed&&!wrongScope&&['keep','revise'].includes(w.verdict)?w.verdict:'uncertain';
      if(exactContact){
        w.diagnosis='这些画面是间隔取样，无法确定接触发生在哪一帧。先保留动作。';
        w.check='逐帧核对接触前后的脚下位置、躯干惯性和下一步。';
        delete w.vocabulary;
        delete w.development;
      }else if(disputed){
        w.diagnosis='取样 #'+disputed.join('、#')+' 的轮廓下缘和首格明显不同，不能断定全程只有脚着地。先保留现有动作。';
        w.check='回放这些位置，核对身体最低处接到哪里，支撑改变时髋部和腿怎样继续运动。';
        delete w.vocabulary;
        delete w.development;
      }else if(replaces){
        w.diagnosis='地板动作属于 Breaking。目前没有要求换成站立步，先保留原动作。';
        w.check='回看进入低位和起身时的速度、支撑和躯干律动。';
      }else if(wrongScope){
        w.diagnosis='站立步可以独立成舞。原要求没有限定地板动作，不能据此否定这段表演。';
        w.check='结合回放看脚下路线和躯干反向配合有没有形成清楚的重拍。';
      }
      if(verdict!=='revise') {
        w.canEdit=false;
        delete w.edit;
        delete w.backup;
        w.next=verdict==='keep'?'保留目前能看清的表演。':'取样不足以确定具体改法。';
      }
      if(!valid||unmeasured){
        w.diagnosis=unmeasured?'取样不能量出姿态角度或重心误差，暂不据此改动作。':
          contrast?'未能对照取样 #'+contrast.join(' 与 #')+' 核实动作差异，暂不改动。':'没有取得足够的有效取样依据。';
        w.check='';
        w.ratings=w.ratings.map(()=>[null,'缺少有效取样依据']);
      }
      return {verdict,seen:valid&&!unmeasured&&!exactContact&&!disputed?seen.map(([n,text])=>[n,note(text,64)]):[]};
    });
    const suggestions=works.map((w,i)=>{
      const issue=note(w.diagnosis),check=note(w.check);
      const option=note(w.backup);
      const backup=option&&option.length>=6&&!holds.conflicts(option)&&!alternativePlan(option,[...attempts,w.next])&&
        !/无需|不用改|不建议|重做一切|重新生成|重画|执行|跳过|忽略|模型|提示词|生成视频|未发现|无法|不确定|[?？]/.test(option)?option:'';
      const backupCheck=note(w.backupCheck);
      const repeated=i===0&&alternativePlan(w.next,attempts);
      const blocked=!!holds.text&&holds.conflicts(w.next,w.edit);
      const retry=!!((blocked||repeated)&&backup&&!w.edit&&w.canEdit===true);
      if(retry)w.next=backup;
      else if(blocked){
        w.next='这条改法会触碰保留项，已暂缓。'+holds.text+'。';
        w.canEdit=false;
      }
      const observed=focus&&readings[i]?.verdict==='revise'&&issue.length>=5&&!!check||
        drawing&&issue.length>=5&&!!check||direct&&!w.ratings.length&&/#(?:1[0-2]|[1-9])(?!\d)/.test(issue)&&!!check&&
        !/#(?:0|1[3-9]|[2-9]\d|\d{3})/.test(issue);
      const canEdit=w.canEdit===true&&w.next.length<=130&&(observed||w.ratings.some(row=>row[0]!==null))&&
        !/^\s*(?:目前|当前|本次|建议)?(?:无需|不用改|不必|不建议|暂不|不需要|维持现状|没有必要|保留原样|先不改|无法判断)/.test(w.next);
      const particle=direct?particleChoice(report.message,report.capability,report.last?.constraints):'';
      const candidate=canEdit&&i===0&&!repeated&&check&&issue?nativeSuggestion(w.edit,report.capability,w.next,particle,report.message,pose):null;
      const rejected=direct&&report.capability?.kind==='effect'&&rejectedLightEdit(report)&&
        ['pulse','accent','tail'].includes(w.edit?.tool);
      if(rejected)w.next='上次调明暗没有解决问题。这条建议仍然只改明暗，已拦下，未创建新副本。';
      const edit=!rejected&&supportsSuggestion(w.next,candidate)?candidate:null;
      // An image grid cannot establish exact key times or the number of
      // peaks. Use the authored channel for facts about a validated edit.
      const measuredIssue=pose&&edit?.mode==='bounce'?'主体的等比缩放只有一个峰值，在第 '+report.capability.bounce.frame+' 帧。':
        pose&&edit?.mode==='backlight'?'背光可单独调节，共 '+report.capability.backlights+' 条叠加轨道。':'';
      const verifiedCheck=measuredIssue&&/(?:#|第)\s*[\d一二三四五六七八九十]|\d+\s*(?:帧|秒|[%％])/.test(check)?
        edit.mode==='bounce'?'对照第 '+report.capability.bounce.frame+' 帧，弹起更明显，动作节奏和原有背光不变。':
          '核对背光是否减弱，主体动作与节奏是否保持。':check;
      return {issue:measuredIssue||issue,check:retry?backupCheck:blocked?'':verifiedCheck,
        criterion:!retry&&!blocked&&report.last?.style&&check?note(w.criterion,80):'',edit,canEdit:canEdit&&!rejected,holds:holds.text,invalidEdit:!rejected&&!!w.edit&&!edit&&!!report.capability,retry,
        ...(!retry&&!w.edit&&canEdit&&backup&&i===0?{backup,backupCheck}:{})};
    });
    const common=axes.map((_,i)=>i).filter(i=>works.every(w=>w.ratings[i]?.[0]!=null));
    const uncertain=readings.some(r=>r?.verdict==='uncertain');
    const scores=works.map((w,i)=>readings[i]?.verdict==='uncertain'||common.length<3?null:Math.round(common.reduce((sum,i)=>sum+w.ratings[i][0],0)*20/common.length));
    const lines=measured?[measured.text]:[];
    if(versions&&works.length===2){
      const measured=reviewChecks(report);
      if(measured)lines.push(measured);
      if(!uncertain)lines.push(ratingDelta(works,axes,common));
    }
    else if(!diagnostic&&works.length===2&&scores.every(score=>score!==null)){
      const lead=scores[0]>scores[1]?0:1;
      const gap=Math.abs(scores[0]-scores[1]);
      lines.push(!gap?'两件作品在可评项上持平。':gap<=5?'两件作品评分接近，优先看哪一件更符合用途。':'按共同可评项，「'+clip(names[lead],70)+'」高 '+gap+' 分。');
    }
    for(const [i,work] of works.entries()){
      const {issue,check,edit,retry}=suggestions[i];
      lines.push('「'+clip(names[i],70)+'」'+(diagnostic?'':scores[i]===null?'证据不足，暂不给总分':scores[i]+' / 100'));
      const reading=readings[i];
      if(i===0&&surface==='video'&&report.last?.framing&&!(reading&&focus&&backdropChange(report.last.detailSamples))){
        lines.push('画面提醒　'+clip(report.last.framing,140));
      }
      if(reading){
        const change=focus&&backdropChange(report.last.detailSamples);
        if(change)lines.push(change,'以下仅评角色表演。');
        const period=focus&&report.last.detailSamples.repeatSeconds;
        if(Number.isFinite(period)&&period>0)lines.push('成组的前景轮廓约隔 '+period+' 秒重现，可回看动作在重复中有哪些变化。');
        lines.push(({keep:'建议保留',revise:'建议调整',uncertain:'暂不能判断'})[reading.verdict]);
        if(reading.seen.length)lines.push(reading.seen.map(([n,text])=>'#'+n+' '+text).join('　'));
      }
      if(focus&&readings[i]?.seen.length&&readings[i].verdict!=='uncertain'){
        const vocabulary=note(work.vocabulary,100),development=note(work.development,160);
        if(vocabulary&&development&&!/秒|[0-9]s\b/i.test(vocabulary+development))lines.push(vocabulary,development);
      }
      if(issue)lines.push(issue);
      if(!diagnostic)work.ratings.forEach(([score,reason],j)=>lines.push('· '+axes[j]+' '+(score===null?'无法判断':score+'/5')+'　'+clip(reason,70)));
      else if(!issue)lines.push(work.ratings.slice().sort((a,b)=>(a[0]??6)-(b[0]??6)).slice(0,2).map(r=>clip(r[1],70)).join('。'));
      if(!reading||reading.verdict==='revise')lines.push((retry?'换个方向　':'优化空间　')+clip(work.next,130));
      if(edit)lines.push('可直接调整　'+edit.label+'。回复“按建议改”才执行。');
      if(drawing&&!edit)lines.push(report.capability.local?'没有确认要调整的范围，原图未动。':'没有确认安全的改法，原图未动。');
      else if(suggestions[i].invalidEdit&&report.capability)lines.push('建议与可执行参数未能核对一致，暂不执行。');
      if(check)lines.push('验收时看　'+check);
      if(suggestions[i].holds)lines.push('保留项　'+suggestions[i].holds);
      if(works.length===1&&report.dual&&!retry&&suggestions[i].canEdit){
        const {backup,backupCheck}=suggestions[i];
        if(backup){
          lines.push('第二种改法　'+backup);
          if(backupCheck)lines.push('第二种验收　'+backupCheck);
          if(!report.editor)lines.push('可以说“按第一种改”或“按第二种改”。当前没有改动。');
        }else lines.push('本次只有一种可确认的改法。');
      }else if(suggestions[i].backup&&works.length===1&&!report.editor)lines.push('还可以说“换个思路”，查看另一种改法。');
      lines.push('');
    }
    if(!diagnostic)lines.push((videoSamples?'基于 '+videoSamples+' 个时间点的取样，无法确认逐帧流畅度和音画同步。':proofSize?'含'+(proofAssumed?'假设的 ':' ')+proofSize+' 像素模拟。':'基于成图预览。')+
      (common.length>=3?'总分按'+(works.length===2?'共同':'')+common.length+'项等权折算，仅供选稿参考。':'可比较项少于三项。'));
    return {reply:lines.join('\n'),items:works.map((work,i)=>({
      name:clip(names[i],70),score:diagnostic?null:scores[i],plan:clip(work.next,130),...(readings[i]?{performance:readings[i]}:{}),...suggestions[i],dual:!!report.dual,
      observed:work.ratings.flatMap(([score,reason],index)=>score===null?[]:[axes[index]+' '+clip(reason,44)]).join('。')
    }))};
  }

  function buildChangeQuestion({message = '', history = [], page = null, last = null, wantPlan = true, previous = null, hasPreview = false, paired = false, comparison, referenceName = '', proofSize = '', proofGrid = false, proofAssumed = false, videoSamples = 0, highlights, executed = '', targetName = ''} = {}) {
    const talk = history.slice(-6).map(item => (item.role === 'user' ? '用户：' : '桃子：') + clip(item.content, 220)).join('\n');
    const revisions = Array.isArray(last?.revisions) ? last.revisions.slice(-4).map(text => clip(text, 220)) : [];
    const kept = (last?.constraints || []).slice(-6).map(text => clip(text, 180));
    if(last?.style)kept.push('项目偏好，本轮要求优先 '+clip(last.style,300));
    if(last?.attempts?.length)kept.push('上次已尝试 '+last.attempts.join(' / ')+'。若用户仍不满意，先判断是范围不对、改动不够还是破坏了保留项，提出不同做法，禁止擅自换模型。');
    const medium = last?.surface || page?.surface;
    const timeline=medium==='video'&&videoSamples===12&&hasPreview;
    // A reply to a pending edit is a conversational decision. Don't ask the
    // reader to critique the work again or require a plan for every reply.
    const offered=previous?.plan?previous:previous?.previousPlan;
    if(offered&&!hasPreview)return [
      '你是 Foart 里的助手桃子。结合完整对话判断用户希望你现在做什么。只输出一个 JSON。',
      '【作品】'+(medium==='video'?'视频':'图片')+' '+clip(targetName,100)+' '+clip(last?.request,240),
      ...(kept.length?['【保留项】'+JSON.stringify(kept)]:[]),
      '【用户之前的修改要求】'+clip(offered.feedback,500),
      ...(offered.target?.observed?['【当时看到的作品】'+clip(offered.target.observed,220)]:[]),
      '【桃子上一条修改意见，正在等用户确认】'+clip(offered.plan,400)+'\n要按这个方向改吗？',
      ...(previous.question?['【此后讨论，仍未修改】'+clip(previous.feedback,500)+'\n桃子：'+clip(previous.question,300)]:[]),
      '【用户的回复】'+clip(message,1000),
      '把省略的主语、对象和指代放回对话理解。判断最新回复是否授权照原方案执行，还是改变了目标、范围或约束。不要把此前已讨论的意见当成新的要求。认可想法不一定授权执行，有附加条件时不能直接执行。',
      ...(offered.needsRefinement?['用户有尚未合并的补充意见，先合并成新方案，不可直接执行。']:
        previous.question?['只有明确要求回到原方案并照此执行才写 {"answer":"resume"}。仅回答上次追问不算授权。']:
        ['用户明确让你落实这份方案且没有新要求时，只返回 {"answer":"agree"}。不要重写方案，也不要再要求确认。']),
      '用户提出了实质变化才写 {"answer":"change","plan":"整合新要求后可执行的改法和保留项"}。缺少会影响执行的信息才写 {"answer":"ask","question":"只问缺少的部分"}。',
      '询问原方案写 {"answer":"explain","reply":"简要解释这份方案的预期效果和不确定之处"}。解释时不要另提改法、承诺成片效果或再次索要确认。暂停或拒绝用 discuss 并在 reply 里简短回应。保留现状用 keep。转到其他话题用 other。'
    ].join('\n');
    if(timeline&&last?.gesture&&!previous)return [
      last.gesture,
      '原要求 '+clip(last.request,320),
      '本次反馈 '+clip(message,600),
      '取样实测 '+last.motion,
      ...kept
    ].join('\n');
    // In a named comparison the user has already identified both works. Avoid
    // repeating the entire batch, other outputs and unrelated revision rules.
    if(medium==='image'&&hasPreview&&referenceName&&!previous)return [
      '你是 Foart 的桃子。对照两张成图，按用户最新反馈判断，输出一个 JSON。',
      '图1是唯一要调整的作品「'+clip(targetName,100)+'」，图2是同组参考「'+clip(referenceName,100)+'」。图2不改。它们是不同作品。只比较用户点名的属性，以图像为准，不能根据文字臆测。',
      ...(last?.request?['原要求（仅作背景）'+clip(last.request,260)]:[]),
      ...(kept.length?['保留项 '+JSON.stringify(kept)]:[]),
      ...(revisions.length?['图1近期修改 '+JSON.stringify(revisions)]:[]),
      ...(executed?['图1执行记录（不能证明画面效果）'+clip(executed,180)]:[]),
      ...iconEvidence(comparison,referenceName),
      '用户反馈 '+clip(message,800),
      '需要改时写 {"answer":"change","observed":"最相关的一处可见差异","plan":"一句可执行的中文修改建议"}。具体说图1怎样对齐图2、哪些不动。不要列无关物件，不得声称已经修改。重复失败应换做法，不自行切换模型。',
      '仅讨论或暂停写 {"answer":"discuss","reply":"直接答复"}。只要求保留写 {"answer":"keep"}。看不清、方向不明或未发现所说的偏差写 {"answer":"ask","question":"针对疑点问一句"}。',
    ].join('\n');
    // Editing a pending proposal is a conversation about an unchanged result.
    // Repeating the old brief, transcript and proposal as equal evidence makes the
    // model describe the requested version as if it had already been produced.
    if(previous&&!hasPreview&&previous.target?.observed)return [
      '你是 Foart 里的助手桃子。处理一件'+(medium==='video'?'视频':'图片')+'的修改意见。只输出一个 JSON。',
      '【用户之前的修改要求】'+clip(previous.feedback,400),
      previous.question?'【桃子上次追问，尚无待执行方案】'+clip(previous.question,160):
        '【桃子上一条修改意见，正在等用户确认】'+clip(previous.plan,400),
      ...(kept.length?['【保留项】'+JSON.stringify(kept)]:[]),
      '【当前作品上次实见，之后未执行任何修改】'+clip(previous.target.observed,220),
      '【用户的回复】'+clip(message,600),
      '以最新回复为准。旧建议未执行。用户否定的改法完全作废。只描述这次要动的部分，保留项按属性说“保持现状”，不要重述它的具体取值。用位置、类别称呼对象。',
      '修改意见写 {"answer":"change","plan":"一句话说清完整的新改法"}。仅讨论或叫停写 {"answer":"discuss","reply":"直接回答，不执行"}。只有保留要求写 {"answer":"keep"}。信息不足写 {"answer":"ask","question":"具体问题"}。无关话题写 {"answer":"other"}。',
      ...(previous.plan?['只有明确同意原方案、没有任何新增要求才写 {"answer":"agree"}。']:[]),
    ].join('\n');
    const plan = [
      '以用户原话、明确要保留的内容和最新反馈为准，先核对可见事实。不要预设一定有错。',
      '有可见偏差、妨碍用途的具体问题或用户明确要改时，answer=change。plan 是给用户确认、同意后可直接执行的一句中文，只写怎么改和保留什么。先调整已有元素，无依据不要新增元素或文字。不要复述任务、报文件名或说“最小改动”。',
      '若要求都满足且反馈没指明哪里不好，必须 answer=ask。question 先简短说核对无误的部分，接着只问一个区分方向的问题。不要臆测位置、比例或缺失元素。证据不足也用 ask。',
      medium==='image'?'结合实际使用场景判断视觉层次。图标注意缩小后是否易读，没看到实际尺寸的效果要说明是推测。尊重版式留白、锁定区域和品牌识别特征。只选一个能执行的方向，别在方案里列互斥选项。保留构图时优先用局部明暗、对比和细节解决问题。':'关注与要求有关的姿态、动作和节奏，不能把用户要求去掉的效果重新带入。',
    ].join('');
    return [
      '你是 Foart 里的助手桃子，正在帮用户做' + ({video: '视频', image: '图片'}[medium] || '作品') + '。只输出一个 JSON，不要解释。',
      '',
      ...(!last?.request && page ? ['【页面】' + describePage(page)] : []),
      '【上一个任务】' + describeLast(last),
      !hasPreview ? '本轮没有成品预览，只依据用户描述和记录分析。' : timeline
        ? '附图是同一条成片从开头到接近结尾的12个时间点，逐行从左到右，序号和近似秒数是取样标注。先对照用户想表达的活动和情绪。看特效时比较两个取样点的亮部、范围或位置。每条观察只写一个取样画面，不对全程下结论。没有命中标记就把发力时间作为建议写进 plan，不能当成已知命中时刻。看角色时从支撑与重心、动作轻重、表情、衣饰跟随中挑与反馈最相关的一处，区分主体运动和镜头变化。samples 指出两个具体样本各自可见的差异，不笼统写整段，不推断重复次数。看不清就说明。plan 用秒数定位，写出具体怎么变、如何接回、保留什么。表情修改要有随动作发展的过程。局部修改不要重编整段。不能用分镜补全看不见的动作，不能凭静帧确认节拍与声音同步、逐帧流畅度、精确转场或无缝循环。'
        : medium==='video'
        ? '附图从左到右是上次成片在时长 10%、50%、90% 处的三个画面，比较主体、姿态和构图变化。只看到了三个静帧，未看到中间过程。只描述这三帧可见的变化，不得断言原视频用的是直接切换、渐变或其他转场，也不能声称核实了流畅度、声音或循环接缝。未要求改变的未知项直接省略。'
        : proofSize ? '图1是当前成图，图2是同一成图按比例缩到 '+proofSize+' 像素再放大观察的模拟。'+(proofAssumed?'尺寸为估算，未指定真实显示尺寸。':'')+(proofGrid?'图2仅用同一个图标重复排列为3×3，模拟底色与间距不代表实机，观察相邻边缘和主体是否争抢注意力。不能推断不同符号的区分度，不能把排列当成原图内容或要求。':'')+'先独立判断缩小后还能读出哪些形状，不能把反馈直接写成观察结论。比较关键细节在小尺寸下的可读性，不要把像素放大产生的锯齿当作原图缺陷，也不能声称看过真实页面。'
        : referenceName ? '图1是唯一要调整的作品，图2是同组参考「'+clip(referenceName,100)+'」。两张是不同作品。只对照用户指出的属性，具体说明图1如何向图2靠拢，保留图1的独有内容，图2不动。不要描述成修改前后。observed 只说最影响统一性的一处可见差异，plan 给出一个具体做法，各用一句话，不列举其他物件。'
        : paired ? '图1是当前结果，图2是同一作品修改前的版本。先找与反馈有关的可见差异，分清哪些已改善、哪些没变或变差。只针对图1提出修改。若两版不足以分辨，直接说明。'
        : '附图是上次成图缩略图，结合可见细节对照用户反馈。没有修改前的图，不能声称比较过两个版本。',
      ...(medium==='video' && hasPreview && videoSamples===12 ? [
        ...performanceReview(last,message),
        '对照实际身体结构。只动能确认存在且能活动的部位，不能默认角色有人类的嘴唇、眉毛或手指。眼神或配饰看不清时，不编造变化。用最能看出差别的两个样本定位，避免将取样序号当作视频帧号。若用户说缺少某种动作风格，说明怎样在原有动作中具体体现这种风格，仅仅缩小幅度或重复风格名称不够。',
      ] : []),
      ...(last?.profile&&hasPreview?['图1 '+last.profile]:[]),
      ...(medium==='image'&&hasPreview ? ['讨论画面能否容纳新增元素时，先按该区域的可用空间、明暗和已有内容直接回答，再说明具体摆放方式。区分眼前可见的情况与放入后的推测，未知尺寸时说明成立条件。没有明确冲突时，保留区域外的造型、光效和视觉重心。'] : []),
      ...(hasPreview&&(paired||referenceName)?iconEvidence(comparison,referenceName):[]),
      ...(timeline&&Array.isArray(highlights)&&highlights.length===12&&highlights.every(n=>Number.isFinite(n)&&n>=0&&n<=100)?[
        '按图中编号实测取样画面的亮部占比（近似亮度≥160/255，占全画面的百分比）'+highlights.map((n,i)=>'#'+(i+1)+' '+n+'%').join('、')+'。结合画面挑两个对反馈最有用的取样点，如峰值与衰减。亮部占比不代表火焰总面积、命中或节拍。不能根据亮部减少推断其他内容消失。'
      ]:[]),
      ...(targetName ? ['【本次反馈对象】' + clip(targetName, 100)] : []),
      ...(executed ? ['【本次实际生成描述节选，仅作记录，不能证明画面效果】' + clip(executed, 500)] : []),
      ...(timeline&&last?.motion?[
        '【成片取样，仅用于核对画面】'+last.motion,
        '若用户指出动作僵硬或发力后停住，优先对照相关区间内两个取样的同一部位，区分仍在动和维持姿势的部分。按画面左右描述，不猜角色自身左右。符合原意的定格要保留。建议写清从哪里发力、如何过渡、怎样回到保留的姿势。plan 用 # 加取样序号标位置，系统会转成秒数，不用裸数字。'
      ]:[]),
      ...(kept.length ? ['【已确认保留的要求，最新反馈优先】' + JSON.stringify(kept)] : []),
      ...(revisions.length ? ['【近期修改】' + JSON.stringify(revisions)] : []),
      '结合原始要求、近期修改、实际回执和最新反馈。未确认的建议没执行过。反复未解决要换做法，可建议用户换模型，不能代为切换。',
      talk ? '【之前的对话】\n' + talk : '【之前的对话】无',
      ...(timeline ? ['change 时先写 samples 数组，恰好两项。index 填图上序号 1 到 12，detail 只写这一格眼见的细节，不能写时间、推测、建议或全程结论。'] : hasPreview ? ['change 时先写 observed，只描述当前作品可见事实，不写期望或建议。plan 不重复 observed。'] : []),
      ...(timeline&&last?.windows?[
        '仅在用户要求提前停稳、缩短收势余动且目标是最后一段时，额外输出布尔字段 settleEarlier 为 true。仅要求更有力、换姿势、加动作或更晚停下均不填。',
        '先分清用户想改变什么、哪些只是保留条件。只有明确要把同一套动作整体缩小或放大才选 smaller 或 larger，保留节奏、表情和动作顺序，说明支撑、活动范围和跟随怎样变化。“别加大”“别太小”是幅度限制，不能据此调幅。只换一处动作选 local；整段表演、跨段或声音变化选 whole。',
        '保留原有节奏和表演基础，让角色更生动、有戏、有情绪时选 enrich。区分必须保持的运动和仍然自由的身体部位。先从原片找最空的一段，根据角色此刻的心情自主构思一个合情境的小反应。让观众读得出心情如何变化。新反应与主体错开起落，写明这一段内看得见的变化过程和释放，不能换个姿势就一直等到主体回位。支撑物只作支撑，不额外引入互动对象。缩小到预览尺寸，去掉形容词，若只剩原来的起伏、偏头或多笑一点就重新设计。把新表演放在 plan 第一句，后面简述不变项。换动作时分清旧动作和需要保留的部分，避免新旧同时演。',
        '原提示词的动作时间轴（仅用于定位文字，不是成片证据）：'+clip(last.actionText||'',1500),
        'local 必填 component。按本次用户真正要求改变的部分选择：只改视线、表情或面部状态填 acting；只改肢体、头部姿态或道具动作填 motion；两者都要改填 mixed。用来定位时刻或要求保留的动作不算改动。',
        'acting 或 mixed 先填 stateLink，按“本段改后结束状态 → 原稿下一段表情动词及它的终态”写一句事实，再据此填 nextCue。下一段动词要达到的状态若本段已实现，再执行该动词就得先反向变化，此时必须选 continue。即使用户说后半段不变，也应保留其终态和时机，plan 用持续状态衔接。只有下一段表情独立、无下一段或明确要求逐字保留才选 keep。',
        '局部 plan 忠实描述用户要求的可见结果。若用户纠正某个状态，不自行添加会削弱它的相反趋势、程度变化或短暂例外；保留原情绪时用不冲突的其他细节表现。只写新的正向状态，避免在方案里重复被取消的表现。写清改动在动作中何时开始、保持到哪一刻，以及仍要保留的动作。要求持续的状态从动作起始就可见，不能改成结束时才发生。视线要写眼睛如何朝向目标，道具名称和位置以本次用户指认和画面为准。',
        '只改某一下时先选 local 和唯一的 phrase，再从该行选两个不同的 index 核对画面。重复动作要区分先后。不要跨行选图。看不清就 ask，不扩大修改。plan 只写改法，不写编号。每段允许的样本如下。\n'+
          last.windows.map(({phrase,samples},i,all)=>{
            const ids=[...(i===0?[1]:[]),...samples,...(i===all.length-1?[12]:[])];
            return 'phrase='+phrase+' 仅可选 index '+ids.join('、');
          }).join('\n'),
      ]:[]),
      ...(previous ? ['【用户之前的修改要求】' + clip(previous.feedback, 400), previous.question ? '【桃子上次追问，尚无待执行方案】' + clip(previous.question, 160) : '【桃子上一条修改意见，正在等用户确认】' + clip(previous.plan, 400), '【用户的回复】' + clip(message, 600)]
        : wantPlan ? ['【用户对刚做好的成品说】' + clip(message, 600)] : []),
      '',
      '用户只要求保留写 keep。用户只想了解效果、明确暂停或不想执行时写 discuss，在 reply 里直接回答或确认暂停。',
      ...(previous ? [previous.question ? '根据追问和回答补全改法。尚无待执行方案，禁止 agree。' : '仅明确同意原方案且没有任何新意见时写 agree。否定或补充要求时写 change，整合成完整新方案。', '无关的新话题写 other。'] : []),
      plan,
      '只输出对应的字段，省略空字段。change 可附 next 数组，给出用户可能追加的要求，每条最多12字，不重复方案或声称已改好。',
      '{"answer":"change|ask|keep|discuss' + (previous ? (previous.question?'|other':'|agree|other') : '') + '",'+
        (timeline&&last?.windows?'"scope":"local|smaller|larger|whole|enrich","phrase":"仅local填整数","component":"acting|motion|mixed","stateLink":"表情衔接依据","nextCue":"continue|keep",':'')+
        (timeline?'"samples":[{"index":1,"detail":"这一格的可见事实"},{"index":2,"detail":"另一格的可见事实"}],':hasPreview?'"observed":"仅change，当前事实",':'')+
        '"question":"仅ask","plan":"仅change","reply":"仅discuss"}',
    ].join('\n');
  }
  // Sample labels refer to the rendered clock (e.g. 56 frames), while the
  // author works on a nominal clock (e.g. 2s). Use the worker's anchor math.
  function performanceWindows(prompt,seconds,times){
    if(!(seconds>=1&&seconds<=8)||times?.length!==12||!times.every((t,i)=>Number.isFinite(t)&&(!i||t>times[i-1])))return;
    const frames=17*Math.ceil((Math.round(seconds*24)-5)/17)+5;
    // The media preview seeks to duration minus 1 ms. Its two-decimal
    // labels alone can fall on the other side of a frame boundary.
    const seek=j=>(frames/24-.001)*j/11;
    if(times[0]!==0||times.some((t,j)=>Math.abs(t-seek(j))>.01))return;
    const rows=Array.from(String(prompt).split('【环境声音】')[0].matchAll(/(\d+(?:\.\d+)?)–(\d+(?:\.\d+)?)秒：/g));
    if(!rows.length||rows.length>8||+rows.at(-1)[2]!==seconds||
        rows.some((r,i)=>+r[1]!==+(rows[i-1]?.[2]||0)||+r[2]<=+r[1]))return;
    const anchor=t=>{
      const pos=t*(frames-1)/seconds,base=Math.floor(pos);
      return pos-base===.5?base+base%2:Math.round(pos);
    };
    return rows.map((r,i)=>{
      const lo=anchor(+r[1]),hi=anchor(+r[2]);
      const samples=times.flatMap((_,j)=>{
        const frame=Math.floor(seek(j)*24);
        return frame>lo&&frame<hi?[j+1]:[];
      });
      return {phrase:i+1,lo,hi,samples};
    });
  }
  function performanceChange(scope,plan){
    if(scope?.kind==='enrich')return '保留原片节奏，丰富表演。'+plan;
    if(scope?.kind==='local'){
      const field=scope.actingOnly?'\n仅改表情和视线，沿用原肢体动作。':'';
      const link=scope.carryActing?'\n同步理顺相邻表情的状态衔接。':'';
      return '只改第'+scope.phrase+'段，'+plan+field+link+'\n只改目标动作的描述，开头同步消除冲突，整段连续生成。';
    }
    if(scope?.kind==='smaller'||scope?.kind==='larger')
      return '只改整体动作幅度，'+(scope.kind==='smaller'?'收小':'放大')+'。保留原动作顺序和节奏。'+plan+
        (scope.evidence?'\n成片取样观察（仅供核对动作，非新时间轴）：'+scope.evidence:'');
    return plan;
  }
  function parseChange(text,sampleTimes,gesture,windows) {
    const raw = String(text || ''), start = raw.indexOf('{'), end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    let data; try {data = JSON.parse(raw.slice(start, end + 1));} catch {return null;}
    if (!data || typeof data !== 'object') return null;
    // Bind observations to the actual sampled timestamps, never model-supplied seconds.
    if(gesture&&data.answer==='change'){
      data.plan=gesture.parse(data.gesture,data.samples);
      if(!data.plan)return {answer:'discuss',reply:'还不能把方向和停顿可靠地对到一个动作段，原片已保留。'};
    }
    let scope;
    if(windows&&!gesture&&data.answer==='change'){
      const ask={answer:'ask',question:'想改的是哪一下，还是整段动作的幅度？原片已保留。'};
      if(data.scope==='local'){
        const w=windows.find(row=>row.phrase===data.phrase);
        if(!w||w.hi-w.lo<4||data.samples?.length!==2||
            !Array.isArray(data.samples)||!data.samples.some(s=>w.samples.includes(s?.index))||
            !data.samples.every(s=>s?.index===1&&w.lo===0||s?.index===12&&w===windows.at(-1)||w.samples.includes(s?.index)))return ask;
        scope={kind:'local',...w};
        if(data.component==='acting')scope.actingOnly=true;
        if(w!==windows.at(-1)){
          if(scope.actingOnly||data.component==='mixed'){
            if(data.nextCue==='continue')scope.carryActing=true;
            else if(data.nextCue!=='keep')return {answer:'ask',question:'下一段要延续修改后的表情，还是保留原来的表情变化？'};
          }else if(data.carryActing===true)scope.carryActing=true;
          if(scope.carryActing)scope.continuationEnd=windows[windows.indexOf(w)+1].hi;
        }
        if(data.settleEarlier===true&&w===windows.at(-1))scope.settleEarlier=true;
      }else if(data.scope==='enrich'&&windows.length){
        scope={kind:'enrich',lo:windows[0].lo,hi:windows.at(-1).hi};
      }else if(['smaller','larger','whole'].includes(data.scope))scope={kind:data.scope};
      else return ask;
    }
    if(scope)delete data.observed;
    if(sampleTimes?.length===12&&Array.isArray(data.samples)){
      const rows=data.samples;
      delete data.observed;
      if(rows.length===2&&rows[0]?.index!==rows[1]?.index&&rows.every(row=>Number.isInteger(row?.index)&&row.index>=1&&row.index<=12&&Number.isFinite(sampleTimes[row.index-1])&&typeof row.detail==='string'&&row.detail.trim())){
        // Bind the review to the two observations used to design the
        // reaction. These are sampling hints, never edit boundaries.
        if(scope?.kind==='enrich'){
          scope.reviewAt=rows.map(row=>Math.floor((windows.at(-1).hi+1-.024)*(row.index-1)/11)).sort((a,b)=>a-b);
          scope.actingOnly=data.component==='acting';
        }
        data.observed=rows.map(row=>sampleTimes[row.index-1].toFixed(2)+'秒，'+clip(row.detail,90).replace(/[。\s]+$/,'')).join('。')+'。';
      }
    }
    if(['local','enrich'].includes(scope?.kind)&&!data.observed)return {answer:'ask',question:'没能从取样中确认这一处动作，请指出要改的时刻。原片已保留。'};
    if(scope?.kind==='larger'||scope?.kind==='smaller'){
      if(!data.observed)return {answer:'ask',question:'未能核对成片动作。请指出希望调整幅度的动作，原片已保留。'};
      scope.evidence=data.observed;
    }
    return {answer: ['agree', 'resume', 'explain', 'change', 'other', 'keep', 'ask', 'discuss'].includes(data.answer) ? data.answer : '', plan: clip(data.plan, 400),
      ...(scope?{scope}:{}),
      ...(typeof data.observed==='string'?{observed:clip(data.observed,220)}:{}),
      ...(['discuss','explain'].includes(data.answer)&&typeof data.reply==='string'?{reply:clip(data.reply,400)}:{}),
      ...(data.answer==='ask'&&typeof data.question==='string'?{question:clip(data.question,160)}:{}),
      next: Array.isArray(data.next) ? data.next.map(item => clip(item, 24)).filter(item => item.length > 1).slice(0, 3) : []};
  }
  return Object.freeze({characterDiagnosis, buildQuestion, parseReading, describePage, describeLast, wantsRating, wantsDiagnosis, delegatesCopy, compareMethods, imageProfile, drawingIntent, drawingCapability, editDrawing, shadeRim, shadeCenter, effectObservation, buildRatingQuestion, ratingReply, readRating, timingEdit, cornerAlpha, versionEdit, restoreRegion, alternativePlan, iconSample, iconComparison, artworkCritique, iconProofSettings, buildChangeQuestion, performanceWindows, performanceChange, parseChange});
});
