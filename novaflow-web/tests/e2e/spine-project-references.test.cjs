const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
require('../../renderer/spine-auto-mesh-attach.js')
const Attach = globalThis.NovaFlowAutoMeshAttach
const source = fs.readFileSync(path.resolve(__dirname, '../../renderer/spine-skeleton-editor.js'), 'utf8').replace(/\r\n/g, '\n')
const section = (a, b) => source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)))
const fn = name => source.match(new RegExp('^  (?:async )?function ' + name + '\\([^]*?^  \\}', 'm'))[0]

function disk(name = 'project') {
  let clock = 100
  const root = dir(name)
  const bytesOf = async (b) => {
    if (typeof b === 'string') return new TextEncoder().encode(b)
    if (b instanceof Blob) return new Uint8Array(await b.arrayBuffer())
    if (b instanceof ArrayBuffer) return new Uint8Array(b)
    if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
    return new Uint8Array(b)
  }
  function dir(name, parent) {
    const nodes = new Map()
    return { kind: 'directory', name, parent, nodes, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
      async *entries() { yield* nodes },
      async resolve(other) { const parts = []; for (let n = other; n; n = n.parent) { if (n === this) return parts.reverse(); parts.push(n.name) } return null },
      async removeEntry(name) { nodes.delete(name) },
      async getDirectoryHandle(name, opts = {}) { if (!nodes.has(name) && opts.create) nodes.set(name, dir(name, this)); const n = nodes.get(name); if (!n || n.kind !== 'directory') throw Error('NotFound'); return n },
      async getFileHandle(name, opts = {}) {
        if (!nodes.has(name) && opts.create) nodes.set(name, { kind: 'file', name, parent: this, data: new File([], name),
          async getFile() { return this.data },
          async remove() { if (this.parent) this.parent.nodes.delete(this.name) },
          async move(dest, newName) {
            const dir = typeof dest === 'string' ? this.parent : dest
            const next = typeof dest === 'string' ? dest : (newName || this.name)
            if (dir.nodes.has(next) && dir.nodes.get(next) !== this) { const err = new Error('exists'); err.name = 'InvalidModificationError'; throw err }
            this.parent.nodes.delete(this.name)
            this.name = next
            this.parent = dir
            dir.nodes.set(next, this)
          },
          // createWritable() without keepExistingData drops the bytes immediately, which is the
          // failure mode a project save has to avoid. keepExistingData holds them until close.
          async createWritable(opts = {}) {
            const n = this
            const keep = !!(opts && opts.keepExistingData)
            const original = n.data
            if (!keep) n.data = new File([], n.name, { lastModified: clock++ })
            let buf = keep ? new Uint8Array(await original.arrayBuffer()) : new Uint8Array(0)
            let pos = 0
            const publish = () => { n.data = new File([buf], n.name, { lastModified: clock++ }) }
            return {
              async write(b) {
                const chunk = await bytesOf(b)
                const next = new Uint8Array(Math.max(buf.length, pos + chunk.length))
                next.set(buf)
                next.set(chunk, pos)
                buf = next
                pos += chunk.length
                publish()
              },
              async truncate(size) {
                const next = new Uint8Array(size)
                next.set(buf.subarray(0, Math.min(size, buf.length)))
                buf = next
                pos = Math.min(pos, size)
                publish()
              },
              async close() { publish() },
              async abort() { n.data = original },
            }
          },
        })
        const n = nodes.get(name); if (!n || n.kind !== 'file') throw Error('NotFound'); return n
      },
    }
  }
  return { root, async put(rel, data) { const parts = rel.split('/'); let d = root; for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true }); const f = await d.getFileHandle(parts.at(-1), { create: true }); const w = await f.createWritable(); await w.write(data); await w.close(); return f } }
}
const json = () => ({ skeleton: { spine: '3.8.99' }, bones: [{ name: 'root' }], slots: [{ name: 'pic', bone: 'root', attachment: 'pic' }],
  skins: [{ name: 'default', attachments: { pic: { pic: { width: 1, height: 1 } } } }], animations: { idle: { bones: { root: { rotate: [{ angle: 5 }] } } } } })
const atlas = () => Attach.synthesizeAtlas([{ fileName: 'pic.png', width: 1, height: 1 }])
async function gzip(data) { return new Uint8Array(await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()) }
async function unpack(bytes) { return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()) }
function fixture() {
  const state = { json: json(), atlasText: atlas(), fileName: 'scene.json', name: 'scene', images: new Map(), folderKey: 'key', sections: new Set(), pma: false, history: [], future: [] }
  const projects = [{ snap: null }], records = new Map(), status = [], picker = []
  const w = { NovaFlowSequenceAtlas: { safeName: s => s }, showSaveFilePicker: async () => { throw Error('not configured') }, showDirectoryPicker: async opts => { picker.push(opts); if (!w.directory) return null; return w.directory } }; w.parent = w
  const c = vm.createContext({ console, setTimeout, clearTimeout, window: w, state, projects, activeProject: 0, Blob, File, Response, CompressionStream, DecompressionStream, Uint8Array, fetch,
    sourceAudio: async () => [], audioPlayer: { stop() {} },
    Attach, lower: s => String(s).toLowerCase(), stem: s => s.replace(/\.[^.]+$/, ''), baseName: s => s.split('/').pop(),
    rt: {}, pagePixels: new Map(), frameThumbs: new Map(), imgTree: null, refresh() {}, applyJson(j) { state.json = j }, prepareExternalPage: im => im,
    imageFromBlob: async blob => ({ naturalWidth: 1, naturalHeight: 1, blob }),
    folderDbDo: async (_mode, run) => run({ get: k => records.get(k), getAll: () => [...records.values()], put: (v, k) => records.set(k, v) }),
    status: (...a) => status.push(a),
  })
  vm.runInContext(section('  const IMG_RX =', '  /**\n   * New material into the image folder:') +
    section('  const PROJECT_FILE_FORMAT =', '  /** The 工程 属性 X / Y boxes') + section('  const pageEntry =', '  function readProjectData('), c)
  vm.runInContext(section('  async function pickDirectory(', '  /** Premultiplied pixels'), c)
  c.loadParts = async p => {
    if (state.json && projects[c.activeProject]) projects[c.activeProject].snap = { ...state }
    Object.assign(state, { json: p.json, name: p.label, fileName: p.jsonName, atlasName: p.atlasName, atlasText: p.atlasText,
      imageFolder: p.imageFolder, pendingFolder: p.pendingFolder || null, projectAccessContext: p.projectAccessContext || null, projectDirectory: p.projectDirectory, projectAccessRoot: p.projectAccessRoot, projectImageRefs: p.imageRefs || [], imagePath: p.imagePath,
      images: new Map((p.images || []).map(im => [im.fileName.toLowerCase(), { ...im, img: { naturalWidth: 1, naturalHeight: 1 } }])), folderKey: p.folderKey, pma: !!p.pma })
    projects.push({ snap: null, visible: p.visible !== false }); c.activeProject = projects.length - 1
  }
  c.switchProject = n => { c.activeProject = n; if (projects[n].snap) Object.assign(state, projects[n].snap) }
  c.pictureRels = async root => Array.from(await c.listProjectImages(c.folderFromHandle(root, root.name)), f => f.rel)
  let opened = false
  return { c, state, projects, records, status, picker, window: w,
    realLifecycle() {
      Object.assign(state, { temp: new Map(), collapsed: new Set() })
      Object.assign(c, { projectSerial: 0, newFolderKey: () => 'new-key', fit() {}, depthOf: () => 0, rememberFolder() {},
        TREE_FILTERS: [['bones'], ['slots'], ['images']], document: { querySelectorAll: () => [] },
        pv: { items: new Map() }, pfx: null, imgSeen: { folder: null, names: new Map() }, hostListeners: new Set(), watchImageFolder() {},
        $: () => ({}), Ops: { tidy: j => j, prepare: j => j, pruneDeadKeys: () => 0 }, leaveProjectEdits() {}, dropProjectRuntime() {}, renderTree() {},
        snapProject: () => ({ ...state, temp: new Map(state.temp), collapsed: new Set(state.collapsed) }),
        restoreProject: snap => Object.assign(state, snap),
        projectName: i => i === c.activeProject ? state.name : projects[i].snap.name,
      })
      w.confirm = () => true
      vm.runInContext(section('  function createEditorState()', '  const state =') +
        [fn('clearReplacedWorkspace'), fn('gridKeys'), fn('relayOldSequenceKeys'), fn('loadParts'), fn('loadSource'), fn('newProject'), fn('deleteProject')].join('\n'), c)
    },
    save: async dir => { c.dir = dir; return unpack((await vm.runInContext('projectFileBytes(dir)', c)).bytes) },
    open: async (data, handle, options) => { if (!opened) { projects.length = 0; state.json = null; c.activeProject = -1; opened = true } c.input = data; c.handle = handle; c.options = options; return vm.runInContext('openProjectFile(input, handle, options)', c) },
  }
}

