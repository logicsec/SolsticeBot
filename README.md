# SolsticeBot

SolsticeBot reads World of Warcraft messages in the Discord guild-chat-linked channel and posts Wowhead Forever links in the same Discord channel using an incoming webhook. Discord marks native WoW messages with a game-origin flag and application ID. Ordinary Discord messages are ignored.

## Discord and Komodo setup

1. Install the bot in the Discord server and enable **Message Content Intent** in the Discord Developer Portal. Give it **View Channel** and **Read Message History** for the linked channel.
2. In the same channel, open **Edit Channel → Integrations → Webhooks** and create an incoming webhook.
3. Store the token and webhook URL as secret variables in Komodo. Set the stack environment as follows.

```dotenv
SOLSTICE_BOT_TOKEN=[[SOLSTICE_BOT_TOKEN]]
SOLSTICE_CHAT_CHANNEL_ID=<linked channel ID>
SOLSTICE_DISCORD_WEBHOOK_URL=[[SOLSTICE_DISCORD_WEBHOOK_URL]]
```

4. Deploy the stack using `compose.yaml` and the existing `main-router` network. The bot logs whether Discord confirmed the webhook belongs to the configured channel.
5. Send an item link from WoW guild chat. A successful webhook post logs the number of links posted. The webhook output is for Discord readers.

The bot uses native link IDs when available and tries exact Wowhead Forever matches for names. Unresolved names get a Wowhead search link.

## US Forever announcements

Rebuild and redeploy the stack from main. No new credentials are needed.
The existing verified guild-chat webhook posts Solstice cards without pings.
Set SOLSTICE_BLUE_POSTS=false and redeploy to pause announcements.

Every five minutes the bot checks Wowhead's Forever US forum and news RSS feeds.
Only US tracker links with Forever in the title or category, or a WoW Forever
reference in the description, qualify. Explicit EU titles and categories are excluded.
Entries without a Forever marker may be missed. Replies sharing a topic URL
without a distinct post anchor count as one thread.

Look for "US Forever baseline" for both topic and news on first successful
startup. On first deployment of this update (including upgrades), the bot posts
only the newest dated US Forever entry across both feeds. It waits for both
feeds and retries every five minutes on failure. Check for "Posted latest
US Forever update" after Discord confirms delivery. The latest-v1.sent file
prevents repeats on restart. Removing the volume resets this behavior. Keep the blue-posts volume
and run one replica. Each feed stores up to 5,000 IDs and retries failed
deliveries on the next poll while the entry remains available.
If "US Forever poll failed" repeats, check outbound access to Wowhead
and the feed format. Item links work independently.

Run node --test for offline feed and card tests.
