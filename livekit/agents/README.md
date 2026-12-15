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

Enable your microphone, subscribe to remote audio and video, and ask a question. The avatar should answer in the room. Leave the room and stop the worker with Ctrl+C when finished.

## Customize

The [Dockerfile](Dockerfile) downloads a pinned [Python worker](https://github.com/livekit/agents/blob/dbc38dfbc113a2e06d36feb1278e543af3585ea9/examples/avatar_agents/avatartalk/agent_worker.py). To change its instructions or voice, save that file as `agent_worker.py` next to the Dockerfile, replace the `ADD` line with `COPY agent_worker.py ./`, and rebuild.

For a standalone browser UI that creates its own room, use [Webchat](../webchat/).
