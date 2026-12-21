import { readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const root = 'https://www.wowhead.com/forever/blue-tracker';
const listings = { topic: 'forums', news: 'news' };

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

export function parseFeed(xml, kind) {
  if (!/<channel[\s>]/i.test(xml) || !/<\/rss>/i.test(xml)) throw Error('Invalid RSS');
  const items = [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)];
  if (!items.length || items.length !== (xml.match(/<item[\s>]/gi) ?? []).length) throw Error('Incomplete RSS');
  const posts = new Map();
  let recognized = 0;
  for (const [, item] of items) {
    let link;
    try { link = new URL(field(item, 'link'), root + '/'); } catch { continue; }
    if (link.origin !== 'https://www.wowhead.com' || link.username || link.password) continue;
    const match = /^\/(?:forever\/)?blue-tracker\/(topic|news)\/us\/([\w%-]*-)?(\d+)\/?$/.exec(link.pathname);
    if (!match || match[1] !== kind) continue;
    recognized++;
    const title = field(item, 'title');
    const category = field(item, 'category');
    const description = field(item, 'description');
    const forever = /\bforever\b/i.test(title + ' ' + category) ||
      /\b(?:wow|world of warcraft)[: ]+forever\b/i.test(description);
    if (!title || !forever ||
        /\b(?:EU|Europe|European)\b/i.test(title + ' ' + category)) continue;
    const slug = (match[2] ?? '') + match[3];
    const anchor = /^#(?:post-?)?\d+$/.test(link.hash) ? link.hash : '';
    const id = kind + ':' + match[3] + anchor;
    posts.set(id, { id, kind, title, description, date: field(item, 'pubDate'),
      author: field(item, 'dc:creator') || field(item, 'author'), url: root + '/' + kind + '/us/' + slug + anchor });
  }
  if (!recognized) throw Error('No US tracker links recognized');
  return [...posts.values()].reverse();
}

function clip(text, limit) {
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).replace(/\s+\S*$/, '').trimEnd() + '…';
}

export function announcement(post) {
  const title = post.title.replace(/\s*— World of Warcraft — Blizzard News$/i, '');
  const [label, color] = /\bhotfix(es)?\b/i.test(title) ? ['Hotfixes', 0xe6b65c]
    : /\bpatch notes\b/i.test(title) ? ['Patch Notes', 0x52c7bc]
    : post.kind === 'topic' ? ['Blue Post', 0x459bff] : ['Blizzard News', 0x9a90ed];
  const excerpt = post.description.replace(/https?:\/\/\S+/gi, '')
    .replace(/\s*(?:read more|continue reading)\s*[…\.]*$/i, '').trim();
  const byline = /^[\p{L}\d .'-]{1,48}$/u.test(post.author) ? post.author : 'Blizzard';
  const published = Date.parse(post.date);
  const embed = {
    color,
    author: { name: 'Solstice  •  WoW Forever  /  US' },
    title: clip(title, 250),
    url: post.url,
    footer: { text: [label, byline, 'Wowhead'].filter((s, i) => !i || !label.includes(s)).join('  •  ') },
  };
  if (excerpt && !post.title.includes(excerpt)) {
    embed.description = clip(excerpt, 320).replace(/([\\`*_~|<>\[\]])/g, '\\$1');
  }
  if (Number.isFinite(published)) embed.timestamp = new Date(published).toISOString();
  return { allowed_mentions: { parse: [] }, embeds: [embed] };
}

export async function poll(kind, directory, send, get = fetch) {
  const response = await get(root + '/' + listings[kind] + '/us?rss=', {
    redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
  });
  if (!response.ok) throw Error('HTTP ' + response.status);
  const posts = parseFeed(await response.text(), kind);
  const file = directory + '/' + kind + '.json';
  let previous;
  try {
    previous = JSON.parse(await readFile(file, 'utf8'));
    if (!Array.isArray(previous)) throw Error('Invalid state');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const seen = new Set(previous ?? posts.map(post => post.id));
  async function save() {
    await writeFile(file + '.tmp', JSON.stringify([...seen].slice(-5000)));
    await rename(file + '.tmp', file);
  }
  if (!previous) {
    await save();
    console.log('US Forever baseline:', kind, seen.size);
    return;
  }
  for (const post of posts) {
    if (seen.has(post.id)) continue;
    await send(announcement(post));
    seen.add(post.id);
    await save();
    console.log('Posted US Forever update:', post.id);
  }
}

export async function trackBluePosts(send) {
  console.log('Tracking US Forever blue posts every five minutes.');
  for (;;) {
    for (const kind of Object.keys(listings)) {
      try { await poll(kind, '/app/data', send); }
      catch (error) {
        console.error('US Forever poll failed:', kind, error.code ?? error.message);
      }
    }
    await sleep(300000);
  }
}
