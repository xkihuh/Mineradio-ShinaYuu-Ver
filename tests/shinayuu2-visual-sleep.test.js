'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Drive the production schedulers with a deterministic clock, no audio device.
function renderer(...modules) {
  const callbacks = new Map();
  const events = {};
  const elements = {};
  let now = 0, serial = 0, draws = 0;
  function queue(fn, delay = 16) {
    callbacks.set(++serial, { fn, at: now + delay });
    return serial;
  }
  const context = {
    clearRect() { draws++; },
    setTransform() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}
  };
  function element(id) {
    const classes = new Set();
    return elements[id] = {
      classList: {
        toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
        contains: name => classes.has(name), remove: name => classes.delete(name)
      },
      addEventListener() {}, style: {}, width: 300, height: 150,
      getContext: () => context
    };
  }
  const api = vm.createContext({
    innerWidth: 1920, innerHeight: 1080, performance: { now: () => now },
    requestAnimationFrame: queue, cancelAnimationFrame: id => callbacks.delete(id),
    setTimeout: queue, clearTimeout: id => callbacks.delete(id),
    addEventListener(name, fn) { events[name] = fn; },
    IntersectionObserver: class { constructor(fn) { events.intersection = fn; } observe() {} },
    MutationObserver: class { constructor(fn) { events.mutation = fn; } observe() {} },
    document: {
      body: element('body'), getElementById: id => elements[id], querySelector: () => null,
      addEventListener(name, fn) { events[name] = fn; }
    }
  });
  api.window = api;
  for (const file of modules) {
    vm.runInContext(fs.readFileSync('public/js/modules/' + file, 'utf8'), api, { filename: file });
  }
  function advance(ms) {
    const end = now + ms, start = draws;
    while (callbacks.size) {
      const [id, task] = [...callbacks].sort((a, b) => a[1].at - b[1].at)[0];
      if (task.at > end) break;
      callbacks.delete(id);
      now = task.at;
      task.fn(now);
    }
    now = end;
    return draws - start;
  }
  return { api, events, callbacks, element, advance };
}

test('inactive guide skips allocation and polling, then wakes once and releases the canvas', () => {
  const { api, element, events, callbacks, advance } = renderer('04-shelf/00-layout-hover.js', '09-idle-toast-libraries.js');
  const canvas = element('idle-guide-canvas');
  api.drawShelfGuideCue = () => {}; // Geometry is independent of scheduling.
  api.initIdleGuideCanvas();
  events.resize();
  assert.equal(advance(3000), 0);
  assert.equal(callbacks.size, 0);
  assert.equal(canvas.width, 300);
  for (let i = 0; i < 2; i++) {
    api.setShelfGuideCueActive(true);
    api.setShelfGuideCueActive(true);
    assert.equal(callbacks.size, 1);
    assert.ok(advance(200) > 0);
    assert.equal(canvas.width, api.innerWidth);
    api.innerWidth = 1280;
    events.resize();
    assert.equal(canvas.width, 1280);
    api.setShelfGuideCueActive(false);
    advance(3000);
    assert.equal(api.shelfHoverCue.value, 0);
    assert.equal(callbacks.size, 0);
    assert.equal(canvas.width * canvas.height, 1);
  }
});

test('spectrum stops on console close, tab switch and window hide without pausing analysis', () => {
  const { api, events, callbacks, element, advance } = renderer('03-beat/06-sonic-audio-monitor.js');
  const panel = element('fx-panel');
  for (const suffix of ['', '-panel', '-canvas', '-toggle']) element('sonic-audio-monitor' + suffix);
  panel.classList.toggle('peek', true);
  events.DOMContentLoaded();
  api.setSonicAudioMonitorPanelOpen(true);
  events.intersection([{ isIntersecting: true }]);
  assert.ok(advance(500) > 0);
  panel.classList.remove('peek');
  events.mutation();
  api.refreshSonicAudioMonitorUi();
  assert.equal(advance(3000), 0);
  assert.equal(callbacks.size, 0);
  const frame = api.stepSonicAudioMonitor(new Uint8Array(512).fill(80), 1 / 60, { playing: true });
  assert.ok(frame.energy > 0);
  assert.equal(api.getSonicAudioMonitorSnapshot().panelOpen, true);
  panel.classList.toggle('show', true);
  events.mutation();
  events.mutation();
  assert.equal(callbacks.size, 1);
  assert.ok(advance(500) > 0);
  events.intersection([{ isIntersecting: false }]);
  assert.equal(advance(500), 0);
  events.intersection([{ isIntersecting: true }]);
  assert.ok(advance(500) > 0);
  api.document.hidden = true;
  events.visibilitychange();
  assert.equal(advance(500), 0);
  api.document.hidden = false;
  events.visibilitychange();
  assert.ok(advance(500) > 0);
  api.setSonicAudioMonitorPanelOpen(false);
  assert.equal(callbacks.size, 0);
});
