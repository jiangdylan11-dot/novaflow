// Public compute appliance. The Foart editor is served only by foart.net.
const { app, BrowserWindow, ipcMain, shell, Tray, Menu, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { cpuSnapshot, cpuPercent, gpuRows, thermalZoneCelsius } = require('../src/resource-telemetry.cjs');
const { createAutostart, startedByAutostart, AUTOSTART_FLAG } = require('../src/autostart.cjs');
const { createUpdater } = require('./compute-updater.cjs');
const { rotateLogSync } = require('../src/log-rotate.cjs');
const WEBSITE = 'https://foart.net/';
const CONTROL = 'https://cjakoblszlmbmotchzva.supabase.co/functions/v1/novaflow-web';
app.setName('Foart');
app.setAppUserModelId('com.novaflow.compute');
app.setPath('userData', path.join(app.getPath('appData'), 'Foart Compute'));
const dataDir = process.env.NOVAFLOW_COMPUTE_DATA_DIR || path.join(app.getPath('userData'), 'data');
const configFile = path.join(dataDir, 'compute.config.json');
fs.mkdirSync(dataDir, { recursive: true });
let win, tray, assistant, assistantFactory, operation = null, lastError = '', paused = false, quitting = false;
// Set when a staged update is switched in: quit as usual, then start again on the new copy.
let relaunchArgs = null, updater = null;
const PAUSED_FLAG = '--foart-paused';
let queue = Promise.resolve();
const autostartEntry = createAutostart();
let autostart = false;
// Each failed start opens a new quick tunnel; retrying every 30 s for long gets the machine refused by the tunnel service.
let failedStarts = 0, nextStartAt = 0;
let resources = { ram: null, vram: null, cpu: null, gpu: null };
let previousCpu = null;
let cpuTemperature = null;
let samplingResources = false;
function sampleResources() {
  if (samplingResources) return;
  samplingResources = true;
  const total = os.totalmem(), free = os.freemem();
  resources.ram = total > 0 ? { used: total - free, total } : null;
  let currentCpu = null;
  try { currentCpu = cpuSnapshot(os.cpus()); } catch { /* CPU telemetry unavailable */ }
  const percent = cpuPercent(previousCpu, currentCpu);
  previousCpu = currentCpu;
  // This performance counter needs no administrator rights, unlike MSAcpi_ThermalZoneTemperature.
  if (process.platform === 'win32') execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation).HighPrecisionTemperature'], { windowsHide: true, timeout: 4000 }, (error, stdout) => {
    cpuTemperature = error ? null : thermalZoneCelsius(stdout);
    if (resources.cpu) resources.cpu.temperature = cpuTemperature;
    emit();
  });
  resources.cpu = { percent, temperature: cpuTemperature };
  execFile('nvidia-smi', ['--query-gpu=name,memory.used,memory.total,temperature.gpu,utilization.gpu', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000 }, (error, stdout) => {
    const rows = error ? [] : gpuRows(stdout);
    const name = assistant?.getState().gpu?.name;
    resources.vram = rows.find(row => row.name === name) || (rows.length === 1 ? rows[0] : null);
    resources.gpu = resources.vram ? {percent: resources.vram.percent, temperature: resources.vram.temperature} : null;
    samplingResources = false; emit();
  });
}
const lines = [];
// compute.log is checked on the first line and every 500th after; past 10 MB it moves to compute.log.1.
const COMPUTE_LOG_MAX_BYTES = 10 * 1024 * 1024;
let logWrites = 0;
const serial = fn => { const next = queue.then(fn); queue = next.catch(() => {}); return next; };
const defaults = () => ({ workerName: ('foart-' + require('node:os').hostname()).slice(0, 80), modelsRoot: '' });
function readConfig() {
  try { return { ...defaults(), ...JSON.parse(fs.readFileSync(configFile, 'utf8')) }; }
  catch { return defaults(); }
}
function state() {
  const value = assistant?.getState() || {};
  return { ...value, version: globalThis.__foartBoot?.version || app.getVersion(), update: updater?.getState() || null, resources, operation, lastError: lastError || value.lastError || '', paused, autostart };
}
function emit() { if (win && !win.isDestroyed()) win.webContents.send('compute:state', state()); }
function log(message, meta) {
  const line = new Date().toISOString() + ' ' + message + (meta ? ' ' + JSON.stringify(meta) : '');
  lines.push(line); if (lines.length > 400) lines.shift();
  if (win && !win.isDestroyed()) win.webContents.send('compute:log', line);
  const file = path.join(dataDir, 'compute.log');
  if (++logWrites % 500 === 1) rotateLogSync(file, COMPUTE_LOG_MAX_BYTES);
  try { fs.appendFileSync(file, line + '\n'); } catch { /* status remains available */ }
}
// FOART_APP_RESOURCES is set by compute-boot.cjs when an installed update runs instead of the installer's copy.
const resource = name => app.isPackaged ? path.join(process.env.FOART_APP_RESOURCES || process.resourcesPath, name) : path.join(__dirname, '../..', name);
async function connect() {
  if (assistant?.getState().sharing) return { ok: true, state: state() };
  const config = readConfig();
  operation = { message: '正在连接', percent: 0 }; lastError = ''; paused = false; emit();
  try {
    if (!assistant) {
      if (!assistantFactory) ({ createComputeAssistant: assistantFactory } = await import(pathToFileURL(path.join(__dirname, '../src/compute-assistant.mjs')).href));
      const { QWEN_ROTATION_RELEASE_POLICY } = await import(pathToFileURL(path.join(__dirname, '../src/qwen-rotation-release-policy.mjs')).href);
      assistant = await assistantFactory({ modelsRoot: config.modelsRoot || '', workerName: defaults().workerName, controlUrl: CONTROL, dataDir,
        configPath: path.join(dataDir, 'identity.json'), workflowDir: path.join(__dirname, '../workflows'),
        rendererDir: resource('compute-renderer'), gatewayPort: 8791,
        // The 286 candidate enables only the bounded text bridge; media stays gated.
        enableQwenBusinessBridge: true, qwenBusinessTextOnly: true,
        qwenImageEditEnabled: true,
        qwenRotationVerificationEnabled: QWEN_ROTATION_RELEASE_POLICY.verificationEnabled === true,
        qwenRotationCandidateEnabled: QWEN_ROTATION_RELEASE_POLICY.verificationEnabled === true && QWEN_ROTATION_RELEASE_POLICY.candidateEnabled === true,
        qwenPlanVerificationEnabled: QWEN_ROTATION_RELEASE_POLICY.planVerificationEnabled === true,
        qwenPlanEnabled: QWEN_ROTATION_RELEASE_POLICY.planVerificationEnabled === true && QWEN_ROTATION_RELEASE_POLICY.planEnabled === true,
        logger: log, onProgress(percent, message) { operation = { percent, message }; emit(); } });
      assistant.onChange(emit);
    }
    await assistant.start();
    failedStarts = 0; nextStartAt = 0;
    updater?.confirm();
    return { ok: true, state: state() };
  } catch (error) {
    const raw = String(error.message || error); log('连接失败', { error: raw, status: error.status || null });
    // The server's bare 500 text and fetch's timeout wording tell the user nothing; the log keeps the raw reason.
    lastError = Number(error.status) >= 500 || /^internal error$|^control plane 5\d\d$/i.test(raw) ? '服务器暂时繁忙，无法登记算力节点，助手会自动重试'
      : /aborted due to timeout|fetch failed|ETIMEDOUT|ECONNRESET|ENOTFOUND/i.test(raw) ? '连接服务器超时，助手会自动重试，请检查网络'
      : raw;
    await assistant?.stop().catch(() => {}); assistant = null;
    failedStarts += 1; nextStartAt = Date.now() + Math.min(300000, 30000 * 2 ** (failedStarts - 1)) - 5000;
    return { ok: false, error: lastError, state: state() };
  } finally { operation = null; emit(); }
}
async function stop() {
  paused = true; await assistant?.stop(); assistant = null; operation = null; emit();
  return { ok: true, state: state() };
}
// foart://warehouse/open links from the website's local warehouse ("打开 Windows 文件夹").
const WAREHOUSE_LINK = 'foart:';
async function handleWarehouseLink(argv = []) {
  const link = argv.find(value => typeof value === 'string' && value.toLowerCase().startsWith(WAREHOUSE_LINK));
  if (!link) return false;
  try {
    const { openWarehouseFolder } = require('./warehouse-folder.cjs');
    const config = readConfig();
    const candidates = [...(config.warehouseFolders || [])];
    if (config.modelsRoot) candidates.push(path.join(path.dirname(config.modelsRoot), 'output'));
    try {
      const runtimeFile = path.join(process.env.ProgramData || 'C:/ProgramData', 'Foart/AI-Runtime/runtime.json');
      const runtime = JSON.parse(fs.readFileSync(runtimeFile, 'utf8').replace(/^\uFEFF/, ''));
      if (runtime.outputPath) candidates.push(runtime.outputPath);
      if (runtime.modelsPath) candidates.push(path.join(path.dirname(runtime.modelsPath), 'output'));
    } catch { /* A fresh machine may not have the AI environment yet. */ }
    const result = await openWarehouseFolder(link, {
      candidates,
      pickFolder: async () => {
        const picked = await dialog.showOpenDialog({ title: '选择网页中已连接的仓库根目录（仅首次定位）', properties: ['openDirectory'] });
        return picked.canceled ? '' : picked.filePaths[0];
      },
      openPath: folder => shell.openPath(folder),
      remember: folder => {
        const latest = readConfig();
        fs.writeFileSync(configFile, JSON.stringify({ ...latest, warehouseFolders: [folder, ...(latest.warehouseFolders || []).filter(value => value !== folder)].slice(0, 20) }, null, 2));
      }
    });
    if (result.ok) log('已打开仓库文件夹');
  } catch (error) {
    log('打开仓库文件夹失败', { error: String(error.message || error) });
    dialog.showErrorBox('打开仓库文件夹失败', String(error.message || error));
  }
  return true;
}
// Quit always ends. An orderly stop gets QUIT_GRACE_MS; whatever is still waiting then (a task claim,
// a runtime that no longer answers, the control plane) is cut off: this process tree and the image
// runtime the assistant started are killed by a helper that outlives the assistant.
const QUIT_GRACE_MS = 20000;
let quitTimer = null;
function forceQuit(reason) {
  log('退出：' + reason + '，强制结束');
  try {
    const { forceQuitCommand } = require('../src/force-quit.cjs');
    const { spawn } = require('node:child_process');
    spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', forceQuitCommand()], {
      detached: true, stdio: 'ignore', windowsHide: true,
      env: { ...process.env, FOART_QUIT_PID: String(process.pid), FOART_QUIT_RUNTIMES: path.join(dataDir, 'owned-runtimes.json') }
    }).unref();
  } catch (error) { log('退出：强制结束失败', { error: String(error.message || error) }); }
  setTimeout(() => app.exit(0), 1500);
}
async function quit() {
  // A second 退出 while the first is still waiting means "now".
  if (quitting) { if (quitTimer) { clearTimeout(quitTimer); quitTimer = null; forceQuit('再次点击退出'); } return; }
  quitting = true;
  log('退出：开始关闭');
  quitTimer = setTimeout(() => { quitTimer = null; forceQuit('关闭超过 ' + QUIT_GRACE_MS / 1000 + ' 秒'); }, QUIT_GRACE_MS);
  await serial(stop).catch(error => log('退出：关闭出错', { error: String(error.message || error) }));
  if (!quitTimer) return;
  clearTimeout(quitTimer); quitTimer = null;
  log('退出：已关闭');
  if (relaunchArgs) app.relaunch({ args: relaunchArgs });
  app.quit();
}
function show() {
  if (!win || win.isDestroyed()) {
    win = new BrowserWindow({ width: 560, height: 480, resizable: false, maximizable: false, fullscreenable: false,
      title: 'Foart', backgroundColor: '#141414', autoHideMenuBar: true,
      titleBarStyle: 'hidden', titleBarOverlay: { color: '#242424', symbolColor: '#e5e7eb', height: 38 },
      icon: path.join(__dirname, 'assets/foart-brush.ico'),
      webPreferences: { preload: path.join(__dirname, 'compute-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    win.loadFile(path.join(__dirname, 'compute-ui.html'));
    win.on('close', event => { if (!quitting) { event.preventDefault(); win.hide(); } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
  }
  win.show(); win.focus();
  void updater?.checkOnShow();
}
// Only the packaged local control window can issue these operations.
function handle(name, fn) {
  ipcMain.handle('compute:' + name, async (event, payload) => {
    if (!win || event.sender !== win.webContents) return { ok: false, error: '无效的助手窗口' };
    try { const result = await fn(payload); return result?.state ? { ...result, state: state() } : result; }
    catch (error) { return { ok: false, error: String(error.message || error) }; }
  });
}
handle('state', state);
handle('website', () => shell.openExternal(WEBSITE));
handle('logs', () => shell.openPath(dataDir));
handle('getLogs', () => lines.slice());
handle('applyUpdate', async () => {
  if (!updater) throw new Error('更新尚未就绪');
  await updater.apply();
  return { ok: true, state: state() };
});
handle('setAutostart', enabled => {
  autostart = autostartEntry.set(enabled === true);
  log(autostart ? '已开启开机自启' : '已关闭开机自启');
  if (autostart !== (enabled === true)) throw new Error('开机自启设置未生效，请检查系统是否禁止了启动项');
  emit();
  return { ok: true, state: state() };
});
handle('freeMemory', async () => {
  if (!assistant?.getState().sharing) throw new Error('请先连接算力节点');
  if (typeof assistant.worker?.releaseIdleModels !== 'function') throw new Error('当前运行环境不支持安全释放，请更新后重试');
  const result = await assistant.worker.releaseIdleModels();
  if (!result.ok) {
    const reasons = {'runtime-unavailable':'生成服务未运行或不可用', 'runtime-busy':'正在执行任务，请完成后重试', 'queue-unknown':'无法确认任务队列，请稍后重试', 'release-unknown':'释放结果未知，请稍后查看资源占用'};
    throw new Error((result.requested ? '部分服务已收到释放请求；' : '') + (reasons[result.code] || '暂时无法安全释放模型资源'));
  }
  log('已请求生成服务释放模型资源');
  sampleResources();
  return { ok: true };
});
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, argv = []) => {
    if (argv.some(value => typeof value === 'string' && value.toLowerCase().startsWith(WAREHOUSE_LINK))) void handleWarehouseLink(argv);
    else show();
  });
  app.whenReady().then(() => {
    if (app.isPackaged) app.setAsDefaultProtocolClient('foart');
    autostart = autostartEntry.enabled();
    // Started by Windows at sign-in: stay in the tray, the window opens from there.
    if (!startedByAutostart()) show();
    void handleWarehouseLink(process.argv);
    sampleResources();
    const resourceTimer = setInterval(sampleResources, 5000);
    resourceTimer.unref();
    tray = new Tray(path.join(__dirname, 'assets/foart-brush.ico'));
    tray.setToolTip('Foart'); tray.on('click', show);
    tray.setContextMenu(Menu.buildFromTemplate([{ label: '显示 Foart', click: show },
      { label: '打开 Foart 官网', click: () => shell.openExternal(WEBSITE) }, { label: '退出 Foart', click: quit }]));
    if (process.argv.includes(PAUSED_FLAG)) paused = true;
    else void serial(connect);
    updater = createUpdater({ log, workerName: defaults().workerName, onChange: emit,
      isIdle: () => !operation && !quitting && !assistant?.getState().currentTaskId,
      // Same window and pause state after the switch; the tray-only start flag keeps a hidden window hidden.
      restart: async () => {
        const args = process.argv.slice(1).filter(value => typeof value === 'string' && !value.toLowerCase().startsWith(WAREHOUSE_LINK) && value !== AUTOSTART_FLAG && value !== PAUSED_FLAG);
        if (!win || win.isDestroyed() || !win.isVisible()) args.push(AUTOSTART_FLAG);
        if (paused) args.push(PAUSED_FLAG);
        relaunchArgs = args;
        await quit();
      } });
    updater.start();
    // Retry temporary network/environment failures; an explicit pause wins.
    const retry = setInterval(() => {
      if (!paused && !operation && !assistant?.getState().sharing && Date.now() >= nextStartAt) void serial(connect);
    }, 30000);
    retry.unref();
  });
  app.on('before-quit', event => { if (!quitting) { event.preventDefault(); void quit(); } });
  app.on('window-all-closed', () => {});
}
