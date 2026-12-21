import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

// Single legacy announcement. Bind the ID to its original guild and channel
// without including the guild or channel IDs in this public repository.
const messageId = '1584650539721822309';
const target = '6c87468e9b05b62748078de160c31277159e9dcd32cd60784e22b562ee2f11d4';

export async function removeLegacyCard(guild, channel, webhook, request, directory = '/app/data') {
  const signature = createHash('sha256').update([guild, channel, messageId].join('/')).digest('hex');
  if (signature !== target) return;
  const marker = directory + '/legacy-card.removed';
  try {
    await readFile(marker);
    return;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const url = new URL(webhook);
  const webhookId = url.pathname.split('/').at(-2);
  url.pathname += '/messages/' + messageId;
  try {
    const message = await request(url);
    const card = message.embeds?.[0];
    if (message.id !== messageId || message.channel_id !== channel ||
        message.webhook_id !== webhookId || message.content || message.embeds?.length !== 1 ||
        card?.author?.name !== 'Solstice  •  WoW Forever  /  US' ||
        !/^https:\/\/www\.wowhead\.com\/forever\/blue-tracker\/(news|topic)\/us\//.test(card.url)) {
      throw Error('LegacyCardMismatch');
    }
    await request(url, { method: 'DELETE' });
    console.log('Removed legacy Solstice announcement.');
  } catch (error) {
    if (error.code !== 10008) throw error; // Discord Unknown Message
    console.log('Legacy Solstice announcement already absent.');
  }
  await writeFile(marker, 'done');
}
