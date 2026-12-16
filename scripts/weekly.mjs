// Friday watcher: brings the parts of the page that change back up to date.
//   Dispatch list: slot 1 = newest Thursday essay, slots 2-5 = the four most-liked others.
//   Cover card: latest Dispatch and latest SkillsTV episode (the live site also refreshes these hourly).
//   Course sticky: the cohort running now, or the next one, from the Maven page.
// Writes index.html in place and a plain summary for the pull request.
// The line under each clipping is the essay's own Substack subtitle.
import { readFile, writeFile, access } from 'node:fs/promises';
import { dispatchEssays, skillstvLatest, courseCohorts, courseStatus } from '../lib/feeds.js';

const ROOT = new URL('..', import.meta.url);
const at = (p) => new URL(p, ROOT);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const exists = (p) => access(p).then(() => true, () => false);
const now = new Date(process.env.WEEKLY_NOW || Date.now());

// FEEDS_URL (the site's /api/feeds/) is set on GitHub, where Substack refuses direct calls.
const VIA = process.env.FEEDS_URL;
let site;
async function fromSite(key) {
  if (!site) {
    const res = await fetch(VIA);
    if (!res.ok) throw new Error(`site feeds ${res.status}`);
    site = await res.json();
  }
  if (!site[key]) throw new Error(site.errors?.[key] || `site feeds: no ${key}`);
  return site[key];
}
const getEssays = VIA ? () => fromSite('essays') : dispatchEssays;
const getEpisode = VIA ? () => fromSite('skillstv') : skillstvLatest;
const getCohorts = VIA ? () => fromSite('cohorts') : courseCohorts;
const coverSrc = (url) => VIA
  ? `${VIA}?cover=${encodeURIComponent(url)}`
  : `https://substackcdn.com/image/fetch/w_560,h_237,c_fill,f_jpg,q_80/${encodeURIComponent(url)}`;

const notesFile = at('data/dispatch-clips.json');
const notes = JSON.parse(await readFile(notesFile, 'utf8'));
let html = await readFile(at('index.html'), 'utf8');
const before = html;
const summary = [];

function swap(name, inner) {
  const re = new RegExp(`(<!-- weekly:${name} -->)[\\s\\S]*?(<!-- /weekly:${name} -->)`);
  if (!re.test(html)) throw new Error(`index.html has no weekly:${name} block`);
  html = html.replace(re, `$1\n${inner}\n$2`);
}
const blockOf = (name) => (html.match(new RegExp(`<!-- weekly:${name} -->([\\s\\S]*?)<!-- /weekly:${name} -->`)) || [])[1] || '';

/* ---------- Dispatch list ---------- */
const essays = await getEssays();
const newest = essays[0];
const top = essays
  .filter((e) => e.slug !== newest.slug)
  .sort((a, b) => b.likes - a.likes || new Date(b.date) - new Date(a.date))
  .slice(0, 4);
const picks = [newest, ...top];

const oldSlugs = [...blockOf('dispatch').matchAll(/substack\.com\/p\/([^"]+)"/g)].map((m) => m[1]);
const lis = [];
for (const [i, e] of picks.entries()) {
  const n = notes[e.slug] || (notes[e.slug] = {});
  if (!n.img) n.img = `${e.slug.slice(0, 40)}.jpg`;
  const img = at(`public/dispatch/${n.img}`);
  if (!(await exists(img)) && e.cover) {
    const src = coverSrc(e.cover);
    const res = await fetch(src);
    if (res.ok) {
      await writeFile(img, Buffer.from(await res.arrayBuffer()));
      summary.push(`- Saved the cover for "${e.title}".`);
    }
  }
  const note = e.subtitle || '';
  const title = n.title || e.title;
  lis.push(`<li class="clip" data-fade><a href="${esc(e.url)}"><span class="print"><img src="/dispatch/${esc(n.img)}" alt="" loading="lazy"></span><span class="d">${esc(e.day)}</span><span class="t">${esc(title)}</span></a><span class="why hand">${esc(note)}</span></li>`);
}
swap('dispatch', lis.join('\n'));

const newSlugs = picks.map((e) => e.slug);
const added = newSlugs.filter((s) => !oldSlugs.includes(s));
const dropped = oldSlugs.filter((s) => !newSlugs.includes(s));
if (added.length || dropped.length || oldSlugs.join() !== newSlugs.join()) {
  summary.push('', '**Dispatch list, top to bottom:**');
  picks.forEach((e, i) => summary.push(`${i + 1}. ${notes[e.slug]?.title || e.title} (${e.day}, ${e.likes} ${e.likes === 1 ? "like" : "likes"})${i === 0 ? ', newest' : ''}`));
  for (const s of dropped) summary.push(`- Off the list: ${notes[s]?.title || s}`);
}

/* ---------- cover card ---------- */
const parts = [];
const dTitle = notes[newest.slug]?.title || newest.title;
parts.push(`<a class="tw-line" data-tw="dispatch" href="${esc(newest.url)}"><span class="tw-k hand">latest Dispatch</span><span class="tw-t">${esc(dTitle)}</span></a>`);
try {
  const ep = await getEpisode();
  parts.push(`<a class="tw-line" data-tw="skillstv" href="${esc(ep.url)}"><span class="tw-k hand">latest on SkillsTV · ep. ${esc(ep.number)}</span><span class="tw-t">${esc(ep.title)}</span></a>`);
} catch (err) {
  const keep = blockOf('this-week').match(/<a class="tw-line" data-tw="skillstv"[\s\S]*?<\/a>/);
  if (keep) parts.push(keep[0]);
  summary.push(`- SkillsTV didn't answer (${err.message}); kept last week's episode.`);
}
const oldCard = blockOf('this-week').trim();
swap('this-week', parts.join('\n'));
if (oldCard !== parts.join('\n')) summary.push('', '**Cover card** now shows:', ...parts.map((p) => `- ${p.match(/tw-k hand">([^<]*)/)[1]}: ${p.match(/tw-t">([^<]*)/)[1]}`));

/* ---------- course sticky ---------- */
try {
  const st = courseStatus(await getCohorts(), now);
  const oldStatus = (html.match(/data-course-status>([^<]*)</) || [])[1];
  html = html.replace(/(data-course-status>)[^<]*(<)/, `$1${esc(st.label)}$2`);
  if (st.weeks) html = html.replace(/(data-course-weeks>)[^<]*(<)/, `$1${st.weeks}$2`);
  if (oldStatus !== st.label) summary.push('', `**Course sticky:** "${oldStatus}" becomes "${st.label}".`);
} catch (err) {
  summary.push(`- Maven didn't answer (${err.message}); the course sticky is unchanged.`);
}

/* ---------- write ---------- */
const changed = html !== before;
if (changed) {
  await writeFile(at('index.html'), html);
  await writeFile(notesFile, JSON.stringify(notes, null, 2) + '\n');
}
const out = changed ? `This week's update for buildwithsash.com.\n${summary.join('\n')}\n\nNothing goes live until this is merged.` : '';
if (process.env.SUMMARY_FILE) await writeFile(process.env.SUMMARY_FILE, out);
console.log(changed ? out : 'Nothing changed this week.');
