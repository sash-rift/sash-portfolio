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
    const paper = s.querySelector('.paper');
    await reached(paper);
    settle(paper, -0.4);
    await wait(0.35 * pace());
    const rows = $$('.todo li', s);
    // the list itself first
    for (const li of rows) {
      await reached(li, 'top 95%');
      gsap.to(li, { opacity: 1, duration: 0.25 * pace() });
      await wait(0.09 * pace());
    }
    await printed($$('.music', s));
    await wait(0.3 * pace());
    // then the pen goes back over it: cross off, tick, note what it became
    for (const li of rows) {
      const item = li.querySelector('.item .t') || li.querySelector('.item');
      const became = li.querySelector('.became');
      if (li.hasAttribute('data-done')) {
        annotate(item, { type: 'strike-through', color: INK, strokeWidth: 2.4, animationDuration: 220 * pace(), iterations: 1, multiline: true }).show();
        await wait(0.2 * pace());
        await drawPaths($$('.check path', li), 0.15);
      } else if (li.hasAttribute('data-nope')) {
        annotate(item, { type: 'crossed-off', color: INK, strokeWidth: 2.2, animationDuration: 420 * pace(), iterations: 2 }).show();
        await wait(0.4 * pace());
      }
      gsap.to(became, { opacity: 1, x: 0, duration: 0.3 * pace() });
      await wait(0.06 * pace());
    }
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
    const panels = $$('[data-panel]', s);
    const arrows = $$('.panel-arrow', s);
    for (const [i, panel] of panels.entries()) {
      await reached(panel, 'top 85%');
      const svg = panel.querySelector('.sketch');
      const pg = panel.querySelector('.pg');
      const loop = $$('.s-loop path', svg);
      const me = $$('.s-me path', svg);
      const ai = $$('.s-ai path', svg);
      if (i === 2) {
        // designing: the person first, then the loop drawn out of their pen, then the agents inside it
        await drawPaths(me, 0.7);
        await drawPaths(loop, 0.9, 'power1.inOut');
        await drawPaths(ai, 0.4);
      } else {
        await drawPaths(loop, 0.6);
        if (i === 0) { await drawPaths(me, 0.55); await drawPaths(ai, 0.4); }
        else { await drawPaths(ai, 0.4); await drawPaths(me, 0.55); svg.querySelector('.turn')?.classList.add('on'); }
      }
      show(pg, 0.3);
      await write(panel.querySelector('h3[data-write]'));
      for (const p of $$('p', panel)) { show(p); await wait(0.12 * pace()); }
      if (arrows[i]) { await wait(0.15 * pace()); await drawPaths($$('path', arrows[i]), 0.4); }
    }
    await printed($$(':scope > [data-fade]', s));
  },

  async 'building-now'(s) {
    await printed($$('.dyn-text [data-fade]', s));
    const svg = $$('.diagram', s).find((d) => d.getBoundingClientRect().width > 0);
    await reached(svg);
    const layer = async (cls, secs) => {
      const g = svg.querySelector(cls);
      const paths = $$(':scope > path', g);
      for (const p of paths) { await drawPaths([p], secs); }
      gsap.to(g.querySelector('.d-text'), { opacity: 1, duration: 0.35 * pace() });
      await wait(0.3 * pace());
      return paths;
    };
    // the process first, then the layer that watches it, then the layer that measures it
    await layer('.d-dyn', 0.25);
    const watch = await layer('.d-gantry', 0.22);
    watch.filter((p) => p.classList.contains('flow-dot')).forEach((p) => { gsap.set(p, { clearProps: 'strokeDasharray,strokeDashoffset' }); p.classList.add('live'); });
    const measure = await layer('.d-assay', 0.3);
    measure.slice(0, 1).forEach((p) => { gsap.set(p, { clearProps: 'strokeDasharray,strokeDashoffset' }); p.classList.add('live'); });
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
