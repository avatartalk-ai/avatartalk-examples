# AvatarTalk with LiveKit Webchat

This browser chat creates a LiveKit room for each page load. The Python server sends an OpenAI reply or your microphone audio to AvatarTalk over [WebSocket](../../API.md#websocket-wsinfer). The browser subscribes to the avatar’s audio and video in the room. You can run this example independently of the [Agents worker](../agents/).

## Start

This project uses Python 3.13 by default and supports Python 3.10+. Install [uv](https://docs.astral.sh/uv/). From the repository root, run

```sh
cd livekit/webchat
cp .env.example .env
```

Fill in the five required settings in `.env`.

| Setting | Value |
| --- | --- |
| `LIVEKIT_URL` | WebSocket URL of a LiveKit server reachable by both your browser and AvatarTalk, such as `wss://your-project.livekit.cloud` |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Credentials for that same LiveKit project |
| `AVATARTALK_API_KEY` | AvatarTalk key with access to the selected avatar |
| `OPENAI_API_KEY` | OpenAI key for chat and transcription |

```sh
uv run --locked livekit-webchat
```

Open [127.0.0.1:8000](http://127.0.0.1:8000) in Chrome or Edge. If the [browser example](../../browser/) already uses that port, set `APP_PORT=8001` in `.env` and open [127.0.0.1:8001](http://127.0.0.1:8001) instead. Restart after changing settings.

## Try a conversation

- **Text** — Type a question and press Enter. You should see the reply in chat and hear the avatar speak it.
- **Push to talk** — Hold **Hold to talk** and allow microphone access. Speak while the button shows **Recording**, then release. OpenAI transcribes the recording and generates a reply.
- **Stream audio** — Enable this option and hold the same button. The avatar speaks your microphone audio directly. This mode skips transcription and chat generation. Use headphones to prevent feedback.

If setup fails, check the project credentials and server log. Reload the page after restarting the server or when the room token expires. Reloading starts a new chat. Stop the server with Ctrl+C.

## Adapt the demo

- [Settings](src/livekit_webchat/config.py) and the [sample environment](.env.example) define the models, avatar, language and token lifetime.
- [OpenAI helpers](src/livekit_webchat/openai_client.py) handle transcription and replies. Replace `chat_complete` to connect your own agent.
- [Server](src/livekit_webchat/app.py) issues a subscribe-only token to the browser. The separate publisher token goes to AvatarTalk.
- [Browser client](templates/index.html) joins the room, attaches remote tracks and sends messages to the server.

This local demo has no user authentication or usage limits. Keep the API keys on the server and add access controls before sharing it.

## Test locally

The tests use a local WebSocket server, sign test tokens and simulate LiveKit room creation and OpenAI responses. They require no credentials.

```sh
uv run --locked python -m unittest discover -s tests -v
```
