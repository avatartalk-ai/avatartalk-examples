# AvatarTalk on YouTube Live

This Python example runs a language lesson on YouTube Live. OpenAI generates the narration and chat replies. AvatarTalk renders the avatar and sends video and audio to YouTube over RTMP. See the [AvatarTalk channel](https://www.youtube.com/@AvatarTalk-ai).

> **Before you run it**, choose the channel and check the broadcast’s visibility in YouTube Studio. The streamer can take a broadcast live and post replies to viewers. Running without a video ID can create a **public broadcast**. Live runs consume provider credits.

## Check the installation

Install Python 3.13+ and [uv](https://docs.astral.sh/uv/). From the repository root, run

```sh
cd youtube
uv sync --locked
uv run --locked python -m unittest discover -v
```

The tests use local doubles. They need no credentials and never start a broadcast. Run `uv run --locked main.py --help` to see the CLI options. The first import of the streamer may download NLTK tokenizer data.

## Connect your accounts

1. Use a YouTube channel with live streaming enabled. For a first run, prepare an **unlisted** broadcast in YouTube Studio and copy its video ID from the watch URL.
2. In [Google Cloud Console](https://console.cloud.google.com/), enable **YouTube Data API v3** for your project, configure OAuth consent, and create an OAuth client of type **Desktop app**. If your app is in testing, add the account you will use as a test user.
3. Save the downloaded OAuth credentials as `gcp_youtube_oauth_key.json` in this directory. Copy `.env.example` to `.env` and fill in `OPENAI_API_KEY` and `AVATARTALK_API_KEY`. Choose an available avatar and language.
4. On the first live run, authorize the intended channel in the browser. The app caches the credentials in `token.json`. Keep both JSON files and `.env` private.

The streamer obtains the broadcast’s RTMP address and stream key through OAuth. It can bind a stream if needed. No separate YouTube API key or manual RTMP configuration is required.

## Start a specific broadcast

Replace `YOUR_VIDEO_ID` with the ID of your prepared broadcast.

```sh
uv run --locked main.py YOUR_VIDEO_ID
```

Check the selected broadcast in the logs and verify the video and sound in YouTube Studio. An unknown, finished or revoked ID stops startup. Press Ctrl+C to stop the local process. **End the broadcast in YouTube Studio** when finished. Automatically created broadcasts have auto-stop disabled.

## Automatic mode and restarts

Run `uv run --locked main.py` without an ID only when you want automatic selection. It searches your channel for an active or upcoming broadcast with the language in its title. If no match exists, it creates a public broadcast with automatic start enabled.

The optional Bash wrapper retries after most exits and has no crash limit. It accepts a video ID, language and optional background URL. Running it with no arguments uses automatic mode and English.

```sh
./run_streamer.sh YOUR_VIDEO_ID en
```

## Customize

| Option | Effect |
| --- | --- |
| `--language es` | Override `AVATARTALK_LANGUAGE` (defaults to `en`). See [supported codes](livestream/config.py) |
| `--avatar japanese_man` | Override the avatar selected from `avatars.json` or `AVATARTALK_AVATAR` |
| `--background-url URL` | Use a publicly reachable background image. The defaults are [square](https://avatartalk.ai/images/backgrounds/feng_shui_1.png) for Python and [circular](https://avatartalk.ai/images/backgrounds/feng_shui_2.png) for the wrapper |
| `--skip-welcome` | Skip the initial greeting on restart |
| `--log-level DEBUG` | Enable verbose logs. The default is `INFO` |

Edit [narration.prompt](narration.prompt) for spoken segments and [chat.prompt](chat.prompt) for viewer replies. Both use `{language}`. Set `AVATARTALK_MODEL` to change the OpenAI model (default `gpt-4o-mini`). See [pacing.py](livestream/pacing.py) for how duration acknowledgements drive the next segment and [avatartalk.py](livestream/avatartalk.py) for the [WebSocket connection](../API.md#websocket-wsinfer).

## Troubleshooting

- **OAuth fails** — Check `GOOGLE_CLIENT_SECRETS_PATH`, the OAuth test user and channel permissions. Use a machine with a browser for initial consent. Set `GOOGLE_TOKEN_PATH` to a separate file for each channel.
- **No video** — Verify the video ID and check ingest health in YouTube Studio. `noData` means YouTube has no input. `videoIngestionStarved` indicates insufficient input even if the stream is active. A duration acknowledgement only confirms that AvatarTalk processed the segment.
- **No chat** — Check whether the broadcast has live chat enabled and the authorized account can post.
