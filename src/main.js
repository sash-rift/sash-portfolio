import './style.css';
import { TegakiEngine, boilPlugin } from 'tegaki/core';
import caveat from 'tegaki/fonts/caveat';
import { annotate } from 'rough-notation';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';

gsap.registerPlugin(ScrollTrigger, DrawSVGPlugin);
gsap.config({ nullTargetWarn: false });

const INK = '#22358C';
const GREEN = '#17694C';
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

/*
  The page fills in the way a notebook page does, one section at a time:
  1. the bridge: the arrow draws and the connecting line is written
  2. the page number, then the title, written by the pen
  3. the handwritten subtitle
  4. the printed content, top to bottom, as you reach it
  5. the markup last: circles, highlights, strikes
  Handwriting first, then print, then annotations. One pen, one place.
*/

/* ---------- pacing: when sections pile up behind a fast scroller, everything speeds up ---------- */
let running = 0;
const penQueue = [];
let penBusy = false;
const pace = () => (running > 1 || penQueue.length > 0 ? 0.5 : 1);
const beat = () => wait(0.15 * pace());

/* ---------- the pen that rides the tip of whatever is being written ---------- */
const pen = document.getElementById('pen');
function movePen(engine, el) {
  if (!pen) return;
  const frame = engine.frameAt();
  const head = frame.active.length ? frame.active[frame.active.length - 1].head : null;
  if (!head) return;
  const r = el.getBoundingClientRect();
  // the nib sits at (4, 40) inside the 44px pen drawing
  pen.style.transform = `translate(${r.left + head.x - 4}px, ${r.top + head.y - 40}px)`;
  pen.classList.add('on');
}
const liftPen = () => pen?.classList.remove('on');

/* ---------- handwriting: Tegaki writes the text stroke by stroke ---------- */
const writers = new Map();
function makeWriter(el, seconds) {
  const text = el.textContent.replace(/\s+/g, ' ').trim();
  const color = getComputedStyle(el).color;
  el.textContent = '';
  let done = () => {};
  const finished = new Promise((res) => { done = res; });
  const timeFor = (secs, playing) => ({ mode: 'uncontrolled', playing, duration: secs, onTimeChange: () => movePen(engine, el) });
  const engine = new TegakiEngine(el, {
    text,
    font: caveat,
    seed: 'random',
    plugins: el.closest('.hero') ? [boilPlugin({ amount: '0.6px', fps: 8 })] : [],
    time: timeFor(seconds, false),
    onComplete: () => { liftPen(); done(); },
  });
  el.style.color = color;
  let queued = false;
  writers.set(el, () => {
    if (!queued) {
      queued = true;
      // one pen: lines from different sections take turns
      penQueue.push(() => { engine.update({ time: timeFor(seconds * pace(), true) }); return finished; });
      if (!penBusy) nextLine();
    }
    return finished;
  });
}
function nextLine() {
  const job = penQueue.shift();
  if (!job) { penBusy = false; return; }
  penBusy = true;
  job().then(() => setTimeout(nextLine, 40));
}
const write = (el) => (el && writers.get(el) ? writers.get(el)() : Promise.resolve());

// writing time grows with the text, capped so nobody scrolls past it
const secondsFor = (el, perChar, min, max) => Math.min(max, Math.max(min, el.textContent.trim().length * perChar));

/* ---------- reached: resolves once an element has scrolled into view ---------- */
function reached(el, start = 'top 90%') {
  const frac = parseFloat(start.split(' ')[1]) / 100;
  // already on screen, or already scrolled past: go now
  if (!el || el.getBoundingClientRect().top < window.innerHeight * frac) return Promise.resolve();
  return new Promise((res) => ScrollTrigger.create({ trigger: el, start, once: true, onEnter: res }));
}

/* ---------- small moves ---------- */
const show = (el, d = 0.45) => gsap.to(el, { opacity: 1, y: 0, duration: d * pace(), ease: 'power1.out' });
const drawPaths = (paths, d, ease = 'power1.inOut') =>
  new Promise((res) => {
    if (!paths.length) return res();
    gsap.set(paths, { opacity: 1 });
    gsap.fromTo(paths, { drawSVG: '0%' }, { drawSVG: '100%', duration: d * pace(), ease, onComplete: res });
  });
