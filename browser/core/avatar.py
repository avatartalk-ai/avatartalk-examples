"""AvatarTalk /ws/continuous transport and playback gates from AvatarTalk Practice."""

import asyncio
from collections.abc import AsyncIterable
from dataclasses import dataclass, field

from aiohttp import ClientSession, WSMsgType, web


class SessionError(Exception):
    """A message safe to display in the browser."""


@dataclass(frozen=True)
class Avatar:
    api_key: str = field(repr=False)
    name: str = "mexican_woman"
    language: str = "en"
    base_url: str = "wss://api.avatartalk.ai"

    def connect(self, http: ClientSession):
        return http.ws_connect(
            self.base_url.rstrip("/") + "/ws/continuous",
            headers={"Authorization": f"Bearer {self.api_key}"},
            params={
                "avatar": self.name,
                "language": self.language,
                "expression": "neutral",
                "tts_provider": "elevenlabs",
            },
            heartbeat=20,
        )


class Playback:
    def __init__(self, socket, browser: web.WebSocketResponse):
        self.socket = socket
        self.browser = browser
        self.ready = asyncio.Event()
        self.drained = asyncio.Event()
        self.speaking = False
        self.input_complete = False

    async def listening(self):
        await self.browser.send_json({"type": "status", "data": "listening"})

    async def start(self, avatar: Avatar):
        await self.socket.send_json(
            {
                "type": "session_start",
                "data": {
                    "avatar_name": avatar.name,
                    "language": avatar.language,
                    "expression": "neutral",
                    "expressive_mode": False,
                    "target_buffer_ms": 400,
                    "min_buffer_ms": 250,
                    "max_buffer_ms": 700,
                },
            }
        )

    async def relay(self):
        async for frame in self.socket:
            if frame.type == WSMsgType.BINARY:
                await self.browser.send_bytes(frame.data)
                continue
            if frame.type != WSMsgType.TEXT:
                break
            message = frame.json()
            kind, data = message["type"], message.get("data", {})
            if kind == "session_ready" and not self.ready.is_set():
                await self.browser.send_json({"type": "session_ready"})
                await self.listening()
                self.ready.set()
            elif kind == "state_change" and data.get("to") == "dynamic_speech":
                self.speaking = True
                self.drained.clear()
                await self.browser.send_json({"type": "status", "data": "speaking"})
            elif kind == "ready_to_listen" and self.speaking and self.input_complete:
                # An initial ready signal can precede the first speech fragment.
                self.speaking = False
                # Send this before relaying any more idle video. The browser
                # captures the most recent segment as the end of speech.
                await self.listening()
                self.drained.set()
            elif kind == "error":
                # Capacity errors currently arrive as text without an error code.
                if "Maximum sessions (" in str(data.get("message", "")):
                    raise SessionError("All avatar sessions are busy. Please try again in a moment.")
                raise SessionError("AvatarTalk could not run the session. Check the avatar and language settings.")
            elif kind == "billing_error":
                if data.get("error_code") == "insufficient_credits":
                    raise SessionError("This AvatarTalk account has no video time left.")
                raise SessionError("AvatarTalk could not verify billing for this session.")
        raise SessionError("The AvatarTalk stream closed unexpectedly.")

    async def speak(self, sentences: AsyncIterable[str]):
        self.input_complete = False
        self.drained.clear()
        first = True
        async for sentence in sentences:
            if not sentence.strip():
                continue
            if first:
                message = {"type": "text_input", "data": {"text": sentence, "mode": "dynamic_only"}}
                first = False
            else:
                message = {"type": "text_append", "data": {"text": sentence}}
            await self.socket.send_json(message)
            await self.browser.send_json(
                {
                    "type": "conversation_turn",
                    "data": {
                        "role": "assistant",
                        "text": sentence,
                    },
                }
            )
        if first:
            raise SessionError("The agent returned an empty reply.")
        self.input_complete = True
        await self.socket.send_json({"type": "text_stream_done", "data": {}})
        await self.drained.wait()
