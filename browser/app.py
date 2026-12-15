import os
from pathlib import Path

from aiohttp import web
from dotenv import load_dotenv

from agent import Agent
from core import Avatar, Conversation, Deepgram

STATIC = Path(__file__).parent / "static"


def create_app(avatar: Avatar, speech: Deepgram | None):
    async def index(request):
        return web.FileResponse(STATIC / "index.html")

    async def config(request):
        return web.json_response(
            {
                "avatar": avatar.name,
                "language": avatar.language,
                "voice": bool(speech),
                "configured": bool(avatar.api_key),
            }
        )

    async def talk(request):
        if request.headers.get("Origin") != f"{request.scheme}://{request.host}":
            raise web.HTTPForbidden()
        browser = web.WebSocketResponse(max_msg_size=16384)
        await browser.prepare(request)
        await Conversation(browser, avatar, speech).run(Agent().reply)
        return browser

    app = web.Application()
    app.router.add_get("/", index)
    app.router.add_get("/config", config)
    app.router.add_get("/ws", talk)
    app.router.add_static("/static", STATIC)
    return app


if __name__ == "__main__":
    load_dotenv(Path(__file__).with_name(".env"))
    language = os.getenv("AVATARTALK_LANGUAGE", "en")
    avatar = Avatar(
        os.getenv("AVATARTALK_API_KEY", ""),
        os.getenv("AVATARTALK_AVATAR", "mexican_woman"),
        language,
    )
    key = os.getenv("DEEPGRAM_API_KEY")
    web.run_app(
        create_app(avatar, Deepgram(key, language) if key else None), host="127.0.0.1", port=8000
    )