function settle(el, tilt = 0) {
  return gsap.fromTo(el, { opacity: 0, y: 30, rotate: tilt * 4 }, { opacity: 1, y: 0, rotate: tilt, duration: 0.6 * pace(), ease: 'back.out(1.4)' });
}
const tiltOf = (el) => (el.classList.contains('tilt-l') ? -0.8 : el.classList.contains('tilt-r') ? 0.9 : el.classList.contains('paper') ? -0.4 : 0);

function markFor(el) {
  const kind = el.dataset.mark;
  const color = el.dataset.markColor || (kind === 'highlight' ? 'rgba(23,105,76,.22)' : kind === 'box' ? INK : GREEN);
  return annotate(el, {
    type: kind,
    color,
    strokeWidth: kind === 'highlight' ? 1 : 2.2,
    padding: kind === 'circle' ? [3, 6] : kind === 'box' ? 6 : 2,
    animationDuration: (kind === 'highlight' ? 650 : 550) * pace(),
    iterations: kind === 'box' ? 1 : 2,
    multiline: true,
  });
}
async function markAll(els, gap = 0.3) {
  for (const el of els) { markFor(el).show(); await wait(gap * pace()); }
}

/* ---------- the parts every section shares ---------- */
async function bridge(connector) {
  if (!connector) return;
  await drawPaths($$('.arrow path', connector), 0.5);
  await write(connector.querySelector('[data-write]'));
}
async function heading(section) {
  const pg = section.querySelector(':scope > .pg, .dyn-text > .pg');
  if (pg) { show(pg, 0.3); await beat(); }
  await write(section.querySelector('h2[data-write]'));
  const sub = section.querySelector('.sub[data-write]');
  if (sub) { await beat(); await write(sub); }
  await beat();
}
// printed things, in reading order, each waiting until you reach it
async function printed(els, gap = 0.12) {
  for (const el of els) {
    await reached(el, 'top 94%');
    show(el);
    await wait(gap * pace());
  }
}

/* ---------- sections ---------- */
const sections = {
  async thoughts(s) {
    for (const card of $$('[data-settle]', s)) { await reached(card); settle(card, tiltOf(card)); await wait(0.25 * pace()); }
    await wait(0.4 * pace());
    await markAll($$('[data-mark]', s));
  },

  async 'rabbit-holes'(s) {
    // the list arrives; crossing it off is driven by scrolling (see pins)
    const paper = s.querySelector('.paper');
    await reached(paper);
    settle(paper, -0.4);
    await wait(0.3 * pace());
    for (const li of $$('.todo li', s)) { gsap.to(li, { opacity: 1, duration: 0.25 * pace() }); await wait(0.07 * pace()); }
    await printed($$('.music', s));
  },

  async workbench(s) {
    await printed($$('.key', s));
    // notes get stuck on one at a time: a small drop and a settle
    for (const a of $$('.sticky', s)) {
      await reached(a, 'top 95%');
      gsap.to(a, { opacity: 1, y: 0, duration: 0.45 * pace(), ease: 'back.out(2.2)' });
      await wait(0.1 * pace());
    }
  },

  async ladder(s) {
    if (!wide()) return ladderByTime(s);
    await printed($$(':scope > [data-fade]', s));
  },

  async 'building-now'(s) {
    await printed($$('.dyn-text [data-fade]', s));
  },

  async dispatch(s) {
    await printed($$('li', s), 0.1);
    await printed($$('.more', s));
  },

  async 'say-hi'(s) {
    await printed($$('p[data-fade]', s));
    await printed($$('.hi-links a', s), 0.08);
  },

  async essay(s) {
    const doodle = s.querySelector('.doodle');
    await printed($$('.meta', s));
    await write(s.querySelector('h1[data-write]'));
    await beat();
    await printed($$('.tags > span', s), 0.05);
    await markAll($$('.tags [data-mark]', s));
    if (doodle) drawPaths($$('path', doodle), 1.1);
    for (const el of $$('.essay-body > *', s)) {
      await reached(el, 'top 94%');
      show(el);
      const quote = el.querySelector('[data-mark]');
      if (quote) { await wait(0.5); markFor(quote).show(); }
      await wait(0.1 * pace());
    }
    await printed($$('.essay-end a', s));
  },
};