test('v2 saves external relative references with no embedded image bytes and leaves current source files intact', async () => {
  const d = disk(), file = await d.put('pic.png', 'latest disk pixels'), f = fixture()
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  f.state.images.set('pic.png', { blob: new Blob(['obsolete snapshot']) })
  const before = JSON.stringify(f.state.json), out = await f.save(d.root)
  assert.equal(out.version, 2)
  assert.equal(out.projects[0].imagePath, '.')
  assert.deepEqual(out.projects[0].images, [{ fileName: 'pic.png', path: 'pic.png', pma: false }])
  assert(!JSON.stringify(out).includes('data:image'))
  assert(!JSON.stringify(out).includes('obsolete snapshot'))
  assert.equal(await (await file.getFile()).text(), 'latest disk pixels')
  assert.equal(await f.state.images.get('pic.png').blob.text(), 'latest disk pixels')
  assert.equal(JSON.stringify(f.state.json), before)
})

test('session-created pictures become separate files beside .foart, then reopen from disk changes', async () => {
  const d = disk(), f = fixture()
  f.state.images.set('pic.png', { blob: new Blob(['generated']), img: { naturalWidth: 1, naturalHeight: 1 } })
  const out = await f.save(d.root)
  assert.equal(await (await (await d.root.getFileHandle('pic.png')).getFile()).text(), 'generated')
  await d.put('pic.png', 'updated after save')
  const g = fixture()
  await g.open(new File([await gzip(out)], 'scene.foart'), null, { directory: { handle: d.root } })
  assert.equal(await g.state.images.get('pic.png').blob.text(), 'updated after save')
  assert(!JSON.stringify(out.projects[0].images).includes('generated'))
})

test('a project and its image subdirectory move together without old cached folder pixels', async () => {
  const d = disk(), imageDir = await d.root.getDirectoryHandle('PNG', { create: true }), f = fixture()
  await d.put('PNG/pic.png', 'original')
  f.state.imageFolder = f.c.folderFromHandle(imageDir, 'PNG')
  const out = await f.save(d.root)
  assert.equal(out.projects[0].imagePath, 'PNG')
  const moved = disk('moved'), project = await moved.put('scene.foart', await gzip(out))
  await moved.put('PNG/pic.png', 'moved current pixels')
  const g = fixture(); g.records.set('key', { handle: imageDir, projectDirectory: d.root })
  g.window.directory = moved.root
  await g.open(await project.getFile(), project, { directory: { handle: moved.root } })
  assert.equal(g.picker.length, 0)
  assert.equal(await g.state.images.get('pic.png').blob.text(), 'moved current pixels')
})

test('legacy embedded projects migrate to external files on save, preserving their animation', async () => {
  const d = disk(), f = fixture()
  const p = { json: json(), atlasText: atlas(), fileName: 'scene.json', name: 'scene', folderKey: 'old', images: [{ fileName: 'pic.png', dataUrl: 'data:image/png;base64,' + Buffer.from('legacy pixels').toString('base64') }] }
  await f.open(new File([await gzip({ format: 'novaflow-spine-projects', version: 1, active: 0, projects: [p] })], 'old.nfproj'), null, { directory: { handle: d.root } })
  const out = await f.save(d.root)
  assert.equal(out.version, 2)
  assert.deepEqual(out.projects[0].json.animations, p.json.animations)
  assert.equal(await (await (await d.root.getFileHandle('pic.png')).getFile()).text(), 'legacy pixels')
  assert(!JSON.stringify(out).includes('dataUrl'))
})

test('a project with missing external pictures saves its references and edits without inventing pixels', async () => {
  const d = disk(), f = fixture()
  const p = { json: json(), atlasText: atlas(), fileName: 'scene.json', name: 'scene', images: [{ fileName: 'pic.png', path: 'pic.png', dataUrl: 'data:image/png;base64,eA==' }] }
  await f.open(new File([await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] })], 'scene.nfproj'), null, { directory: { handle: d.root } })
  assert.equal(f.state.images.size, 0)
  assert.match(f.status.at(-1)[0], /缺少 1 张外部图片/)
  const saved = await f.save(d.root)
  assert.equal(saved.projects[0].images[0].path, 'pic.png')
  assert.deepEqual(saved.projects[0].json, p.json)
  assert.equal(d.root.nodes.size, 0)
})

test('resource paths cannot write outside the selected image directory', () => {
  const { c } = fixture()
  for (const p of ['../secret.png', 'C:/secret.png', '/secret.png', 'data:image/png']) assert.throws(() => c.projectPath(p))
  assert.deepEqual(Array.from(c.projectPath('../PNG', ['sub'])), ['PNG'])
})

test('a changed recorded image path stays missing without guessing a similarly named subtree', async () => {
  const d = disk(), f = fixture()
  await d.put('images/JPG/pic.png', 'correct JPG pixels')
  await d.put('images/PNG/pic.png', 'different PNG pixels')
  const p = { json: json(), atlasText: atlas(), fileName: 'spin.json', name: 'spin', imagePath: '.', visible: false,
    images: [{ fileName: 'pic.png', path: 'JPG/pic.png', pma: true }] }
  await f.open(new File([await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] })], 'spin.foart'), null, { directory: { handle: d.root } })
  assert.equal(f.state.images.size, 0)
  assert.equal(f.projects[0].visible, false)
  assert.match(f.status.at(-1)[0], /当前工程「spin」已隐藏/)
  assert.match(f.status.at(-1)[0], /MISSING/)
  await f.c.refreshFolderPictures(f.state, f.state.imageFolder)
  assert.equal(f.state.images.size, 0, 'live folder refresh also respects the recorded path')
})

test('exact project references win and ambiguous relocated copies are left missing', async () => {
  const d = disk(), f = fixture()
  await d.put('JPG/exact.png', 'exact')
  await d.put('images/JPG/exact.png', 'relocated')
  await d.put('first/JPG/ambiguous.png', 'first')
  await d.put('second/JPG/ambiguous.png', 'second')
  await d.put('PNG/missing.png', 'wrong directory')
  const folder = f.c.folderFromHandle(d.root, d.root.name)
  const images = await f.c.referencedProjectImages([
    { fileName: 'exact.png', path: 'JPG/exact.png' },
    { fileName: 'ambiguous.png', path: 'JPG/ambiguous.png' },
    { fileName: 'missing.png', path: 'JPG/missing.png' },
  ], folder)
  assert.equal(images.length, 1)
  assert.equal(await images[0].blob.text(), 'exact')
})

test('empty setup pose suggests an attachment animation instead of the first empty animation', async () => {
  const d = disk(), f = fixture(), j = json()
  delete j.slots[0].attachment
  j.animations = { auto: {}, idle: { slots: { pic: { attachment: [{ name: 'pic' }] } } } }
  const before = JSON.stringify(j)
  const p = { json: j, atlasText: atlas(), fileName: 'spin.json', name: 'spin', images: [] }
  await f.open(new File([await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] })], 'spin.foart'), null, { directory: { handle: d.root } })
  assert.match(f.status.at(-1)[0], /设置姿势没有显示附件.*选择动画「idle」/)
  assert.equal(JSON.stringify(f.state.json), before, 'opening never rewrites authored setup attachments or animation')
  assert.equal(f.projects[0].visible, true)
})

test('an explicitly assigned folder outside the project directory stays external without copying or embedding', async () => {
  const d = disk('project'), images = disk('chosen-images'), f = fixture()
  await images.put('pic.png', 'current external bytes')
  f.state.imageFolder = f.c.folderFromHandle(images.root, images.root.name)
  const out = await f.save(d.root)
  assert.equal(out.projects[0].externalFolder, true)
  assert.equal(out.projects[0].imagePath, 'chosen-images')
  assert.equal(d.root.nodes.size, 0)
  const project = await d.put('scene.foart', await gzip(out)), g = fixture()
  g.records.set('key', f.records.get('key'))
  await g.open(await project.getFile(), project)
  assert.equal(g.picker.length, 0)
  assert.equal(await g.state.images.get('pic.png').blob.text(), 'current external bytes')
})

