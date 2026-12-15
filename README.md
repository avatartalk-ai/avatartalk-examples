# AvatarTalk examples

Start with [browser](browser/) to hear an avatar repeat a typed message using just an AvatarTalk API key. Add a Deepgram key for voice input, then replace the [echo agent](browser/agent.py) with your own code.

| Example | What you can build | What you need besides AvatarTalk |
| --- | --- | --- |
| [browser](browser/) | A browser conversation with hands-free, push-to-talk and text input | Python 3.11+, uv, optional Deepgram key |
| [livekit/agents](livekit/agents/) | A voice agent that joins a LiveKit room and answers with OpenAI Realtime | Docker, LiveKit, OpenAI |
| [livekit/webchat](livekit/webchat/) | A browser chat that receives avatar video and audio in its own LiveKit room | Python 3.10+, uv, LiveKit, OpenAI |
| [youtube](youtube/) | A YouTube Live broadcast with generated narration and replies to viewer comments | Python 3.13+, uv, OpenAI, YouTube OAuth |

Each example runs independently. Follow its README and copy its own `.env.example` to `.env`. Keep credentials on the server. Live sessions consume provider credits, and the YouTube example can start a public broadcast.

See the [AvatarTalk API reference](API.md) for the HTTP and WebSocket protocols.