async function ladderByTime(s) {
  const panels = $$('[data-panel]', s);
  for (const panel of panels) {
    await reached(panel, 'top 85%');
    const svg = panel.querySelector('.sketch');
    const [loop, me, ai] = ['.s-loop', '.s-me', '.s-ai'].map((g) => $$(g + ' path', svg));
    const i = panels.indexOf(panel);
    if (i === 2) { await drawPaths(me, 0.7); await drawPaths(loop, 0.9); await drawPaths(ai, 0.4); }
    else {
      await drawPaths(loop, 0.6);
      if (i === 0) { await drawPaths(me, 0.55); await drawPaths(ai, 0.4); }
      else { await drawPaths(ai, 0.4); await drawPaths(me, 0.55); svg.querySelector('.turn')?.classList.add('on'); }
    }
    show(panel.querySelector('.pg'), 0.3);
    await write(panel.querySelector('h3[data-write]'));
    for (const p of $$('p', panel)) { show(p); await wait(0.12 * pace()); }
  }
  await printed($$(':scope > [data-fade]', s));
}

/* ---------- pinned sections: scrolling steps them forward, scrolling back steps them back ---------- */
const wide = () => window.matchMedia('(min-width: 761px)').matches;

// a step is { play, undo }. The pin holds the target still for `distance` pixels of scrolling.
function stepper(target, steps, distance, enter) {
  let done = 0;
  const goTo = (want) => {
    while (done < want) steps[done++].play();
    while (done > want) steps[--done].undo();
  };
  ScrollTrigger.create({
    trigger: target,
    pin: true,
    anticipatePin: 1,
    refreshPriority: 1,
    // center it if it fits on screen, otherwise hold it with its top just under the running header
    start: () => (target.offsetHeight + 120 < window.innerHeight ? 'center center' : 'top 56px'),
    end: () => '+=' + distance(),
    onUpdate: (self) => goTo(Math.min(steps.length, Math.floor(self.progress * steps.length + 0.85))),
    onEnter: () => enter?.(),
    onLeave: () => { enter?.(); goTo(steps.length); },
  });
}
// draw paths inside a timeline: hidden until the pen reaches them
function drawIn(tl, paths, dur, at) {
  if (!paths.length) return;
  tl.set(paths, { opacity: 1 }, at);
  tl.fromTo(paths, { drawSVG: '0%' }, { drawSVG: '100%', duration: dur, ease: 'power1.inOut', immediateRender: false, stagger: dur * 0.9 }, at);
}

function pinRabbitHoles() {
  const s = document.getElementById('rabbit-holes');
  if (!s) return;
  const paper = s.querySelector('.paper');
  const steps = $$('.todo li', s).map((li) => {
    const item = li.querySelector('.item .t') || li.querySelector('.item');
    const done = li.hasAttribute('data-done');
    const nope = li.hasAttribute('data-nope');
    const mark = done || nope
      ? annotate(item, done
        ? { type: 'strike-through', color: INK, strokeWidth: 2.4, animationDuration: 260, iterations: 1, multiline: true }
        : { type: 'crossed-off', color: INK, strokeWidth: 2.2, animationDuration: 420, iterations: 2 })
      : null;
    const tl = gsap.timeline({ paused: true });
    drawIn(tl, $$('.check path', li), 0.2, 0.25);
    tl.to(li.querySelector('.became'), { opacity: 1, x: 0, duration: 0.3 }, 0.35);
    return {
      play: () => { gsap.set(li, { opacity: 1 }); mark?.show(); tl.play(); },
      undo: () => { mark?.hide(); tl.reverse(); },
    };
  });
  // if you arrive quickly, the list is already on the paper when the pin starts
  const ready = () => { gsap.to(paper, { opacity: 1, y: 0, rotate: -0.4, duration: 0.3 }); gsap.to($$('.todo li, .music', s), { opacity: 1, y: 0, duration: 0.3 }); };
  stepper(paper, steps, () => (wide() ? 130 : 90) * steps.length, ready);
}