test('Ctrl+S retains its file, does not re-read every picture, and the folder watch brings modified pixels', async () => {
  const d = disk(), f = fixture(), handle = await d.put('scene.foart', '')
  await d.put('pic.png', 'first')
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  let saves = 0
  f.window.showSaveFilePicker = async opts => { saves++; assert.equal(opts.startIn, d.root); return handle }
  const read = async (rel) => new Uint8Array(await (await (await d.root.getFileHandle(rel)).getFile()).arrayBuffer())
  await vm.runInContext('saveProjectFileNow()', f.c)
  const first = await read('scene.foart')
  assert.equal((await unpack(first)).version, 2)
  await d.put('pic.png', 'second')
  const r = await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(r.overwritten, true)
  assert.equal(saves, 1)
  assert.equal(f.picker.length, 0)
  assert.equal(await f.state.images.get('pic.png').blob.text(), 'first', 'a save leaves pixels to the folder watch')
  await vm.runInContext('refreshFolderPictures(state, state.imageFolder)', f.c)
  assert.equal(await f.state.images.get('pic.png').blob.text(), 'second')
  assert.equal((await unpack(await read('scene.foart'))).version, 2)
  assert.equal(d.root.nodes.has('scene.foart.bak'), false)
  assert.equal([...d.root.nodes.keys()].some((n) => String(n).endsWith('.tmp')), false)
})

test('Ctrl+S saved outside any granted folder asks for the file location once and never for a folder', async () => {
  const d = disk('project'), images = disk('img'), f = fixture()
  await images.put('pic.png', 'pixels')
  f.state.imageFolder = f.c.folderFromHandle(images.root, images.root.name)
  let saves = 0
  f.window.showSaveFilePicker = async () => { saves++; return d.root.getFileHandle('scene.foart', { create: true }) }
  f.window.directory = images.root
  const first = await vm.runInContext('saveProjectFileNow()', f.c)
  const second = await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(saves, 1)
  assert.equal(f.picker.length, 0)
  assert.equal(first.overwritten, false)
  assert.equal(second.overwritten, true)
  const out = await unpack(new Uint8Array(await (await (await d.root.getFileHandle('scene.foart')).getFile()).arrayBuffer()))
  assert.equal(out.projects[0].imagePath, 'img')
  assert.equal(out.projects[0].externalFolder, true)
  assert.equal(out.projects[0].images[0].path, 'pic.png')
})

test('an opened project with no granted folder saves back into its file without asking for a folder', async () => {
  const d = disk('project'), f = fixture()
  const p = { name: 'scene', fileName: 'scene.json', json: json(), atlasText: atlas(), imagePath: 'art', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  const handle = await d.put('scene.foart', await gzip({ format: 'foart-spine-projects', version: 2, projects: [p] }))
  await f.open(await handle.getFile(), handle)
  f.picker.length = 0
  f.window.showSaveFilePicker = async () => { throw Error('no save dialog expected') }
  const r = await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(r.overwritten, true)
  assert.equal(f.picker.length, 0)
  const out = await unpack(new Uint8Array(await (await handle.getFile()).arrayBuffer()))
  assert.equal(out.projects[0].imagePath, 'art')
  assert.deepEqual(out.projects[0].images.map((im) => im.path), ['pic.png'])
})

test('deleting an external picture does not resurrect a runtime copy when saving', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', 'present')
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  await f.save(d.root)
  d.root.nodes.delete('pic.png')
  await f.c.refreshFolderPictures(f.state, f.state.imageFolder)
  assert.equal(f.state.images.has('pic.png'), false)
  const saved = await f.save(d.root)
  assert.equal(saved.projects[0].images[0].path, 'pic.png')
  assert.equal(d.root.nodes.has('pic.png'), false)
})

test('a generated swap frame is persisted separately from the picked source and reopens with its exact bytes', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', 'unmodified replacement source')
  await d.put('__nf_swap_13.png', 'another existing file')
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  f.state.atlasText = Attach.synthesizeAtlas([{ fileName: '__nf_swap_13.png', name: 'pic', width: 1, height: 1 }])
  const blob = new Blob(['padded swap pixels'])
  f.state.images.set('__nf_swap_13.png', { fileName: '__nf_swap_13.png', blob, img: { naturalWidth: 1, naturalHeight: 1 }, pma: false, sessionGenerated: true })
  const saved = await f.save(d.root), ref = saved.projects[0].images[0]
  assert.equal(ref.fileName, '__nf_swap_13.png')
  assert.equal(ref.path, 'pic_2.png', 'named after its picture, never overwriting an existing disk file')
  assert.equal(await (await (await d.root.getFileHandle(ref.path)).getFile()).text(), 'padded swap pixels')
  assert.equal(await (await (await d.root.getFileHandle('pic.png')).getFile()).text(), 'unmodified replacement source')
  assert.equal(await (await (await d.root.getFileHandle('__nf_swap_13.png')).getFile()).text(), 'another existing file')
  const g = fixture()
  await g.open(new File([await gzip(saved)], 'saved.foart'), null, { directory: { handle: d.root } })
  assert.equal(await g.state.images.get('__nf_swap_13.png').blob.text(), 'padded swap pixels')
  const savedAgain = await f.save(d.root)
  assert.equal(savedAgain.projects[0].images[0].path, ref.path, 'repeated saves reuse the persisted generated frame')
})

test('missing private swap pages do not block saving and report the unresolved pictures clearly', async () => {
  const d = disk(), f = fixture(), handle = await d.put('cards.foart', '')
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  f.state.atlasText = Attach.synthesizeAtlas([{ fileName: '__nf_swap_13.png', name: 'star_1', width: 1, height: 1 }])
  f.state.json.skins[0].attachments.pic.pic.path = 'star_1'
  f.state.projectImageRefs = [{ fileName: '__nf_swap_13.png', path: 'old-folder/img/star_1.png' }]
  f.window.directory = d.root; f.window.showSaveFilePicker = async () => handle
  const result = await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(result.missing.length, 1)
  assert.match(f.status.at(-1)[0], /已保存.*缺少 1 张图片.*保留引用/)
  const saved = await unpack(await (await handle.getFile()).arrayBuffer())
  assert.equal(saved.projects[0].images[0].path, 'star_1.png', 'a manually assigned folder becomes the reference root')
  assert.deepEqual(saved.projects[0].json, f.state.json)
})

test('unused old swap pages do not produce missing-image warnings on open or save', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', 'current pixels')
  const stale = { fileName: '__nf_swap_13.png', path: 'star_1.png' }
  const p = { name: 'cards', json: json(), atlasText: atlas() + '\n\n' + Attach.synthesizeAtlas([{ fileName: stale.fileName, name: 'star_1', width: 1, height: 1 }]),
    images: [{ fileName: 'pic.png', path: 'pic.png' }, stale], imagePath: '.', folderKey: 'cards' }
  const handle = await d.put('cards.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  await f.open(await handle.getFile(), handle, { directory: { handle: d.root } })
  assert(!f.status.at(-1)[0].includes('缺少'))
  const result = await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(result.missing.length, 0)
  const saved = await unpack(await (await handle.getFile()).arrayBuffer())
  assert.deepEqual(saved.projects[0].json, p.json)
  assert(saved.projects[0].images.some(ref => ref.fileName === stale.fileName), 'diagnostics do not delete historical project data')
  f.state.json.skins[0].attachments.pic.pic.path = 'star_1'
  const missing = await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(missing.missing.length, 1, 'a picture used by any skin must still be reported')
})

test('missing reports include live picture paths and sequence frames', async () => {
  const f = fixture(), j = json()
  j.skins[0].attachments.pic.pic = { path: 'run', sequence: { start: 1, digits: 2, count: 2 } }
  const atlasText = Attach.synthesizeAtlas([{ name: 'run01', fileName: 'a.png', width: 1, height: 1 }, { name: 'run02', fileName: 'b.png', width: 1, height: 1 }, { name: 'unused', fileName: 'c.png', width: 1, height: 1 }])
  const refs = ['a', 'b', 'c'].map(name => ({ fileName: name + '.png', path: 'images/' + name + '.png' }))
  assert.deepEqual(Array.from(f.c.missingProjectImageRefs(j, atlasText, refs, []), ref => ref.path), ['images/a.png', 'images/b.png'])
  await f.open(new File([await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [{ name: 'cards', json: j, atlasText, images: refs }] })], 'cards.foart'))
  assert.match(f.status.at(-1)[0], /缺少 2 张.*images\/a.png.*images\/b.png/)
  assert(!f.status.at(-1)[0].includes('images/c.png'))
})

