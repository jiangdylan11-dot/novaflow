// Browser-owned local warehouse. Unsaved media lives only in this page session;
// selecting a folder never uploads its files to the control plane or Worker.
(function (root) {
  'use strict';
  const MEDIA = /\.(png|jpe?g|webp|gif|bmp|mp4|webm|mov|wav|mp3|flac|ogg)$/i;
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac', ogg: 'audio/ogg' };
  const AUDIO = /\.(wav|mp3|flac|ogg)$/i;
  const records = new Map();
  let db, directory = null, permission = 'prompt', lastError = '', panel, status, listing, preview, previousFocus;
  let serial = Promise.resolve(), previewUrl = '', feedback = '', shadow = null;
  let folderLabel, connectionLabel, errorLabel, summary, breadcrumbs, search, sort, viewer, warehouseTitle;
  let folderTrail = [], entries = [], filter = 'all', listingVersion = 0, thumbnailObserver, listingSignature = '', listingFresh = false, scanVersion = 0;
  const thumbnailUrls = new Set();
  const thumbnailCache = new Map(), thumbnailFolders = new WeakMap(), thumbnailCancels = new Set();
  let thumbnailBytes = 0, thumbnailFolderId = 0, thumbnailRunning = 0;
  const thumbnailQueue = [];

  function thumbnailKey(item) {
    if (!directory) return null;
    if (!thumbnailFolders.has(directory)) thumbnailFolders.set(directory, ++thumbnailFolderId);
    return JSON.stringify([thumbnailFolders.get(directory), folderTrail.map(folder => folder.name), item.name,
      item.size || item.blob?.size, item.modified || item.createdAt]);
  }
  function cacheThumbnail(key, value) {
    if (!key) return;
    const old = thumbnailCache.get(key);
    if (old) thumbnailBytes -= old.blob.size;
    thumbnailCache.delete(key); thumbnailCache.set(key, value); thumbnailBytes += value.blob.size;
    // Holds every card the list can show (200) so reopening or rescanning never decodes a video twice.
    while (thumbnailCache.size > 240 || thumbnailBytes > 64 * 1024 * 1024) {
      const oldest = thumbnailCache.keys().next().value;
      thumbnailBytes -= thumbnailCache.get(oldest).blob.size; thumbnailCache.delete(oldest);
    }
  }
  function pumpThumbnails() {
    while (thumbnailRunning < 4 && thumbnailQueue.length) {
      const job = thumbnailQueue.shift(); job.queued = false;
      if (!job.visible || job.version !== listingVersion) continue;
      job.started = true; thumbnailRunning++;
      Promise.resolve().then(job.load).catch(() => {}).finally(() => { thumbnailRunning--; pumpThumbnails(); });
    }
  }
  function decodeThumbnail(file, video) {
    return new Promise((resolve, reject) => {
      const media = root.document.createElement(video ? 'video' : 'img');
      const url = URL.createObjectURL(file);
      let finished = false, capturing = false, timer;
      const finish = (error, value) => {
        if (finished) return; finished = true;
        root.clearTimeout(timer); thumbnailCancels.delete(cancel);
        media.onload = media.onerror = media.onloadedmetadata = media.onloadeddata = media.onseeked = null;
        if (video) media.pause();
        media.removeAttribute('src'); if (video) media.load();
        URL.revokeObjectURL(url);
        error ? reject(error) : resolve(value);
      };
      const cancel = () => finish(new Error('thumbnail_cancelled'));
      thumbnailCancels.add(cancel);
      timer = root.setTimeout(() => finish(new Error('thumbnail_timeout')), 12000);
      const capture = () => {
        if (finished || capturing) return;
        capturing = true;
        try {
          const width = media.videoWidth || media.naturalWidth, height = media.videoHeight || media.naturalHeight;
          if (!width || !height) throw new Error('thumbnail_dimensions');
          const scale = Math.min(1, 320 / Math.max(width, height));
          const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
          const done = blob => blob ? finish(null, { blob, dimensions: width + '×' + height }) : finish(new Error('thumbnail_encode'));
          if (root.OffscreenCanvas) { // encodes off the main thread, and skips the page's canvas patches
            const canvas = new root.OffscreenCanvas(w, h);
            canvas.getContext('2d').drawImage(media, 0, 0, w, h);
            canvas.convertToBlob({ type: 'image/webp', quality: 0.82 }).then(done, finish);
          } else {
            const canvas = root.document.createElement('canvas'); canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawImage(media, 0, 0, w, h);
            canvas.toBlob(done, 'image/webp', 0.82);
          }
        } catch (error) { finish(error); }
      };
      media.onerror = () => finish(new Error('thumbnail_decode'));
      media.muted = true; media.preload = 'auto';
      if (video) {
        media.onloadeddata = () => {
          const target = Number.isFinite(media.duration) && media.duration > 0 ? Math.min(0.1, media.duration / 2) : 0;
          if (target > 0) { media.onseeked = capture; media.currentTime = target; } else capture();
        };
      } else media.onload = capture;
      media.src = url;
    });
  }

  // Thumbnails are kept on this computer (IndexedDB) keyed by folder, name, size and date, so a reload or a
  // second visit shows them at once; a changed file gets a new key and is decoded again.
  let thumbDatabase = null;
  function thumbStore(mode, run) {
    if (!root.indexedDB) return Promise.resolve(null);
    if (!thumbDatabase) thumbDatabase = new Promise(resolve => {
      const request = root.indexedDB.open('foart-warehouse-thumbs', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('thumbs');
      request.onsuccess = () => resolve(request.result); request.onerror = () => resolve(null);
    });
    return thumbDatabase.then(database => database && new Promise(resolve => {
      try {
        const request = run(database.transaction('thumbs', mode).objectStore('thumbs'));
        request.onsuccess = () => resolve(request.result || null); request.onerror = () => resolve(null);
      } catch { resolve(null); }
    }));
  }
  function storedThumbnailKey(item) {
    return directory ? JSON.stringify([directory.name, folderTrail.map(folder => folder.name), item.name, item.size || item.blob?.size, item.modified || item.createdAt]) : null;
  }
  async function database() {
    if (!root.indexedDB) throw new Error('浏览器未提供本地保存空间');
    return new Promise((resolve, reject) => {
      const request = root.indexedDB.open('novaflow-local-warehouse', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('settings');
        request.result.createObjectStore('outputs', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function transaction(store, mode, run) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = run(tx.objectStore(store));
      tx.oncomplete = () => resolve(request && request.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('浏览器本地存储失败'));
    });
  }
  async function persist(record) {
    // IndexedDB belongs to the browser profile (usually the system disk), not
    // the assistant's temporary directory. Never persist unsaved media there.
    if (db && !record.blob) await transaction('outputs', 'readwrite', store => store.put(record));
  }
  const ready = (async () => {
    try {
      db = await database();
      directory = await transaction('settings', 'readonly', store => store.get('directory')) || null;
      // Scan one entry at a time: the legacy queue can contain thousands of
      // large images/videos. getAll() would load all those bytes into RAM.
      await transaction('outputs', 'readwrite', store => {
        const request = store.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          const record = cursor.value;
          // Actual files in a mapped folder are outside this store.
          if (record.blob) cursor.delete();
          else records.set(record.id, record);
          cursor.continue();
        };
      });
      if (directory) permission = await directory.queryPermission({ mode: 'readwrite' });
    } catch (error) { lastError = '仓库设置未能恢复：' + error.message; }
  })();

  function enqueue(run) {
    const next = serial.then(run, run);
    serial = next.catch(() => {});
    return next;
  }
  function pendingCount() { return [...records.values()].filter(item => item.blob).length; }
  async function clearTemporary() {
    await ready;
    return enqueue(async () => {
      for (const [id, record] of records) if (record.blob) records.delete(id);
      clearPreview(); clearThumbnails();
      feedback = '临时仓库已清理，本地文件夹中的作品仍保留';
      tell();
      if (panel && !panel.hidden) await refreshList();
    });
  }
  function tell() {
    if (!status) return;
    warehouseTitle.textContent = directory ? '本地仓库' : '临时仓库';
    folderLabel.textContent = directory ? directory.name : '连接本地文件夹';
    connectionLabel.textContent = directory ? (permission === 'granted' ? '已连接本机' : '需要恢复授权') : '尚未连接';
    connectionLabel.dataset.connected = String(!!directory && permission === 'granted');
    status.textContent = feedback || (pendingCount() ? pendingCount() + ' 个临时结果 · 关闭或刷新页面、停止本地服务后清理，请及时下载或连接文件夹保存' : directory && permission === 'granted' ? '新生成的图片、视频和音频将自动保存到此文件夹，作品不会自动删除' : '临时结果在关闭或刷新页面、停止本地服务后清理；连接本地文件夹可永久保存');
    errorLabel.textContent = lastError; errorLabel.hidden = !lastError;
    panel.querySelector('[data-warehouse-action="authorize"]').hidden = !directory || permission === 'granted';
    panel.querySelector('[data-warehouse-action="disconnect"]').hidden = !directory;
    panel.querySelector('[data-warehouse-action="open-folder"]').disabled = !directory || permission !== 'granted';
    panel.querySelector('[data-warehouse-action="retry"]').hidden = !lastError || !pendingCount() || permission !== 'granted';
  }
  function cleanName(name, type) {
    let value = String(name || '').split(/[\\/]/).pop().replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').slice(-150);
    if (!MEDIA.test(value)) {
      const ext = Object.keys(MIME).find(key => MIME[key] === type);
      if (!ext) throw new Error('不支持入库的文件类型');
      value = 'Foart_' + Date.now() + '.' + ext;
    }
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(value)) value = 'Foart_' + value;
    return value;
  }
  async function digest(blob) {
    const result = await root.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(result), value => value.toString(16).padStart(2, '0')).join('');
  }
  // A saved file never carries the source's name (that named the model): Image_20260928_001.png,
  // Video_20260928_001.mp4, numbered per day after the highest number already in the folder.
  async function write(record) {
    const ext = record.name.slice(record.name.lastIndexOf('.')).toLowerCase();
    const kind = /^video\//.test(record.blob.type || '') || /^\.(mp4|webm|mov)$/.test(ext) ? 'Video' : /^audio\//.test(record.blob.type || '') || AUDIO.test(ext) ? 'Audio' : 'Image';
    const day = new Date(record.createdAt || Date.now());
    const stem = kind + '_' + day.getFullYear() + String(day.getMonth() + 1).padStart(2, '0') + String(day.getDate()).padStart(2, '0') + '_';
    let last = 0;
    for await (const [existing] of directory.entries()) {
      const match = existing.startsWith(stem) && /^(\d+)\.[^.]+$/.exec(existing.slice(stem.length));
      if (match) last = Math.max(last, Number(match[1]));
    }
    for (let i = last + 1; i < last + 1000; i++) {
      const name = stem + String(i).padStart(3, '0') + ext;
      let file;
      try {
        await directory.getFileHandle(name);
        continue; // Never replace a user's file, even if its name collides.
      } catch (error) { if (error.name !== 'NotFoundError') throw error; }
      file = await directory.getFileHandle(name, { create: true });
      const stream = await file.createWritable();
      try { await stream.write(record.blob); await stream.close(); }
      catch (error) { await stream.abort().catch(() => {}); throw error; }
      return name;
    }
    throw new Error('同名文件过多，请更换文件夹后重试');
  }
  async function flushNow() {
    await ready;
    // A folder selected in another tab also applies to this tab's next output.
    if (db) {
      const selected = await transaction('settings', 'readonly', store => store.get('directory')) || null;
      if ((!selected || !directory || !directory.isSameEntry || !await directory.isSameEntry(selected))) folderTrail = [];
      directory = selected;
    }
    if (!directory) { tell(); return; }
    permission = await directory.queryPermission({ mode: 'readwrite' });
    if (permission !== 'granted') { tell(); return; }
    const run = async () => {
      for (const record of records.values()) {
        if (!record.blob) continue;
        const latest = db && await transaction('outputs', 'readonly', store => store.get(record.id));
        if (latest?.discarded || latest?.savedName) { records.set(record.id, latest); announce(latest); continue; }
        const name = await write(record);
        const saved = { ...record, savedName: name, blob: null };
        // Keep the retryable blob until the disk write and local index commit.
        await persist(saved); records.set(record.id, saved); announce(saved);
      }
    };
    try {
      // Another Foart tab holding the write lock must not hold this tab's queue forever (2026-11-24):
      // after 30 s the results stay pending and 重试保存 can write them.
      if (root.navigator.locks) await root.navigator.locks.request('novaflow-warehouse-write', root.AbortSignal && root.AbortSignal.timeout ? { signal: root.AbortSignal.timeout(30000) } : {}, run);
      else await run();
      lastError = '';
    } catch (error) { lastError = '未写入本地文件夹，结果仅在当前页面临时保留，请及时重试或下载：' + error.message; }
    tell();
    if (panel && !panel.hidden) await refreshList();
  }
  // A result saved while no folder was connected is written later (connect / 恢复授权 / 重试);
  // whenSaved(id, cb) hands the caller the real file name then, so its 资源列表 card can
  // take the name the 仓库 shows (2026-11-26).
  const savedWaiters = new Map();
  function announce(record) {
    const waiters = record && record.savedName ? savedWaiters.get(record.id) : null;
    if (!waiters) return;
    savedWaiters.delete(record.id);
    for (const cb of waiters) { try { cb(record.savedName); } catch (error) { console.warn('[Foart warehouse] saved callback failed', error); } }
  }
  function whenSaved(id, cb) {
    if (typeof cb !== 'function' || !id) return;
    const record = records.get(id);
    if (record && record.savedName) { cb(record.savedName); return; }
    if (!savedWaiters.has(id)) savedWaiters.set(id, []);
    savedWaiters.get(id).push(cb);
  }
  // The page notice for a result the 仓库 holds until a folder is ready.
  function pendingNotice(reason) {
    return reason === 'disconnected' ? '仓库未连接，连接后会自动保存'
      : reason === 'permission' ? '仓库需要恢复授权，授权后会自动保存'
      : '仓库暂未写入，可在仓库中重试保存';
  }
  async function save({ blob, name }) {
    await ready;
    try {
      name = cleanName(name, blob.type);
      const hash = await digest(blob), id = name + ':' + hash;
      return await enqueue(async () => {
        feedback = '';
        if (!records.has(id)) {
          const record = { id, name, hash, blob, createdAt: Date.now() };
          records.set(id, record);
        }
        await flushNow();
        // name = the file name in the folder (Video_20261125_034.mp4), so a caller can show
        // the same name in the 资源列表 that the 仓库 lists.
        const kept = records.get(id);
        if (!kept.blob) return { ok: true, pending: false, id, name: kept.savedName || kept.name };
        // Still waiting for a folder: say why, so the page can tell the user it is not lost.
        const reason = !directory ? 'disconnected' : permission !== 'granted' ? 'permission' : 'error';
        return { ok: false, pending: true, id, reason, name: kept.name };
      });
    } catch (error) { lastError = '结果入库失败：' + error.message; tell(); return { ok: false, error: lastError }; }
  }

  // A finished project (a Spine json + atlas + its pages) keeps its own file names and sits in its own
  // folder under the mapped one: <folder>/<path...>/<files>. 桃子's whole-set run saves each project
  // this way the moment it is done (2026-12-02: a two-hour run that only offered one download at the end
  // lost everything to a reboot, and the download itself needed confirming). Nothing is renamed; the
  // caller picks a path that is new. { ok, folder } or { ok: false, reason } when no folder can be written.
  const folderPart = (name) => String(name || '').replace(/[<>:"|?*\\/\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').slice(0, 80) || 'Foart';
  // A long job must never follow a change of warehouse into a different directory.
  async function captureFolder() {
    await ready;
    const selected = db ? await transaction('settings', 'readonly', store => store.get('directory')) : directory;
    return selected && await selected.queryPermission({mode:'readwrite'}) === 'granted' ? selected : null;
  }
  async function saveFolder({ path = [], files = [], expectedDirectory, preserveExisting = false } = {}) {
    await ready;
    try {
      return await enqueue(async () => {
        if (db) {
          const selected = await transaction('settings', 'readonly', store => store.get('directory')) || null;
          if ((!selected || !directory || !directory.isSameEntry || !await directory.isSameEntry(selected))) folderTrail = [];
          directory = selected;
        }
        if (!directory) return { ok: false, reason: 'disconnected' };
        if (expectedDirectory && !await directory.isSameEntry(expectedDirectory)) return { ok: false, reason: 'changed' };
        permission = await directory.queryPermission({ mode: 'readwrite' });
        if (permission !== 'granted') { tell(); return { ok: false, reason: 'permission' }; }
        let target = directory;
        for (const part of path) target = await target.getDirectoryHandle(folderPart(part), { create: true });
        for (const file of files) {
          // Recovery may see a file whose close succeeded before the receipt
          // was persisted. Compare inside the directory queue, before opening
          // a writable stream, using the same normalized name as the writer.
          if (preserveExisting) {
            let prior;
            try { prior = await (await target.getFileHandle(folderPart(file.name))).getFile(); }
            catch (error) { if (error.name !== 'NotFoundError') throw error; }
            if (prior) {
              const proposed = file.bytes instanceof root.Blob ? file.bytes : new root.Blob([file.bytes]);
              if (prior.size !== proposed.size) return { ok: false, reason: 'conflict' };
              const hash = async blob => new Uint8Array(await root.crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
              const a = await hash(prior), b = await hash(proposed);
              if (!a.every((v, i) => v === b[i])) return { ok: false, reason: 'conflict' };
              continue;
            }
          }
          const handle = await target.getFileHandle(folderPart(file.name), { create: true });
          const stream = await handle.createWritable();
          try { await stream.write(file.bytes instanceof root.Blob ? file.bytes : new root.Blob([file.bytes])); await stream.close(); }
          catch (error) { await stream.abort().catch(() => {}); throw error; }
        }
        if (panel && !panel.hidden) await refreshList();
        return { ok: true, folder: path.map(folderPart).join('/') };
      });
    } catch (error) { return { ok: false, reason: 'error', error: String(error && error.message || error) }; }
  }

  // Neither button is ever held "busy": Chrome can leave a permission request
  // unanswered without showing its prompt, and a flag kept for it made both
  // 恢复授权 and 连接 / 更换文件夹 do nothing at all (2026-11-24).
  async function connect() {
    if (!root.showDirectoryPicker) {
      lastError = '当前浏览器不支持文件夹映射，请使用 Chrome 或 Edge；待保存结果仍可在下方下载。'; tell(); return;
    }
    try {
      // Call the picker before any await so the button's user activation is kept.
      const selected = await root.showDirectoryPicker({ id: 'novaflow-warehouse', mode: 'readwrite' });
      await ready;
      await enqueue(async () => {
        directory = selected; permission = await selected.queryPermission({ mode: 'readwrite' });
        folderTrail = [];
        lastError = ''; feedback = '';
        if (db) await transaction('settings', 'readwrite', store => store.put(selected, 'directory'));
        await flushNow(); await refreshList();
      });
    } catch (error) { if (error.name !== 'AbortError') lastError = '连接文件夹失败：' + error.message; }
    finally { tell(); }
  }
  async function authorize() {
    if (!directory) return;
    const asking = directory.requestPermission({ mode: 'readwrite' });
    feedback = '请在浏览器弹出的提示中选择允许；没有看到提示时，点「连接 / 更换文件夹」重新选择这个文件夹。'; tell();
    try {
      permission = await asking;
      if (permission === 'granted') { lastError = ''; feedback = ''; void enqueue(async () => { await flushNow(); await refreshList(); }); }
      else lastError = '未取得写入权限，生成结果保留待保存。';
    } catch (error) { lastError = error.message; }
    finally { tell(); }
  }
  async function disconnect() {
    await enqueue(async () => {
      directory = null; permission = 'prompt'; lastError = '';
      folderTrail = [];
      if (db) await transaction('settings', 'readwrite', store => store.delete('directory'));
      await refreshList(); tell();
    });
  }
  // One fixed proof file: the helper deletes it after opening, and a newer click
  // overwrites it, so clicks never pile up files in the user's folder.
  const OPEN_PROOF = '.foart-open.json';
  const OPEN_PROOF_TTL = 180000;
  const STALE_PROOF = /^\.novaflow-open-[0-9a-f-]{36}\.json$/i;
  let lastOpenAt = 0;
  async function openFolder() {
    if (!directory || permission !== 'granted') throw new Error('请先连接本地文件夹并恢复授权');
    if (Date.now() - lastOpenAt < 1500) return;
    lastOpenAt = Date.now();
    const id = root.crypto.randomUUID();
    const target = directory;
    const file = await target.getFileHandle(OPEN_PROOF, { create: true });
    const stream = await file.createWritable();
    await stream.write(new Blob([JSON.stringify({ id, createdAt: Date.now() })]));
    await stream.close();
    const link = node('a', null, root.document.body);
    link.href = 'foart://warehouse/open?id=' + id + '&sub=' + encodeURIComponent(folderTrail.map(folder => folder.name).join('/'));
    link.click(); link.remove();
    feedback = '请允许浏览器打开 Foart 算力助手（需 2.0.312 及以上）。首次使用请选择仓库根目录。'; lastError = ''; tell();
    // The helper removes the proof after opening. If the prompt was cancelled or
    // the helper is missing, remove it later unless a newer click replaced it.
    root.setTimeout(() => removeProof(target, id), OPEN_PROOF_TTL);
  }
  async function removeProof(target, id) {
    try {
      const data = JSON.parse(await (await (await target.getFileHandle(OPEN_PROOF)).getFile()).text());
      if (id ? data.id === id : !(Date.now() - data.createdAt < OPEN_PROOF_TTL)) await target.removeEntry(OPEN_PROOF);
    } catch { /* Already removed by the helper. */ }
  }
  // Remove proofs left by older versions, which wrote one file per click.
  async function sweepProofs(target, names) {
    for (const name of names) await target.removeEntry(name).catch(() => {});
    await removeProof(target, '');
  }
  async function removeAsset(item) {
    return enqueue(async () => {
      if (item.pending) {
        const record = records.get(item.id);
        if (!record?.blob) throw new Error('此素材已保存，请刷新后重试');
        const discarded = { ...record, blob: null, discarded: true };
        await persist(discarded); records.set(item.id, discarded);
      } else {
        const parent = item.parent;
        if (!parent || await parent.queryPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('请先恢复文件夹写入授权');
        const current = await parent.getFileHandle(item.name);
        if (!await current.isSameEntry(item.handle)) throw new Error('文件已被替换，请刷新后重试');
        await parent.removeEntry(item.name);
      }
      const key = thumbnailKey(item), cached = thumbnailCache.get(key);
      if (cached) { thumbnailBytes -= cached.blob.size; thumbnailCache.delete(key); }
      clearPreview();
      lastError = ''; feedback = item.pending ? '已删除未保存结果' : '已从本地文件夹删除素材';
      await refreshList(); tell();
    });
  }
  function confirmRemove(item, host) {
    host.replaceChildren();
    node('span', item.pending ? '永久删除此未保存结果？' : '从电脑永久删除？无法撤销。', host);
    const yes = action(host, '确认删除', () => removeAsset(item)); yes.className = 'nf-wh-delete';
    action(host, '取消', () => { host.replaceChildren(); addDelete(item, host); });
    yes.focus();
  }
  function addDelete(item, host) {
    const button = action(host, '删除素材', () => confirmRemove(item, host));
    button.className = 'nf-wh-delete'; button.setAttribute('aria-label', '删除素材 ' + item.name);
  }
  function node(tag, text, parent) {
    const value = root.document.createElement(tag);
    if (text != null) value.textContent = text;
    if (parent) parent.appendChild(value);
    return value;
  }
  function action(parent, text, fn, id) {
    const button = node('button', text, parent); button.type = 'button';
    if (id) button.dataset.warehouseAction = id;
    button.onclick = () => Promise.resolve(fn()).catch(error => { lastError = error.message; tell(); });
    return button;
  }
  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = ''; if (preview) preview.replaceChildren();
    if (viewer) viewer.hidden = true;
  }
  function showPreview(blob, name, item) {
    clearPreview(); previewUrl = URL.createObjectURL(blob);
    viewer.hidden = false;
    const media = node(/\.(mp4|webm|mov)$/i.test(name) ? 'video' : AUDIO.test(name) ? 'audio' : 'img', null, preview);
    media.src = previewUrl; media.alt = name; media.controls = true;
    media.className = 'nf-wh-full-media';
    const details = node('div', null, preview); details.className = 'nf-wh-preview-details';
    const label = node('div', null, details); node('strong', name, label);
    const facts = node('p', (item?.dimensions ? item.dimensions + ' · ' : '') + formatBytes(blob.size), label);
    if (media.tagName === 'AUDIO') { media.style.width = 'min(560px, 90%)'; media.onloadedmetadata = () => { facts.textContent = Math.round(media.duration * 10) / 10 + ' 秒 · ' + formatBytes(blob.size); }; }
    else media[media.tagName === 'VIDEO' ? 'onloadedmetadata' : 'onload'] = () => { const dims = dimensionsOf(media); if (dims) { if (item) item.dimensions = dims; facts.textContent = dims + ' · ' + formatBytes(blob.size); } };
    action(details, '下载原文件', () => download(blob, name));
    if (item) { const actions = node('div', null, details); actions.className = 'nf-wh-asset-actions'; addDelete(item, actions); }
    viewer.querySelector('button').focus();
  }
  function dimensionsOf(media) {
    const width = media.naturalWidth || media.videoWidth, height = media.naturalHeight || media.videoHeight;
    return width && height ? width + '×' + height : '';
  }
  function formatBytes(bytes) {
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob), link = node('a', null, root.document.body);
    link.href = url; link.download = name; link.click(); link.remove();
    root.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const ICONS = {
    folder: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3Z"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 6-6 4 4 3-3 5 5"/>',
    video: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 8 6 4-6 4Z"/>',
    audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>'
  };
  function icon(type, parent) {
    const span = node('span', null, parent); span.className = 'nf-wh-icon'; span.setAttribute('aria-hidden', 'true');
    span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + ICONS[type] + '</svg>';
    return span;
  }
  function clearThumbnails() {
    if (thumbnailObserver) thumbnailObserver.disconnect();
    thumbnailQueue.length = 0;
    [...thumbnailCancels].forEach(cancel => cancel());
    thumbnailUrls.forEach(url => URL.revokeObjectURL(url)); thumbnailUrls.clear();
  }
  function renderList() {
    clearThumbnails(); listing.replaceChildren(); breadcrumbs.replaceChildren();
    const version = ++listingVersion;
    const pending = [...records.values()].filter(item => item.blob).map(item => ({ ...item, pending: true, kind: 'file' }));
    const rootCrumb = action(breadcrumbs, directory ? directory.name : '临时仓库', () => { folderTrail = []; return refreshList(); });
    rootCrumb.className = 'nf-wh-crumb';
    folderTrail.forEach((folder, index) => {
      node('span', '/', breadcrumbs);
      action(breadcrumbs, folder.name, () => { folderTrail = folderTrail.slice(0, index + 1); return refreshList(); }).className = 'nf-wh-crumb';
    });
    const visibleEntries = [...entries, ...pending];
    const counts = { all: visibleEntries.filter(item => item.kind === 'file').length, image: 0, video: 0, audio: 0 };
    visibleEntries.forEach(item => { if (item.kind === 'file') counts[/\.(mp4|webm|mov)$/i.test(item.name) ? 'video' : AUDIO.test(item.name) ? 'audio' : 'image']++; });
    panel.querySelectorAll('[data-warehouse-filter]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.warehouseFilter === filter));
      button.querySelector('.nf-wh-count').textContent = counts[button.dataset.warehouseFilter];
    });
    const needle = search.value.trim().toLowerCase();
    const items = visibleEntries.filter(item => {
      if (needle && !item.name.toLowerCase().includes(needle)) return false;
      if (item.kind === 'directory' || filter === 'all') return true;
      const type = /\.(mp4|webm|mov)$/i.test(item.name) ? 'video' : AUDIO.test(item.name) ? 'audio' : 'image';
      return filter === type;
    }).sort((a, b) => (a.kind === 'directory' ? 0 : 1) - (b.kind === 'directory' ? 0 : 1) || (sort.value === 'newest' ? (b.modified || b.createdAt || 0) - (a.modified || a.createdAt || 0) : 0) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
    summary.textContent = items.length + ' 项' + (entries.length >= 1000 ? ' · 当前目录最多读取 1,000 项' : '');
    if (!items.length) {
      const empty = node('div', null, listing); empty.className = 'nf-wh-empty'; icon(directory ? 'image' : 'folder', empty);
      const title = needle ? '没有找到匹配的文件' : filter === 'pending' ? '所有生成结果已保存' : !directory ? '把作品留在自己的电脑上' : permission !== 'granted' ? '恢复授权后继续浏览' : filter === 'all' ? '这个文件夹还没有作品' : '当前文件夹暂无' + (filter === 'video' ? '视频' : filter === 'audio' ? '音频' : '图片');
      node('h3', title, empty);
      node('p', needle ? '试试其他文件名，或清空搜索。' : filter === 'pending' ? '之后生成的新作品也会自动保存。' : !directory ? '连接一个本地文件夹，集中浏览生成的图片和视频。' : permission !== 'granted' ? '点击上方“恢复授权”，保留的生成结果会继续保存。' : '新生成的作品会自动出现在这里。旧作品需要选择原来的存储文件夹。', empty);
      if (!directory) action(empty, '选择本地文件夹', connect).className = 'nf-wh-primary';
      else if (filter === 'all' && !needle && permission === 'granted') action(empty, '返回创作', close).className = 'nf-wh-primary';
      return;
    }
    const jobs = new WeakMap();
    if (root.IntersectionObserver) thumbnailObserver = new root.IntersectionObserver(observations => {
      observations.forEach(observation => {
        const job = jobs.get(observation.target); if (!job) return;
        job.visible = observation.isIntersecting;
        if (job.visible && !job.started && !job.queued) { job.queued = true; thumbnailQueue.push(job); }
      });
      pumpThumbnails();
    }, { root: listing, rootMargin: '100px' });
    for (const item of items.slice(0, 200)) {
      const folder = item.kind === 'directory', video = /\.(mp4|webm|mov)$/i.test(item.name), audio = AUDIO.test(item.name);
      const wrapper = node('div', null, listing); wrapper.className = 'nf-wh-asset-wrap';
      const card = action(wrapper, '', async () => {
        if (folder) { folderTrail.push(item.handle); await refreshList(); }
        else showPreview(item.blob || await item.handle.getFile(), item.name, item);
      });
      card.className = 'nf-wh-asset'; card.title = item.name; card.setAttribute('aria-label', (folder ? '打开文件夹 ' : '预览 ') + item.name);
      const thumb = node('div', null, card); thumb.className = 'nf-wh-thumb' + (folder ? ' nf-wh-folder' : ''); icon(folder ? 'folder' : video ? 'video' : audio ? 'audio' : 'image', thumb);
      const typeLabel = item.pending ? '待保存' : item.name.split('.').pop().toUpperCase();
      const type = folder ? null : node('span', item.dimensions ? typeLabel + ' · ' + item.dimensions : typeLabel, thumb); if (type) type.className = 'nf-wh-type';
      const info = node('div', null, card); info.className = 'nf-wh-asset-info'; node('strong', item.name, info);
      const metaText = folder ? '文件夹' : item.pending ? formatBytes(item.blob.size) + ' · 等待保存' : formatBytes(item.size) + ' · ' + new Date(item.modified).toLocaleDateString('zh-CN');
      node('span', metaText, info);
      if (folder) continue;
      if (audio) { const actions = node('div', null, wrapper); actions.className = 'nf-wh-asset-actions'; addDelete(item, actions); continue; }
      const actions = node('div', null, wrapper); actions.className = 'nf-wh-asset-actions'; addDelete(item, actions);
      const load = async () => {
        try {
          if (version !== listingVersion) return;
          const key = thumbnailKey(item), storedKey = item.pending ? null : storedThumbnailKey(item);
          let cached = thumbnailCache.get(key);
          if (cached) { thumbnailCache.delete(key); thumbnailCache.set(key, cached); }
          else {
            const stored = storedKey ? await thumbStore('readonly', store => store.get(storedKey)) : null;
            if (stored?.blob) cached = stored;
            else {
              const file = item.blob || await item.handle.getFile();
              if (version !== listingVersion) return;
              cached = await decodeThumbnail(file, video);
              if (storedKey) void thumbStore('readwrite', store => store.put(cached, storedKey));
            }
            if (version !== listingVersion) return;
            cacheThumbnail(key, cached);
          }
          if (!thumb.isConnected) return;
          const url = URL.createObjectURL(cached.blob); thumbnailUrls.add(url);
          const media = node('img', null, thumb); media.className = 'nf-wh-thumbnail'; media.alt = ''; media.src = url;
          item.dimensions = cached.dimensions; type.textContent = typeLabel + ' · ' + cached.dimensions;
        } catch { /* A moved or undecodable file keeps its placeholder. */ }
      };
      const job = { load, version, visible: !thumbnailObserver, queued: false, started: false };
      jobs.set(card, job);
      if (thumbnailObserver) thumbnailObserver.observe(card);
      else { job.queued = true; thumbnailQueue.push(job); }

    }
    pumpThumbnails();
    if (items.length > 200) { const limit = node('p', '已显示前 200 项，可搜索文件名或进入子文件夹继续查找。', listing); limit.className = 'nf-wh-limit'; }
  }
  async function refreshList() {
    if (!listing) return;
    const version = ++scanVersion; // its own counter: a rescan that changes nothing must not cancel the thumbnails still loading
    const found = [];
    try {
      if (directory && permission === 'granted') {
        const current = folderTrail.at(-1) || directory;
        const stale = [];
        const files = [];
        for await (const [name, handle] of current.entries()) {
          if (handle.kind === 'file' && current === directory && STALE_PROOF.test(name)) { stale.push(name); continue; }
          if (handle.kind === 'directory') found.push({ name, handle, kind: 'directory' });
          else if (MEDIA.test(name)) files.push({ name, handle });
          if (found.length + files.length >= 1000) break;
        }
        for (let start = 0; start < files.length; start += 32) {
          const batch = await Promise.all(files.slice(start, start + 32).map(({ name, handle }) => handle.getFile()
            .then(file => ({ name, handle, parent: current, kind: 'file', size: file.size, modified: file.lastModified }))
            .catch(() => null))); // The file may disappear while a local generation is moving it.
          for (const item of batch) if (item) found.push(item);
        }
        if (current === directory) void sweepProofs(current, stale);
      }
    } catch (error) { lastError = '读取文件夹失败：' + error.message; tell(); }
    if (version !== scanVersion) return;
    // A rescan that finds the same files keeps the cards as they are: rebuilding hundreds of cards (and their
    // thumbnails) on every window focus is what made a full warehouse lag.
    const signature = (folderTrail.at(-1) || directory)?.name + '|' + found.map(item => item.name + ':' + (item.size || 0) + ':' + (item.modified || 0)).join('|') + '|' + [...records.values()].filter(item => item.blob).length;
    if (signature === listingSignature && listing.childElementCount && panel && !panel.hidden && listingFresh) { entries = found; return; }
    listingSignature = signature; listingFresh = true;
    entries = found; renderList();
  }
  function close() {
    panel.hidden = true; clearPreview();
    if (previousFocus && previousFocus.isConnected) previousFocus.focus();
  }
  async function open() {
    if (!panel) {
      // The dialog lives in a shadow tree. The editor's page-wide passes (style spec, split workspace, layout
      // refresh) watch and query the whole document; every card and thumbnail added here used to set them off,
      // which is what made scrolling and reopening a full warehouse lag. They cannot see inside a shadow tree.
      const shell = node('div', null, root.document.body); shell.id = 'novaflow-local-warehouse-host';
      shell.setAttribute('data-novaflow-runtime-ignore', '1');
      shadow = shell.attachShadow ? shell.attachShadow({ mode: 'open' }) : shell;
      const themed = [];
      for (const sheet of root.document.styleSheets || []) { try { for (const rule of sheet.cssRules) if (rule.cssText.includes('#novaflow-local-warehouse')) themed.push(rule.cssText.split('html body #novaflow-local-warehouse').join('#novaflow-local-warehouse')); } catch { /* cross-origin sheet */ } }
      const style = node('style', `
#novaflow-local-warehouse{position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font:13px/1.5 "Segoe UI",Tahoma,Geneva,Verdana,sans-serif;color:rgba(229,235,242,.92);color-scheme:dark;text-align:left}
#novaflow-local-warehouse *{box-sizing:border-box}
#novaflow-local-warehouse [hidden],#novaflow-local-warehouse[hidden]{display:none!important}
#novaflow-local-warehouse h2,#novaflow-local-warehouse h3,#novaflow-local-warehouse p{color:inherit;margin:0;padding:0;line-height:1.5}
#novaflow-local-warehouse .nf-wh-card{position:relative;width:min(1000px,94vw);height:min(760px,88vh);display:flex;flex-direction:column;background:#212121;border:1px solid rgba(255,255,255,.1);border-radius:8px;box-shadow:none;overflow:hidden}
#novaflow-local-warehouse button{font:inherit;color:inherit;background:none;border:1px solid transparent;border-radius:8px;padding:8px 12px;cursor:pointer;box-shadow:none;transition:background .15s,border-color .15s;flex-shrink:0;line-height:1.5}
#novaflow-local-warehouse button:hover{background:#ffffff0c}
#novaflow-local-warehouse button:focus-visible,#novaflow-local-warehouse input:focus-visible,#novaflow-local-warehouse select:focus-visible{outline:none}
#novaflow-local-warehouse .nf-wh-icon{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;flex-shrink:0}
#novaflow-local-warehouse .nf-wh-icon svg{width:100%;height:100%}
#novaflow-local-warehouse .nf-wh-header{display:flex;align-items:center;gap:14px;padding:12px 14px;background:#1d1d1d;border-bottom:1px solid #333}
#novaflow-local-warehouse .nf-wh-brand{width:44px;height:44px;display:grid;place-items:center;color:#49d8ae;background:#23b48914;border:1px solid #3bc49b2b;border-radius:12px}
#novaflow-local-warehouse .nf-wh-brand .nf-wh-icon{width:25px;height:25px}
#novaflow-local-warehouse .nf-wh-title{flex:1}
#novaflow-local-warehouse h2{font-size:13px;font-weight:600;letter-spacing:0;color:#ccc}
#novaflow-local-warehouse .nf-wh-title p{margin-top:3px;font-size:12px;color:#8c9a96}
#novaflow-local-warehouse .nf-wh-connection{display:flex;align-items:center;gap:7px;font-size:12px;color:#9facaa;background:#ffffff05;border:1px solid #ffffff0c;border-radius:5px;padding:3px 8px}
#novaflow-local-warehouse .nf-wh-connection:before{content:'';width:6px;height:6px;border-radius:50%;background:#788480}
#novaflow-local-warehouse .nf-wh-connection[data-connected="true"]{color:#70d9b7}
#novaflow-local-warehouse .nf-wh-connection[data-connected="true"]:before{background:#40d2a3;box-shadow:0 0 0 3px #40d2a313}
#novaflow-local-warehouse .nf-wh-close{display:grid;place-items:center;padding:1px 6px;color:#9a9a9a;margin-left:0}
#novaflow-local-warehouse .nf-wh-body{display:flex;flex:1;min-height:0}
#novaflow-local-warehouse .nf-wh-sidebar{width:168px;flex-shrink:0;padding:18px 10px;background:#1d1d1d;border-right:1px solid #ffffff09;display:flex;flex-direction:column;gap:6px}
#novaflow-local-warehouse .nf-wh-eyebrow{font-size:11px;font-weight:600;letter-spacing:1.5px;color:#777;padding:0 12px;margin-bottom:7px}
#novaflow-local-warehouse .nf-wh-nav{display:flex;gap:11px;align-items:center;text-align:left;padding:11px 13px;color:#aaa;border-radius:8px}
#novaflow-local-warehouse .nf-wh-nav[aria-pressed="true"]{background:#1ba879;border-color:transparent;color:#fff}
#novaflow-local-warehouse .nf-wh-count{margin-left:auto;font-size:11px;color:#aaa;font-variant-numeric:tabular-nums}
#novaflow-local-warehouse .nf-wh-folder-info{margin-top:auto;padding:16px 12px 6px;border-top:1px solid #ffffff0b;overflow:hidden}
#novaflow-local-warehouse .nf-wh-folder-info strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:7px 0;color:#ccc;font-size:13px}
#novaflow-local-warehouse .nf-wh-folder-info p{color:#888;font-size:11px;line-height:1.8}
#novaflow-local-warehouse .nf-wh-folder-info button{margin-top:12px;font-size:11px;padding:5px 8px;color:#999;border-color:#ffffff10}
#novaflow-local-warehouse .nf-wh-main{flex:1;min-width:0;display:flex;flex-direction:column}
#novaflow-local-warehouse .nf-wh-toolbar{display:flex;align-items:center;gap:8px;padding:10px 18px 8px;flex-wrap:wrap}
#novaflow-local-warehouse .nf-wh-breadcrumbs{display:flex;align-items:center;gap:3px;flex:1;min-width:100px;flex-wrap:wrap;color:#888}
#novaflow-local-warehouse .nf-wh-crumb{padding:5px 7px;color:#ccc;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#novaflow-local-warehouse .nf-wh-secondary{border-color:#ffffff16;background:#333;color:#ccc;font-size:12px}
#novaflow-local-warehouse .nf-wh-primary{background:#1ba879;color:#fff;border-color:transparent;font-weight:550}
#novaflow-local-warehouse .nf-wh-primary:hover{background:#22b988}
#novaflow-local-warehouse .nf-wh-filters{display:flex;align-items:center;gap:12px;padding:0 18px 10px;border-bottom:1px solid #ffffff08}
#novaflow-local-warehouse .nf-wh-search{display:flex;align-items:center;gap:9px;max-width:340px;flex:1;border:1px solid #ffffff0f;border-radius:8px;background:#090909;padding:7px 11px;color:#777}
#novaflow-local-warehouse input{color:#ddd;background:none;border:0;outline:none;font:inherit;width:100%;min-width:60px;padding:0;height:22px}
#novaflow-local-warehouse input::placeholder{color:#777}
#novaflow-local-warehouse select{font:inherit;font-size:12px;background:#303030;border:1px solid #ffffff10;color:#aaa;border-radius:7px;padding:8px;max-width:130px}
#novaflow-local-warehouse .nf-wh-summary{color:#888;margin-left:auto;white-space:nowrap;font-size:12px}
#novaflow-local-warehouse .nf-wh-list{flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));grid-auto-rows:max-content;align-content:start;gap:10px;padding:14px;scrollbar-width:thin;scrollbar-color:#3d4b44 transparent}
#novaflow-local-warehouse .nf-wh-asset{min-width:0;overflow:hidden;background:#292929;border:1px solid #ffffff0b;padding:0;border-radius:10px;text-align:left}
#novaflow-local-warehouse .nf-wh-asset:hover{background:#333;border-color:#46bc9266}
#novaflow-local-warehouse .nf-wh-asset-wrap{content-visibility:auto;contain-intrinsic-size:auto 164px;min-width:0;border:1px solid #ffffff12;border-radius:8px;overflow:hidden;background:#262626}
#novaflow-local-warehouse .nf-wh-asset-wrap .nf-wh-asset{width:100%;border:0;border-radius:0}
#novaflow-local-warehouse .nf-wh-asset-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px;padding:1px 5px;font-size:11px}
#novaflow-local-warehouse .nf-wh-asset-actions button{padding:2px 6px;font-size:11px}
#novaflow-local-warehouse .nf-wh-delete{color:#e6a3a3}
#novaflow-local-warehouse button:disabled{opacity:.45;cursor:default}
#novaflow-local-warehouse .nf-wh-thumb{position:relative;aspect-ratio:4/3;background:#141414;display:grid;place-items:center;color:#516c5b;overflow:hidden}
#novaflow-local-warehouse .nf-wh-thumb>.nf-wh-icon{width:28px;height:28px}
#novaflow-local-warehouse .nf-wh-folder{background:#242424;color:#76cfa6}
#novaflow-local-warehouse .nf-wh-folder>.nf-wh-icon{width:40px;height:40px}
#novaflow-local-warehouse .nf-wh-thumbnail{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#141414}
#novaflow-local-warehouse .nf-wh-type{position:absolute;bottom:6px;left:6px;z-index:1;border-radius:4px;background:#0a100ecc;color:#d9e8df;padding:2px 6px;font-size:9px;letter-spacing:.3px;white-space:nowrap}
#novaflow-local-warehouse .nf-wh-asset-info{padding:6px 9px;display:flex;flex-direction:column;gap:2px}
#novaflow-local-warehouse .nf-wh-asset-info strong{font-size:12px;font-weight:500;color:#ccc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#novaflow-local-warehouse .nf-wh-asset-info>span{color:#888;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#novaflow-local-warehouse .nf-wh-empty{grid-column:1/-1;min-height:320px;height:100%;display:flex;align-items:center;justify-content:center;flex-direction:column;text-align:center;padding:32px}
#novaflow-local-warehouse .nf-wh-empty>.nf-wh-icon{width:68px;height:68px;background:#24ae7d0a;border:1px solid #38aa7a20;border-radius:20px;padding:17px;color:#588c72;margin-bottom:22px}
#novaflow-local-warehouse .nf-wh-empty h3{font-size:17px;font-weight:500;color:#ccc;margin-bottom:9px}
#novaflow-local-warehouse .nf-wh-empty p{font-size:12px;line-height:1.9;color:#999;max-width:380px}
#novaflow-local-warehouse .nf-wh-empty button{margin-top:25px;padding:9px 22px}
#novaflow-local-warehouse .nf-wh-footer{display:flex;align-items:center;gap:15px;padding:11px 24px;font-size:11px;color:#888;border-top:1px solid #ffffff09}
#novaflow-local-warehouse .nf-wh-footer span:last-child{margin-left:auto;white-space:nowrap}
#novaflow-local-warehouse .nf-wh-error{background:#7a3d1c2b;border-bottom:1px solid #bb754d38;color:#efb793;padding:10px 24px;white-space:pre-wrap}
#novaflow-local-warehouse .nf-wh-limit{grid-column:1/-1;color:#999;font-size:12px}
#novaflow-local-warehouse .nf-wh-viewer{position:absolute;inset:0;background:#1d1d1dfc;z-index:2;display:flex;flex-direction:column;padding:20px}
#novaflow-local-warehouse .nf-wh-viewer>button{align-self:flex-end;margin-bottom:12px;color:#aaa}
#novaflow-local-warehouse .nf-wh-preview{display:flex;flex-direction:column;flex:1;min-height:0;gap:20px}
#novaflow-local-warehouse .nf-wh-full-media{width:100%;height:100%;min-height:0;flex:1;object-fit:contain;background:#101010;border-radius:8px}
#novaflow-local-warehouse .nf-wh-preview-details{display:flex;align-items:center;gap:20px;padding:0 8px 4px}
#novaflow-local-warehouse .nf-wh-preview-details>div{flex:1;overflow-wrap:anywhere}
#novaflow-local-warehouse .nf-wh-preview-details strong{font-size:13px;font-weight:500;color:#ddd}
#novaflow-local-warehouse .nf-wh-preview-details p{font-size:11px;color:#999;margin-top:5px}
#novaflow-local-warehouse .nf-wh-preview-details button{border-color:#ffffff1a}
@media(max-width:760px){#novaflow-local-warehouse .nf-wh-card{height:94vh;width:96vw;border-radius:12px}#novaflow-local-warehouse .nf-wh-header{padding:17px}#novaflow-local-warehouse .nf-wh-connection{display:none}#novaflow-local-warehouse .nf-wh-sidebar{width:145px;padding:19px 8px}#novaflow-local-warehouse .nf-wh-nav{padding:10px 7px;gap:7px}#novaflow-local-warehouse .nf-wh-toolbar,#novaflow-local-warehouse .nf-wh-filters{padding-left:15px;padding-right:15px}#novaflow-local-warehouse .nf-wh-list{padding:15px;grid-template-columns:repeat(auto-fill,minmax(135px,1fr));gap:12px}#novaflow-local-warehouse .nf-wh-footer span:last-child{display:none}#novaflow-local-warehouse .nf-wh-empty{min-height:260px;padding:15px}}
`, shadow);
      style.dataset.novaflowWarehouse = '1';
      if (themed.length) node('style', themed.join('\n'), shadow);
      // The page's button and dropdown look, which no longer reaches in here.
      node('style', `#novaflow-local-warehouse button{border:0!important}
#novaflow-local-warehouse select{appearance:none;-webkit-appearance:none;border:0!important;padding-right:28px!important;cursor:pointer;background-repeat:no-repeat;background-position:right 10px center;background-size:10px 6px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23bdbdbd' stroke-width='1.3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")}
#novaflow-local-warehouse :focus,#novaflow-local-warehouse :focus-visible{outline:none!important}`, shadow);
      panel = node('div', null, shadow); panel.id = 'novaflow-local-warehouse'; panel.hidden = true;
      // Styled by its own sheet: the brand runtime skips it, or every thumbnail
      // loaded while scrolling set off a page-wide style pass over its cards.
      panel.setAttribute('data-novaflow-runtime-ignore', '1');
      const card = node('section', null, panel); card.className = 'nf-wh-card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', '本地仓库');
      const header = node('header', null, card); header.className = 'nf-wh-header';
      const title = node('div', null, header); title.className = 'nf-wh-title'; warehouseTitle = node('h2', '临时仓库', title);
      connectionLabel = node('span', '', header); connectionLabel.className = 'nf-wh-connection';
      const x = action(header, '', close, 'close'); x.className = 'nf-wh-close'; x.setAttribute('aria-label', '关闭仓库'); icon('close', x);
      errorLabel = node('div', '', card); errorLabel.className = 'nf-wh-error'; errorLabel.setAttribute('role', 'alert');
      const body = node('div', null, card); body.className = 'nf-wh-body';
      const sidebar = node('nav', null, body); sidebar.className = 'nf-wh-sidebar'; sidebar.setAttribute('aria-label', '仓库分类');
      node('p', '作品库', sidebar).className = 'nf-wh-eyebrow';
      for (const [key, label, symbol] of [['all', '全部作品', 'grid'], ['image', '图片', 'image'], ['video', '视频', 'video'], ['audio', '音频', 'audio']]) {
        const button = action(sidebar, '', () => { filter = key; renderList(); }); button.className = 'nf-wh-nav'; button.dataset.warehouseFilter = key; icon(symbol, button); node('span', label, button); node('span', '0', button).className = 'nf-wh-count';
      }
      const folderInfo = node('div', null, sidebar); folderInfo.className = 'nf-wh-folder-info';
      node('p', '保存位置', folderInfo); folderLabel = node('strong', '', folderInfo); node('p', '文件仅在本机浏览', folderInfo);
      action(folderInfo, '断开映射', disconnect, 'disconnect');
      const main = node('div', null, body); main.className = 'nf-wh-main';
      const toolbar = node('div', null, main); toolbar.className = 'nf-wh-toolbar';
      breadcrumbs = node('div', null, toolbar); breadcrumbs.className = 'nf-wh-breadcrumbs'; breadcrumbs.setAttribute('aria-label', '当前文件夹');
      action(toolbar, '恢复授权', authorize, 'authorize').className = 'nf-wh-primary';
      action(toolbar, '重试保存', () => enqueue(flushNow), 'retry').className = 'nf-wh-secondary';
      action(toolbar, '打开 Windows 文件夹', openFolder, 'open-folder').className = 'nf-wh-secondary';
      action(toolbar, '连接 / 更换文件夹', connect, 'connect').className = 'nf-wh-secondary';
      const filters = node('div', null, main); filters.className = 'nf-wh-filters';
      const searchBox = node('label', null, filters); searchBox.className = 'nf-wh-search'; icon('search', searchBox);
      search = node('input', null, searchBox); search.type = 'search'; search.placeholder = '搜索当前文件夹'; search.setAttribute('aria-label', '搜索作品'); search.oninput = renderList;
      summary = node('span', '', filters); summary.className = 'nf-wh-summary';
      sort = node('select', null, filters); sort.setAttribute('aria-label', '作品排序');
      node('option', '最新优先', sort).value = 'newest'; node('option', '文件名', sort).value = 'name'; sort.onchange = renderList;
      listing = node('div', null, main); listing.className = 'nf-wh-list'; listing.setAttribute('aria-label', '仓库文件');
      const footer = node('footer', null, main); footer.className = 'nf-wh-footer'; status = node('span', '', footer); status.setAttribute('role', 'status');
      viewer = node('div', null, card); viewer.className = 'nf-wh-viewer'; viewer.hidden = true;
      const previewClose = action(viewer, '', () => { clearPreview(); panel.querySelector('[data-warehouse-action="close"]').focus(); });
      previewClose.className = 'nf-wh-close'; previewClose.setAttribute('aria-label', '关闭预览'); icon('close', previewClose);
      preview = node('div', null, viewer); preview.className = 'nf-wh-preview';
      // Focus moves between the editor and the docked chat all the time: rescan at most every 3 s.
      let focusScan = 0;
      root.addEventListener('focus', () => { if (panel.hidden || Date.now() - focusScan < 3000) return; focusScan = Date.now(); void enqueue(async () => { await flushNow(); await refreshList(); }).catch(error => { lastError = error.message; tell(); }); });
      panel.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.stopPropagation(); if (!viewer.hidden) clearPreview(); else close(); }
        if (event.key === 'Tab') {
          const buttons = [...(viewer.hidden ? card : viewer).querySelectorAll('button,input,select,video')].filter(button => button.getClientRects().length);
          const focused = shadow.activeElement || root.document.activeElement;
          if (event.shiftKey && focused === buttons[0]) { event.preventDefault(); buttons.at(-1).focus(); }
          else if (!event.shiftKey && focused === buttons.at(-1)) { event.preventDefault(); buttons[0].focus(); }
        }
      });
    }
    previousFocus = root.document.activeElement; panel.hidden = false;
    tell(); panel.querySelector('button').focus();
    await ready; await enqueue(async () => { await flushNow(); await refreshList(); }); tell();
    return { ok: true, result: { opened: true, mapped: !!directory } };
  }
  root.NovaFlowWebWarehouse = { open, save, saveFolder, captureFolder, whenSaved, pendingNotice, connect, authorize, disconnect, openFolder, removeAsset, clearTemporary, ready };
})(typeof window !== 'undefined' ? window : globalThis);
