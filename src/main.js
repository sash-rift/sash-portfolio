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
let current = 0; // the section now playing
let furthest = 0; // the furthest section the reader has reached
const penQueue = [];
let penBusy = false;
let pushing = false; // the reader is trying to scroll on while a held section plays
let skipUntil = -1; // a nav click jumps ahead: everything up to its target plays fast and nothing holds
let book = false; // sketchbook mode: one section per page
let hurry = false; // the reader asked to finish this page now
const pace = () => (book ? (hurry ? 0.05 : 1) : current < skipUntil ? 0.06 : furthest > current || pushing ? 0.45 : 1);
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
  if (book) return Promise.resolve(); // on a sketchbook page everything is already in view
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
    for (const li of rows) {
      await reached(li, 'top 95%');
      gsap.to(li, { opacity: 1, duration: 0.25 * pace() });
      await wait(0.09 * pace());
    }
    await printed($$('.music', s));
    await wait(0.3 * pace());
    // then the pen goes back over it: tick, and note what it became
    for (const li of rows) {
      const item = li.querySelector('.item .t') || li.querySelector('.item');
      const became = li.querySelector('.became');
      if (li.hasAttribute('data-done')) {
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
    await ladderByTime(s);
  },

  async 'building-now'(s) {
    await printed($$('.dyn-text [data-fade]', s));
    const svg = $$('.diagram', s).find((d) => d.getBoundingClientRect().width > 0);
    if (!svg) return;
    await reached(svg);
    const caps = $$('.dyn-cap span', s);
    const layer = async (cls, i) => {
      const g = svg.querySelector(cls);
      const all = $$(':scope > path', g);
      const soft = all.filter((p) => p.classList.contains('flow-dot') || (cls === '.d-assay' && p === all[0]));
      if (i > 0) gsap.to(caps[i - 1], { opacity: 0, y: -8, duration: 0.25 });
      gsap.to(caps[i], { opacity: 1, y: 0, duration: 0.35, delay: 0.1 });
      for (const p of all.filter((x) => !soft.includes(x))) await drawPaths([p], 0.2);
      soft.forEach((p) => p.classList.add('live'));
      gsap.to(soft, { opacity: 1, duration: 0.4 * pace(), stagger: 0.08 });
      gsap.to(g.querySelector('.d-text'), { opacity: 1, duration: 0.35 * pace() });
      await wait(1.1 * pace());
    };
    await layer('.d-dyn', 0);
    await layer('.d-gantry', 1);
    await layer('.d-assay', 2);
  },

  async dispatch(s) {
    await printed($$('.clip', s), 0.12);
    await printed($$('.more', s), 0.1);
  },

  async 'say-hi'(s) {
    await printed($$('.polaroid', s));
    await printed($$('.hi-main p[data-fade]', s));
    await printed($$('.talk [data-fade]', s), 0.12);
    await printed($$('.hi-links a', s), 0.08);
    await wait(0.4 * pace());
    await printed($$('.closing [data-fade]', s), 0.3);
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
    // on a phone the rungs sit in a sideways strip: bring each one into view as it is drawn
    if (book && panel.parentElement.scrollWidth > panel.parentElement.clientWidth + 4) {
      panel.parentElement.scrollTo({ left: panel.offsetLeft - 20, behavior: 'smooth' });
      await wait(0.35);
    }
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
    const arrow = panel.nextElementSibling;
    if (arrow?.classList.contains('panel-arrow')) { await wait(0.15 * pace()); await drawPaths($$('path', arrow), 0.4); }
  }
  await printed($$(':scope > [data-fade]', s));
}

/* ---------- the page stops at the end of the section that is still playing ----------
   You can scroll within the current section, but not past its end, until it has
   finished. The whole page stops: arrows, background, everything. */
