// The three things on the site that change on their own: Rift Dispatch, SkillsTV and the course.
// Used live by api/this-week.js and every Friday by scripts/weekly.mjs.

const UA = { 'user-agent': 'buildwithsash-site' };
const NY = 'America/New_York';
const DISPATCH = 'https://riftdispatch.substack.com';
export const COURSE_URL = 'https://maven.com/sashmohapatra/ai-orch-cert-kw';

const day = (d) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: NY });

// Sash's Thursday essays (Sunday is Nuro's news edition), newest first.
export async function dispatchEssays() {
  // Substack serves at most 12 posts per call and no paging, so take the newest 12 and the most-liked 12.
  const all = new Map();
  for (const sort of ['new', 'top']) {
    const res = await fetch(`${DISPATCH}/api/v1/archive?sort=${sort}&limit=12`, { headers: UA });
    if (!res.ok) throw new Error(`dispatch archive ${res.status}`);
    const page = await res.json();
    for (const p of Array.isArray(page) ? page : page.posts || []) all.set(p.slug, p);
  }
  return [...all.values()]
    .filter((p) => p.audience === 'everyone' && p.type === 'newsletter')
    .filter((p) => (p.publishedBylines || []).some((b) => b.name === 'Sash Mohapatra'))
    .filter((p) => new Date(p.post_date).toLocaleDateString('en-US', { weekday: 'short', timeZone: NY }) === 'Thu')
    .filter((p) => !/^thank you/i.test(p.title))
    .map((p) => ({
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle || '',
      url: p.canonical_url || `${DISPATCH}/p/${p.slug}`,
      date: p.post_date,
      day: day(p.post_date),
      likes: p.reaction_count || 0,
      cover: p.cover_image || '',
    }))
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

// The latest SkillsTV Live episode, linked to YouTube when the archive has it.
export async function skillstvLatest() {
  const res = await fetch('https://skillstv.ai/live/index.json', { headers: { ...UA, accept: 'application/json' } });
  if (!res.ok) throw new Error(`skillstv index ${res.status}`);
  const ep = ((await res.json()).episodes || [])[0];
  if (!ep) throw new Error('skillstv: no episodes');
  let url = ep.links?.html || 'https://skillstv.ai/live';
  try {
    const one = await fetch(ep.links.json, { headers: UA });
    const yt = JSON.stringify(await one.json()).match(/https:\/\/youtu\.be\/[A-Za-z0-9_-]{11}/);
    if (yt) url = yt[0];
  } catch { /* the archive page will do */ }
  return { number: ep.number, title: ep.title, url, date: ep.date };
}

// The course's cohorts, straight from the Maven page.
export async function courseCohorts() {
  const res = await fetch(COURSE_URL, { headers: { 'user-agent': 'Mozilla/5.0 (buildwithsash-site)' } });
  if (!res.ok) throw new Error(`maven ${res.status}`);
  const html = await res.text();
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('maven: no page data');
  const cohorts = JSON.parse(m[1]).props?.pageProps?.cohorts || [];
  return cohorts
    .map((c) => c.cohort || c)
    .filter((c) => c && c.start_date && c.end_date && c.visibility !== 'unlisted')
    .map((c) => ({ name: c.name, start: c.start_date, end: c.end_date }))
    .sort((a, b) => new Date(a.start) - new Date(b.start));
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

// What the course sticky says today: the cohort running now, or the next one.
export function courseStatus(cohorts, now = new Date()) {
  const t = now.getTime();
  const running = cohorts.find((c) => new Date(c.start).getTime() <= t && t <= new Date(c.end).getTime());
  const next = cohorts.find((c) => new Date(c.start).getTime() > t);
  const c = running || next;
  if (!c) return { label: 'between cohorts', weeks: null };
  const weeks = Math.max(1, Math.ceil((new Date(c.end) - new Date(c.start)) / (7 * 864e5)));
  const n = (c.name.match(/\d+/) || [''])[0];
  const label = running ? `✓ cohort ${n} now` : `next cohort: ${day(c.start)}`;
  return { label, weeks: WORDS[weeks] || String(weeks), cohort: c.name, start: c.start, end: c.end };
}
