"""One Nova stream per spoken turn. A typed turn never opens an ASR socket."""

import asyncio
from dataclasses import dataclass, field

from aiohttp import ClientSession, WSMsgType

from .avatar import SessionError


@dataclass(frozen=True)
class Deepgram:
    api_key: str = field(repr=False)
    language: str = "en"
    url: str = "wss://api.deepgram.com/v1/listen"

    async def transcribe(self, http: ClientSession, audio: asyncio.Queue, hands_free: bool) -> str:
        first = await audio.get()
        if first is None:
            return ""
        params = {
            "model": "nova-3",
            "language": self.language,
            "encoding": "linear16",
            "sample_rate": "16000",
            "channels": "1",
            "punctuate": "true",
            "endpointing": "500" if hands_free else "false",
        }
        if hands_free:
            # Fall back to the last finalized word when background noise
            # prevents acoustic endpointing from detecting silence.
            params.update(interim_results="true", utterance_end_ms="1000")
        async with http.ws_connect(
            self.url, params=params, headers={"Authorization": f"Token {self.api_key}"}
        ) as socket:
            await socket.send_bytes(first)

            async def upload():
                while (chunk := await audio.get()) is not None:
                    await socket.send_bytes(chunk)
                # Releasing PTT flushes the last words before the socket closes.
                await socket.send_json({"type": "CloseStream"})

            parts = []
            async with asyncio.TaskGroup() as tasks:
                sender = tasks.create_task(upload())
                async for frame in socket:
                    if frame.type != WSMsgType.TEXT:
                        break
                    event = frame.json()
                    if event["type"] == "Metadata" and sender.done():
                        return " ".join(parts)
                    if event["type"] == "UtteranceEnd" and hands_free and parts:
                        sender.cancel()
                        return " ".join(parts)
                    if event["type"] == "Results":
                        text = event["channel"]["alternatives"][0]["transcript"].strip()
                        if event["is_final"] and text:
                            parts.append(text)
                        if hands_free and event.get("speech_final") and parts:
                            sender.cancel()
                            return " ".join(parts)
                sender.cancel()
            raise SessionError("Speech recognition disconnected. Please restart the session.")