let guard = null; // { el, index } of the first section that hasn't finished
function limit() {
  const r = guard.el.getBoundingClientRect();
  const top = r.top + window.scrollY;
  const bottom = r.bottom + window.scrollY;
  return Math.max(0, Math.max(bottom + 40 - window.innerHeight, top - 100));
}
const guarding = () => guard && skipUntil < guard.index;
function guardScroll() {
  const clamp = () => {
    if (!guarding()) return;
    const max = limit();
    if (window.scrollY > max + 1) { pushing = true; window.scrollTo({ top: max, behavior: 'instant' }); }
  };
  window.addEventListener('wheel', (e) => {
    if (!guarding() || e.deltaY <= 0) return;
    const max = limit();
    if (window.scrollY + e.deltaY > max) {
      e.preventDefault();
      pushing = true;
      if (window.scrollY < max) window.scrollTo({ top: max, behavior: 'instant' });
    }
  }, { passive: false });
  let lastY = 0;
  window.addEventListener('touchstart', (e) => { lastY = e.touches[0].clientY; }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    const y = e.touches[0].clientY;
    const down = y < lastY;
    lastY = y;
    if (down && guarding() && window.scrollY >= limit() - 1) { pushing = true; e.preventDefault(); }
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if ([' ', 'PageDown', 'ArrowDown', 'End'].includes(e.key) && guarding() && window.scrollY >= limit() - 1) { pushing = true; e.preventDefault(); }
  });
  window.addEventListener('scroll', clamp, { passive: true });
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

  gsap.set('[data-fade], .page > section > .pg, .sheet-body > section > .pg, .dyn-text > .pg, .panel .pg, .panel p, .sticky, .todo li, .key, .diagram .d-text, .dispatch-list li, .more, .hi-links a, .essay .tags > span, .meta, .essay-end a, .essay-body > *', { opacity: 0, y: 10 });
  gsap.set('.todo li', { y: 0 });
  gsap.set('.sticky', { y: -26 });
  gsap.set('.became', { opacity: 0, x: -8 });
  gsap.set('[data-settle]', { opacity: 0 });
  gsap.set('.dyn-cap span', { opacity: 0, y: 8 });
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

