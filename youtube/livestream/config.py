import os

from dotenv import load_dotenv

load_dotenv()


YOUTUBE_API_KEY = os.getenv("YOUTUBE_API_KEY")

GOOGLE_CLIENT_SECRETS_PATH = os.getenv("GOOGLE_CLIENT_SECRETS_PATH")
GOOGLE_TOKEN_PATH = os.getenv("GOOGLE_TOKEN_PATH", "token.json")
LIVEKIT_URL = os.getenv("LIVEKIT_URL")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY")
LIVEKIT_SECRET = os.getenv("LIVEKIT_API_SECRET")
AVATARTALK_URL = os.getenv("AVATARTALK_URL")
AVATARTALK_API_KEY = os.getenv("AVATARTALK_API_KEY")
AVATARTALK_AVATAR = os.getenv("AVATARTALK_AVATAR")
AVATARTALK_LANGUAGE = os.getenv("AVATARTALK_LANGUAGE", "en")
AVATARTALK_TTS_PROVIDER = os.getenv("AVATARTALK_TTS_PROVIDER")
AVATARTALK_DEFAULT_BACKGROUND_URL = "https://avatartalk.ai/images/backgrounds/feng_shui_1.png"
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")
AVATARTALK_PROMPT_PATH = os.getenv("AVATARTALK_PROMPT_PATH")

# Teacher setup
AVATARTALK_MODEL = os.getenv("AVATARTALK_MODEL", "gpt-4o-mini")

# GeneFace (optional legacy setting)
GENEFACE_URL = os.getenv("GENEFACE_URL")

LANGUAGE_MAP = {
    "en": "English",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "it": "Italian",
    "pt": "Portuguese",
    "pl": "Polish",
    "tr": "Turkish",
    "ru": "Russian",
    "nl": "Dutch",
    "cs": "Czech",
    "ar": "Arabic",
    "zh": "Chinese",
    "ja": "Japanese",
    "hu": "Hungarian",
    "ko": "Korean",
    "hi": "Hindi",
}
