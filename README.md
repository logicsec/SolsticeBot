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

SolsticeBot checks two feeds every 60 seconds.

- Blizzard US group activity at https://us.forums.blizzard.com/en/wow/groups/blizzard-tracker/posts.json uses Forever category IDs 346, 347, 348, 352 and 355. Each reply has its own ID. Review the PTR category when Blizzard opens new test forums.
- https://www.wowhead.com/news/rss/all provides news, including guides, tagged Forever. Wowhead has no region field per article. The bot accepts general news and excludes explicit EU and other non-US region names in titles and summaries. Unlabeled regional stories can still pass.

On first launch with this version, both feeds must succeed. The bot posts the newest
story once and records earlier IDs silently. When an unseen article quotes an unseen
US blue post within a day, the bot combines them into one card. Coverage that arrives
in a later poll can appear separately.

Keep the blue-posts volume and run one replica. The bot stores up to 5,000 IDs in
/app/data/forever-v2.json after Discord confirms delivery. Removing the volume
resets the initial announcement. After setup, either feed can operate while
the other is unavailable. Failed sends retry while entries remain in the feeds.
Look for "Posted US Forever update" in Komodo logs. Run node --test for offline tests.

The initial announcement on a new forever-v2 volume mentions the unique
Solstice role (case insensitive). Missing or duplicate roles result in a
quiet card. Item links and subsequent updates never ping. Discord permissions
and member notification settings affect delivery. Existing v2 installations
keep their history and do not replay the initial announcement.
