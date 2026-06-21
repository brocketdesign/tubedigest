# TubeDigest

Turn your YouTube sessions into structured knowledge digests — powered by your own Claude API key.

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-e63946) ![License: MIT](https://img.shields.io/badge/License-MIT-blue)

## What it does

- Tracks YouTube videos you watch (45+ seconds, configurable)
- Fetches transcripts automatically
- Generates a structured digest with Claude AI:
  - **Key learnings** per video
  - **Topic clusters** across the session
  - **Article draft** (Markdown)
  - **Twitter thread**
- Everything stays local — your data and API key never leave your browser (calls go straight to Anthropic's API)

## Install (Developer Mode)

1. Download the latest `tubedigest.zip` from [Releases](../../releases), or clone this repo.
2. Unzip it (if you downloaded the zip).
3. Open Chrome → `chrome://extensions`
4. Enable **Developer mode** (top right)
5. Click **Load unpacked** → select the `tubedigest/` folder
6. Open **Settings** → paste your Claude API key

## Get a Claude API key

Sign up at [console.anthropic.com](https://console.anthropic.com) — you pay only for what you use.

## How to use

1. Watch a few YouTube videos as you normally would (45+ seconds each).
2. Click the TubeDigest toolbar icon — it shows how many videos were captured.
3. Click **Generate Digest**.
4. Review your digest in the dashboard: copy the article, copy the Twitter thread, or download everything as Markdown.

## Cost estimate

- ~$0.03–0.11 per session depending on video count and transcript length
- Uses `claude-sonnet-4-6`

## Settings

- **Claude API key** — stored locally, used only for direct calls to Anthropic
- **Watch threshold** — 15 / 30 / 45 / 60 seconds (default 45)
- **Digest language** — English / French / Japanese
- **Max transcript length** — 1000 / 2000 / 4000 tokens per video
- **Test API key** and **Clear all data** buttons

## Privacy

Your API key is stored in `chrome.storage.local` in your browser only. Transcripts
are sent directly to Anthropic's API to produce your digest, and nowhere else.
There is no TubeDigest backend.

## Known limitations

- ~20–30% of YouTube videos have no transcript (auto-captions disabled or not generated). These are still included in the digest using title + channel only, marked with ⚠️.
- YouTube may change its internal page structure, which can break transcript extraction.
- Sessions are capped at 15 videos per digest to stay within Claude's context window — watch in batches for very long sessions.
- Chrome / Chromium only (Manifest V3).

## Roadmap (v2 ideas)

- Direct publish integrations (webhook)
- Export to Notion
- Firefox support
- Scheduled "end of day" digest
- Manual notes / ratings before generating
- Multi-language transcript preference

## License

[MIT](LICENSE)
