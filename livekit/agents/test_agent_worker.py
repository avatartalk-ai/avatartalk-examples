"""No API credentials or LiveKit server required."""

from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, Mock, patch

import agent_worker


class TestAgent(IsolatedAsyncioTestCase):
    async def test_server_vad_and_avatar_share_the_agent_session(self):
        ctx = Mock(connect=AsyncMock())
        avatar = Mock(start=AsyncMock(), wait_for_join=AsyncMock())
        with (
            patch.dict("os.environ", {"OPENAI_API_KEY": "test"}),
            patch.object(agent_worker.avatartalk, "AvatarSession", return_value=avatar),
            patch.object(agent_worker.AgentSession, "start", autospec=True) as start,
        ):
            await agent_worker.entrypoint(ctx)
        ctx.connect.assert_awaited_once()
        session = start.await_args.args[0]
        self.assertTrue(session.options.interruption["enabled"])
        self.assertFalse(session.options.interruption["resume_false_interruption"])
        self.assertTrue(session.llm._opts.turn_detection.interrupt_response)
        self.assertEqual(session.llm._opts.turn_detection.type, "server_vad")
        avatar.start.assert_awaited_once_with(session, room=ctx.room)
        avatar.wait_for_join.assert_awaited_once()
        self.assertIs(start.await_args.kwargs["room"], ctx.room)
