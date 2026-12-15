"""Run one half-duplex conversation per browser connection."""

import asyncio
import logging
from collections.abc import AsyncIterator, Callable

from aiohttp import ClientSession, ClientTimeout, WSMsgType, web

from .avatar import Avatar, Playback, SessionError
from .speech import Deepgram

Reply = Callable[[str], AsyncIterator[str]]


class Stopped(Exception):
    pass


class Conversation:
    def __init__(self, browser: web.WebSocketResponse, avatar: Avatar, speech: Deepgram | None):
        self.browser = browser
        self.avatar = avatar
        self.speech = speech
        self.playback = None
        self.audio = None
        self.typed = None
        self.released = asyncio.Event()

    async def receive(self, mode: str):
        async for frame in self.browser:
            if frame.type == WSMsgType.BINARY:
                if self.audio is not None and not self.released.is_set():
                    self.audio.put_nowait(frame.data)
                continue
            if frame.type != WSMsgType.TEXT:
                break
            message = frame.json()
            kind, data = message["type"], message.get("data", {})
            if kind == "end_session_now":
                break
            if kind == "ping":
                await self.browser.send_json({"type": "pong"})
            elif kind == "buffer_status" and self.playback:
                await self.playback.socket.send_json(
                    {
                        "type": kind,
                        "data": {
                            "buffered_ms": round(data["buffered_ms"]),
                            "playback_position": float(data["playback_position"]),
                        },
                    }
                )
            elif kind == "audio_config":
                if data != {"sample_rate": 16000, "channel_count": 1}:
                    raise SessionError("This demo requires 16 kHz mono audio.")
            elif kind == "ask_question" and self.typed and not self.typed.done():
                text = data["text"].strip()
                if not 0 < len(text) <= 180:
                    raise SessionError("Enter a message of up to 180 characters.")
                self.typed.set_result(text)
            elif kind == "user_turn_end" and mode == "push_to_talk" and self.audio is not None:
                self.released.set()
                self.audio.put_nowait(None)
        raise Stopped

    async def listen(self, http: ClientSession, mode: str) -> str:
        self.typed = asyncio.get_running_loop().create_future()
        self.released.clear()
        self.audio = asyncio.Queue(maxsize=125) if mode != "text" else None
        try:
            if self.audio is None:
                return await self.typed
            async with asyncio.TaskGroup() as tasks:
                voice = tasks.create_task(self.speech.transcribe(http, self.audio, mode == "hands_free"))
                released = tasks.create_task(self.released.wait())
                done, _ = await asyncio.wait(
                    [voice, self.typed, released], return_when=asyncio.FIRST_COMPLETED
                )
                released.cancel()
                if self.typed in done:
                    voice.cancel()
                    return self.typed.result()
                return await asyncio.wait_for(voice, timeout=10)
        finally:
            self.typed = self.audio = None

    async def stream(self, mode: str, reply: Reply):
        async with ClientSession(timeout=ClientTimeout(sock_connect=10)) as http:
            async with self.avatar.connect(http) as socket:
                self.playback = Playback(socket, self.browser)
                async with asyncio.TaskGroup() as tasks:
                    tasks.create_task(self.playback.relay())
                    await self.playback.start(self.avatar)
                    await asyncio.wait_for(self.playback.ready.wait(), timeout=60)
                    while True:
                        text = await self.listen(http, mode)
                        if not text:
                            await self.browser.send_json({"type": "no_speech_detected"})
                            await self.playback.listening()
                            continue
                        await self.browser.send_json({"type": "status", "data": "thinking"})
                        await self.browser.send_json(
                            {
                                "type": "conversation_turn",
                                "data": {
                                    "role": "user",
                                    "text": text,
                                },
                            }
                        )
                        async with asyncio.timeout(90):
                            await self.playback.speak(reply(text))

    async def run(self, reply: Reply):
        error = None
        try:
            init = await self.browser.receive_json(timeout=15)
            mode = init["data"]["mic_mode"]
            if init["type"] != "init" or mode not in ("hands_free", "push_to_talk", "text"):
                raise SessionError("Invalid microphone mode.")
            if not self.avatar.api_key:
                raise SessionError("Set AVATARTALK_API_KEY in .env and restart the server.")
            if mode != "text" and not self.speech:
                raise SessionError("Set DEEPGRAM_API_KEY for voice or use text mode.")
            async with asyncio.TaskGroup() as tasks:
                tasks.create_task(self.receive(mode))
                tasks.create_task(self.stream(mode, reply))
        except* Stopped:
            pass
        except* SessionError as exc:
            while isinstance(exc, ExceptionGroup):
                exc = exc.exceptions[0]
            error = str(exc)
        except* Exception:
            logging.exception("Conversation failed")
            error = "Connection failed. Check the server log and API keys."
        if not self.browser.closed:
            await self.browser.send_json(
                {"type": "error", "data": error} if error else {"type": "session_ended"}
            )