function pinLadder() {
  const s = document.getElementById('ladder');
  if (!s || !wide()) return;
  const panels = $$('[data-panel]', s);
  const arrows = $$('.panel-arrow', s);
  gsap.set(arrows.map((a) => $$('path', a)).flat(), { opacity: 0 });
  const steps = panels.map((panel, i) => {
    const svg = panel.querySelector('.sketch');
    const [loop, me, ai] = ['.s-loop', '.s-me', '.s-ai'].map((g) => $$(g + ' path', svg));
    const h3 = panel.querySelector('h3[data-write]');
    const tl = gsap.timeline({ paused: true });
    // the rungs before this one step back, so this one leads
    if (i > 0) tl.to(panels.slice(0, i), { opacity: 0.4, duration: 0.4 }, 0);
    if (i > 0) drawIn(tl, $$('path', arrows[i - 1]), 0.3, 0);
    let t = 0.25;
    const order = i === 2 ? [me, loop, ai] : i === 1 ? [loop, ai, me] : [loop, me, ai];
    for (const part of order) { drawIn(tl, part, 0.45, t); t += 0.4; }
    tl.to(panel.querySelector('.pg'), { opacity: 1, y: 0, duration: 0.3 }, t);
    tl.fromTo(h3, { opacity: 0 }, { opacity: 1, duration: 0.01, immediateRender: false }, t);
    tl.to($$('p', panel), { opacity: 1, y: 0, duration: 0.35, stagger: 0.12 }, t + 0.5);
    let written = false;
    return {
      play: () => {
        tl.play();
        if (i === 1) svg.querySelector('.turn')?.classList.add('on');
        if (!written) { written = true; gsap.delayedCall(t, () => write(h3)); }
      },
      undo: () => { tl.reverse(); if (i === 1) svg.querySelector('.turn')?.classList.remove('on'); },
    };
  });
  // the last rung keeps full strength once you've climbed all three
  const all = gsap.timeline({ paused: true }).to(panels, { opacity: 1, duration: 0.4 });
  steps.push({ play: () => all.play(), undo: () => all.reverse() });
  stepper(s.querySelector('.panels'), steps, () => 320 * steps.length);
}

function pinDynamo() {
  const s = document.getElementById('building-now');
  if (!s) return;
  const fig = s.querySelector('.dyn-fig');
  const svg = $$('.diagram', s).find((d) => d.getBoundingClientRect().width > 0);
  if (!svg) return;
  const caps = $$('.dyn-cap span', s);
  gsap.set(caps, { opacity: 0, y: 8 });
  const layer = (cls, i) => {
    const g = svg.querySelector(cls);
    const tl = gsap.timeline({ paused: true });
    const solid = $$(':scope > path', g).filter((p) => !p.classList.contains('flow-dot') && !(cls === '.d-assay' && p === g.querySelector(':scope > path')));
    const faded = $$(':scope > path', g).filter((p) => !solid.includes(p));
    if (i > 0) tl.to(caps[i - 1], { opacity: 0, y: -8, duration: 0.25 }, 0);
    tl.to(caps[i], { opacity: 1, y: 0, duration: 0.35 }, 0.1);
    let t = 0;
    for (const p of solid) { drawIn(tl, [p], 0.22, t); t += 0.14; }
    if (faded.length) { tl.set(faded, { opacity: 0 }, 0); tl.to(faded, { opacity: 1, duration: 0.4, stagger: 0.08 }, t); faded.forEach((p) => p.classList.add('live')); t += 0.3; }
    tl.to(g.querySelector('.d-text'), { opacity: 1, duration: 0.35 }, t);
    return { play: () => tl.play(), undo: () => tl.reverse() };
  };
  const steps = [layer('.d-dyn', 0), layer('.d-gantry', 1), layer('.d-assay', 2)];
  stepper(fig, steps, () => (wide() ? 300 : 220) * steps.length);
}

/* ---------- running page header: where you are in the notebook ---------- */
function runningHeader() {
  const bar = document.querySelector('.runhead');
  const text = bar?.querySelector('.runhead-in');
  if (!bar) return;
  let current = '';
  const set = (label) => {
    if (label === current) return;
    current = label;
    if (!label) { bar.classList.remove('on'); return; }
    gsap.fromTo(text, { opacity: 0, y: -6 }, { opacity: 1, y: 0, duration: 0.3 });
    text.textContent = label;
    bar.classList.add('on');
  };
  $$('[data-run]').forEach((s) => {
    ScrollTrigger.create({
      trigger: s,
      start: 'top 45%',
      end: 'bottom 45%',
      onToggle: (self) => { if (self.isActive) set(s.dataset.run); },
    });
  });
  ScrollTrigger.create({ trigger: '.hero', start: 'top top', end: 'bottom 30%', onToggle: (self) => { if (self.isActive) set(''); } });
}