test('relative sibling image directories survive folder import and saving', async () => {
  const d = disk(), f = fixture()
  await d.put('pictures/pic.png', 'sibling pixels')
  const p = { json: json(), atlasText: atlas(), fileName: 'scene.json', name: 'scene', folderKey: 'sibling', imagePath: '../pictures', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  const project = await d.put('scenes/scene.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  await f.open(await project.getFile(), project, { directory: { handle: d.root } })
  assert.equal(await f.state.images.get('pic.png').blob.text(), 'sibling pixels')
  const sceneDir = await d.root.getDirectoryHandle('scenes')
  const saved = await f.save(sceneDir)
  assert.equal(saved.projects[0].imagePath, '../pictures')
  assert.equal(saved.projects[0].externalFolder, undefined)
})

test('invalid cached folder records leave missing pictures without opening a directory picker', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', 'current')
  const p = { json: json(), atlasText: atlas(), fileName: 'scene.json', name: 'scene', folderKey: 'invalid', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  const file = await d.put('scene.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  f.records.set('invalid', { projectDirectory: { name: 'stale handle' } })
  f.window.directory = d.root
  await f.open(await file.getFile(), file)
  assert.equal(f.picker.length, 0)
  assert.equal(f.state.images.size, 0)
  assert.equal(f.state.json.bones[0].name, 'root')
  assert.match(f.status.at(-1)[0], /MISSING/)
})

test('every subproject restores its own external folder without prompting or mixing identical file names', async () => {
  const d = disk(), left = disk('left-images'), right = disk('right-images'), f = fixture()
  await left.put('pic.png', 'left pixels'); await right.put('pic.png', 'right pixels')
  const part = (name) => ({ json: json(), atlasText: atlas(), fileName: name + '.json', name, folderKey: name,
    externalFolder: true, imagePath: name + '-images', images: [{ fileName: 'pic.png', path: 'pic.png', pma: false }] })
  const file = await d.put('both.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, active: 1, projects: [part('left'), part('right')] }))
  f.records.set('left', { handle: left.root, projectDirectory: d.root })
  f.records.set('right', { handle: right.root, projectDirectory: d.root })
  await f.open(await file.getFile(), file)
  assert.equal(f.picker.length, 0)
  assert.equal(f.projects.length, 2)
  assert.equal(await f.projects[0].snap.images.get('pic.png').blob.text(), 'left pixels')
  assert.equal(await f.state.images.get('pic.png').blob.text(), 'right pixels')
  assert.equal(f.projects[0].snap.imageFolder.handle, left.root)
  assert.equal(f.state.imageFolder.handle, right.root)
})

test('saving and reopening multiple projects retains separate relative directories and current disk pixels', async () => {
  const d = disk(), f = fixture()
  await d.put('left/pic.png', 'left original'); await d.put('right/pic.png', 'right original')
  const left = await d.root.getDirectoryHandle('left'), right = await d.root.getDirectoryHandle('right')
  Object.assign(f.state, { name: 'left', folderKey: 'left', imageFolder: f.c.folderFromHandle(left, 'left') })
  await f.c.loadParts({ json: json(), label: 'right', jsonName: 'right.json', atlasText: atlas(), folderKey: 'right',
    imageFolder: f.c.folderFromHandle(right, 'right'), images: [], imageRefs: [] })
  const saved = await f.save(d.root)
  assert.deepEqual(saved.projects.map(p => p.imagePath), ['left', 'right'])
  assert.deepEqual(saved.projects.map(p => p.images[0].path), ['pic.png', 'pic.png'])
  const file = await d.put('both.foart', await gzip(saved))
  await d.put('left/pic.png', 'left changed'); await d.put('right/pic.png', 'right changed')
  const g = fixture()
  for (const [key, rec] of f.records) g.records.set(key, rec)
  await g.open(await file.getFile(), file)
  assert.equal(g.picker.length, 0)
  assert.equal(await g.projects[0].snap.images.get('pic.png').blob.text(), 'left changed')
  assert.equal(await g.state.images.get('pic.png').blob.text(), 'right changed')
})

test('a missing recorded subdirectory does not borrow same-name images from its parent', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', 'unrelated parent image')
  const p = { json: json(), atlasText: atlas(), fileName: 'scene.json', name: 'scene', imagePath: 'deleted', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  await f.open(new File([await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] })], 'scene.foart'), null, { directory: { handle: d.root } })
  assert.equal(f.state.imageFolder, null)
  assert.equal(f.state.images.size, 0)
  assert.match(f.status.at(-1)[0], /MISSING/)
  assert.equal(f.state.pendingSwapFolder, null)
  assert.equal(f.picker.length, 0)
})

test('remembering folders keeps project-location records captured before another project is selected', async () => {
  const f = fixture(), d = disk(), left = disk('left'), right = disk('right'), writes = []
  f.c.folderDbDo = async (_mode, run) => { writes.push(run) }
  vm.runInContext(fn('rememberFolder'), f.c)
  Object.assign(f.state, { folderKey: 'left', projectDirectory: d.root, projectAccessRoot: left.root })
  f.c.rememberFolder(left.root)
  Object.assign(f.state, { folderKey: 'right', projectDirectory: right.root, projectAccessRoot: right.root })
  f.c.rememberFolder(right.root)
  for (const run of writes) run({ put: (rec, key) => f.records.set(key, rec) })
  assert.equal(f.records.get('left').projectDirectory, d.root)
  assert.equal(f.records.get('left').projectAccessRoot, left.root)
  assert.equal(f.records.get('right').handle, right.root)
})

test('deleting the last project then creating a new one never lets Ctrl+S write to the deleted project file', async () => {
  const d = disk(), f = fixture(); f.realLifecycle()
  const p = { name: 'original', fileName: 'original.json', json: json(), atlasText: '', images: [] }
  const bytes = await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] })
  const original = await d.put('original.foart', bytes)
  await f.open(await original.getFile(), original, { directory: { handle: d.root } })
  f.c.deleteProject(0)
  assert.equal(f.projects.length, 0)
  await f.c.newProject('fresh', { operation: 'append' })
  let picks = 0; f.window.directory = d.root
  f.window.showSaveFilePicker = async opts => { picks++; assert.equal(opts.suggestedName, 'fresh.foart'); return d.root.getFileHandle('fresh.foart', { create: true }) }
  await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(picks, 1)
  assert.deepEqual(new Uint8Array(await (await original.getFile()).arrayBuffer()), bytes)
})

test('append keeps independent projects, refresh keeps saving, and replace discards every old project', async () => {
  const d = disk(), f = fixture(); f.realLifecycle()
  await d.put('pic.png', 'current pixels')
  const original = await d.put('scene.foart', '')
  f.window.directory = d.root; let picks = 0
  f.window.showSaveFilePicker = async () => { picks++; return original }
  await vm.runInContext('saveProjectFileNow()', f.c)
  const src = { skeleton: { fileName: 'scene.json', text: JSON.stringify(json()) }, images: [] }
  await f.c.loadSource(src, { operation: 'append' })
  assert.equal(f.projects.length, 2)
  await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(picks, 1, 'an added project joins the file the tree was saved to')
  assert.equal((await unpack(new Uint8Array(await (await original.getFile()).arrayBuffer()))).projects.length, 2)
  await f.c.loadSource(src, { operation: 'refresh' })
  await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(picks, 1, 'internal write-backs keep the explicit save file')
  await f.c.loadSource(src, { operation: 'replace' })
  assert.equal(f.projects.length, 1)
  await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(picks, 2, 'replacement detaches the previous save file')
})

test('workspace replacement clears old selection, filtering, hidden layers, undo, previews and clipboard', async () => {
  const f = fixture(); f.realLifecycle()
  const src = name => ({ skeleton: { fileName: name + '.json', text: JSON.stringify(json()) }, images: [] })
  await f.c.loadSource(src('old-a'), { operation: 'append' })
  await f.c.loadSource(src('old-b'), { operation: 'append' })
  const disposed = [], events = []
  f.c.dropProjectRuntime = id => disposed.push(id)
  f.c.hostListeners.add(type => events.push(type))
  f.c.pv.items.set(1, { atlas: { dispose: () => disposed.push('preview') } })
  Object.assign(f.c.pv, { open: true, track: 3, projectId: 1 })
  f.c.boneClipboard = { names: ['old-bone'] }
  Object.assign(f.state, { search: 'old-query', hiddenBones: new Set(['root']), hiddenSlots: new Set(['pic']),
    opt: { imgVis: false }, history: ['old-undo'], future: ['old-redo'], groups: { old: ['root'] },
    staleEditorSession: { from: 'old-a' } })
  await f.c.loadSource(src('fresh'), { operation: 'replace' })
  assert.equal(f.projects.length, 1)
  assert.equal(f.state.name, 'fresh')
  assert.equal(f.state.search, '')
  assert.equal(f.state.hiddenBones.size + f.state.hiddenSlots.size, 0)
  assert.equal(f.state.opt.imgVis, true)
  assert.equal(f.state.history.length + f.state.future.length, 0)
  assert.equal(Object.keys(f.state.groups).length, 0)
  assert.equal(f.state.staleEditorSession, undefined)
  assert.equal(f.c.pv.items.size, 0)
  assert.equal(f.c.pv.open, false)
  assert.equal(f.c.boneClipboard, null)
  assert(disposed.includes('preview'))
  assert.deepEqual(events, ['workspace-reset'])
})

