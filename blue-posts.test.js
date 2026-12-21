import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { mentionSolstice, parseBlizzard, parseNews, poll } from './blue-posts.js';

const quote = 'With scheduled weekly maintenance we are increasing the damage of several abilities for Fire and Arcane players.';
const blue = { id: 31414124, topic_id: 2457893, category_id: 347, topic_slug: 'mage-tuning-incoming-december-22',
  topic_title: 'Mage Tuning Incoming - December 22', created_at: '2026-12-21T18:54:02Z',
  post_number: 1, username: 'Kaivax', excerpt: quote };
function article(id, category = 'Forever', title = 'Mage buffs', body = quote) {
  return '<item><title>' + title + '</title><link>https://www.wowhead.com/news=' + id +
    '/mage-buffs</link><category>' + category + '</category><description>New tuning @everyone</description>' +
    '<content:encoded><![CDATA[' + body + ']]></content:encoded><pubDate>Mon, 21 Dec 2026 12:59:46 -0600</pubDate></item>';
}
const rss = (...items) => '<rss><channel>' + items.join('') + '</channel></rss>';
const feed = (topics, articles) => async url => {
  if (url === 'https://us.forums.blizzard.com/en/wow/groups/blizzard-tracker/posts.json') {
    return Response.json({ posts: topics });
  }
  assert.equal(url, 'https://www.wowhead.com/news/rss/all');
  return articles ? new Response(articles) : new Response('', { status: 503 });
};
async function directory(t) {
  const dir = await mkdtemp(tmpdir() + '/solstice-');
  t.after(() => rm(dir, { recursive: true }));
  return dir;
}

test('Blizzard category identifies Mage tuning and individual replies without game keywords', () => {
  const result = parseBlizzard({ posts: [blue, { ...blue, id: 44, post_number: 3 },
    { ...blue, category_id: 999, topic_title: 'Forever' }] });
  assert.deepEqual(result.map(p => p.id), ['blue:31414124', 'blue:44']);
  assert.match(result[1].source, /2457893\/3$/);
});

test('RSS requires Forever category and rejects EU-specific notices and foreign links', () => {
  const result = parseNews(rss(article(1), article(2, 'Live', 'Forever'),
    article(3, 'Forever', 'EU maintenance'), article(4).replace('www.wowhead.com', 'example.org')));
  assert.deepEqual(result.map(p => p.id), ['article:1']);
  assert.throws(() => parseNews('<html>blocked</html>'));
});

test('latest combined card once on upgrade, then only new IDs', async t => {
  const dir = await directory(t);
  const sent = [];
  const send = payload => sent.push(payload);
  const articles = rss(article(384317));
  const get = feed([blue, { ...blue, id: 9, excerpt: 'Earlier', created_at: '2026-12-19T10:00:00Z' }], articles);
  await poll(dir, send, get);
  await poll(dir, send, get);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].allowed_mentions, { parse: [] });
  const card = sent[0].embeds[0];
  assert.match(card.url, /mage-buffs-384317$/);
  assert.match(card.fields[0].value, /topic\/us\/mage-tuning-incoming-december-22-2457893/);
  await poll(dir, send, feed([blue, { ...blue, id: 45, post_number: 2 }], articles));
  assert.equal(sent.length, 2);
});

test('failed initial read, failed send and partial outage preserve delivery state', async t => {
  const dir = await directory(t);
  const sent = [];
  const send = body => sent.push(body);
  await assert.rejects(poll(dir, send, feed([blue], null)));
  const get = feed([blue], rss(article(1)));
  await assert.rejects(poll(dir, () => { throw Error('offline'); }, get));
  await poll(dir, send, get);
  await poll(dir, send, feed([blue, { ...blue, id: 55, post_number: 3 }], null));
  await poll(dir, send, get);
  assert.equal(sent.length, 2);
});

test('only a unique Solstice role can be mentioned', () => {
  const role = { name: 'Solstice', id: '123456789123456789' };
  const payload = { allowed_mentions: { parse: [] } };
  assert.equal(mentionSolstice(payload, []).content, undefined);
  assert.equal(mentionSolstice(payload, [role, role]).content, undefined);
  const tagged = mentionSolstice(payload, [role, { name: 'Solstice Officer' }]);
  assert.equal(tagged.content, '<@&123456789123456789>');
  assert.deepEqual(tagged.allowed_mentions, { parse: [], roles: [role.id] });
});

test('role notification context distinguishes initial and subsequent cards', async t => {
  const dir = await directory(t);
  const contexts = [];
  const send = (_, context) => contexts.push(context);
  const first = rss(article(1));
  await poll(dir, send, feed([blue], first));
  await poll(dir, send, feed([blue], first));
  await poll(dir, send, feed([blue], rss(article(2, 'Forever', 'Raid guide', 'Guide'))));
  assert.deepEqual(contexts, [{initial:true, blue:true}, {initial:false, blue:false}]);
});