/* phones: the ladder's person/team switch, and the music note behind a tap */
function toggles() {
  document.querySelectorAll('.rung-switch button').forEach((b) => b.addEventListener('click', () => {
    b.closest('section').classList.toggle('team', b.dataset.who === 'team');
    b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  const why = document.querySelector('.music-why');
  if (why) {
    const li = why.closest('li');
    const set = (open) => { li.classList.toggle('show-music', open); why.setAttribute('aria-expanded', String(open)); why.textContent = open ? 'close ↑' : 'why? ↓'; };
    why.addEventListener('click', (e) => { e.stopPropagation(); set(!li.classList.contains('show-music')); });
    document.addEventListener('click', (e) => { if (!li.contains(e.target)) set(false); });
  }
}

function init() {
  menu();
  toggles();
  if (reduced) {
    $$('[data-mark]').forEach((el) => markFor(el).show());
    $$('[data-nope] .item .t').forEach((el) => annotate(el, { type: 'crossed-off', color: INK, animate: false }).show());
    return;
  }
  arm();
  runningHeader();
  guardScroll();

  // build the running order: hero, then each section with the connector that leads into it
  const steps = [];
  const h = document.querySelector('.hero');
  if (h) steps.push({ section: h, trigger: h, run: () => hero(h) });
  $$('main section, .page > section, .page > footer, .essay').forEach((s) => {
    if (s.classList.contains('hero')) return;
    const prev = s.previousElementSibling;
    const connector = prev && prev.classList.contains('connector') ? prev : null;
    const name = s.classList.contains('essay') ? 'essay' : s.id;
    const body = sections[name] || ((x) => printed($$('[data-fade]', x)));
    steps.push({
      section: s,
      trigger: connector || s,
      run: async () => { await bridge(connector); await heading(s); await body(s); },
    });
  });

  // nothing below the hero starts until you scroll
  const scrolled = window.scrollY > 0 ? Promise.resolve() : new Promise((r) => window.addEventListener('scroll', r, { once: true, passive: true }));

  // one section at a time, top to bottom: a section starts only when the one above
  // has finished AND you have scrolled to it
  let chain = Promise.resolve();
  steps.forEach((step, i) => {
    let finish;
    const finished = new Promise((r) => { finish = r; });
    const arrived = i === 0 ? Promise.resolve() : scrolled.then(() => reached(step.trigger, 'top 80%'));
    arrived.then(() => { furthest = Math.max(furthest, i); });
    chain = chain.then(async () => {
      guard = { el: step.section || step.trigger, index: i };
      pushing = false;
      await arrived;
      current = i;
      pushing = false;
      document.body.dataset.playing = String(i);
      await step.run();
      document.body.dataset.done = String(i);
      finish();
      guard = null;
    });
  });

  // in-page links (the nav, the menu) skip ahead without being held
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const target = document.querySelector(a.getAttribute('href'));
    const i = steps.findIndex((st) => st.section === target);
    if (i > skipUntil) skipUntil = i;
  }, true);

  ScrollTrigger.sort();
  ScrollTrigger.refresh();
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
}

/* ---------- this week: latest Dispatch, latest SkillsTV, course status, refreshed live ---------- */
async function loadThisWeek() {
  try {
    const res = await fetch('/api/this-week/');
    if (!res.ok) return;
    const { dispatch, skillstv, course } = await res.json();
    const line = (k, url, label, title) => {
      const a = document.querySelector(`.tw-line[data-tw="${k}"]`);
      if (!a || !url) return;
      a.href = url;
      if (label) a.querySelector('.tw-k').textContent = label;
      a.querySelector('.tw-t').textContent = title;
    };
    if (dispatch) {
      // use the page's own wording for an essay that's already clipped on the Dispatch page
      const clip = $$('.clip a').find((a) => a.href === dispatch.url);
      line('dispatch', dispatch.url, null, clip ? clip.querySelector('.t').textContent : dispatch.title);
    }
    if (skillstv) line('skillstv', skillstv.url, `latest on SkillsTV · ep. ${skillstv.number}`, skillstv.title);
    if (course) {
      const st = document.querySelector('[data-course-status]');
      if (st) st.textContent = course.label;
      const wk = document.querySelector('[data-course-weeks]');
      if (wk && course.weeks) wk.textContent = course.weeks;
    }
  } catch { /* the page keeps what the Friday update wrote */ }
}

/* ---------- the sketchbook: one page at a time, each drawn fully before it turns ---------- */
function initBook() {
  book = true;
  document.documentElement.classList.add('bookmode');
  menu();
  toggles();
  const sheets = $$('.sheet');
  const ids = sheets.map((s) => s.dataset.sheet);
  sheets.forEach((s, i) => { s.style.zIndex = String(sheets.length - i); });
  const pages = sheets.map(() => ({ started: false, done: false }));
  const sectionOf = (sheet) => sheet.querySelector('.sheet-body > section, .sheet-body > footer');
  let at = 0;
  let turning = false;
  const phone = () => matchMedia('(max-width:760px)').matches;
  // phones flip up from the top binding, desktop flips left around the side coil
  const turned = () => (phone() ? { rotateX: 100, rotateY: 0 } : { rotateY: -100, rotateX: 0 });
  const flat = { rotateX: 0, rotateY: 0 };

  // the page edges still to come, along the right (desktop) or bottom (phone)
  const stack = document.querySelector('.stack');
  function drawStack() {
    const left = sheets.length - 1 - at;
    const sh = [];
    for (let k = 1; k <= left; k++) {
      const a = phone() ? `0px ${2 * k}px` : `${2 * k}px 0px`;
      const b = phone() ? `0px ${2 * k + 1}px` : `${2 * k + 1}px 0px`;
      sh.push(`${a} 0 0 #F6F3EC`, `${b} 0 0 #CFC8B8`);
    }
    stack.style.boxShadow = sh.join(',') || 'none';
  }

  // page dots and the back corner
  const names = sheets.map((s) => (s.dataset.sheet === 'cover' ? 'cover' : (sectionOf(s).dataset.run || s.dataset.sheet)));
  const dots = document.querySelector('.dots');
  const back = document.querySelector('.back-turn');
  sheets.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dot';
    b.setAttribute('aria-label', `Page ${i + 1}: ${names[i]}`);
    const r = 6.2 + ((i * 7) % 3) * 0.25;
    b.innerHTML = `<svg viewBox="-8 -8 16 16" aria-hidden="true"><path class="ring" d="M${r} 0 C ${r} ${r * 0.62}, ${r * 0.5} ${r}, -0.4 ${r} C ${-r * 0.7} ${r}, ${-r} ${r * 0.5}, ${-r} -0.3 C ${-r} ${-r * 0.65}, ${-r * 0.45} ${-r}, 0.5 ${-r} C ${r * 0.7} ${-r}, ${r + 0.6} ${-r * 0.4}, ${r - 0.4} 0.9"/><path class="fill" d="M-3.4 -2.6 L 3 -3.2 M -4 0 L 4 -0.6 M -3.2 2.6 L 3.4 2"/></svg><span class="tip">${names[i]}</span>`;
    b.addEventListener('click', () => turnTo(i, true));
    dots.appendChild(b);
  });
  back.addEventListener('click', () => turnTo(at - 1));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => turnTo(Number(b.dataset.goto), true)));
  const pager = document.querySelector('.pager');
  function markPage() {
    [...dots.children].forEach((d, i) => (i === at ? d.setAttribute('aria-current', 'page') : d.removeAttribute('aria-current')));
    back.hidden = at === 0;
    pager.classList.toggle('on-cover', at === 0);
    drawStack();
  }

  async function draw(i) {
    const p = pages[i];
    if (p.started) return;
    p.started = true;
    hurry = false;
    const sheet = sheets[i];
    const s = sectionOf(sheet);
    if (reduced) { finishStatic(sheet); }
    else if (s.classList.contains('hero')) await hero(s);
    else {
      await heading(s);
      const body = sections[s.id] || ((x) => printed($$('[data-fade]', x)));
      await body(s);
    }
    const teaser = sheet.querySelector('.teaser [data-write]');
    if (teaser && !reduced) { await wait(0.2 * pace()); await write(teaser); }
    p.done = true;
    hurry = false;
    sheet.classList.add('ready');
  }
  function finishStatic(sheet) {
    $$('[data-mark]', sheet).forEach((el) => markFor(el).show());
  }

  // show only the open page and the one under it
  function layout() {
    sheets.forEach((s) => { const el = s.querySelector('.sheet-in'); if (s !== sheets[at]) el.scrollTop = 0; });
    sheets.forEach((s, i) => {
      s.classList.toggle('shown', i === at || i === at + 1);
      gsap.set(s, { ...(i < at ? turned() : flat), '--shade': 0 });
    });
    markPage();
  }
  window.addEventListener('resize', () => { if (!turning) layout(); });

  function turnTo(target, fast = false) {
    target = Math.max(0, Math.min(sheets.length - 1, target));
    if (turning || target === at) return;
    if (target > at && !pages[at].done && !fast) { hurry = true; return; } // first ask finishes the drawing
    turning = true;
    const forward = target > at;
    const from = at;
    const sheet = forward ? sheets[from] : sheets[from - 1];
    if (!forward) sheet.classList.add('shown');
    sheets[forward ? from + 1 : from].classList.add('shown');
    const dur = fast ? 0.22 : 0.85;
    gsap.fromTo(sheet, { ...(forward ? flat : turned()), '--shade': forward ? 0 : 0.6 },
      { ...(forward ? turned() : flat), '--shade': forward ? 0.6 : 0, duration: dur, ease: 'power2.inOut',
        // past 90 degrees we see the back of the sheet: hide its contents so nothing reads mirrored
        onUpdate: () => {
          const a = Math.abs(gsap.getProperty(sheet, phone() ? 'rotateX' : 'rotateY'));
          sheet.querySelector('.sheet-in').style.visibility = a > 90 ? 'hidden' : '';
        },
        onComplete: () => {
          sheet.querySelector('.sheet-in').style.visibility = '';
          at = forward ? from + 1 : from - 1;
          layout();
          turning = false;
          history.replaceState(null, '', at === 0 ? location.pathname : '#' + ids[at]);
          if (at !== target) turnTo(target, fast);
          else { sheets[at].querySelector('.sheet-in').scrollTop = 0; draw(at); }
        } });
  }
  const next = () => turnTo(at + 1);
  const prev = () => turnTo(at - 1);

  // the open page may scroll a little on small screens: it scrolls first, then turns
  const inner = () => sheets[at].querySelector('.sheet-in');
  const atEnd = (dir) => {
    const el = inner();
    return dir > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 1;
  };

  let acc = 0;
  let quietUntil = 0;
  window.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // sideways strips
    const dir = Math.sign(e.deltaY);
    if (!atEnd(dir)) { acc = 0; return; }
    e.preventDefault();
    const now = performance.now();
    if (turning || now < quietUntil) return;
    acc += e.deltaY;
    if (Math.abs(acc) > 60) { acc = 0; quietUntil = now + 700; dir > 0 ? next() : prev(); }
  }, { passive: false });

  let sx = 0, sy = 0, edgeDown = false, edgeUp = false;
  window.addEventListener('touchstart', (e) => {
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    edgeDown = atEnd(1); edgeUp = atEnd(-1);
  }, { passive: true });
  window.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    const dx = sx - t.clientX, dy = sy - t.clientY;
    if (Math.abs(dy) < 50 || Math.abs(dy) < Math.abs(dx) * 1.2) return; // taps and sideways swipes stay on the page
    if (dy > 0 && edgeDown) next();
    if (dy < 0 && edgeUp) prev();
  }, { passive: true });

  window.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowRight', 'PageDown', ' '].includes(e.key) && atEnd(1)) { e.preventDefault(); next(); }
    if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key) && atEnd(-1)) { e.preventDefault(); prev(); }
  });
  $$('[data-turn]').forEach((b) => b.addEventListener('click', next));
  // clicking anywhere on a page that is still drawing finishes it
  document.getElementById('book').addEventListener('click', (e) => { if (!pages[at].done && !e.target.closest('a,button')) hurry = true; });

  // the nav is the contents page: it flips straight to a page
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const i = ids.indexOf(a.getAttribute('href').slice(1));
    if (i < 0) return;
    e.preventDefault();
    turnTo(i, true);
  });

  window.addEventListener('hashchange', () => { const i = ids.indexOf(location.hash.slice(1)); turnTo(i < 0 ? 0 : i, true); });

  if (!reduced) arm();
  const startAt = Math.max(0, ids.indexOf(location.hash.slice(1)));
  at = startAt;
  layout();
  const top = () => { sheets[at].querySelector('.sheet-in').scrollTop = 0; document.querySelector('.page').scrollTop = 0; window.scrollTo(0, 0); };
  top();
  requestAnimationFrame(top);
  setTimeout(top, 120);
  draw(at);
}

const start = () => { (document.getElementById('book') ? initBook : init)(); loadThisWeek(); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
