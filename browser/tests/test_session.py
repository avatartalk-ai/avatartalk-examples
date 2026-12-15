import asyncio
import unittest
from unittest.mock import patch

from aiohttp import WSMsgType, web
from aiohttp.test_utils import TestClient, TestServer

from app import create_app
from core import Avatar, Deepgram


class Providers:
    """Local endpoints that exercise the real WS protocol without API keys."""

    def __init__(self, video=b"mp4"):
        self.video = video
        self.speech_frames = []
        self.avatar_messages = []
        self.start_error = None
        self.buffer_received = asyncio.Event()
        self.app = web.Application()
        self.app.router.add_get("/ws/continuous", self.avatar)
        self.app.router.add_get("/listen", self.listen)

    async def avatar(self, request):
        assert request.headers["Authorization"] == "Bearer avatar-key"
        socket = web.WebSocketResponse()
        await socket.prepare(request)
        async for frame in socket:
            msg = frame.json()
            self.avatar_messages.append(msg)
            if msg["type"] == "buffer_status":
                self.buffer_received.set()
            if msg["type"] == "session_start":
                if self.start_error:
                    await socket.send_json(self.start_error)
                    break
                await socket.send_json({"type": "session_ready", "data": {"session_id": "test"}})
            if msg["type"] == "text_input":
                await socket.send_json({"type": "ready_to_listen"})
            if msg["type"] == "text_stream_done":
                await socket.send_json({"type": "state_change", "data": {"to": "dynamic_speech"}})
                await socket.send_bytes(self.video)
                await socket.send_json({"type": "ready_to_listen"})
                # Idle video follows the captured playback boundary.
                await socket.send_bytes(self.video)
        return socket

    async def listen(self, request):
        assert request.headers["Authorization"] == "Token speech-key"
        socket = web.WebSocketResponse()
        await socket.prepare(request)
        async for frame in socket:
            self.speech_frames.append(frame.data)
            if frame.type == WSMsgType.BINARY:
                if request.query["endpointing"] == "false":
                    continue
                text = "Hands free"
            else:
                assert frame.json() == {"type": "CloseStream"}
                text = "Push to talk"
            await socket.send_json(
                {
                    "type": "Results",
                    "channel": {"alternatives": [{"transcript": text}]},
                    "is_final": True,
                    "speech_final": True,
                }
            )
            if frame.type == WSMsgType.TEXT:
                await socket.send_json({"type": "Metadata"})
                break
            async for _ in socket:
                pass
            break
        return socket

    def demo(self, base):
        return create_app(
            Avatar("avatar-key", base_url=base), Deepgram("speech-key", url=base + "/listen")
        )


class StreamingTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.providers = Providers()
        upstream = TestServer(self.providers.app)
        await upstream.start_server()
        self.addAsyncCleanup(upstream.close)
        app = self.providers.demo(str(upstream.make_url("/")).rstrip("/"))
        self.client = TestClient(TestServer(app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def connect(self, mode):
        origin = str(self.client.make_url("/")).rstrip("/")
        self.ws = await self.client.ws_connect("/ws", origin=origin)
        await self.ws.send_json({"type": "init", "data": {"mic_mode": mode}})

    async def start(self, mode):
        await self.connect(mode)
        self.assertEqual((await self.ws.receive_json(timeout=2))["type"], "session_ready")
        await self.status("listening")

    async def status(self, value):
        self.assertEqual(await self.ws.receive_json(timeout=2), {"type": "status", "data": value})

    async def check_reply(self, text):
        await self.status("thinking")
        for role in ("user", "assistant"):
            self.assertEqual(
                await self.ws.receive_json(timeout=2),
                {"type": "conversation_turn", "data": {"role": role, "text": text}},
            )
        await self.status("speaking")
        self.assertEqual(await self.ws.receive_bytes(timeout=2), b"mp4")
        await self.status("listening")
        self.assertEqual(await self.ws.receive_bytes(timeout=2), b"mp4")
        self.assertEqual(
            self.providers.avatar_messages[-2:],
            [
                {"type": "text_input", "data": {"mode": "dynamic_only", "text": text}},
                {"type": "text_stream_done", "data": {}},
            ],
        )

    async def test_hands_free_and_typed_fallback(self):
        await self.start("hands_free")
        await self.ws.send_bytes(b"speech")
        await self.check_reply("Hands free")
        await self.ws.send_json({"type": "ask_question", "data": {"text": "Hi"}})
        await self.check_reply("Hi")
        await self.ws.send_json({"type": "end_session_now"})
        self.assertEqual((await self.ws.receive_json(timeout=2))["type"], "session_ended")

    async def test_push_to_talk(self):
        await self.start("push_to_talk")
        await self.ws.send_json({"type": "user_turn_end"})
        self.assertEqual((await self.ws.receive_json(timeout=2))["type"], "no_speech_detected")
        await self.status("listening")
        await self.ws.send_bytes(b"speech")
        await self.ws.send_json({"type": "user_turn_end"})
        await self.check_reply("Push to talk")

    async def test_text_only(self):
        await self.start("text")
        await self.ws.send_json({"type": "ask_question", "data": {"text": "Hi"}})
        await self.check_reply("Hi")
        self.assertEqual(self.providers.speech_frames, [])

    async def test_streamed_agent(self):
        async def reply(self, text):
            yield "First."
            yield " "
            yield "Second."

        with patch("app.Agent.reply", reply):
            await self.start("text")
            await self.ws.send_json({"type": "ask_question", "data": {"text": "Hi"}})
            await self.status("thinking")
            for chunk in ("Hi", "First.", "Second."):
                self.assertEqual((await self.ws.receive_json(timeout=2))["data"]["text"], chunk)
            await self.status("speaking")
            self.assertEqual(
                self.providers.avatar_messages[-2], {"type": "text_append", "data": {"text": "Second."}}
            )

    async def test_stop_cancels_pending_reply(self):
        cancelled = asyncio.Event()

        async def reply(self, text):
            try:
                yield "Started."
                await asyncio.Event().wait()
            finally:
                cancelled.set()

        with patch("app.Agent.reply", reply):
            await self.start("text")
            await self.ws.send_json({"type": "ask_question", "data": {"text": "Hi"}})
            await self.status("thinking")
            for _ in range(2):
                await self.ws.receive_json(timeout=2)
            await self.ws.send_json({"type": "end_session_now"})
            self.assertEqual((await self.ws.receive_json(timeout=2))["type"], "session_ended")
            self.assertTrue(cancelled.is_set())

    async def test_busy_renderer_is_not_reported_as_a_key_or_credit_failure(self):
        self.providers.start_error = {
            "type": "error",
            "data": {"message": "Failed to start session: Maximum sessions (4) reached"},
        }
        await self.connect("hands_free")
        self.assertEqual(
            await self.ws.receive_json(timeout=2),
            {"type": "error", "data": "All avatar sessions are busy. Please try again in a moment."},
        )
        self.assertEqual(self.providers.speech_frames, [])

    async def test_insufficient_credits(self):
        self.providers.start_error = {"type": "billing_error", "data": {"error_code": "insufficient_credits"}}
        await self.connect("text")
        self.assertEqual(
            await self.ws.receive_json(timeout=2),
            {"type": "error", "data": "This AvatarTalk account has no video time left."},
        )

    async def test_config_omits_keys(self):
        response = await self.client.get("/config")
        self.assertEqual(
            await response.json(),
            {
                "configured": True,
                "voice": True,
                "language": "en",
                "avatar": "mexican_woman",
            },
        )

    async def test_buffer_report_and_heartbeat(self):
        await self.start("text")
        await self.ws.send_json({"type": "ping"})
        self.assertEqual(await self.ws.receive_json(timeout=2), {"type": "pong"})
        await self.ws.send_json(
            {
                "type": "buffer_status",
                "data": {
                    "buffered_ms": 320.55,
                    "playback_position": 3.2,
                },
            }
        )
        await asyncio.wait_for(self.providers.buffer_received.wait(), timeout=2)
        self.assertEqual(
            self.providers.avatar_messages[-1]["data"],
            {
                "buffered_ms": 321,
                "playback_position": 3.2,
            },
        )
