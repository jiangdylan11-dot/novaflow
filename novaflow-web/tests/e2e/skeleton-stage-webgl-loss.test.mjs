// node novaflow-web/tests/e2e/skeleton-stage-webgl-loss.test.mjs
// 骨骼动画's stage without WebGL (user 2026-11-26: on his Chrome the empty 动画 stage was all white
// with a broken-picture mark, another browser was fine). Chrome refuses a context when the GPU is
// busy or was reset, and paints a LOST WebGL canvas white. The editor must start anyway, hide the
// dead canvas so the stage's dark checkerboard shows, and get a working canvas back by itself.
// Drives the bundled Chromium headless over CDP; skipped when that browser is not installed.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..', 'renderer')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function findChrome() {
  if (process.env.NF_CHROME && fs.existsSync(process.env.NF_CHROME)) return process.env.NF_CHROME
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
  const dirs = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : []
  for (const d of dirs) {
    for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome']) {
      const p = path.join(base, d, rel)
      if (fs.existsSync(p)) return p
    }
  }
  return null
}

const chrome = findChrome()
if (!chrome) { console.log('skeleton-stage-webgl-loss: no Chromium installed, skipped'); process.exit(0) }

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' }
const server = http.createServer((req, res) => {
  const file = path.resolve(ROOT, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname))
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream')
  res.end(fs.readFileSync(file))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const pageUrl = `http://127.0.0.1:${server.address().port}/spine-skeleton-editor.html`

async function openEditor(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-stage-gl-'))
  const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1400,900', ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = ''
    const t = setTimeout(() => reject(new Error('Chromium did not start')), 20000)
    proc.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); resolve(m[1]) } })
  })
  const port = new URL(wsUrl).port
  let target
  for (let i = 0; i < 100 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page')
    if (!target) await sleep(100)
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j) })
  let id = 0
  const pending = new Map(), errors = []
  ws.addEventListener('message', (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)
  })
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'evaluate failed')
    return r.result.result.value
  }
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.navigate', { url: pageUrl })
  for (let i = 0; i < 100 && !(await ev(`document.readyState === 'complete' && !!document.getElementById('stage')`).catch(() => false)); i++) await sleep(100)
  await sleep(800)
  const close = async () => {
    try { ws.close() } catch {}
    const gone = new Promise((r) => proc.once('exit', r))
    proc.kill()
    await Promise.race([gone, sleep(5000)])
    for (let i = 0; i < 10; i++) { try { fs.rmSync(profile, { recursive: true, force: true }); break } catch { await sleep(300) } }
  }
  return { ev, errors, close }
}

const stageState = `(() => {
  const stage = document.getElementById('stage'), c = document.getElementById('gl')
  return { gl: stage.dataset.gl || 'on', visibility: getComputedStyle(c).visibility, width: c.width, zoom: document.getElementById('zoomText').textContent,
    stageBg: getComputedStyle(stage).backgroundColor, ready: !!window.NovaFlowSkeletonEditorAPI && !!window.__SkeletonLab }
})()`

let passed = 0
try {
  // 1. WebGL refused from the start: the editor still starts and the stage stays dark
  {
    const page = await openEditor(['--disable-webgl'])
    try {
      const s = await page.ev(stageState)
      assert.deepEqual(page.errors, [], 'no start-up error without WebGL: ' + page.errors.join(' | '))
      assert.equal(s.gl, 'off', 'stage marks the missing context')
      assert.equal(s.visibility, 'hidden', 'the dead canvas is hidden, the checkerboard shows')
      assert.equal(s.stageBg, 'rgb(28, 28, 28)', 'the stage itself is dark')
      assert.ok(s.ready, 'the left panel was built (start-up ran to the end)')
      assert.equal(s.zoom, '', 'the frame loop runs (empty stage shows no zoom)')
      // it keeps asking, and tells the user once it has failed twice
      await sleep(7000)
      const toast = await page.ev(`document.getElementById('toast').textContent`)
      assert.match(toast, /显卡绘图暂时不可用/)
      assert.deepEqual(page.errors, [], 'retries throw nothing: ' + page.errors.join(' | '))
      passed++; console.log('ok - stage without WebGL starts dark and keeps working')
    } finally { await page.close() }
  }
  // 2. context lost while open: hidden at once, a fresh canvas brings it back by itself
  {
    const page = await openEditor(['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    try {
      const before = await page.ev(stageState)
      if (before.gl !== 'on') { console.log('skeleton-stage-webgl-loss: no WebGL in this Chromium, case 2 skipped') }
      else {
        await page.ev(`window.__oldGl = document.getElementById('gl'); window.__oldGl.getContext('webgl').getExtension('WEBGL_lose_context').loseContext(); 1`)
        await sleep(200)
        const lost = await page.ev(stageState)
        assert.equal(lost.gl, 'off', 'lost context marked')
        assert.equal(lost.visibility, 'hidden', 'a lost canvas (white in Chrome) is hidden at once')
        await sleep(3800)
        const back = await page.ev(`(() => { const c = document.getElementById('gl'); return { fresh: c !== window.__oldGl, lost: c.getContext('webgl').isContextLost() } })()`)
        const s = await page.ev(stageState)
        assert.ok(back.fresh, 'a new canvas replaced the lost one')
        assert.equal(back.lost, false, 'the new canvas has a live context')
        assert.equal(s.gl, 'on'); assert.equal(s.visibility, 'visible')
        assert.ok(s.width > 300, 'the new canvas is sized to the stage')
        assert.deepEqual(page.errors, [], page.errors.join(' | '))
        passed++; console.log('ok - lost stage context recovers on its own')
      }
    } finally { await page.close() }
  }
} finally { server.close() }
console.log(`skeleton-stage-webgl-loss: ${passed} passed`)
