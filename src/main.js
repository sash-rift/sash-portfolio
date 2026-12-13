import './style.css';
import { TegakiEngine, boilPlugin } from 'tegaki/core';
import caveat from 'tegaki/fonts/caveat';
import { annotate } from 'rough-notation';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';

gsap.registerPlugin(ScrollTrigger, DrawSVGPlugin);

const INK = '#22358C';
const GREEN = '#17694C';
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ---------- the pen that rides the tip of whatever is being written ---------- */
const pen = document.getElementById('pen');
let penOwner = null;
function movePen(engine, el) {
  if (!pen) return;
  const frame = engine.frameAt();
  const head = frame.active.length ? frame.active[frame.active.length - 1].head : null;
  if (!head) return;
  const r = el.getBoundingClientRect();
  // the nib sits at (4, 40) inside the 44px pen drawing
  pen.style.transform = `translate(${r.left + head.x - 4}px, ${r.top + head.y - 40}px)`;
  if (penOwner !== el) { penOwner = el; pen.classList.add('on'); }
}
function liftPen(el) {
  if (penOwner === el) { penOwner = null; pen?.classList.remove('on'); }
}

/* ---------- handwriting: Tegaki writes the text stroke by stroke ---------- */
function makeWriter(el, { seconds }) {
  const text = el.textContent.replace(/\s+/g, ' ').trim();
  const color = getComputedStyle(el).color;
  el.textContent = '';
  let done = () => {};
  const finished = new Promise((res) => { done = res; });
  const engine = new TegakiEngine(el, {
    text,
    font: caveat,
    seed: 'random',
    plugins: el.closest('.hero') ? [boilPlugin({ amount: '0.6px', fps: 8 })] : [],
    time: { mode: 'uncontrolled', playing: false, duration: seconds, onTimeChange: () => movePen(engine, el) },
    onComplete: () => { liftPen(el); done(); },
  });
  el.style.color = color;
  const run = (secs) => {
    engine.update({ time: { mode: 'uncontrolled', playing: true, duration: secs, onTimeChange: () => movePen(engine, el) } });
    return finished;
  };
  let queued = false;
  return {
    finished,
    // one hand, one pen: lines wait their turn, and a backlog speeds the writing up
    play() {
      if (queued) return finished;
      queued = true;
      const waiting = penQueue.length;
      penQueue.push(() => run(waiting > 0 ? seconds * 0.6 : seconds));
      if (!penBusy) nextInQueue();
      return finished;
    },
  };
}
const penQueue = [];
let penBusy = false;
function nextInQueue() {
  const job = penQueue.shift();
  if (!job) { penBusy = false; return; }
  penBusy = true;
  job().then(() => setTimeout(nextInQueue, 60));
}

// writing time grows with the text, capped so nobody scrolls past it
const secondsFor = (el, perChar, max) => Math.min(max, 0.35 + el.textContent.trim().length * perChar);

/* ---------- markup: the page gets gone over with a pen afterwards ---------- */
function markFor(el) {
  const kind = el.dataset.mark;
  const color = el.dataset.markColor || (kind === 'highlight' ? 'rgba(23,105,76,.22)' : kind === 'box' ? INK : GREEN);
  return annotate(el, {
    type: kind,
    color,
    strokeWidth: kind === 'highlight' ? 1 : 2.2,
    padding: kind === 'circle' ? [4, 10] : kind === 'box' ? 6 : 2,
    animationDuration: kind === 'highlight' ? 650 : 550,
    iterations: kind === 'box' ? 1 : 2,
    multiline: true,
  });
}

function onEnter(el, fn, start = 'top 82%') {
  ScrollTrigger.create({ trigger: el, start, once: true, onEnter: fn });
}

