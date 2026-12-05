// 帮助 · 快捷键 (2026-12-06, Dylan: 导出下面加帮助按钮，点开看到所有版块的快捷键).
//
// Every row below was read off the key handler that really runs it (file named in the
// comment over each group), not written from memory. When a handler changes, change its row.
// The rail button itself is drawn by novaflow-brand-runtime.js (same writer as 仓库 / 导出,
// so it looks the same from the first frame); this file owns the list and the dialog.
//
// window.NovaFlowShortcutHelp = { open(section?), close(), isOpen(), section(), list(section?), text(section?) }
;(function () {
  'use strict'
  const root = window
  if (root.NovaFlowShortcutHelp) return

  // [keys, what it does]; keys separated by " / " are alternatives.
  const SECTIONS = [
    { id: 'general', label: '通用', groups: [
      { title: '所有版块', rows: [
        ['Esc', '关闭弹框、下拉菜单；退出正在用的笔刷 / 钢笔 / 蒙版工具'],
        ['Ctrl+A', '在数字框里：选中整个数字，方便直接改'],
        ['Enter', '数字框、名字框：确认输入']
      ] },
      { title: '桃子（右侧对话）', rows: [ // xiaotao-art-agent.js input.onkeydown
        ['Enter', '发送消息'],
        ['Shift+Enter', '换行，不发送'],
        ['@', '在描述里引用资源（参考图、视频、音频）'] // resource-mention.tool.js
      ] }
    ] },
    { id: 'animation', label: '动画', groups: [
      { title: '骨骼动画 · 文件与编辑', rows: [ // spine-skeleton-editor.js bindChrome keydown
        ['Ctrl+S', '保存工程（覆盖上次保存的文件）'],
        ['Ctrl+Shift+S', '工程另存为'],
        ['Ctrl+Z', '撤销'],
        ['Ctrl+Y / Ctrl+Shift+Z', '重做'],
        ['Ctrl+A', '全选：选中了皮肤时选全部皮肤，否则选全部骨骼、插槽、约束和图片（有搜索时只选搜到的）'],
        ['Ctrl+D', '复制选中的骨骼 / 插槽'],
        ['Ctrl+C / Ctrl+V', '复制、粘贴选中的骨骼'],
        ['Delete', '删除选中的对象'],
        ['F2', '重命名选中的对象'],
        ['Ctrl+H', '重新显示全部隐藏的骨骼和插槽'],
        ['Esc', '关闭右键菜单 / 取消点选 / 取消选择']
      ] },
      { title: '骨骼动画 · 工具', rows: [
        ['C', '旋转工具'],
        ['V', '平移工具'],
        ['X', '缩放工具'],
        ['Z', '斜切工具'],
        ['N', '创建骨骼工具'],
        ['B', '姿势工具'],
        ['P', '给选中对象设父骨骼（再点父骨骼）'],
        ['K', '给改动过的属性打关键帧'],
        ['+ / -', '选中的插槽上移 / 下移一层（可多选）'],
        ['Ctrl+点击', '加选 / 减选（画面和工程树都可以）'],
        ['Shift+点击', '工程树里连选一段']
      ] },
      { title: '骨骼动画 · 播放与摄影表', rows: [
        ['空格', '动画模式：播放 / 暂停；设置模式：取消选择'],
        ['A / D', '上一帧 / 下一帧'],
        ['连按两下 A / D', '跳到第一帧 / 最后一帧'],
        ['Ctrl+A', '摄影表选中时：选中它显示的全部关键帧'],
        ['Ctrl+C / Ctrl+X / Ctrl+V', '复制 / 剪切选中的关键帧，粘贴到当前帧'],
        ['Delete', '摄影表选中时：删除选中的关键帧'],
        ['Alt+拖动关键帧', '移位：后面的关键帧一起移动'],
        ['Ctrl+Alt+拖动关键帧', '偏移：拖出头尾的关键帧绕回另一头（循环动画）']
      ] },
      { title: '骨骼动画 · 选择记录与搜索', rows: [
        ['Ctrl+0 … Ctrl+9', '把当前选择存到这个数字'],
        ['0 … 9', '恢复存在这个数字里的选择'],
        ['PageUp / PageDown', '回到上一次 / 下一次的选择'],
        ['Enter', '跳到工程树的搜索框'],
        ['Enter / F3', '搜索框里：下一个结果'],
        ['Shift+F3', '搜索框里：上一个结果'],
        ['Esc', '搜索框里：清空搜索']
      ] },
      { title: '骨骼动画 · 图片目录、网格与权重', rows: [
        ['H', '图片目录打开时：切换「全部已使用图片」（只看工程里用到的图）'],
        ['Shift+点击勾选框', '图片目录里勾选一段'],
        ['Enter', '编辑网格 / 权重 / 剪裁 / 路径时：完成'],
        ['Esc', '编辑网格 / 权重 / 剪裁 / 路径时：退出（描绘时为取消）'],
        ['Delete / Backspace', '编辑网格时：删除选中的顶点'],
        ['Ctrl / Shift+点击顶点', '编辑网格、权重时：加选顶点'],
        ['Delete', '粒子特效：删除选中的路径点']
      ] }
    ] },
    { id: 'effects', label: '特效', groups: [
      { title: '特效', rows: [ // aifx-repaint-runtime.js
        ['空格', '播放 / 暂停时间轴（输入文字时除外）'],
        ['Esc', '关闭特效库 / 保存对话框']
      ] },
      { title: '模板制作 · 轮廓', rows: [ // aifx-template-maker.ui.js onKey
        ['Ctrl+Z', '撤销上一步'],
        ['Delete / Backspace', '删除选中的轮廓'],
        ['Esc', '取消正在画的轮廓']
      ] }
    ] },
    { id: 'video', label: '视频', groups: [
      { title: '视频编辑', rows: [ // video-editor.workspace.js handleKey
        ['空格', '播放 / 暂停'],
        ['A / D', '后退 / 前进 1 帧'],
        ['连按两下 A / D', '回到开头 / 跳到结尾'],
        ['S', '在播放头处分割片段'],
        ['Delete / Backspace', '删除选中的片段'],
        ['Ctrl+C / Ctrl+V', '复制选中片段，粘贴到播放头'],
        ['Ctrl+A', '全选片段'],
        ['Ctrl+Z', '撤销'],
        ['Ctrl+Y / Ctrl+Shift+Z', '重做'],
        ['方向键', '选中的画面移动 1 像素'],
        ['Shift+方向键', '选中的画面移动 10 像素'],
        ['Ctrl / Shift+点击', '时间轴上多选片段'],
        ['Ctrl+滚轮', '缩放时间轴'] // video-editor.timeline.js wheel
      ] },
      { title: '视频编辑 · 蒙版编辑', rows: [
        ['E / R', '擦除 / 修复'],
        ['[ / ]', '笔刷缩小 / 放大 4'],
        ['; / \'', '羽化减小 / 增大 1（也可用 - / =）'],
        ['Shift+点击', '从上一笔的终点连一条直线'],
        ['Shift+拖动', '锁成水平 / 垂直 / 45 度直线'],
        ['Ctrl+Z', '撤销上一笔'],
        ['Enter', '应用蒙版'],
        ['Esc', '放弃这次的改动']
      ] },
      { title: '视频抠图 · 笔刷', rows: [ // assets/index-*.js cutout brush keydown
        ['E / R', '擦除 / 修复'],
        ['[ / ]', '笔刷缩小 / 放大（按住连续调）'],
        ['Caps Lock', '显示 / 隐藏笔刷圈'],
        ['Ctrl+Z', '撤销上一笔']
      ] },
      { title: '帧编辑', rows: [ // video-frame-edit.tool.js onKeyDown
        ['空格', '播放 / 暂停'],
        ['A / D', '上一帧 / 下一帧'],
        ['← / →', '选中的帧左移 / 右移一位'],
        ['Delete / Backspace', '删除选中的帧'],
        ['Ctrl+C / Ctrl+V', '复制选中的帧，粘贴'],
        ['Ctrl+A', '全选帧'],
        ['Ctrl+Z', '撤销'],
        ['Ctrl+Y / Ctrl+Shift+Z', '重做'],
        ['Shift+点击', '选中一段帧'],
        ['Ctrl+点击', '加选 / 减选一帧']
      ] },
      { title: '视频生成 · 结果预览', rows: [ // assets/index-*.js preview keydown
        ['空格', '播放 / 暂停预览'],
        ['A / D', '上一帧 / 下一帧']
      ] }
    ] },
    { id: 'audio', label: '音频', groups: [
      { title: '音频编辑', rows: [ // audio-studio.tool.js keyboard
        ['空格', '播放 / 暂停'],
        ['Home', '回到开头'],
        ['S', '在播放头处分割选中片段'],
        ['Delete / Backspace', '删除选中片段'],
        ['Ctrl+C / Ctrl+V', '复制选中片段，粘贴到播放头'],
        ['Ctrl+A', '全选片段'],
        ['Ctrl / Shift+点击', '多选片段'],
        ['空白处拖动', '框选片段'],
        ['Ctrl+滚轮', '缩放时间轴']
      ] }
    ] },
    { id: 'art', label: '美工', groups: [
      { title: '图层', rows: [ // spine-split-runtime.js handleLayerHotkeys
        ['Ctrl+Z', '撤销'],
        ['Ctrl+Y / Ctrl+Shift+Z', '重做'],
        ['Ctrl+E', '合并选中的图层'],
        ['Delete', '删除选中的图层'],
        ['+ / -', '选中的图层上移 / 下移一层'],
        ['Shift+拖动', '画布上拖图层时锁定水平 / 垂直方向'],
        ['Esc', '画布上拖图层时：取消这次拖动']
      ] },
      { title: '蒙版编辑', rows: [
        ['E / R', '擦除 / 恢复'],
        ['[ / ]', '画笔缩小 / 放大 4'],
        ['; / \'', '羽化减小 / 增大 1（也可用 - / =）'],
        ['Esc', '退出蒙版编辑']
      ] },
      { title: '智能抠图 / 智能补图 · 涂抹选区', rows: [
        ['[ / ]', '画笔缩小 / 放大 6'],
        ['; / \'', '羽化减小 / 增大 8（也可用 - / =）'],
        ['Esc', '退出选区']
      ] },
      { title: '钢笔抠图 / 快速补缺', rows: [
        ['Enter', '闭合路径'],
        ['Backspace / Delete', '撤销上一个点'],
        ['Shift+点击锚点', '删除这个锚点'],
        ['Alt+拖动锚点', '把锚点改成尖角，拖出新的手柄'],
        ['Esc', '退出钢笔']
      ] },
      { title: '画笔 | 钢笔 切换条', rows: [ // brush-pen-mode.js / brush-straight-line.js
        ['Enter', '钢笔：把圈出的区域按当前模式处理'],
        ['Esc', '钢笔：清除路径'],
        ['Ctrl+Z', '钢笔：撤销上一步'],
        ['Backspace / Delete', '钢笔：删掉最后一个点'],
        ['Shift+点击锚点 / Alt+拖动锚点', '钢笔：删除锚点 / 改成尖角'],
        ['Shift+点击', '画笔：从上一笔的终点连一条直线'],
        ['Shift+拖动', '画笔：锁成水平 / 垂直 / 45 度直线']
      ] },
      { title: '姿势参考', rows: [ // pose-reference.tool.js
        ['Ctrl+Z', '撤销'],
        ['Ctrl+Shift+Z', '重做'],
        ['Esc', '关闭面板（先关打开的小窗）']
      ] }
    ] },
    { id: 'tools', label: '工具', groups: [
      { title: '工具', rows: [
        ['拖入文件', '把图片、视频或 Spine 文件拖到面板上就能加入列表'],
        ['Esc', '关闭弹框']
      ] }
    ] }
  ]

  const byId = new Map(SECTIONS.map((s) => [s.id, s]))

  function section() {
    try {
      const studio = root.NovaFlowAudioStudio
      if (studio && typeof studio.isOpen === 'function' && studio.isOpen()) return studio.sub && studio.sub() === 'audio' ? 'audio' : 'video'
    } catch {}
    const body = document.body
    if (!body) return 'general'
    const has = (name) => body.classList.contains(name)
    if (has('novaflow-aifx-open') || has('novaflow-primary-target-particle')) return 'effects'
    if (has('novaflow-primary-target-animation')) return 'animation'
    if (has('novaflow-primary-target-art')) return 'art'
    if (has('novaflow-primary-target-tools')) return 'tools'
    return 'general'
  }

  function list(id) {
    const s = byId.get(id || section()) || byId.get('general')
    return { id: s.id, label: s.label, groups: s.groups.map((g) => ({ title: g.title, rows: g.rows.map(([keys, does]) => ({ keys, does })) })) }
  }

  // One line per shortcut, for 桃子 and for tests.
  function text(id) {
    const s = list(id)
    return s.groups.map((g) => g.title + '：' + g.rows.map((r) => r.keys + ' ' + r.does).join('；')).join('\n')
  }

  // ---- dialog ---------------------------------------------------------------------------------
  // Above every editor layer (the rail sits at MODAL_LAYER - 12, the export modal at MODAL_LAYER).
  // The mask is a plain fixed full-page layer in rgba(0,0,0,.55), the same colour as every other
  // dialog mask, so the shell mirrors it over 桃子 and the 算力节点 chip (xiaotao-dock.js shade).
  const Z = '2147483646'
  const STYLE_ID = 'foart-shortcut-help-style'
  const CSS = `
#foart-shortcut-help{position:fixed;inset:0;z-index:${Z};background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font-family:inherit;color:#eaeaea}
#foart-shortcut-help[hidden]{display:none}
#foart-shortcut-help .fsh-card{width:min(820px,calc(100vw - 48px));height:min(640px,calc(100vh - 64px));display:flex;flex-direction:column;background:#1F1F1F;border:1px solid #2E2E2E;border-radius:8px;box-shadow:0 18px 48px rgba(0,0,0,.48);box-sizing:border-box;overflow:hidden}
#foart-shortcut-help .fsh-head{display:flex;align-items:center;justify-content:space-between;height:48px;padding:0 12px 0 18px;flex:none}
#foart-shortcut-help .fsh-title{font-size:14px;font-weight:600;color:#fff}
#foart-shortcut-help .fsh-x{width:24px;height:24px;border:0;border-radius:7px;background:transparent;color:rgba(238,244,252,.6);cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;outline:0}
#foart-shortcut-help .fsh-x:hover{background:rgba(255,255,255,.08);color:#fff}
#foart-shortcut-help .fsh-x::before{content:"";width:12px;height:12px;background:currentColor;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2 2l8 8M10 2l-8 8' stroke='black' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2 2l8 8M10 2l-8 8' stroke='black' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E") center/contain no-repeat}
#foart-shortcut-help .fsh-body{flex:1;min-height:0;display:flex;border-top:1px solid #2E2E2E}
#foart-shortcut-help .fsh-tabs{flex:none;width:112px;padding:10px 8px;display:flex;flex-direction:column;gap:4px;border-right:1px solid #2E2E2E;box-sizing:border-box}
#foart-shortcut-help .fsh-tab{height:32px;border:0;border-radius:7px;background:transparent;color:#bdbdbd;font-size:12px;font-weight:500;text-align:left;padding:0 12px;cursor:pointer;outline:0;font-family:inherit}
#foart-shortcut-help .fsh-tab:hover{background:#2a2a2a;color:#fff}
#foart-shortcut-help .fsh-tab[aria-selected="true"]{background:#1EA672;color:#fff}
#foart-shortcut-help .fsh-tab[aria-selected="true"]:hover{background:#22b37b}
#foart-shortcut-help .fsh-list{flex:1;min-width:0;overflow:auto;padding:6px 18px 18px;box-sizing:border-box;scrollbar-width:thin;scrollbar-color:#3a3a3a transparent}
#foart-shortcut-help .fsh-group{margin-top:12px}
#foart-shortcut-help .fsh-gt{font-size:13px;font-weight:500;color:#fff;margin:0 0 6px}
#foart-shortcut-help .fsh-row{display:grid;grid-template-columns:minmax(150px,220px) 1fr;gap:12px;align-items:center;min-height:28px;padding:3px 0;border-bottom:1px solid #262626;font-size:12px}
#foart-shortcut-help .fsh-keys{display:flex;flex-wrap:wrap;align-items:center;gap:4px;color:#8c8c8c;font-size:11px}
#foart-shortcut-help kbd{display:inline-flex;align-items:center;height:20px;padding:0 6px;border-radius:4px;background:#2C2C2C;border:1px solid #3A3A3A;color:#f0f0f0;font:500 11px/1 inherit;font-family:inherit;white-space:nowrap}
#foart-shortcut-help .fsh-does{color:#cfcfcf;line-height:1.5}
#foart-shortcut-help .fsh-note{font-size:11px;color:#979797;padding:10px 0 0}
`

  let layer = null, current = 'general', lastFocus = null

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = CSS
    ;(document.head || document.documentElement).appendChild(style)
  }

  // "Ctrl+Shift+Z" → three key caps; "连按两下 A / D" keeps its words around the caps.
  function keysNode(keys) {
    const box = document.createElement('span')
    box.className = 'fsh-keys'
    String(keys).split(' / ').forEach((alt, i) => {
      if (i) box.append(document.createTextNode('或'))
      const m = /^(连按两下 |按住 )?(.*?)(\+点击.*|\+拖动.*|\+滚轮|\+点击勾选框)?$/.exec(alt.trim())
      const lead = m ? m[1] : '', core = m ? m[2] : alt, tail = m ? m[3] : ''
      if (lead) box.append(document.createTextNode(lead.trim()))
      const words = /^(空白处拖动|拖入文件|方向键|@)$/.test(core) ? [core] : core.split('+')
      words.forEach((word, j) => {
        if (j) box.append(document.createTextNode('+'))
        const cap = document.createElement('kbd')
        cap.textContent = word
        box.append(cap)
      })
      if (tail) box.append(document.createTextNode(tail))
    })
    return box
  }

  function renderList() {
    if (!layer) return
    const s = byId.get(current) || SECTIONS[0]
    layer.querySelectorAll('.fsh-tab').forEach((tab) => tab.setAttribute('aria-selected', String(tab.dataset.section === s.id)))
    const listNode = layer.querySelector('.fsh-list')
    listNode.textContent = ''
    for (const g of s.groups) {
      const group = document.createElement('div')
      group.className = 'fsh-group'
      const title = document.createElement('div')
      title.className = 'fsh-gt'
      title.textContent = g.title
      group.append(title)
      for (const [keys, does] of g.rows) {
        const row = document.createElement('div')
        row.className = 'fsh-row'
        const d = document.createElement('span')
        d.className = 'fsh-does'
        d.textContent = does
        row.append(keysNode(keys), d)
        group.append(row)
      }
      listNode.append(group)
    }
    const note = document.createElement('div')
    note.className = 'fsh-note'
    note.textContent = '输入文字时，单个字母和空格的快捷键不生效。Mac 上 Ctrl 换成 ⌘（Command）。鼠标停在按钮上可以看到它的说明和快捷键。'
    listNode.append(note)
    listNode.scrollTop = 0
  }

  function build() {
    ensureStyle()
    layer = document.createElement('div')
    layer.id = 'foart-shortcut-help'
    layer.hidden = true
    // The brand runtime's passes skip it: no restyled buttons, no inline overrides.
    layer.setAttribute('data-novaflow-runtime-ignore', '1')
    const card = document.createElement('div')
    card.className = 'fsh-card'
    card.setAttribute('role', 'dialog')
    card.setAttribute('aria-modal', 'true')
    card.setAttribute('aria-labelledby', 'foart-shortcut-help-title')
    card.innerHTML = '<div class="fsh-head"><span class="fsh-title" id="foart-shortcut-help-title">帮助 · 快捷键</span><button type="button" class="fsh-x" aria-label="关闭" title="关闭（Esc）"></button></div><div class="fsh-body"><div class="fsh-tabs" role="tablist" aria-label="版块"></div><div class="fsh-list"></div></div>'
    const tabs = card.querySelector('.fsh-tabs')
    for (const s of SECTIONS) {
      const tab = document.createElement('button')
      tab.type = 'button'
      tab.className = 'fsh-tab'
      tab.setAttribute('role', 'tab')
      tab.dataset.section = s.id
      tab.textContent = s.label
      tab.title = s.id === 'general' ? '所有版块都能用的按键，和桃子对话框的按键' : '「' + s.label + '」版块的快捷键'
      tab.addEventListener('click', () => { current = s.id; renderList() })
      tabs.append(tab)
    }
    card.querySelector('.fsh-x').addEventListener('click', close)
    layer.addEventListener('pointerdown', (event) => { if (event.target === layer) { event.preventDefault(); close() } })
    layer.append(card)
    document.body.append(layer)
    // The shell mirrors this mask over 桃子 and the 算力节点 chip (xiaotao-dock.js .fxd-shade); a click
    // there is a click outside the dialog too.
    try {
      const shell = root.top && root.top !== root ? root.top.document : null
      if (shell) shell.addEventListener('pointerdown', (event) => {
        if (isOpen() && event.target instanceof root.top.Element && event.target.classList.contains('fxd-shade')) { event.preventDefault(); close() }
      }, true)
    } catch {}
  }

  // Capture phase on window: Esc closes this before an editor underneath acts on it, and while it
  // is open no key reaches the page (a shortcut must not edit a project behind the dialog).
  function onKey(event) {
    if (!isOpen()) return
    if (event.key === 'Escape') { event.preventDefault(); close() }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const i = SECTIONS.findIndex((s) => s.id === current)
      const next = SECTIONS[(i + (event.key === 'ArrowDown' ? 1 : -1) + SECTIONS.length) % SECTIONS.length]
      current = next.id; renderList(); event.preventDefault()
    } else if (event.key !== 'Tab') return
    event.stopImmediatePropagation()
  }

  function isOpen() { return !!(layer && !layer.hidden && layer.isConnected) }

  function open(id) {
    if (!document.body) return false
    if (!layer || !layer.isConnected) build()
    current = byId.has(id) ? id : section()
    renderList()
    lastFocus = document.activeElement
    layer.hidden = false
    document.body.setAttribute('data-foart-shortcut-help-open', '1')
    root.addEventListener('keydown', onKey, true)
    try { if (root.top && root.top !== root) root.top.addEventListener('keydown', onKey, true) } catch {}
    try { layer.querySelector('.fsh-tab[aria-selected="true"]').focus({ preventScroll: true }) } catch {}
    return true
  }

  function close() {
    if (!layer) return
    layer.hidden = true
    document.body && document.body.removeAttribute('data-foart-shortcut-help-open')
    root.removeEventListener('keydown', onKey, true)
    try { if (root.top && root.top !== root) root.top.removeEventListener('keydown', onKey, true) } catch {}
    try { if (lastFocus && lastFocus.isConnected) lastFocus.blur() } catch {}
    lastFocus = null
  }

  root.NovaFlowShortcutHelp = Object.freeze({ open, close, isOpen, section, list, text, sections: () => SECTIONS.map((s) => ({ id: s.id, label: s.label })) })
})()
