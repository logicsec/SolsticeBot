import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { announceLatest, announcement, parseFeed, poll } from './blue-posts.js';

const rss = (...items) => '<rss><channel>' + items.join('') + '</channel></rss>';
const item = (id, title = 'WoW Forever Hotfixes', path = '/forever/blue-tracker/topic/us/') =>
  '<item><title><![CDATA[' + title + ']]></title><link>' + path + id +
  '</link><dc:creator>Kaivax</dc:creator><pubDate>Mon, 21 Dec 2026 17:00:00 GMT</pubDate>' +
  '<description><![CDATA[<p>Changes &amp; tuning for @everyone</p>]]></description></item>';

test('only US Forever links from the expected Wowhead section', () => {
  const posts = parseFeed(rss(item('hotfix-1'), item(2, 'Retail update'),
    item(3, 'WoW Forever EU maintenance'), item(4, undefined, '/blue-tracker/topic/eu/'),
    item(5, undefined, 'https://fake.example/blue-tracker/topic/us/'),
    item(6, undefined, '/blue-tracker/news/us/'), item(7, undefined, '/blue-tracker/topic/us/')), 'topic');
  assert.deepEqual(posts.map(p => p.id), ['topic:7', 'topic:1']);
  const card = announcement(posts[0]);
  assert.deepEqual(card.allowed_mentions, { parse: [] });
  assert.equal(card.embeds[0].description, 'Changes & tuning for @everyone');
  assert.match(card.embeds[0].footer.text, /Hotfixes.*Kaivax/);
  assert.equal(card.embeds[0].timestamp, '2026-12-21T17:00:00.000Z');
  assert.match(card.embeds[0].url, /topic\/us\/7$/);
});

test('US news and forum replies retain US links and distinct IDs', () => {
  assert.equal(parseFeed(rss(item(5, undefined, '/blue-tracker/news/us/')), 'news')[0].id, 'news:5');
  assert.equal(parseFeed(rss(item('letter-42#post-55'), item('letter-42#post-56')), 'topic').length, 2);
  assert.throws(() => parseFeed(rss(item(5, undefined, '/blue-tracker/topic/eu/')), 'topic'));
});

test('no backlog, durable deduplication and retry after a failed delivery', async t => {
  const dir = await mkdtemp(tmpdir() + '/solstice-');
  t.after(() => rm(dir, { recursive: true }));
  const sent = [];
  const run = (xml, send = body => sent.push(body.embeds[0].url)) =>
    poll('topic', dir, send, async () => new Response(xml));
  await assert.rejects(run('<html>blocked</html>'));
  await run(rss(item(1)));
  assert.equal(sent.length, 0);
  const next = rss(item(3), item(2), item(2), item(1));
  await assert.rejects(run(next, body => {
    if (sent.length) throw Error('unavailable');
    sent.push(body.embeds[0].url);
  }));
  await run(next);
  await run(next);
  assert.deepEqual(sent.map(url => url.split('/').pop()), ['2', '3']);
});

test('upgrade sends one newest US card across both feeds and resumes normal polls', async t => {
  const dir = await mkdtemp(tmpdir() + '/solstice-');
  t.after(() => rm(dir, { recursive: true }));
  const sent = [];
  const send = body => sent.push(body.embeds[0].url);
  const get = async url => new Response(url.includes('/news/')
    ? rss(item(4, undefined, '/blue-tracker/news/us/').replace('17:00', '18:00'),
      item(5, undefined, '/blue-tracker/news/eu/').replace('17:00', '19:00'))
    : rss(item(2), item(1)));
  await poll('topic', dir, send, async () => new Response(rss(item(1))));
  await assert.rejects(announceLatest(dir, send, async () => new Response('', { status: 403 })));
  await assert.rejects(announceLatest(dir, () => { throw Error('Discord offline'); }, get));
  assert.equal(await announceLatest(dir, send, get), true);
  assert.equal(await announceLatest(dir, send, get), false);
  await poll('news', dir, send, get);
  await poll('topic', dir, send, get);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /news\/us\/4$/);
  await poll('topic', dir, send, async () => new Response(rss(item(6), item(2))));
  assert.equal(sent.length, 2);
});
