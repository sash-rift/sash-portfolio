// The cover's "this week" card and the course sticky, live. Cached at the edge for an hour.
import { dispatchEssays, skillstvLatest, courseCohorts, courseStatus } from '../lib/feeds.js';

export const config = { runtime: 'edge' };

export default async function handler() {
  const [d, s, c] = await Promise.allSettled([dispatchEssays(), skillstvLatest(), courseCohorts()]);
  const latest = d.status === 'fulfilled' ? d.value[0] : null;
  const body = {
    dispatch: latest ? { title: latest.title, url: latest.url, day: latest.day } : null,
    skillstv: s.status === 'fulfilled' ? s.value : null,
    course: c.status === 'fulfilled' ? courseStatus(c.value) : null,
  };
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json', 'cache-control': 's-maxage=3600, stale-while-revalidate=86400' },
  });
}
