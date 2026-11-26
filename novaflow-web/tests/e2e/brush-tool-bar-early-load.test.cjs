// brush-tool-bar.js is loaded from <head>: while the head is still being parsed there is no
// <body> yet, and its MutationObserver / poll / resize callbacks already run. They must not
// touch document.body then (the page logged "Cannot read properties of null" at load).
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path')

function load() {
  const callbacks = { observers: [], intervals: [], frames: [], listeners: {} }
  const element = (tag) => ({
    tagName: String(tag).toUpperCase(), style: { setProperty() {}, removeProperty() {} }, children: [], hidden: false, isConnected: true,
    setAttribute() {}, getAttribute() { return null }, hasAttribute() { return false }, removeAttribute() {},
    appendChild(child) { this.children.push(child); return child }, addEventListener() {}, querySelector() { return null }, querySelectorAll() { return [] },
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } }, contains() { return false }
  })
  const document = {
    body: null, // the head is still loading
    head: element('head'), documentElement: element('html'), activeElement: null,
    createElement: element, getElementById() { return null }, querySelector() { return null }, querySelectorAll() { return [] }
  }
  const window = {
    document, innerWidth: 1600, innerHeight: 900,
    HTMLInputElement: function HTMLInputElement() {}, Element: function Element() {}, Event: function Event() {},
    setInterval(fn) { callbacks.intervals.push(fn); return 1 }, setTimeout(fn) { callbacks.frames.push(fn); return 1 },
    requestAnimationFrame(fn) { callbacks.frames.push(fn); return 1 },
    addEventListener(type, fn) { (callbacks.listeners[type] = callbacks.listeners[type] || []).push(fn) },
    MutationObserver: function MutationObserver(fn) { callbacks.observers.push(fn); this.observe = () => {} }
  }
  window.window = window
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../renderer/brush-tool-bar.js'), 'utf8'), window)
  return { window, document, callbacks, element }
}

test('the tool bar script does nothing, and throws nothing, before <body> exists', () => {
  const { window, callbacks } = load()
  assert.equal(typeof window.FoartBrushToolBar?.sync, 'function', 'the module registers itself in <head>')
  assert.equal(callbacks.observers.length, 1)
  assert.doesNotThrow(() => callbacks.observers[0]([{ type: 'childList' }]), 'a mutation while the head loads')
  assert.doesNotThrow(() => callbacks.intervals.forEach((fn) => fn()), 'the poll')
  assert.doesNotThrow(() => (callbacks.listeners.resize || []).forEach((fn) => fn()), 'a resize')
  assert.doesNotThrow(() => window.FoartBrushToolBar.sync(), 'a direct sync')
  assert.equal(callbacks.frames.length, 0, 'nothing is scheduled while there is no body')
})

test('once <body> exists the same callbacks run without error and leave no bar when no brush is active', () => {
  const { window, document, callbacks, element } = load()
  document.body = element('body')
  assert.doesNotThrow(() => callbacks.observers[0]([{ type: 'childList' }]))
  assert.doesNotThrow(() => callbacks.intervals.forEach((fn) => fn()))
  assert.doesNotThrow(() => window.FoartBrushToolBar.sync())
  assert.equal(document.body.children.length, 0, 'no bar is built until a brush tool is open')
})