function init() {
  if (reduced) {
    $$('[data-mark]').forEach((el) => markFor(el).show());
    $$('[data-done] .item .t').forEach((el) => annotate(el, { type: 'strike-through', color: INK, animate: false }).show());
    $$('[data-nope] .item .t').forEach((el) => annotate(el, { type: 'crossed-off', color: INK, animate: false }).show());
    return;
  }

  document.body.classList.add('armed');

  // headings and handwritten lines
  const writers = new Map();
  $$('[data-write]').forEach((el) => {
    const big = el.matches('h1');
    const connector = el.closest('.connector');
    const seconds = big ? 2.4 : connector ? secondsFor(el, 0.022, 1.5) : secondsFor(el, 0.04, 1.1);
    writers.set(el, makeWriter(el, { seconds }));
  });

  // the hero writes itself on load, then the lede fades and the key words get marked
  const hero = document.querySelector('.hero');
  if (hero) {
    const h1 = hero.querySelector('h1');
    const w = writers.get(h1);
    setTimeout(() => w?.play(), 250);
    gsap.fromTo('.photo', { opacity: 0, y: -40, rotate: 9 }, { opacity: 1, y: 0, rotate: 2.2, duration: 0.9, ease: 'back.out(1.6)', delay: 0.4 });
    gsap.fromTo('.tape', { opacity: 0, scaleX: 0.2 }, { opacity: 1, scaleX: 1, duration: 0.3, stagger: 0.12, delay: 1.2 });
    (w?.finished || Promise.resolve()).then(() => {
      gsap.to($$('[data-fade]', hero), { opacity: 1, y: 0, duration: 0.5, stagger: 0.15 });
      $$('[data-mark]', hero).forEach((el) => setTimeout(() => markFor(el).show(), 650));
    });
  }

  // connectors: the arrow draws, then the line is written next to it
  $$('.connector').forEach((c) => {
    const paths = $$('.arrow path', c);
    const text = c.querySelector('[data-write]');
    onEnter(c, () => {
      gsap.fromTo(paths, { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.55, ease: 'power1.inOut' });
      setTimeout(() => writers.get(text)?.play(), 300);
    }, 'top 85%');
  });

  // section headings outside the hero
  $$('[data-write]').forEach((el) => {
    if (el.closest('.hero') || el.closest('.connector')) return;
    onEnter(el, () => writers.get(el).play(), 'top 88%');
  });

  // everything else fades in under its heading
  $$('[data-fade]').forEach((el) => {
    if (el.closest('.hero') || el.closest('#workbench .bench')) return;
    onEnter(el, () => gsap.to(el, { opacity: 1, y: 0, duration: 0.45, delay: 0.15 }), 'top 92%');
  });
  // workbench cards arrive in a quick ripple
  ScrollTrigger.batch('#workbench .bench a', {
    start: 'top 92%', once: true,
    onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 0.4, stagger: 0.06, overwrite: true }),
  });

  // paper scraps drop onto the page
  $$('[data-settle]').forEach((el) => {
    if (el.closest('.hero')) return;
    const tilt = el.classList.contains('tilt-l') ? -0.8 : el.classList.contains('tilt-r') ? 0.9 : el.classList.contains('paper') ? -0.4 : 0;
    gsap.set(el, { opacity: 0, y: 30, rotate: tilt * 4 });
    onEnter(el, () => gsap.to(el, { opacity: 1, y: 0, rotate: tilt, duration: 0.6, ease: 'back.out(1.4)', clearProps: 'transform' }), 'top 88%');
  });

  // thought cards: circle the key words once the cards land
  $$('#thoughts [data-mark]').forEach((el, i) => onEnter(el, () => setTimeout(() => markFor(el).show(), 700 + i * 250), 'top 85%'));

  // rabbit holes: each item gets crossed off, then ticked, top to bottom
  const list = document.querySelector('.todo');
  if (list) {
    onEnter(list, () => {
      const rows = $$('li', list);
      rows.forEach((li, i) => {
        const at = 250 + i * 330;
        const item = li.querySelector('.item .t') || li.querySelector('.item');
        const became = li.querySelector('.became');
        gsap.set(became, { opacity: 0, x: -8 });
        if (li.hasAttribute('data-done')) {
          setTimeout(() => annotate(item, { type: 'strike-through', color: INK, strokeWidth: 2.4, animationDuration: 320, iterations: 1, multiline: true }).show(), at);
          setTimeout(() => gsap.fromTo($$('.check path', li), { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.25 }), at + 300);
        } else if (li.hasAttribute('data-nope')) {
          setTimeout(() => annotate(item, { type: 'crossed-off', color: INK, strokeWidth: 2.2, animationDuration: 420, iterations: 2 }).show(), at);
        }
        gsap.to(became, { opacity: 1, x: 0, duration: 0.35, delay: (at + 380) / 1000 });
      });
    }, 'top 75%');
  }

  // the ladder: rails go up, then rungs from the bottom
  const ladder = document.querySelector('.ladder');
  if (ladder) {
    onEnter(ladder, () => {
      const tl = gsap.timeline();
      tl.fromTo($$('.rail', ladder), { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.45, ease: 'power1.out' });
      tl.fromTo($$('.rung', ladder), { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.18, stagger: 0.14 });
    }, 'top 80%');
  }

  // Dynamo: the boxes get drawn round, maker → checker → Gantry
  const flow = document.querySelector('.flow');
  if (flow) onEnter(flow, () => $$('[data-mark]', flow).forEach((el, i) => setTimeout(() => markFor(el).show(), 500 + i * 380)), 'top 80%');

  // workbench: hovering a project circles its name
  $$('#workbench .bench a').forEach((a) => {
    const name = a.querySelector('.p-name');
    let mark = null;
    a.addEventListener('mouseenter', () => {
      mark = annotate(name, { type: 'circle', color: GREEN, strokeWidth: 2, padding: [2, 12], animationDuration: 380, iterations: 1 });
      mark.show();
    });
    a.addEventListener('mouseleave', () => { mark?.remove(); mark = null; });
  });

  // essay pages: pull quotes get highlighted when they arrive
  $$('[data-mark]').forEach((el) => {
    if (el.closest('.hero') || el.closest('#thoughts') || el.closest('.flow')) return;
    onEnter(el, () => setTimeout(() => markFor(el).show(), 400), 'top 80%');
  });

  // margin doodles on the essay pages
  $$('.doodle').forEach((d) => onEnter(d, () => gsap.fromTo($$('path', d), { drawSVG: '0%' }, { drawSVG: '100%', duration: 1.1, ease: 'power1.inOut' }), 'top 85%'));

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
