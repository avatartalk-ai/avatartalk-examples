# AvatarTalk with LiveKit Agents

Run a voice agent in a LiveKit room. OpenAI Realtime handles the conversation and the AvatarTalk plugin publishes the avatar. You need Docker, a LiveKit project, a client that can join a room, and API keys for OpenAI Realtime and AvatarTalk.

## Start the worker

From the repository root, run

```sh
cd livekit/agents
cp .env.example .env
```

Set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` from the same project. Fill in `OPENAI_API_KEY` and `AVATARTALK_API_KEY`. Choose an avatar available to your account.

```sh
docker build -t avatartalk-livekit-agent .
docker run --rm --env-file .env avatartalk-livekit-agent
```

Wait for the worker to register. Leave this terminal running.

## Invite the agent

Join a room in your LiveKit client. The sample names the worker `avatartalk-agent`, so joining the room alone will not start the conversation. Use [explicit dispatch](https://docs.livekit.io/agents/server/agent-dispatch/) from your backend or the LiveKit CLI.

For example, with `lk` configured for the same project, run this in another terminal for a room named `demo`. Substitute your room name and the exact `LIVEKIT_AGENT_NAME` from `.env`.

```sh
lk dispatch create --room demo --agent-name avatartalk-agent
```

Enable your microphone and subscribe to remote audio and video. Ask for a long answer, then speak again while the avatar is answering. The voice should stop, the avatar should stay in the room and the next reply should play to completion. Use headphones for this check to isolate interruption from speaker echo.

## Voice interruption

The [worker](agent_worker.py) enables server voice activity detection in OpenAI Realtime. LiveKit sends `lk.clear_buffer` on interruption. The avatar discards queued speech permanently, so the agent cannot resume a cleared answer after a false detection. The SDK version matters. Earlier SDKs could mistake a delayed timeout from one interruption for the end of the next answer.

The avatar worker joins LiveKit directly. The published plugin still asks it to join a second time as `listener` for compatibility. Both identities belong to the same worker. A future plugin can send audio and interruption requests to the avatar identity alone. See [Create LiveKit Session](../../API.md#create-livekit-session).

## Customize

Edit the voice and instructions in [agent_worker.py](agent_worker.py). Run `uv run --locked python -m unittest` before rebuilding the image. Keep the configured name stable for dispatch and keep the SDK and plugin on matching releases.

For a standalone browser UI that creates its own room, use [Webchat](../webchat/).