test('an old folder listing cannot refill a fresh workspace cache with the same cache key', async () => {
  let finish
  const pending = new Promise(resolve => { finish = resolve })
  const c = vm.createContext({ imgTree: { key: 'same', nodes: new Map(), pending: new Set() },
    frameRootKey: () => 'same', imageFolder: () => ({ list: () => pending }), renderTree() {} })
  vm.runInContext(fn('imagesListing'), c)
  c.imagesListing('')
  c.imgTree = { key: 'same', nodes: new Map(), pending: new Set() }
  finish({ files: [{ name: 'old.png' }], dirs: [] })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(c.imgTree.nodes.size, 0)
})

test('replacing with a multi-project file resets once, loads all new projects and saves to the newly opened file', async () => {
  const d = disk(), f = fixture(); f.realLifecycle()
  const part = name => ({ name, fileName: name + '.json', json: json(), images: [] })
  const oldBytes = await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [part('old-a'), part('old-b'), part('old-c')] })
  const oldFile = await d.put('old.foart', oldBytes)
  await f.open(await oldFile.getFile(), oldFile, { directory: { handle: d.root } })
  const freshFile = await d.put('fresh.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, active: 1, projects: [part('new-a'), part('new-b')] }))
  const events = []
  f.c.hostListeners.add(type => events.push(type))
  await f.open(await freshFile.getFile(), freshFile, { operation: 'replace', directory: { handle: d.root } })
  assert.equal(f.projects.length, 2)
  assert.equal(f.state.name, 'new-b')
  assert.equal(f.projects[0].snap.name, 'new-a')
  assert.deepEqual(events, ['workspace-reset'])
  await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(f.picker.length, 0, 'Ctrl+S uses the newly opened file')
  assert.deepEqual(new Uint8Array(await (await oldFile.getFile()).arrayBuffer()), oldBytes)
  const saved = await unpack(await (await freshFile.getFile()).arrayBuffer())
  assert.deepEqual(saved.projects.map(p => p.name), ['new-a', 'new-b'])
})

test('a failed replacement keeps the old workspace and its save target', async () => {
  const d = disk(), f = fixture(); f.realLifecycle()
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  await d.put('pic.png', 'pixels')
  const original = await d.put('original.foart', '')
  f.window.directory = d.root
  f.window.showSaveFilePicker = async () => original
  await vm.runInContext('saveProjectFileNow()', f.c)
  const before = f.state.json, beforeCount = f.projects.length, apply = f.c.applyJson
  f.state.search = 'keep filter'
  f.c.applyJson = j => { if (j.bad) throw Error('invalid rig'); apply(j) }
  await assert.rejects(f.c.loadSource({ skeleton: { fileName: 'bad.json', text: JSON.stringify({ ...json(), bad: true }) }, images: [] }, { operation: 'replace' }), /invalid rig/)
  assert.equal(f.state.json, before)
  assert.equal(f.state.search, 'keep filter')
  assert.equal(f.projects.length, beforeCount)
  const saved = await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(saved.overwritten, true)
})

test('the host discards old tool/export state and rejects an export prepared before workspace replacement', async () => {
  const host = fs.readFileSync(path.resolve(__dirname, '../../renderer/spine-skeleton-editor.host.js'), 'utf8')
  const hostFn = name => host.match(new RegExp('^  (?:async )?function ' + name + '\\([^]*?^  \\}', 'm'))[0]
  const cache = {}, calls = [], current = {}, source = { json: { text: 'stale export' }, atlas: {}, images: [] }
  let resolvePack
  const packing = new Promise(resolve => { resolvePack = resolve })
  const a = { loaded: () => true, json: () => current, packForApp: () => packing }
  const ctx = vm.createContext({ workspaceRevision: 0, ready: async () => a, packMode: () => 'atts', exportVersion: () => '3.8',
    wantVersion: 'spine', imageRevision: () => 1, settingsKey: () => '', appJson: null, appVersion: null,
    appMode: null, appImages: null, appSettings: null, chosenVersion: '4.2', ownText: 'old text',
    window: { __NOVA_SPINE_LAST_SOURCE: { old: true }, __NovaFlowSpineImportInlineBridgeCache: cache,
      __NovaFlowSpineImportInlineBridge: { start: async () => calls.push('import-old-export') },
      NovaFlowMotionEditing: { collapse: () => calls.push('collapse') } },
    durations: new Map([['old', 1]]), forgetReact: () => calls.push('forget'), closeLeftPanels: () => calls.push('close'),
  })
  vm.runInContext(hostFn('onEditorEvent') + '\n' + hostFn('syncApp'), ctx)
  const pending = ctx.syncApp()
  await Promise.resolve()
  ctx.onEditorEvent('workspace-reset', {})
  resolvePack({ source })
  await assert.rejects(pending, /工程已替换/)
  assert.equal(ctx.chosenVersion, null)
  assert.equal(ctx.ownText, null)
  assert.equal(ctx.durations.size, 0)
  assert.equal(Object.keys(cache).length, 0, 'stale packing cannot refill the import bridge')
  assert(!calls.includes('import-old-export'))
  assert(calls.includes('collapse'))
})

test('when move cannot replace an existing file, a failed in-place write leaves that file', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', 'pixels')
  const handle = await d.put('scene.foart', 'previous-project')
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  f.window.showSaveFilePicker = async () => handle
  const real = handle.createWritable.bind(handle)
  handle.createWritable = async (opts) => {
    assert.equal(!!(opts && opts.keepExistingData), true)
    const w = await real(opts)
    w.write = async () => { throw new Error('disk full') }
    return w
  }
  await assert.rejects(vm.runInContext('saveProjectFileNow()', f.c), /disk full/)
  assert.equal(d.root.nodes.has('scene.foart'), true)
  assert.equal(await (await handle.getFile()).text(), 'previous-project')
  assert.equal(d.root.nodes.has('scene.foart.bak'), false)
  assert.equal([...d.root.nodes.keys()].some((n) => String(n).includes('.tmp')), false)
})

test('a save that throws while serializing leaves the previous project file unchanged', async () => {
  const d = disk(), f = fixture(), handle = await d.put('scene.foart', 'good-project-bytes')
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  f.window.directory = d.root
  f.window.showSaveFilePicker = async () => handle
  f.c.projectFileBytes = async () => { throw Error('serialization failed') }
  await assert.rejects(vm.runInContext('saveProjectFileNow()', f.c), /serialization failed/)
  assert.equal(await (await handle.getFile()).text(), 'good-project-bytes')
  assert.equal(d.root.nodes.has('scene.foart.bak'), false)
  assert.equal([...d.root.nodes.keys()].some((n) => String(n).includes('.tmp')), false)
})

test('a serialization failure after the picker created an empty file removes that file', async () => {
  const d = disk(), f = fixture()
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  f.window.showSaveFilePicker = async () => d.root.getFileHandle('scene.foart', { create: true })
  f.c.projectFileBytes = async () => { throw Error('serialization failed') }
  await assert.rejects(vm.runInContext('saveProjectFileNow()', f.c), /serialization failed/)
  assert.equal(d.root.nodes.has('scene.foart'), false)
  assert.equal([...d.root.nodes.keys()].some((n) => String(n).includes('.tmp') || String(n).endsWith('.bak')), false)
})

test('cancelling the directory picker removes the empty file the save picker created', async () => {
  const d = disk(), f = fixture()
  f.window.showSaveFilePicker = async () => d.root.getFileHandle('scene.foart', { create: true })
  const result = await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(result, null)
  assert.equal(d.root.nodes.has('scene.foart'), false)
  assert.equal([...d.root.nodes.keys()].some((n) => String(n).includes('.tmp')), false)
})

function swapRig() {
  const names = ['swap5', 'swap3']
  const files = ['__nf_swap_5.png', '__nf_swap_3.png']
  const j = json()
  j.slots = names.map(name => ({ name, bone: 'root', attachment: name }))
  j.skins = [{ name: 'default', attachments: Object.fromEntries(names.map(name => [name, { [name]: { width: 1, height: 1 } }])) }]
  const atlasText = Attach.synthesizeAtlas(files.map((fileName, i) => ({ name: names[i], fileName, width: 1, height: 1 })))
  const images = files.map(fileName => ({ fileName, path: fileName, pma: false }))
  return { j, atlasText, images }
}

