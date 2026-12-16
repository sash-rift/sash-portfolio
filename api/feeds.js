// The raw feeds for the Friday watcher. Substack refuses GitHub's servers, so the watcher reads
// through the site instead. ?cover=<url> passes one Substack cover image through, nothing else.
import { dispatchEssays, skillstvLatest, courseCohorts } from '../lib/feeds.js';

export const config = { runtime: 'edge' };

const COVER_HOSTS = ['substack-post-media.s3.amazonaws.com', 'substackcdn.com'];

export default async function handler(req) {
  const cover = new URL(req.url).searchParams.get('cover');
  if (cover) {
    let u;
    try { u = new URL(cover); } catch { return new Response('bad cover', { status: 400 }); }
    if (u.protocol !== 'https:' || !COVER_HOSTS.includes(u.hostname)) return new Response('not a Substack image', { status: 400 });
    const res = await fetch(`https://substackcdn.com/image/fetch/w_560,h_237,c_fill,f_jpg,q_80/${encodeURIComponent(cover)}`);
    if (!res.ok) return new Response(`cover ${res.status}`, { status: 502 });
    return new Response(res.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 's-maxage=86400' } });
  }
  const [d, s, c] = await Promise.allSettled([dispatchEssays(), skillstvLatest(), courseCohorts()]);
  const val = (r) => (r.status === 'fulfilled' ? r.value : null);
  const err = (r) => (r.status === 'rejected' ? String(r.reason?.message || r.reason) : undefined);
  const body = {
    essays: val(d), skillstv: val(s), cohorts: val(c),
    errors: { essays: err(d), skillstv: err(s), cohorts: err(c) },
  };
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json', 'cache-control': 's-maxage=600' },
  });
}
