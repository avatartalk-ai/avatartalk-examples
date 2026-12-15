# Live avatar conversation

This demo uses one AvatarTalk streaming connection per browser session. The included echo agent repeats your words so you can check speech recognition, video playback and turn timing without an LLM account. The browser uses plain JavaScript with no build step.

## Start

Install Python 3.11+ and [uv](https://docs.astral.sh/uv/). From the repository root, run

```sh
cd browser
cp .env.example .env
```

Set `AVATARTALK_API_KEY` for video and `DEEPGRAM_API_KEY` for microphone input. If you only set the AvatarTalk key, the demo opens in text mode. The default avatar is `mexican_woman` and the language is `en`. If you change the language, use a code supported by both your avatar and Deepgram Nova-3.

```sh
uv run --locked app.py
```

Open [127.0.0.1:8000](http://127.0.0.1:8000) in Chrome or Edge. Choose a mode and click **Start session**. Allow microphone access for voice. Restart the server after changing settings.

| Mode | How to take a turn |
| --- | --- |
| Hands-free | Speak when the badge says **Listening**. A pause ends your turn. |
| Push to talk | Hold the button or Space while speaking. Release to send. Space types normally in the message field. |
| Text | Type up to 180 characters and press Enter. No microphone permission is requested. |

You can also type in either voice mode. End the session to change modes. The transcript stays in the page until you clear it, reload or start another session.

Live sessions use provider credits. Microphone audio goes to Deepgram, and the agent's response goes to AvatarTalk. In echo mode this response contains your input. Keys stay on the Python server. This demo binds to loopback. Add authentication, usage limits and HTTPS before exposing it to other users.

If you see **All avatar sessions are busy**, the renderer has reached its concurrent session limit. End any unused sessions and try again later.

## Connect your agent

Edit [agent.py](agent.py). The server creates an `Agent` for each connection, so you can keep conversation history on `self`. The async generator receives one complete utterance or typed message. Yield a single reply or several speakable sentences in order. For an agent with an async `answer` method, the adapter can be as small as

```python
from my_agent import MyAgent

class Agent:
    def __init__(self):
        self.agent = MyAgent()

    async def reply(self, text: str):
        yield await self.agent.answer(text)
```

If your agent streams sentences, replace the body of `reply` with

```python
async for sentence in self.agent.stream_sentences(text):
    yield sentence
```

Group token deltas into sentences before yielding. The first nonempty chunk starts playback with `text_input`. Later chunks use `text_append`, and the end of the iterator sends `text_stream_done`. Keep responses short enough to complete generation and playback within the demo's 90-second turn timeout. Update the echo description in [index.html](static/index.html) when you change the agent.

## Reuse the streaming code

[app.py](app.py) serves the UI and connects an aiohttp browser WebSocket to the Python [core](core/). To integrate into your own aiohttp handler, prepare the WebSocket and call

```python
from core import Avatar, Conversation, Deepgram

await Conversation(browser, Avatar(avatar_key), Deepgram(speech_key)).run(agent.reply)
```

Pass `None` instead of `Deepgram(speech_key)` for a text-only client. Use [conversation_engine.js](static/conversation_engine.js) with your own video element and controls. The engine is independent of the demo's HTML and CSS.

```js
import {createConversation} from './conversation_engine.js';

const session = createConversation({
    video: document.querySelector('video'),
    url: 'ws://127.0.0.1:8000/ws',
    micMode: 'hands_free',  // or 'push_to_talk' or 'text'
    on: {
        status: console.log,
        turn: ({role, text}) => console.log(role, text),
        error: console.error,
    },
});
```

Call `session.start()` from a user gesture and `session.stop()` on teardown. Create a new session for each start. See [demo.js](static/demo.js) for `pttStart()`, `pttEnd()`, pointer capture and `submitText()`.

The browser sends mono 16 kHz PCM while the microphone gate is open. [speech.py](core/speech.py) opens a recognition stream on the first audio chunk of each turn. [session.py](core/session.py) dispatches the transcript to the agent while [avatar.py](core/avatar.py) forwards fragmented MP4 from [the continuous endpoint](../API.md#websocket-wscontinuous). The browser reports its playback buffer and waits for both the renderer's readiness signal and the local end of speech before sending audio again. This prevents the avatar from answering itself.

## Test locally

```sh
uv run --locked python -m unittest discover -s tests -v
```

The tests use local WebSocket doubles for AvatarTalk and Deepgram. They require no credentials.
