// Latest Thursday essays by Sash from Rift Dispatch, cached at the edge for an hour.
export const config = { runtime: 'edge' };

const FEED = 'https://riftdispatch.substack.com/feed';

export default async function handler() {
  try {
    const res = await fetch(FEED, { headers: { 'user-agent': 'buildwithsash-site' } });
    const xml = await res.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
    const pick = (s, re) => (s.match(re) || [])[1] || '';
    const posts = items
      .map((it) => ({
        title: pick(it, /<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>/),
        url: pick(it, /<link>([\s\S]*?)<\/link>/),
        author: pick(it, /<dc:creator><!\[CDATA\[([\s\S]*?)\]\]>/),
        date: new Date(pick(it, /<pubDate>([\s\S]*?)<\/pubDate>/)),
      }))
      // Thursday essays are Sash's own; Sunday is the news edition.
      .filter((p) => p.author === 'Sash Mohapatra' && p.date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/New_York' }) === 'Thu')
      .slice(0, 3)
      .map((p) => ({ title: p.title, url: p.url, date: p.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }) }));
    return new Response(JSON.stringify(posts), {
      headers: { 'content-type': 'application/json', 'cache-control': 's-maxage=3600, stale-while-revalidate=86400' },
    });
  } catch {
    return new Response('[]', { status: 502, headers: { 'content-type': 'application/json' } });
  }
}
