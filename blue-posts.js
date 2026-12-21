import { readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const feeds = {
  topic: 'https://us.forums.blizzard.com/en/wow/groups/blizzard-tracker/posts.json',
  news: 'https://www.wowhead.com/news/rss/all',
};
// Forever parent, general discussion, community, bug reports and 1.60.2 PTR.
const categories = new Set([346, 347, 348, 352, 355]);
const wowhead = 'https://www.wowhead.com';

function field(xml, tag) {
  const raw = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i').exec(xml)?.[1] ?? '';
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ').replace(/&(?:amp|quot|lt|gt|apos|#\d+|#x[\da-f]+);/gi, entity => {
      const value = entity.slice(1, -1);
      if (!value.startsWith('#')) return { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'" }[value] ?? entity;
      const code = Number(value.slice(1).replace(/^x/i, '0x'));
      return code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
}

export function parseBlizzard(data) {
  if (!Array.isArray(data?.posts) || !data.posts.length) throw Error('Invalid Blizzard tracker');
  const posts = [];
  for (const p of data.posts) {
    if (!categories.has(p.category_id) || !Number.isSafeInteger(p.id) ||
        !Number.isSafeInteger(p.topic_id) || !Number.isSafeInteger(p.post_number) ||
        !/^[a-z0-9_-]+$/i.test(p.topic_slug ?? '') || !p.topic_title ||
        !Number.isFinite(Date.parse(p.created_at))) continue;
    const suffix = p.post_number === 1 ? '' : '#post-' + p.post_number;
    posts.push({
      id: 'blue:' + p.id, kind: 'topic', title: p.topic_title, date: p.created_at,
      author: p.username || 'Blizzard', description: field('<body>' + p.excerpt + '</body>', 'body'),
      url: wowhead + '/blue-tracker/topic/us/' + p.topic_slug + '-' + p.topic_id + suffix,
      source: 'https://us.forums.blizzard.com/en/wow/t/' + p.topic_slug + '/' + p.topic_id + '/' + p.post_number,
    });
  }
  return posts;
}

export function parseNews(xml) {
  if (!/<channel[\s>]/i.test(xml) || !/<\/rss>/i.test(xml)) throw Error('Invalid RSS');
  const items = [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)];
  if (!items.length || items.length !== (xml.match(/<item[\s>]/gi) ?? []).length) throw Error('Incomplete RSS');
  const posts = [];
  for (const [, item] of items) {
    if (field(item, 'category') !== 'Forever') continue;
    const title = field(item, 'title');
    const date = field(item, 'pubDate');
    const description = field(item, 'description').replace(/\s*Continue reading.*$/i, '');
    // Wowhead categorizes by game, without a per-article region.
    if (!title || !Number.isFinite(Date.parse(date)) ||
        /\b(?:EU|Europe|European|OCE|Oceania|Asia|Korea|Taiwan|China)\b/i.test(title + ' ' + description)) continue;
    let link;
    try { link = new URL(field(item, 'link')); } catch { continue; }
    if (link.origin !== wowhead || link.username || link.password) continue;
    const legacy = /^\/news=(\d+)\/([\w%-]+)\/?$/.exec(link.pathname);
    const current = /^\/(?:forever\/)?news\/([\w%-]+)-(\d+)\/?$/.exec(link.pathname);
    if (!legacy && !current) continue;
    const id = legacy ? legacy[1] : current[2];
    const slug = legacy ? legacy[2] : current[1];
    const image = /<media:content\s+url="(https:\/\/wow\.zamimg\.com\/[\w./-]+)"/i.exec(item)?.[1];
    posts.push({ id: 'article:' + id, kind: 'news', title, description, date, image,
      author: field(item, 'dc:creator') || 'Wowhead', body: field(item, 'content:encoded'),
      url: wowhead + '/forever/news/' + slug + '-' + id });
  }
  return posts;
}

function normalize(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Combine coverage only when the article quotes a substantial part of the US post.
export function cards(posts) {
  const ordered = [...posts].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const topics = ordered.filter(p => p.kind === 'topic');
  const linked = new Set();
  const result = [];
  for (const article of ordered.filter(p => p.kind === 'news')) {
    const body = normalize(article.body);
    const match = topics.find(p => {
      const quote = normalize(p.description).slice(0, 100);
      return !linked.has(p.id) && quote.length >= 75 && body.includes(quote) &&
        Math.abs(Date.parse(p.date) - Date.parse(article.date)) < 86400000;
    });
    if (match) linked.add(match.id);
    result.push(match ? { ...article, blue: match } : article);
  }
  return result.concat(topics.filter(p => !linked.has(p.id)))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

function clip(text, limit) {
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).replace(/\s+\S*$/, '').trimEnd() + '…';
}

export function announcement(post) {
  const title = post.title.replace(/\s*— World of Warcraft — Blizzard News$/i, '');
  const [label, color] = /\bhotfix(es)?\b/i.test(title) ? ['Hotfixes', 0xe6b65c]
    : /\bpatch notes\b/i.test(title) ? ['Patch Notes', 0x52c7bc]
    : post.kind === 'topic' ? ['Blue Post', 0x459bff] : ['News', 0x9a90ed];
  const excerpt = post.description.replace(/https?:\/\/\S+/gi, '')
    .replace(/\s*(?:read more|continue reading)\s*[…\.]*$/i, '').trim();
  const byline = /^[\p{L}\d .'-]{1,48}$/u.test(post.author) ? post.author : 'Blizzard';
  const published = Date.parse(post.date);
  const embed = {
    color,
    author: { name: 'Solstice  •  WoW Forever  /  US' },
    title: clip(title, 250),
    url: post.url,
    footer: { text: [label, byline, 'Wowhead'].filter((s, i, all) => all.indexOf(s) === i).join('  •  ') },
  };
  if (excerpt && !post.title.includes(excerpt)) {
    embed.description = clip(excerpt, 320).replace(/([\\`*_~|<>\[\]])/g, '\\$1');
  }
  if (post.image) embed.image = { url: post.image };
  const blue = post.blue ?? (post.kind === 'topic' ? post : null);
  if (blue) {
    const links = ['[Blizzard US](' + blue.source + ')'];
    if (post.blue) links.unshift('[Blue Tracker](' + blue.url + ')');
    embed.fields = [{ name: 'Official post · ' + blue.author, value: links.join('   •   ') }];
  }
  if (Number.isFinite(published)) embed.timestamp = new Date(published).toISOString();
  return { allowed_mentions: { parse: [] }, embeds: [embed] };
}

async function fetchPosts(kind, get) {
  const response = await get(feeds[kind], {
    redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { Accept: kind === 'topic' ? 'application/json' : 'application/rss+xml, application/xml' },
  });
  if (!response.ok) throw Error('HTTP ' + response.status);
  return kind === 'topic' ? parseBlizzard(await response.json()) : parseNews(await response.text());
}

export async function poll(directory, send, get = fetch) {
  const file = directory + '/forever-v2.json';
  let previous;
  try {
    previous = JSON.parse(await readFile(file, 'utf8'));
    if (!Array.isArray(previous)) throw Error('Invalid state');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const results = await Promise.allSettled(Object.keys(feeds).map(kind => fetchPosts(kind, get)));
  const posts = [];
  for (const [i, result] of results.entries()) {
    if (result.status === 'fulfilled') posts.push(...result.value);
    else {
      console.error('Forever feed unavailable', Object.keys(feeds)[i], result.reason.message);
      if (!previous) throw result.reason;
    }
  }
  const seen = new Set(previous ?? []);
  const pending = cards(posts.filter(p => !seen.has(p.id)));
  if (!pending.length) return;
  // First successful snapshot after upgrade posts only the newest story.
  if (!previous) for (const p of posts) seen.add(p.id);
  for (const post of previous ? pending : pending.slice(-1)) {
    if (previous && seen.has(post.id)) continue;
    await send(announcement(post), { initial: !previous, blue: Boolean(post.blue || post.kind === "topic") });
    seen.add(post.id);
    if (post.blue) seen.add(post.blue.id);
    await writeFile(file + '.tmp', JSON.stringify([...seen].slice(-5000)));
    await rename(file + '.tmp', file);
    console.log('Posted US Forever update', post.id, post.blue?.id ?? '');
  }
}

export async function trackBluePosts(send) {
  console.log('Tracking Blizzard US and Wowhead Forever news every 60 seconds.');
  for (;;) {
    try { await poll('/app/data', send); }
    catch (error) { console.error('Forever poll failed', error.code ?? error.message); }
    await sleep(60000);
  }
}

export function mentionSolstice(payload, roles) {
  const matches = [...roles.values()].filter(role => role.name.toLowerCase() === 'solstice');
  if (matches.length !== 1 || !/^\d{17,20}$/.test(matches[0].id)) {
    console.warn('Expected one Solstice role. Sending without a mention.');
    return payload;
  }
  const id = matches[0].id;
  return { ...payload, content: '<@&' + id + '>', allowed_mentions: { parse: [], roles: [id] } };
}
