"""Local HTTP and WebSocket checks. No provider credentials or room required."""

import unittest
from dataclasses import replace
from queue import Queue
from threading import Thread
from unittest.mock import AsyncMock, patch
from urllib.parse import parse_qs, urlsplit

import jwt
from fastapi.testclient import TestClient
from websockets.sync.server import serve

from livekit_webchat import app


class WebchatTest(unittest.TestCase):
    def setUp(self):
        self.frames = Queue()

        def gateway(socket):
            query = parse_qs(urlsplit(socket.request.path).query)
            chunks = []
            for frame in socket:
                if frame == b"!!!Close!!!":
                    self.frames.put((socket.request.headers["Authorization"], query, chunks))
                    return
                chunks.append(frame)

        server = self.start_server(gateway)
        settings = replace(
            app.settings,
            avatartalk_base_url=f"ws://127.0.0.1:{server.socket.getsockname()[1]}",
            avatartalk_api_key="avatar-test",
            openai_api_key="chat-test",
            livekit_url="wss://project.example.com",
            livekit_api_key="room-test",
            livekit_api_secret="x" * 32,
        )
        self.settings = settings
        settings_patch = patch.object(app, "settings", settings)
        settings_patch.start()
        self.addCleanup(settings_patch.stop)
        self.addCleanup(app.sessions.clear)
        self.client = TestClient(app.app)
        self.addCleanup(self.client.close)
        with patch("livekit.api.LiveKitAPI", return_value=AsyncMock()):
            self.session = self.client.post("/session").json()
        self.sid = self.session["session_id"]

    def start_server(self, gateway):
        server = serve(gateway, "127.0.0.1", 0)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 2)
        self.addCleanup(server.shutdown)
        return server

    def assert_stream(self, kind, expected):
        auth, query, chunks = self.frames.get(timeout=3)
        self.assertEqual(auth, "Bearer avatar-test")
        self.assertEqual(query["input_type"], [kind])
        self.assertEqual(query["output_type"], ["livekit"])
        self.assertEqual(query["livekit_url"], [self.settings.livekit_url])
        self.assertEqual(query["meeting_token"], [app.sessions[self.sid]["avatar_token"]])
        self.assertEqual(chunks, expected)

    def test_browser_and_publisher_have_separate_permissions(self):
        self.assertEqual(self.client.get("/").status_code, 200)
        self.assertNotIn("avatar_token", self.session)
        for token, publish in [(self.session["token"], False), (app.sessions[self.sid]["avatar_token"], True)]:
            claims = jwt.decode(token, self.settings.livekit_api_secret, algorithms=["HS256"])
            grants = claims["video"]
            self.assertEqual(grants["room"], self.session["room_name"])
            self.assertEqual(grants["canPublish"], publish)
            self.assertTrue(grants["canSubscribe"])

    def test_text_and_recording(self):
        with patch.object(app, "chat_complete", return_value="Cześć") as chat:
            response = self.client.post("/chat", json={"session_id": self.sid, "user_text": "Hi"})
            self.assertEqual(response.status_code, 200)
            chat.assert_called_once_with([{"role": "user", "content": "Hi"}])
            self.assert_stream("text", ["Cześć".encode()])
            with patch.object(app, "transcribe_audio_bytes", return_value="Hello"):
                response = self.client.post("/voice", data={"session_id": self.sid},
                                            files={"audio": ("ptt.webm", b"sample")})
            self.assertEqual(response.json()["user_text"], "Hello")
            self.assert_stream("text", ["Cześć".encode()])

    def test_direct_audio_flushes_last_chunk(self):
        frames = [b"\x00\x01", b"\x02\x03"]
        with self.client.websocket_connect(f"/ws/audio?session_id={self.sid}") as ws:
            for frame in frames:
                ws.send_bytes(frame)
            ws.send_bytes(b"")
            self.assertEqual(ws.receive()["code"], 1000)
        self.assert_stream("audio", frames)