async function hero(h) {
  await wait(0.25);
  await write(h.querySelector('h1'));
  await beat();
  for (const el of $$('[data-fade]', h)) { show(el, 0.5); await wait(0.2); }
  const photo = h.querySelector('.photo');
  gsap.fromTo(photo, { opacity: 0, y: -40, rotate: 9 }, { opacity: 1, y: 0, rotate: 2.2, duration: 0.8, ease: 'back.out(1.6)' });
  gsap.fromTo($$('.tape', photo), { opacity: 0, scaleX: 0.2 }, { opacity: 1, scaleX: 1, duration: 0.25, stagger: 0.12, delay: 0.7 });
  await wait(0.6);
  await markAll($$('[data-mark]', h));
}

/* ---------- arming: hide what's about to be written, then queue the sections ---------- */
function arm() {
  document.body.classList.add('armed');

  $$('[data-write]').forEach((el) => {
    const seconds = el.matches('h1.big') ? 2.3
      : el.closest('.connector') ? secondsFor(el, 0.022, 0.7, 1.5)
      : el.matches('.sub') ? secondsFor(el, 0.018, 0.6, 1.1)
      : secondsFor(el, 0.045, 0.6, 1.2);
    makeWriter(el, seconds);
  });

  gsap.set('[data-fade], .page > section > .pg, .dyn-text > .pg, .panel .pg, .panel p, .sticky, .todo li, .key, .diagram .d-text, .dispatch-list li, .more, .hi-links a, .essay .tags > span, .meta, .essay-end a, .essay-body > *', { opacity: 0, y: 10 });
  gsap.set('.todo li', { y: 0 });
  gsap.set('.sticky', { y: -26 });
  gsap.set('.became', { opacity: 0, x: -8 });
  gsap.set('[data-settle]', { opacity: 0 });
  gsap.set('.became', { opacity: 0, x: -8 });
}

function menu() {
  const btn = document.querySelector('.menu-btn');
  const nav = document.getElementById('main-nav');
  if (!btn || !nav) return;
  const set = (open) => { nav.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open)); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); set(!nav.classList.contains('open')); });
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  document.addEventListener('click', (e) => { if (!nav.contains(e.target)) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { set(false); btn.focus(); } });
}

function init() {
  menu();
  if (reduced) {
    $$('[data-mark]').forEach((el) => markFor(el).show());
    $$('[data-done] .item .t').forEach((el) => annotate(el, { type: 'strike-through', color: INK, animate: false }).show());
    $$('[data-nope] .item .t').forEach((el) => annotate(el, { type: 'crossed-off', color: INK, animate: false }).show());
    return;
  }
  arm();
  runningHeader();
  pinRabbitHoles();
  pinLadder();
  pinDynamo();

  // build the running order: hero, then each section with the connector that leads into it
  const steps = [];
  const h = document.querySelector('.hero');
  if (h) steps.push({ trigger: h, run: () => hero(h) });
  $$('main section, .page > section, .page > footer, .essay').forEach((s) => {
    if (s.classList.contains('hero')) return;
    const prev = s.previousElementSibling;
    const connector = prev && prev.classList.contains('connector') ? prev : null;
    const name = s.classList.contains('essay') ? 'essay' : s.id;
    const body = sections[name] || ((x) => printed($$('[data-fade]', x)));
    steps.push({
      trigger: connector || s,
      run: async () => { await bridge(connector); await heading(s); await body(s); },
    });
  });

  // each section plays its own sequence when you reach it; only the pen takes turns
  steps.forEach((step) => {
    const go = async () => { running++; try { await step.run(); } finally { running--; } };
    if (step.trigger.classList.contains('hero')) go();
    else ScrollTrigger.create({ trigger: step.trigger, start: 'top 76%', once: true, onEnter: go });
  });

  // fonts change sizes after load, so let the scroll positions settle again
  ScrollTrigger.sort();
  ScrollTrigger.refresh();
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
}

/* ---------- latest Dispatch essays, refreshed from the feed when it can be ---------- */
async function loadDispatch() {
  const ul = document.getElementById('dispatch-list');
  if (!ul) return;
  try {
    const res = await fetch('/api/dispatch');
    if (!res.ok) return;
    const posts = await res.json();
    if (!Array.isArray(posts) || posts.length === 0) return;
    const lis = $$('li', ul);
    posts.forEach((p, i) => {
      const li = lis[i];
      if (!li) return;
      li.querySelector('.d').textContent = p.date;
      const a = li.querySelector('a');
      a.textContent = p.title;
      a.href = p.url;
    });
  } catch { /* the static list stays */ }
}

const start = () => { init(); loadDispatch(); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
