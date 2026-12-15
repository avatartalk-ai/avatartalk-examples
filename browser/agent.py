"""Replace this class with your own agent. Each session gets a new instance."""

from collections.abc import AsyncIterator


class Agent:
    async def reply(self, text: str) -> AsyncIterator[str]:
        # Echo mode lets you check recognition and playback without an LLM key.
        yield text
