// 桃子的「整套动画特效」回合（2026-11-30）。用户把需求文档 + PSD（+ 参考工程）给桃子，说一句「按文档做全套动画特效」：
//   1. 倍率：按依据判断，依据打架才问一句
//   2. 一次模型调用写清单（foart-set-plan.js），清单发在对话里，报要生成多少段
//   3. 用户说开始 → 软件照清单逐项做（foart-set-runner.js），不再调模型；做完报告 + 打包下载
// 这里只管对话怎么走；模型调用、发消息、取文件都由桃子（xiaotao-art-agent.js）传进来，所以能单独测。
//   const turn = FoartSetTurn.create(host)
//   await turn.handle(message)  ->  null（不是这件事，交回桃子）| true（已处理）
//   host = { uploads(), ask(text) -> 模型的回答, say(text), user(text), clearUploads(), makers(options) -> env, save(name, bytes), busy(on) }
;(function (root) {
  'use strict'
  const WANTS = /(?:整套|全套|一整套|全部|所有)[^。！？\n]{0,14}(?:动画|动效|特效)|按(?:这份|这个)?(?:美术)?(?:需求)?(?:文档|策划案)[^。！？\n]{0,12}(?:做|制作|出|生成)/
  const GO = /^(?:好的?|可以|行|嗯|是的?|对|确认|开始|开工|做吧|开始吧|开始做|就这样|没问题|ok)[。.!！\s]*$/i
  const NO_CHARACTER = /(?:不做|别做|不要|不用做?|跳过|先不做?|去掉)[^。！？\n]{0,6}(?:角色|人物)|(?:角色|人物)[^。！？\n]{0,10}(?:不做|别做|不要|不用|跳过|先不做?|去掉)/
  const ONLY_EFFECTS = /只(?:做|要|跑|看)[^。！？\n]{0,6}特效/
  const STOP = /^(?:不做了?|取消|算了|先不做|停|不用了)[。.!！\s]*$/
  const extOf = (name) => (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || ''
  const baseOf = (name) => String(name || '').replace(/\.[^.]+$/, '')

  /** 只存不压的 zip（工程文件本身已经是压过的图）。files: [{ name, bytes }] */
  function zipStore(files) {
    const crcTable = zipStore.table || (zipStore.table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 }))
    const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
    const parts = [], central = []; let offset = 0
    const head = (sig, fields) => { const b = new Uint8Array(4 + fields.reduce((s, f) => s + f[1], 0)), v = new DataView(b.buffer); v.setUint32(0, sig, true); let at = 4; for (const [value, size] of fields) { size === 2 ? v.setUint16(at, value, true) : v.setUint32(at, value >>> 0, true); at += size } return b }
    for (const file of files) {
      const name = new TextEncoder().encode(file.name), data = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes), sum = crc(data)
      const local = head(0x04034b50, [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [sum, 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]])
      central.push(head(0x02014b50, [[20, 2], [20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [sum, 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), name)
      parts.push(local, name, data); offset += local.length + name.length + data.length
    }
    const dirSize = central.reduce((s, b) => s + b.length, 0)
    const end = head(0x06054b50, [[0, 2], [0, 2], [files.length, 2], [files.length, 2], [dirSize, 4], [offset, 4], [0, 2]])
    const out = new Uint8Array(offset + dirSize + end.length); let at = 0
    for (const b of [...parts, ...central, end]) { out.set(b, at); at += b.length }
    return out
  }

  function create(host) {
    let job = null
    const P = () => root.FoartSetPlan, R = () => root.FoartSetRunner
    const finish = (text) => { job = null; host.say(text); return true }

    function gather() {
      const all = host.uploads() || []
      const docs = all.filter((u) => extOf(u.name) === 'docx' && u.summary), psds = all.filter((u) => /^ps[db]$/.test(extOf(u.name)) && u.psd)
      const spines = all.filter((u) => extOf(u.name) === 'json' && u.projectKind === 'spine')
      return { docs, psds, spines, all }
    }
    async function plan() {
      const { docs, psds, reference, scale } = job
      const docText = docs.map((d) => String(d.summary).replace(/^Word 文档[^\n]*\n/, '')).join('\n')
      // 一个 PSD 问一次：模型一次回答只有两千来个 token，整份文档的清单一次写不完（线上实测：超长的回答整条作废）。
      // 每次只带这一个 PSD 的图层，并告诉它前面已经排了哪些工程，不重复。
      const parsed = { items: [], skipped: [] }, errors = []
      host.busy(true)
      // 题材先看图定下来：只凭图层名猜会猜错（线上实测：糖果游戏里有图层叫 Syringe，模型就排出了「医疗十字纹」「淡蓝药液」）。
      if (job.theme === undefined) {
        job.theme = ''
        try {
          const main = psds.find((p) => /主|main/i.test(p.name)) || psds[0]
          const shot = typeof host.screen === 'function' ? await host.screen(main.psd) : ''
          if (shot) {
            host.progress?.('正在看主界面，定题材和纹样')
            const reply = String(await host.ask('这是一款游戏的主界面。请只用一行回答，格式：题材 | 纹样1; 纹样2; 纹样3; 纹样4 | 颜色。' +
              '题材用中文几个字。纹样用英文短语，写这个画面自己有的花纹和质感（例如 candy stripe pattern, lollipop swirl pattern, sugar crystal grains, glossy jelly highlight），不要写完整的实物。颜色用英文写这个画面里最主要的 4 种颜色，要有冷有暖（例如 candy pink, sky blue, warm gold, fresh green），不要只写一种。只输出这一行。', [shot]) || '').trim().split(/\r?\n/).find((line) => line.includes('|')) || ''
            // 模型有时在颜色之间也用 |，或前面多说一句：有三段以上就收，多出来的并进颜色里（正式站实测：改问 4 种颜色后整行被判不合格，题材丢了）
            const cut = reply.split('|').map((part) => part.trim()).filter(Boolean)
            if (cut.length >= 3) job.theme = [cut[0].split(/[:：]/).pop().trim(), cut[1], cut.slice(2).join(', ')].join(' | ').slice(0, 300)
          }
        } catch { job.theme = '' }
        if (!job) return true
      }
      for (const [index, one] of psds.entries()) {
        const part = psds.length < 2 ? '' : '这次只写用到「' + one.name + '」的项（共 ' + psds.length + ' 个 PSD，这是第 ' + (index + 1) + ' 个）。' +
          '只排画在这个 PSD 里的界面：文档里属于别的界面的条目（大奖、总结算、转场各有自己的 PSD）留给那个 PSD，不要拿这个 PSD 的图层去凑；弹窗要把它那个组里的角色、标题、底光图层都列上；标着（隐）的同级组若是同一个弹窗的另一档（mega、super），也各排一项。' +
          (index ? '不用 PSD 的通用项前面已经写过，这次不写。' : '不用 PSD 的通用项（如图标消除）也写在这次。') +
          (parsed.items.length ? '已经排好的工程名，不要重复：' + parsed.items.map((item) => item.project).join('、') : '')
        if (psds.length > 1) host.progress?.('正在排清单（' + (index + 1) + ' / ' + psds.length + '）：' + one.name)
        const request = P().planRequest({ request: job.request, doc: docText, reference, scale, part, theme: job.theme, psds: [{ name: one.name, doc: one.psd, width: one.psd.width, height: one.psd.height }] })
        try {
          // 在线模型偶尔一次不返回（正式站实测：五个 PSD 里两个「这次没有返回结果，本次未扣费」，大奖弹窗和免费界面整块没排上）：再问一次
          let reply
          try { reply = await host.ask(request) } catch (error) { if (!job) throw error; reply = await host.ask(request) }
          const got = P().parsePlanText(reply)
          for (const item of got.items) if (!parsed.items.some((had) => had.project === item.project)) parsed.items.push({ ...item, id: 'item' + (parsed.items.length + 1) })
          parsed.skipped.push(...got.skipped)
        } catch (error) { errors.push(one.name + '：' + String(error?.message || error)) }
        if (!job) return true                                             // stopped while asking
      }
      host.busy(false)
      if (!parsed.items.length && errors.length) return finish('清单没有写出来：' + errors[0].replace(/^[^：]*：/, '') + '。没有开始制作。')
      const known = { psds: Object.fromEntries(psds.map((p) => [p.name, p.psd.layers.map((l) => l.path)])) }
      const checked = P().checkPlan(parsed, known)
      // items that cannot be carried out are left out and named; the rest can still be made
      const good = checked.items.filter((item) => !checked.problems.some((line) => line.includes('「' + item.name + '」')))
      if (!good.length) return finish('模型写的清单用不了：' + (checked.problems.slice(0, 4).join('；') || '没有读到任何一项') + '。请再说一次，或把要求说具体一点。')
      job.items = good; job.stage = 'ready'
      const dropped = checked.items.length - good.length
      host.say((job.theme ? '题材和纹样（看主界面定的）：' + job.theme + '\n' : '') + P().describePlan({ ...checked, items: good }, scale) + (dropped ? '\n有 ' + dropped + ' 项写得不能照做，先不做：' + checked.problems.slice(0, 3).join('；') : '') +
        (errors.length ? '\n这几个 PSD 的清单没有写出来，先不做：' + errors.join('；') : '') +
        '\n\n每一项做成一个 Spine 工程（PNG 图集），做完会放进真实界面自检，能修的自动修。特效和角色视频按实际生成次数结算。要现在开始吗？')
      return true
    }
    // 写清单的模型看不到图，角色动作的英文是它猜的（实跑：把蓝色小恐龙写成 girl，视频就画成了真人）。
    // 所以真要生成角色视频之前，让在线模型看着这张角色图，把动作重写成一句只说图里有的东西的英文。看不了图就返回空，用原来那句。
    const look = async (dataUrl, intent) => {
      try {
        const reply = String(await host.ask('这是游戏里的一张角色图。请写一句英文，给视频生成模型用，让图里的角色做这个动作：' + String(intent).slice(0, 300) +
          '\n要求：按你在图里真实看到的样子称呼角色和道具（几个角色、什么颜色、什么动物或物件）；不要添加图里没有的人物、动物或道具；只写动作、幅度和节奏；30 个单词以内；只输出这一句英文，不要解释。', [dataUrl]) || '').trim().replace(/^["'“]+|["'”]+$/g, '')
        return reply.length >= 12 && reply.length <= 400 && !/[㐀-鿿]/.test(reply) ? reply.replace(/\s+/g, ' ') : ''
      } catch { return '' }
    }
    // 特效也一样：清单里那一句是没看图写的（实跑：「图标中奖」做成了一枚大美元金币，还有自己编的 Free SPIN 字样）。
    // seeEffect：看着要围的那张图，把描述重写成只讲光效的一句英文。judgeEffect：看做出来的三帧，跑题就说原因（空 = 没毛病）。
    const seeEffect = async (dataUrl, intent) => {
      try {
        const reply = String(await host.ask('这是游戏里的一个画面元素。' + (job?.theme ? '这款游戏的题材、纹样和几种主要颜色：' + job.theme + '。' : '') + '要围着它做一层特效，这一层要画的是：' + String(intent).slice(0, 300) +
          '\n请把这句改写成一句给特效生成模型用的英文。必须保留这一层原本要画的东西（它是光帘就还是光帘，是纹样、颗粒、光焰、冲击波就还是那个），不要改成别的效果，也不要都写成一圈柔光；' +
          STYLE + '；颜色以图里这个元素自己的颜色为主（红苹果就是红和金，蓝按钮就是蓝和白），再从这款游戏的几种颜色里配一种，不要每个特效都写成同一种颜色；把形状写成贴着或围着它的轮廓；纹样写成花纹和质感，不要写成完整的实物；只写要画什么，不要用 no、without 这类否定说法；40 个单词以内；只输出这一句英文，不要解释。', [dataUrl]) || '').trim().replace(/^["'“]+|["'”]+$/g, '')
          .replace(/,?\s*\b(?:no|without)\b[^,.;]*/gi, '')                          // 模型还是爱加一句 no solid shapes：生成模型看到 no X 反而会画 X
        return reply.length >= 12 && reply.length <= 500 && !/[㐀-鿿]/.test(reply) ? reply.replace(/\s+/g, ' ') : ''
      } catch { return '' }
    }
    // 2026-12-01 用户看了「每层都写成发光」的那一版：「也不能全是这样的曝光叠加处理」。实体就写成实体，光才写成光，白只留给小高光。
    const STYLE = '这一层画的若是实体（颗粒、碎片、果冻、彩纸、金币），就写成有颜色有质感的实体：颜色饱和、有明暗和小高光、小而多、大小不一、疏密有致，形状取自这款游戏的题材（糖果游戏就是糖粒、糖纸碎片、小星星、小爱心），不要都画成一样的小圆点；画的若是光（光晕、流光、放射光、光环），才写成发光，亮度适中、带这款游戏的颜色；不管哪种，白色只用在很小的高光上，不要大面积曝光发白，也不要一大块东西盖在正中间'
    // 两个候选各三帧，让模型挑更好看的：返回 0 或 1（看不了图、答得不明白就用第一个）
    const pickEffect = async (sheets, intent) => {
      try {
        const reply = String(await host.ask('这是同一层游戏特效的两个候选，每张图是一个候选的三帧（从左到右），第一张图是候选 1，第二张图是候选 2。这一层的要求是：' + String(intent).slice(0, 300) +
          '\n请挑更好看的一个：颜色饱满有质感、干净、层次好；没有大面积曝光发白；没有文字和要求之外的实物；正中间没有被一大块东西盖住。只回答 1 或 2。', sheets.slice(0, 2)) || '')
        const m = /[12]/.exec(reply)
        return m && m[0] === '2' ? 1 : 0
      } catch { return 0 }
    }
    const judgeEffect = async (dataUrl, intent, element = '') => {
      try {
        // 围着一张图做的特效，帧里带着那张图本身：把原图也给它看，原图上本来就有的字和图案不算毛病（实测：把图层自己的 Free SPIN 字当成了跑题）
        // 线上再测：说了「文字和图案不算」，它又把爱心图标自己的轮廓当成了多出来的物体，所以把「它本身」也写明
        const reply = String(await host.ask((element ? '第一张图是游戏里原有的元素。它本身（它的形状、轮廓、上面本来就有的文字和图案）出现在特效帧里是正常的，不算问题。第二张图' : '这') + '是一段做好的游戏特效里的三帧（从左到右）。它的要求是：' + String(intent).slice(0, 300) +
          '\n请检查五条：画面里有没有出现文字、字母或数字；有没有出现要求里没提到的具体物体（钱币、徽章、人物、道具、图标）；正中间有没有一大块实心的东西把中心整个盖住（特效是围着中间的图标放的，中心要留给图标）；是不是大面积曝光发白、看不出颜色；几帧之间围着图标的那圈光或线有没有变形、歪斜、一会儿鼓出来一会儿凹进去（光可以变亮变暗，形状不该晃）。都没有就只回答 OK；有任何一条就回答 REDO：再加一句中文原因。', element ? [element, dataUrl] : [dataUrl]) || '').trim()
        return /^REDO/i.test(reply) ? (reply.replace(/^REDO[:：\s]*/i, '').slice(0, 40) || '和要求不符') : ''
      } catch { return '' }
    }
    async function runAll() {
      const { items, psds, scale } = job, files = []
      // 做完一项存一项：整套要一两个小时，只在最后打包下载的话，中途断了就全没了，下载还要人去点确认（用户 2026-12-02：
      // 「直接存入指定的仓库不就好了」）。仓库接不上（没连文件夹 / 没授权）就照旧最后打包。
      const stamp = (() => { const d = new Date(), two = (n) => String(n).padStart(2, '0'); return two(d.getMonth() + 1) + two(d.getDate()) + '_' + two(d.getHours()) + two(d.getMinutes()) })()
      const setName = baseOf(job.docs[0]?.name || psds[0]?.name || '动画特效').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) + '_动画特效_' + stamp
      const stored = [], unsaved = []
      let storing = Promise.resolve(), storeWhy = ''
      // 这一套的清单也放进同一个文件夹（用户 2026-12-02：「包括规划其实也是可以的。同项目都放一个文件夹里都行了」）：
      // 开跑时就写下去，中途断了也知道原来要做什么；做完再补一份结果。
      const note = (name, text) => {
        if (typeof host.store !== 'function') return
        storing = storing.then(async () => { try { await host.store([setName], [{ name, bytes: new TextEncoder().encode(text) }]) } catch { /* 清单存不进去不影响制作 */ } })
      }
      const planText = () => [
        job.theme ? '题材和纹样：' + job.theme : '',
        P().describePlan({ items, problems: [] }, scale), '',
        ...items.map((item, i) => [(i + 1) + '. ' + item.name + ' → ' + item.project + (item.psd ? '（' + item.psd + '）' : ''),
          item.source && item.source.length ? '   图层：' + item.source.join('；') : '',
          ...(item.layers || []).map((l) => '   层 ' + l.name + '：' + (l.make === 'sweep' ? '扫光' : (l.loop ? '循环' : '一次') + (l.seconds ? ' ' + l.seconds + ' 秒' : '')) + (l.around ? ' @' + l.around : '') + (l.description ? '　' + l.description : '')),
          ...(item.actions || []).map((act) => '   动作 ' + act.name + '：' + act.seconds + ' 秒' + (act.loop ? ' 循环' : '') + (act.on ? ' @' + act.on : '') + (act.description ? '　' + act.description : '')),
        ].filter(Boolean).join('\n')),
      ].filter((line) => line !== '').join('\n')
      note('制作清单.txt', planText())
      const keep = (project) => {
        const mine = files.filter((file) => file.name.startsWith(project + '/'))
        if (!mine.length) return
        if (typeof host.store !== 'function') { unsaved.push(project); return }
        storing = storing.then(async () => {
          let got = null
          try { got = await host.store([setName, project], mine.map((file) => ({ name: file.name.slice(project.length + 1), bytes: file.bytes }))) } catch (error) { got = { ok: false, error: String(error?.message || error) } }
          if (got?.ok) stored.push(project); else { unsaved.push(project); storeWhy = storeWhy || got?.reason || got?.error || '' }
        })
      }
      job.stage = 'run'; job.abort = typeof AbortController === 'function' ? new AbortController() : null
      host.busy(true)
      host.say('开始做，共 ' + items.length + ' 项。中途可以点停止，做完的不会丢。')
      let result
      try {
        const env = host.makers({ psds: Object.fromEntries(psds.map((p) => [p.name, p.psd])), divide: scale.divide, signal: job.abort?.signal,
          // polishEffect（把短描述改写成讲究的长句）先不交给制作：改写出来的几版，用户看了都说丑；他说好看的是清单里那种一句话说完整的短描述
          look, seeEffect, judgeEffect, pickEffect,
          say: (text) => host.progress?.(text), write: async (project, name, data) => { files.push({ name: project + '/' + name, bytes: typeof data === 'string' ? new TextEncoder().encode(data) : data }) } })
        result = await R().run(items, env, { signal: job.abort?.signal, onItem: (e) => { if (e.stage === 'done') { keep(e.item.project); host.progress?.('（' + (e.index + 1) + ' / ' + e.total + '）' + e.item.name + ' 做好了') } } })
      } catch (error) { host.busy(false); return finish('制作中断了：' + String(error?.message || error)) }
      note('制作结果.txt', '共 ' + items.length + ' 项：' + result.done.length + ' 项成功' + (result.failed.length ? '，' + result.failed.length + ' 项没做出来' : '') + '\n' + R().report(result))
      await storing
      host.busy(false)
      let saved = ''
      if (stored.length) saved = '\n\n已存进仓库的文件夹「' + setName + '」：' + stored.length + ' 个工程，一个工程一个子文件夹，制作清单和结果说明也在里面。'
      // 没存进仓库的（仓库没连文件夹、没授权、写入出错）照旧打包下载，不让结果丢
      const loose = unsaved.length ? files.filter((file) => unsaved.includes(file.name.split('/')[0])) : []
      if (stored.length && loose.length) saved += '\n另有 ' + unsaved.length + ' 个没存进去' + (storeWhy === 'permission' ? '（仓库需要恢复授权）' : '') + '，改成打包下载。'
      if (loose.length) {
        const files = loose
        const name = 'foart_' + (baseOf(job.docs[0]?.name || psds[0]?.name || '动画特效').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)) + '_动画特效.zip'
        try { await host.save(name, zipStore(files)); saved += '\n\n已打包：' + name + '（' + new Set(files.map((file) => file.name.split('/')[0])).size + ' 个工程，' + files.length + ' 个文件）' + (stored.length ? '' : storeWhy === 'disconnected' ? '。在仓库里连接一个本地文件夹后，下次会做完一项就直接存进去，不用再下载。' : storeWhy === 'permission' ? '。仓库需要恢复授权，授权后下次会直接存进去。' : '') } catch (error) { saved += '\n\n打包没有成功：' + String(error?.message || error) }
      }
      return finish('整套做完了：' + result.done.length + ' 项成功' + (result.failed.length ? '，' + result.failed.length + ' 项没做出来' : '') + '。\n' + R().report(result) + saved)
    }

    /** 一条用户消息。不是这件事返回 null。 */
    async function handle(message) {
      const text = String(message || '').trim()
      if (!P() || !R() || !text) return null
      if (job?.stage === 'run') return null
      if (job?.stage === 'scale') {
        // 「按文件名 / 2 倍 / 756」「按文档 / 720 / 2.1」「原大」；说别的事就放下这件事
        const m = /(\d{3,4})/.exec(text), width = job.psds[0].psd.width, times = /(\d(?:\.\d+)?)\s*倍/.exec(text) || /[÷/]\s*(\d(?:\.\d+)?)/.exec(text)
        let divide = 0
        if (times) divide = Number(times[1])
        else if (m && Number(m[1]) <= width) divide = Math.round(width / Number(m[1]) * 1000) / 1000
        else if (/原大|不缩|1\s*倍/.test(text)) divide = 1
        else if (/文件名/.test(text)) divide = job.scale.divide
        else if (/文档/.test(text)) divide = job.scale.other || job.scale.divide
        if (!(divide >= 1 && divide <= 4)) { job = null; return null }
        host.user(text)
        job.scale = { divide, width: Math.round(width / divide), height: Math.round(job.psds[0].psd.height / divide), sure: true, reasons: ['你定的'] }
        return plan()
      }
      if (job?.stage === 'ready') {
        if (GO.test(text)) { host.user(text); return runAll() }
        if (STOP.test(text)) { host.user(text); return finish('好，这套先不做。') }
        // 清单排好后先去掉一部分再做（用户 2026-12-01 对着清单说：「角色这次就别做了。我就想看下全套特效做的效果」）
        const noCharacter = NO_CHARACTER.test(text), onlyEffects = ONLY_EFFECTS.test(text)
        if (noCharacter || onlyEffects) {
          host.user(text)
          const before = job.items.length
          job.items = job.items.filter((item) => item.kind !== 'character' && (!onlyEffects || ['effect', 'sweep', 'popup', 'transition'].includes(item.kind)))
            .map((item) => ({ ...item, actions: [] }))                         // 弹窗、转场里的角色不动，其余照做
          if (!job.items.length) return finish('去掉之后清单里没有要做的了，这套先不做。')
          host.say('好，' + (onlyEffects ? '这次只做特效、扫光和弹窗，角色不动' : '角色这次不做，弹窗里的角色也不动') + '，去掉了 ' + (before - job.items.length) + ' 项。\n' +
            P().describePlan({ items: job.items, problems: [] }, job.scale) + '\n要现在开始吗？')
          return true
        }
        job = null          // anything else is a new request: back to 桃子
        return null
      }
      if (!WANTS.test(text)) return null
      const found = gather()
      // 什么都没给、只说了要做整套：告诉他要给什么、接下来会怎么做（不让它掉到普通对话里被答成做不了或乱答）
      if (!found.psds.length && !found.docs.length && /(?:整套|全套|一整套)[^。！？\n]{0,14}(?:动画|动效|特效)/.test(text)) {
        host.user(text)
        host.say('可以做。把这款游戏的需求文档（Word）和 PSD（主界面、图标、弹窗、转场）拖进来，有参考的 Spine 工程也一起给我，然后说一句「按文档做全套动画特效」。' +
          '\n我会先看主界面定题材和纹样，排出一张清单给你确认；你说开始后逐项去做：图标动作、每个特效分几层去生成并挑好的那个、角色动作生成后抠图、弹窗进场循环退场，' +
          '每一项做成一个 Spine 工程（PNG 预乘图集），做完放进真实界面自检，最后打成一个包。特效和角色视频按实际生成次数结算。')
        return true
      }
      if (!found.psds.length) { if (!found.docs.length) return null; host.user(text); host.say('需求文档读到了，还需要这款游戏的 PSD（界面、图标、弹窗），有参考的 Spine 工程也一起给我。'); host.clearUploads?.(true); return true }
      host.user(text)
      const reference = found.spines.map((s) => P().referenceBreakdown(s.text || '', baseOf(s.name)).text).filter(Boolean).join('\n') || found.spines.map((s) => String(s.summary || '').split('逐层：\n')[1] || '').filter(Boolean).join('\n')
      const docText = found.docs.map((d) => d.summary).join('\n')
      const scale = P().judgeScale({ psds: found.psds.map((p) => ({ name: p.name, width: p.psd.width, height: p.psd.height })), docText })
      job = { stage: 'plan', request: text, docs: found.docs, psds: found.psds, reference, scale }
      host.clearUploads?.()
      if (!scale.sure) {
        const other = /PSD ÷ ([\d.]+)（宽 \d+）。按哪个出/.exec(scale.question || '')
        if (other) job.scale = { ...scale, other: Number(other[1]) }
        job.stage = 'scale'; host.say(scale.question)
        return true
      }
      return plan()
    }
    return { handle, stage: () => job?.stage || '', stop: () => { job?.abort?.abort() }, reset: () => { job = null } }
  }

  const api = Object.freeze({ create, zipStore, WANTS })
  if (typeof module === 'object' && module.exports) module.exports = api
  root.FoartSetTurn = api
})(typeof window === 'undefined' ? globalThis : window)