test('two nfproj files that share a folderKey resolve their own imagePath instead of one cached folder', async () => {
  const d = disk('project')
  await d.put('img/__nf_swap_5.png', 'img five')
  await d.put('img/__nf_swap_3.png', 'img three')
  await d.put('img_261028/img_261028/__nf_swap_5.png', 'copy five')
  await d.put('img_261028/img_261028/__nf_swap_3.png', 'copy three')
  const { j, atlasText, images } = swapRig()
  const shared = 'same-slot'
  const original = { name: 'skeleton', fileName: 'skeleton.json', json: j, atlasText, imagePath: 'img', folderKey: shared, images }
  const copy = { name: 'skeleton-copy', fileName: 'skeleton.json', json: j, atlasText, imagePath: 'img_261028/img_261028', folderKey: shared, images }
  const copyDir = await (await d.root.getDirectoryHandle('img_261028')).getDirectoryHandle('img_261028')
  const f = fixture()
  f.records.set(shared, { handle: copyDir, projectDirectory: d.root, name: 'img_261028', imagePath: 'img_261028/img_261028' })
  const file = await d.put('skeleton.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [original] }))
  await f.open(await file.getFile(), file, { directory: { handle: d.root } })
  assert.equal(await f.state.images.get('__nf_swap_5.png').blob.text(), 'img five')
  assert.equal(await f.state.images.get('__nf_swap_3.png').blob.text(), 'img three')
  assert.equal(f.state.imagePath, 'img')
  assert.equal(f.state.imageFolder.handle, await d.root.getDirectoryHandle('img'))
  assert.notEqual(f.state.folderKey, shared)
  assert.equal(/缺少/.test(f.status.at(-1)[0]), false)

  const g = fixture()
  g.records.set(shared, { handle: await d.root.getDirectoryHandle('img'), projectDirectory: d.root, name: 'img', imagePath: 'img' })
  const copyFile = await d.put('skeleton - 副本.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [copy] }))
  await g.open(await copyFile.getFile(), copyFile, { directory: { handle: d.root } })
  assert.equal(await g.state.images.get('__nf_swap_5.png').blob.text(), 'copy five')
  assert.equal(await g.state.images.get('__nf_swap_3.png').blob.text(), 'copy three')
  assert.equal(g.state.imagePath, 'img_261028/img_261028')
  assert.equal(g.state.imageFolder.handle, copyDir)
  assert.notEqual(g.state.folderKey, shared)
  assert.equal(/缺少/.test(g.status.at(-1)[0]), false)
})

test('replace re-resolves the imported imagePath and drops the previous image directory', async () => {
  const d = disk(), f = fixture(); f.realLifecycle()
  await d.put('img/pic.png', 'original pixels')
  await d.put('img_261028/img_261028/pic.png', 'copy pixels')
  const part = (name, imagePath) => ({ name, fileName: name + '.json', json: json(), atlasText: atlas(), imagePath, folderKey: 'shared', pma: false,
    images: [{ fileName: 'pic.png', path: 'pic.png', pma: false }] })
  const img = await d.root.getDirectoryHandle('img')
  f.records.set('shared', { handle: img, projectDirectory: d.root, name: 'img', imagePath: 'img' })
  const original = await d.put('skeleton.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [part('skeleton', 'img')] }))
  await f.open(await original.getFile(), original, { directory: { handle: d.root } })
  assert.equal(await f.state.images.get('pic.png').blob.text(), 'original pixels')
  assert.equal(f.state.imagePath, 'img')
  assert.equal(f.state.folderKey, 'shared')
  const copy = await d.put('skeleton - 副本.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [part('skeleton-copy', 'img_261028/img_261028')] }))
  // The previous image directory is still the caller's directory hint. Replace must not keep it.
  await f.open(await copy.getFile(), copy, { operation: 'replace', directory: { handle: img } })
  assert.equal(f.projects.length, 1)
  assert.equal(f.state.name, 'skeleton-copy')
  assert.equal(f.state.imagePath, 'img_261028/img_261028')
  assert.equal(await f.state.images.get('pic.png').blob.text(), 'copy pixels')
  assert.notEqual(f.state.imageFolder.handle, img)
  assert.notEqual(f.state.folderKey, 'shared')
})

test('a shared folderKey still shows MISSING and only offers a sibling swap directory', async () => {
  const d = disk(), f = fixture()
  await d.put('img/__nf_swap_5.png', 'sibling five')
  await d.put('img/__nf_swap_3.png', 'sibling three')
  await d.put('other/keep.txt', 'x')
  const { j, atlasText, images } = swapRig()
  const p = { name: 'skeleton', fileName: 'skeleton.json', json: j, atlasText, imagePath: 'other', folderKey: 'shared', images }
  f.records.set('shared', { handle: await d.root.getDirectoryHandle('img'), projectDirectory: d.root, name: 'img', imagePath: 'img' })
  const file = await d.put('skeleton.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  await f.open(await file.getFile(), file, { directory: { handle: d.root } })
  assert.equal(f.state.images.size, 0)
  assert.equal(f.state.imagePath, 'other')
  assert.equal(f.state.imageFolder.handle, await d.root.getDirectoryHandle('other'))
  assert.match(f.status.at(-1)[0], /缺少 2 张外部图片/)
  assert.match(f.status.at(-1)[0], /__nf_swap_5.png/)
  assert.match(f.status.at(-1)[0], /MISSING/)
  assert.equal(f.state.pendingSwapFolder.imagePath, 'img')
  assert.equal(f.state.pendingSwapFolder.name, 'img')
  assert.match(f.status.at(-1)[0], /改接目录/)
})

test('two sibling directories that both contain the missing swaps do not guess one', async () => {
  const d = disk(), f = fixture()
  await d.put('img/__nf_swap_5.png', 'a')
  await d.put('img/__nf_swap_3.png', 'a')
  await d.put('img_b/__nf_swap_5.png', 'b')
  await d.put('img_b/__nf_swap_3.png', 'b')
  await d.put('other/keep.txt', 'x')
  const { j, atlasText, images } = swapRig()
  const p = { name: 'skeleton', fileName: 'skeleton.json', json: j, atlasText, imagePath: 'other', folderKey: 'shared', images }
  const file = await d.put('skeleton.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  await f.open(await file.getFile(), file, { directory: { handle: d.root } })
  assert.equal(f.state.images.size, 0)
  assert.equal(f.state.pendingSwapFolder, null)
  assert.match(f.status.at(-1)[0], /MISSING/)
})

test('Save As gives the copied project its own folderKey', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', 'pixels')
  f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  f.state.folderKey = 'shared'
  const copy = await d.put('scene-copy.foart', '')
  f.window.directory = d.root
  f.window.showSaveFilePicker = async () => copy
  await vm.runInContext('saveProjectFileNow({ as: true })', f.c)
  const saved = await unpack(await (await copy.getFile()).arrayBuffer())
  assert.notEqual(saved.projects[0].folderKey, 'shared')
  assert.equal(f.state.folderKey, saved.projects[0].folderKey)
  assert.equal(saved.projects[0].imagePath, '.')
})

test('an empty project file shows the empty-file message and does not import', async () => {
  const f = fixture()
  const alerts = []
  f.window.alert = (m) => { alerts.push(String(m)) }
  const message = '工程文件为空（0 字节），无法打开，请让对方重新保存后再发送'
  await assert.rejects(f.open(new File([], 'blank.foart')), new RegExp(message.replace(/[()]/g, '\\$&')))
  assert.equal(alerts[0], message)
  assert.equal(f.status.at(-1)[0], message)
  assert.equal(f.state.json, null)
})

// user 2026-11-24: 工程导入是什么就是什么 — only this file's own recorded folder is used; another project's record
// that happens to hold the file is not looked through, the pictures show MISSING until a folder is given.
for (const uploadOnly of [false, true]) test(`another project's folder record is not used for a file with a new folderKey (${uploadOnly ? 'upload File' : 'file handle'})`, async () => {
  const d = disk(), f = fixture()
  await d.put('img/pic.png', 'authorized current pixels')
  const p = { name: 'scene', json: json(), atlasText: atlas(), imagePath: 'img', folderKey: 'copied-new-key', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  const file = await d.put('scene.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  f.records.set('previous-key', { projectDirectory: d.root, handle: await d.root.getDirectoryHandle('img') })
  await f.open(await file.getFile(), uploadOnly ? null : file)
  assert.equal(f.picker.length, 0)
  assert.equal(f.state.images.get('pic.png'), undefined)
  assert.match(f.status.at(-1)[0], /MISSING/)
})

test('upload file must match complete bytes before reusing a remembered directory', async () => {
  const d = disk(), f = fixture()
  await d.put('img/pic.png', 'wrong project pixels')
  await d.put('scene.foart', 'a different project with the same filename')
  f.records.set('previous-key', { projectDirectory: d.root })
  const p = { name: 'scene', json: json(), atlasText: atlas(), imagePath: 'img', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  await f.open(new File([await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] })], 'scene.foart'))
  assert.equal(f.state.imageFolder, null)
  assert.equal(f.state.images.size, 0)
})

test('identical copied upload projects in different authorized directories are ambiguous', async () => {
  const a = disk('left'), b = disk('right'), f = fixture()
  const p = { name: 'scene', json: json(), atlasText: atlas(), imagePath: 'img', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  const bytes = await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] })
  await a.put('scene.foart', bytes); await b.put('scene.foart', bytes)
  await a.put('img/pic.png', 'left pixels'); await b.put('img/pic.png', 'right pixels')
  f.records.set('left', { projectDirectory: a.root }); f.records.set('right', { projectDirectory: b.root })
  await f.open(new File([bytes], 'scene.foart'))
  assert.equal(f.state.imageFolder, null)
  assert.equal(f.state.images.size, 0)
})

for (const uploadOnly of [false, true]) test(`saved image handle restores without a project-directory handle (${uploadOnly ? 'upload' : 'picker'})`, async () => {
  const d = disk(), f = fixture()
  await d.put('img/pic.png', 'recorded pixels')
  const p = { name: 'scene', json: json(), atlasText: atlas(), imagePath: 'img', folderKey: 'saved-slot', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  f.records.set('saved-slot', { handle: await d.root.getDirectoryHandle('img'), imagePath: 'img' })
  const file = await d.put('scene.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  await f.open(await file.getFile(), uploadOnly ? null : file)
  assert.equal(await f.state.images.get('pic.png').blob.text(), 'recorded pixels')
  assert.equal(f.picker.length, 0)
})

test('an unmatched saved path stays missing without forcing a directory picker', async () => {
  const d = disk(), f = fixture()
  await d.put('img/pic.png', 'wrong pixels')
  f.records.set('shared', { handle: await d.root.getDirectoryHandle('img'), imagePath: 'img' })
  const p = { name: 'scene', json: json(), atlasText: atlas(), imagePath: 'other', folderKey: 'shared', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  await f.open(new File([await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] })], 'scene.foart'))
  assert.equal(f.state.images.size, 0)
  assert.equal(f.picker.length, 0)
  assert.match(f.status.at(-1)[0], /MISSING/)
  assert(!source.includes('askProjectAccessDirectory'))
})

 test('a legacy shared key never borrows another copy of the pictures: the file opens with MISSING', async () => {
  const d = disk(), f = fixture()
  await d.put('img/pic.png', 'original pixels')
  await d.put('copy/pic.png', 'copy pixels')
  f.records.set('shared', { handle: await d.root.getDirectoryHandle('copy'), imagePath: 'copy' })
  f.records.set('current-directory', { handle: d.root, imagePath: '.' })
  const p = { name: 'scene', json: json(), atlasText: atlas(), imagePath: 'img', folderKey: 'shared', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  const file = await d.put('scene.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  await f.open(await file.getFile(), file)
  assert.equal(f.state.images.get('pic.png'), undefined)
  assert.match(f.status.at(-1)[0], /MISSING/)
  assert.equal(f.picker.length, 0)
})

test('a remembered image folder requiring permission stays reconnectable instead of silently losing its handle',async()=>{
 const d=disk(),f=fixture();await d.put('img/pic.png','real pixels');const handle=await d.root.getDirectoryHandle('img');
 handle.queryPermission=async()=> 'prompt';f.records.set('saved-slot',{handle,imagePath:'img'});
 const p={name:'scene',json:json(),atlasText:atlas(),imagePath:'img',folderKey:'saved-slot',images:[{fileName:'pic.png',path:'pic.png'}]};
 const file=await d.put('scene.foart',await gzip({format:'novaflow-spine-projects',version:2,projects:[p]}));
 await f.open(await file.getFile(),file);assert.equal(f.state.images.size,0);assert.equal(f.state.pendingFolder,handle);assert.equal(f.picker.length,0);
});
test('a fresh browser connects the selected project directory without rewriting the rig or its file',async()=>{
 const d=disk(),f=fixture();await d.put('img/pic.png','real pixels');
 const p={name:'scene',json:json(),atlasText:atlas(),imagePath:'img',folderKey:'saved-slot',images:[{fileName:'pic.png',path:'pic.png'}]};
 const file=await d.put('scene.foart',await gzip({format:'novaflow-spine-projects',version:2,projects:[p]})),before=await file.getFile();
 await f.open(await file.getFile(),file);assert.equal(f.state.images.size,0);f.window.directory=d.root;
 f.c.useRememberedFolder=async(target,handle)=>{target.imageFolder=f.c.folderFromHandle(handle,handle.name);target.imageFolder.recordedPaths=true;await f.c.connectProjectImages(target,target.imageFolder)};f.c.rememberFolder=()=>{};f.c.restoreAudioDirectory=async()=>{};
 const rig=JSON.stringify(f.state.json);await f.c.connectProjectImageDirectory();
 assert.equal(await f.state.images.get('pic.png').blob.text(),'real pixels');assert.equal(JSON.stringify(f.state.json),rig);assert.equal(await (await file.getFile()).text(),await before.text());assert.equal(f.picker[0].mode,'read');
});
test('a project moved to another drive opens with MISSING instead of the browser NotFoundError, then reconnects',async()=>{
 // user 2026-11-06: the project folder moved from D: to E:; the remembered D: handle kept its permission but was gone
 const old=disk('D'),f=fixture();await old.put('img/pic.png','old pixels');const gone=await old.root.getDirectoryHandle('img');
 const notFound=()=>Object.assign(new Error('A requested file or directory could not be found at the time an operation was processed.'),{name:'NotFoundError'});
 gone.entries=async function*(){throw notFound()};gone.getFileHandle=async()=>{throw notFound()};gone.getDirectoryHandle=async()=>{throw notFound()};
 f.records.set('saved-slot',{handle:gone,projectDirectory:old.root,projectAccessRoot:old.root,imagePath:'img'});
 const moved=disk('E');await moved.put('img/pic.png','moved pixels');
 const p={name:'scene',json:json(),atlasText:atlas(),imagePath:'img',folderKey:'saved-slot',images:[{fileName:'pic.png',path:'pic.png'}]};
 const file=await moved.put('scene.foart',await gzip({format:'novaflow-spine-projects',version:2,projects:[p]}));
 await f.open(await file.getFile(),file);
 assert.equal(f.state.json.bones[0].name,'root');assert.equal(f.state.images.size,0);assert.equal(f.state.pendingFolder,null);assert.match(f.status.at(-1)[0],/MISSING/);
 f.window.directory=moved.root;
 f.c.useRememberedFolder=async(target,handle)=>{target.imageFolder=f.c.folderFromHandle(handle,handle.name);target.imageFolder.recordedPaths=true;await f.c.connectProjectImages(target,target.imageFolder)};f.c.rememberFolder=()=>{};f.c.restoreAudioDirectory=async()=>{};
 await f.c.connectProjectImageDirectory();
 assert.equal(await f.state.images.get('pic.png').blob.text(),'moved pixels');
});
test('导入工程 by folder opens the .foart inside it with its pictures, wherever the folder moved',async()=>{
 const f=fixture();f.records.set('saved-slot',{handle:{name:'gone',queryPermission:async()=>'granted',entries:async function*(){throw Object.assign(new Error('gone'),{name:'NotFoundError'})}},imagePath:'img'});
 const moved=disk('poker');await moved.put('img/pic.png','moved pixels');
 const p={name:'scene',json:json(),atlasText:atlas(),imagePath:'img',folderKey:'saved-slot',images:[{fileName:'pic.png',path:'pic.png'}]};
 await moved.put('skeleton.foart',await gzip({format:'novaflow-spine-projects',version:2,projects:[p]}));
 f.c.dir=moved.root;assert.equal(await vm.runInContext('projects.length=0;state.json=null;activeProject=-1;openProjectFolder(dir)',f.c),1);
 assert.equal(await f.state.images.get('pic.png').blob.text(),'moved pixels');assert.equal(f.picker.length,0);
 const empty=disk('empty');f.c.dir=empty.root;await assert.rejects(vm.runInContext('openProjectFolder(dir)',f.c),/没有 Foart 工程文件/);
});

test('a legacy .nfproj opens, and saving writes a new .foart with the Foart format while the old file stays untouched', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', 'current pixels')
  const p = { name: 'cards', json: json(), atlasText: atlas(), images: [{ fileName: 'pic.png', path: 'pic.png' }], imagePath: '.', folderKey: 'cards' }
  const legacy = await d.put('cards.nfproj', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  const before = new Uint8Array(await (await legacy.getFile()).arrayBuffer())
  await f.open(await legacy.getFile(), legacy, { directory: { handle: d.root } })
  assert.equal(f.projects.length, 1)
  let picks = 0; f.window.directory = d.root
  f.window.showSaveFilePicker = async opts => { picks++; assert.equal(opts.suggestedName, 'cards.foart'); assert.equal(JSON.stringify(opts.types[0].accept['application/x-foart']), '[".foart"]'); return d.root.getFileHandle('cards.foart', { create: true }) }
  await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(picks, 1)
  assert.deepEqual(new Uint8Array(await (await legacy.getFile()).arrayBuffer()), before)
  const saved = await unpack(await (await (await d.root.getFileHandle('cards.foart')).getFile()).arrayBuffer())
  assert.equal(saved.format, 'foart-spine-projects')
  assert(!JSON.stringify(saved).toLowerCase().includes('novaflow'))
  await vm.runInContext('saveProjectFileNow()', f.c)
  assert.equal(picks, 1, 'later Ctrl+S overwrites the new .foart without a dialog')
})

test('the 画板 size saves with the .foart, reopens into a fresh workspace, and a replace without one clears it', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', 'pixels')
  vm.runInContext('artboard = { w: 1280, h: 720 }', f.c)
  const out = await f.save(d.root)
  assert.deepEqual(out.artboard, { w: 1280, h: 720 })
  const g = fixture()
  await g.open(new File([await gzip(out)], 'scene.foart'), null, { directory: { handle: d.root } })
  assert.equal(vm.runInContext('JSON.stringify(artboard)', g.c), '{"w":1280,"h":720}')
  const plain = { ...out }; delete plain.artboard
  await g.open(new File([await gzip(plain)], 'other.foart'), null, { directory: { handle: d.root }, operation: 'replace' })
  assert.equal(vm.runInContext('artboard', g.c), null)
  vm.runInContext('artboard = null', f.c)
  assert.equal((await f.save(d.root)).artboard, undefined)
})

// user 2026-11-24: his Chrome stopped answering for folders it had stored (another browser opened the
// same file at once). A stored folder that never answers must not hold 导入工程.
test('a stored folder that never answers leaves the project open with MISSING within the time limit', async () => {
  const d = disk(), f = fixture()
  await d.put('img/pic.png', 'pixels')
  const real = await d.root.getDirectoryHandle('img')
  const silent = { kind: 'directory', name: 'img', queryPermission: () => new Promise(() => {}), requestPermission: () => new Promise(() => {}),
    entries: () => ({ next: () => new Promise(() => {}) }), resolve: () => new Promise(() => {}), isSameEntry: async () => false, getDirectoryHandle: real.getDirectoryHandle.bind(real) }
  f.records.set('own-key', { handle: silent, projectDirectory: silent, projectAccessRoot: silent, imagePath: 'img' })
  const p = { name: 'scene', json: json(), atlasText: atlas(), imagePath: 'img', folderKey: 'own-key', images: [{ fileName: 'pic.png', path: 'pic.png' }] }
  const file = await d.put('scene.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, projects: [p] }))
  const steps = [], started = Date.now()
  assert.equal(await f.open(await file.getFile(), file, { onStep: (text) => steps.push(text) }), 1)
  assert(Date.now() - started < 9000, 'the import ended inside the stored-folder time limit')
  assert.equal(f.state.images.get('pic.png'), undefined)
  assert.match(f.status.at(-1)[0], /MISSING/)
  assert(steps.some((text) => /载入「scene」（1\/1）/.test(text)), 'the panel is told which project is loading')
})

// user 2026-11-24: icon_all.foart holds 15 projects, each with its own picture folder under 图标.
// 图标 was picked once and only the selected project got its pictures.
test('one folder pick connects every project of the file, each from the place it recorded', async () => {
  const d = disk(), f = fixture()
  await d.put('a/pic.png', 'pixels of a'); await d.put('b/images/pic.png', 'pixels of b')
  const make = (name, imagePath, folderKey) => ({ name, json: json(), atlasText: atlas(), imagePath, folderKey, images: [{ fileName: 'pic.png', path: 'pic.png' }] })
  const file = await d.put('all.foart', await gzip({ format: 'novaflow-spine-projects', version: 2, active: 0,
    projects: [make('one', 'a', 'key-a'), make('two', 'b/images', 'key-b'), make('gone', 'nowhere', 'key-c')] }))
  await f.open(await file.getFile(), file)
  assert.equal(f.projects.length, 3)
  f.window.directory = d.root
  const remembered = []
  f.c.useRememberedFolder = async (target, handle) => { target.imageFolder = f.c.folderFromHandle(handle, handle.name); target.imageFolder.recordedPaths = true; await f.c.connectProjectImages(target, target.imageFolder) }
  f.c.rememberFolder = (handle, target) => { remembered.push((target || f.state).folderKey) }; f.c.restoreAudioDirectory = async () => {}
  await f.c.connectProjectImageDirectory()
  assert.equal(f.picker.length, 1, 'the folder is asked for once')
  const states = f.projects.map((p) => p.snap || f.state)
  const text = async (s) => (s.images.get('pic.png') ? s.images.get('pic.png').blob.text() : null)
  assert.deepEqual((await Promise.all(states.map(text))).map(String).sort(), ['null', 'pixels of a', 'pixels of b'])
  assert.deepEqual(remembered.sort(), ['key-a', 'key-b'])
  assert.match(f.status.at(-1)[0], /另外 1 个工程也已接上/)
})

test('one file feeding two one-picture pages refreshes both, and a stuck folder read gives up', async () => {
  const d = disk(), f = fixture()
  await d.put('images/e/dark 2.png', 'first')
  f.state.json = json()
  f.state.json.skins[0].attachments.pic = { 'dark 2': { path: 'images/e/dark 2', width: 1, height: 1 }, other: { path: 'dark 2', width: 1, height: 1 } }
  f.state.atlasText = Attach.synthesizeAtlas([{ fileName: 'dark 2.png', name: 'dark 2', width: 1, height: 1 }, { fileName: 'images/e/dark 2.png', name: 'images/e/dark 2', width: 1, height: 1 }])
  const folder = f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  f.state.projectImageRefs = [{ fileName: 'dark 2.png', path: 'images/e/dark 2.png' }, { fileName: 'images/e/dark 2.png', path: 'images/e/dark 2.png' }]
  for (const fileName of ['dark 2.png', 'images/e/dark 2.png']) f.state.images.set(fileName, { fileName, blob: new Blob(['first']), img: { naturalWidth: 1, naturalHeight: 1 }, sourceFolder: folder, sourcePath: 'images/e/dark 2.png' })
  await f.c.refreshFolderPictures(f.state, folder)
  await d.put('images/e/dark 2.png', 'second')
  await f.c.refreshFolderPictures(f.state, folder)
  assert.equal(await f.state.images.get('images/e/dark 2.png').blob.text(), 'second', 'the page the mesh shows takes the new pixels')
  assert.equal(await f.state.images.get('dark 2.png').blob.text(), 'second')
  const entries = d.root.entries
  d.root.entries = () => ({ [Symbol.asyncIterator]() { return this }, next: () => new Promise(() => {}) })
  await assert.rejects(f.c.refreshFolderPictures(f.state, folder), (e) => e.folderTimeout === true)
  d.root.entries = entries
  await d.put('images/e/dark 2.png', 'third')
  await f.c.refreshFolderPictures(f.state, folder)
  assert.equal(await f.state.images.get('images/e/dark 2.png').blob.text(), 'third', 'the watch recovers after a stuck read')
})

test('a picture resized on disk keeps a mesh as it is and resizes only plain region attachments (like Spine)', async () => {
  const d = disk(), f = fixture()
  await d.put('pic.png', '10x10')
  require('../../renderer/spine-structure.ops.js'); f.c.Ops = globalThis.NovaFlowSpineStructureOps
  f.c.imageFromBlob = async blob => { const [w, h] = (await blob.text()).split('x').map(Number); return { naturalWidth: w, naturalHeight: h, blob } }
  vm.runInContext(source.match(/^  const pictureOf = .*$/m)[0] + '\n' + fn('attachmentsShowing'), f.c)
  f.state.json = json()
  f.state.json.slots.push({ name: 'mesh', bone: 'root', attachment: 'm' })
  f.state.json.skins[0].attachments.pic = { pic: { width: 10, height: 10 } }
  const mesh = { type: 'mesh', path: 'pic', width: 10, height: 10, uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], vertices: [-5, 5, 5, 5, 5, -5, -5, -5], hull: 4 }
  f.state.json.skins[0].attachments.mesh = { m: JSON.parse(JSON.stringify(mesh)) }
  f.state.atlasText = Attach.synthesizeAtlas([{ fileName: 'pic.png', width: 10, height: 10 }])
  const folder = f.state.imageFolder = f.c.folderFromHandle(d.root, d.root.name)
  f.state.images.set('pic.png', { fileName: 'pic.png', blob: new Blob(['10x10']), img: { naturalWidth: 10, naturalHeight: 10 }, sourceFolder: folder, sourcePath: 'pic.png' })
  await f.c.refreshFolderPictures(f.state, folder)
  await d.put('pic.png', '20x40')
  await f.c.refreshFolderPictures(f.state, folder)
  const atts = f.state.json.skins[0].attachments
  assert.equal(await f.state.images.get('pic.png').blob.text(), '20x40', 'the new pixels are in')
  assert.deepEqual([atts.mesh.m.width, atts.mesh.m.height, atts.mesh.m.vertices, atts.mesh.m.uvs], [mesh.width, mesh.height, mesh.vertices, mesh.uvs], 'the mesh stays exactly as it was')
  assert.deepEqual([atts.pic.pic.width, atts.pic.pic.height], [20, 40], 'a plain region takes the new size')
})
