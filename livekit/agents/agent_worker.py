"""One explicitly dispatched voice agent per room. The avatar worker joins directly."""

import os

from dotenv import load_dotenv
from livekit.agents import Agent, AgentServer, AgentSession, JobContext, cli
from livekit.plugins import avatartalk, openai
from openai.types.realtime.realtime_audio_input_turn_detection import ServerVad

load_dotenv()
server = AgentServer(host="127.0.0.1")


@server.rtc_session(agent_name=os.getenv("LIVEKIT_AGENT_NAME", "avatartalk-agent"))
async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect()
    session = AgentSession(
        # The avatar discards queued speech permanently when the agent clears it.
        turn_handling={"interruption": {"enabled": True, "resume_false_interruption": False}},
        llm=openai.realtime.RealtimeModel(
            voice="ash",
            turn_detection=ServerVad(
                type="server_vad",
                threshold=0.5,
                prefix_padding_ms=300,
                silence_duration_ms=500,
                create_response=True,
                interrupt_response=True,
            ),
        ),
    )
    avatar = avatartalk.AvatarSession(
        api_url=os.getenv("AVATARTALK_API_URL") or "https://api.avatartalk.ai",
    )
    await avatar.start(session, room=ctx.room)
    await avatar.wait_for_join()
    await session.start(
        agent=Agent(instructions="You are a helpful multilingual assistant. Reply in the user's language."),
        room=ctx.room,
    )


if __name__ == "__main__":
    cli.run_app(server)
