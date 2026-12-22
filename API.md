# AvatarTalk API Documentation

## Base URL

`https://api.avatartalk.ai`

## Table of Contents

- [Base URL](#base-url)
- [Authentication](#authentication)
- [POST /inference](#post-inference)
- [WebSocket /ws/infer](#websocket-wsinfer)
- [WebSocket /ws/continuous](#websocket-wscontinuous)
- [LiveKit Session Management](#livekit-session-management)
  - [Create LiveKit Session](#create-livekit-session)
  - [Delete LiveKit Session](#delete-livekit-session)
- [Lightning Network Payment Endpoints](#lightning-network-payment-endpoints)
  - [Payment Flow Overview](#payment-flow-overview)
  - [POST /lightning/request-video/text](#post-lightningrequest-videotext)
  - [POST /lightning/request-video/audio](#post-lightningrequest-videoaudio)
  - [POST /lightning/generate-video](#post-lightninggenerate-video)
  - [GET /lightning/payment/{invoice}](#get-lightningpaymentinvoice)
  - [GET /lightning/payments](#get-lightningpayments)
  - [Lightning Payment Example Workflow](#lightning-payment-example-workflow)
- [Error Responses](#error-responses)
- [Costs](#costs)
  - [Standard API Endpoints](#standard-api-endpoints)
  - [Lightning Network Payments](#lightning-network-payments)

## Authentication

For account-based inference, include your API key in the Authorization header. Lightning has separate authentication rules in the [payment flow overview](#payment-flow-overview).

```
Authorization: Bearer {your_api_key}
```

## POST /inference

Generate avatar videos from text (speech is synthesised for you) or from your own voice recording, which the avatar lip-syncs to.

### Endpoints

- **Regular Request**: `POST https://api.avatartalk.ai/inference`
  - Returns JSON with video URLs
- **Video Viewer**: `GET https://api.avatartalk.ai/inference/:id/video.html`
  - Displays video in browser

### Request Parameters

| Parameter | Type | Required | Description | Valid Values |
|-----------|------|----------|-------------|--------------|
| `text` | string | Yes | Text to be spoken by the avatar | Any text string |
| `avatar` | string | Yes | Avatar character to use | See [Avatar Options](#avatar-options) |
| `emotion` | string | Yes | Emotional expression for the avatar | `"happy"`, `"neutral"`, `"serious"` |
| `language` | string | No | Language for speech synthesis (defaults to `"en"`) | See [Language Options](#language-options) |
| `delayed` | string/boolean | No | Enable delayed execution mode | `"true"` or `true` for delayed, omit for immediate execution |

### Audio Input (multipart upload)

Send `multipart/form-data` instead of JSON to make the avatar speak your own recording. The other parameters become form fields, and `text` turns into an optional label shown in your generation history.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `audio` | file | Yes | The recording. WAV, MP3, M4A (AAC) or OGG/Opus; any sample rate, mono or stereo |
| `avatar` | string | Yes | See [Avatar Options](#avatar-options) |
| `emotion` | string | Yes | `"happy"`, `"neutral"`, `"serious"` |
| `language` | string | No | Recorded language, defaults to `"en"` |
| `text` | string | No | Label for the history, defaults to the file name |
| `delayed` | string | No | `"true"` stores the recording and renders it when a URL is first opened |

Limits: 0.5 seconds to 5 minutes of audio, at most 50 MB per file. The video is as long as the recording, and it is charged one credit per started second of audio.

```bash
curl -X POST https://api.avatartalk.ai/inference \
  -H "Authorization: Bearer $AVATARTALK_API_KEY" \
  -F "audio=@speech.wav" \
  -F "avatar=european_woman" \
  -F "emotion=neutral" \
  -F "language=en"
```

```python
import os
import requests

API_KEY = os.environ["AVATARTALK_API_KEY"]

with open("speech.wav", "rb") as recording:
    response = requests.post(
        "https://api.avatartalk.ai/inference",
        headers={"Authorization": f"Bearer {API_KEY}"},
        files={"audio": recording},
        data={"avatar": "european_woman", "emotion": "neutral", "language": "en"},
        timeout=300,
    )
response.raise_for_status()
print(response.json()["mp4_url"])
```

The response has the same shape as a text request, with `"input_type": "audio"`. An unreadable, empty, too short or too long file is answered `400 INVALID_PARAMETERS` with the reason under `details.audio`.

#### Avatar Options

- `"japanese_man"` - Japanese Man
- `"old_european_woman"` - Elderly Woman
- `"european_woman"` - European Woman
- `"european_man"` - European Man
- `"african_man"` - African Man
- `"african_woman"` - African Woman
- `"japanese_woman"` - Japanese Woman
- `"iranian_man"` - Iranian Man
- `"mexican_man"` - Mexican Man
- `"mexican_woman"` - Mexican Woman
- `"colombian_woman"` - Colombian Woman
- `"old_japanese_man"` - Elderly Japanese Man
- `"arab_man"` - Arab Man
- `"arab_woman"` - Arab Woman

#### Language Options

- `"en"` - English
- `"es"` - Spanish
- `"fr"` - French
- `"de"` - German
- `"it"` - Italian
- `"pt"` - Portuguese
- `"pl"` - Polish
- `"tr"` - Turkish
- `"ru"` - Russian
- `"nl"` - Dutch
- `"cs"` - Czech
- `"ar"` - Arabic
- `"zh"` - Chinese
- `"ja"` - Japanese
- `"hu"` - Hungarian
- `"ko"` - Korean
- `"hi"` - Hindi

### Response Formats

#### Regular Request (JSON Response)

Returns JSON with inference details and video URLs:

```json
{
  "id": "123e4567-e89b-12d3-a456-426614174000",
  "status": "success",
  "stream": false,
  "text": "Hello, this is a test message",
  "created_at": "2025-09-29T11:50:26.890669Z",
  "language": "en",
  "credits_consumed": 5,
  "avatar": "african_man",
  "emotion": "neutral",
  "file_size_bytes": 2048576,
  "inference_duration_ms": 3500,
  "video_duration_seconds": 4.2,
  "html_url": "https://api.avatartalk.ai/inference/123e4567-e89b-12d3-a456-426614174000/video.html",
  "mp4_url": "https://api.avatartalk.ai/inference/123e4567-e89b-12d3-a456-426614174000/video.mp4"
}
```

#### Delayed Request (JSON Response)

Returns JSON with pending status and trigger URLs:

```json
{
  "id": "456e7890-f12c-34d5-b678-901234567890",
  "status": "delayed",
  "stream": false,
  "text": "Hello! This video will be generated when accessed.",
  "created_at": "2025-09-29T11:50:26.890829Z",
  "language": "en",
  "credits_consumed": 0,
  "avatar": "african_man",
  "emotion": "neutral",
  "file_size_bytes": null,
  "inference_duration_ms": null,
  "video_duration_seconds": null,
  "html_url": "https://api.avatartalk.ai/inference/456e7890-f12c-34d5-b678-901234567890/video.html",
  "mp4_url": "https://api.avatartalk.ai/inference/456e7890-f12c-34d5-b678-901234567890/video.mp4"
}
```

**Note**: Both `mp4_url` and `html_url` are trigger URLs - accessing either will generate the video and consume credits.

Download the generated file from the returned `mp4_url`. A text generation request with `?stream=true` returns HTTP 501 (`STREAMING_UNSUPPORTED`). For a live avatar stream, use the WebSocket interface below.

## WebSocket /ws/infer

Send text or audio to render a video file, publish to a LiveKit room or stream to an RTMP destination. For an interactive browser session, use [continuous streaming](#websocket-wscontinuous).

### Endpoint

```
wss://api.avatartalk.ai/ws/infer
```

### Query Parameters

| Parameter | Type | Required | Description | Valid Values |
|-----------|------|----------|-------------|--------------|
| `output_type` | string | Yes | Output format type | `"livekit"`, `"file"`, `"rtmp"` |
| `input_type` | string | Yes | Input format type | `"audio"`, `"text"` |
| `avatar` | string | Yes | Avatar character to use | See [Avatar Options](#avatar-options) |
| `stream_id` | string | No | Unique stream identifier (auto-generated if not provided) | UUID string |
| `emotion` | string | No | Emotional expression (defaults to `"neutral"`) | `"happy"`, `"neutral"`, `"serious"`, `"expressive"` |
| `language` | string | No | Language for speech synthesis | See [Language Options](#language-options) |
| `meeting_token` | string | No | Token for LiveKit meeting authentication | Valid LiveKit token |
| `livekit_url` | string | For your own LiveKit server | WebSocket URL of the server that associated with the meeting token | `wss://your-project.livekit.cloud` |
| `as_agent` | boolean | No | Run as agent mode (defaults to `false`) | `true`, `false` |
| `increase_resolution` | boolean | No | Enable higher resolution output (defaults to `false`) | `true`, `false` |
| `rtmp_url` | string | For RTMP | Full destination including the stream key | RTMP ingest URL |
| `background_url` | string | No | Background image for the stream | Public image URL |
| `silence_duration` | number | No | Pause after a spoken RTMP segment | Seconds |

### Authentication and frames

Connect from your server with the `Authorization: Bearer <AVATARTALK_API_KEY>` header. URL-encode query values and keep meeting tokens and stream keys out of logs.

Send **binary WebSocket frames** for both input types.

- For `input_type=text`, encode the spoken text as UTF-8 bytes.
- For `input_type=audio`, send raw mono PCM at 16 kHz, signed 16-bit little-endian, without a file header.
- Finish the input with a separate binary frame containing `!!!Close!!!`.

| Output | Where to receive the result |
| --- | --- |
| `file` | Read binary video chunks on the same connection. Stop at the `!!!Close!!!` frame and exclude it from the file. |
| `livekit` | Subscribe to audio and video in the room. Supply a publisher token in `meeting_token` and the matching `livekit_url`. See [Webchat](livekit/webchat/). |
| `rtmp` | Watch the destination stream. The WebSocket returns JSON duration acknowledgements. See [YouTube](youtube/). |

### Generate a file from text

Run this server-side Python example with `websockets==15.0.1` and `AVATARTALK_API_KEY` set in the process environment.

```python
import os
from websockets.sync.client import connect

url = "wss://api.avatartalk.ai/ws/infer?output_type=file&input_type=text&avatar=european_woman&language=en"
headers = {"Authorization": f"Bearer {os.environ['AVATARTALK_API_KEY']}"}
with connect(url, additional_headers=headers, max_size=None) as ws:
    ws.send("Hello from AvatarTalk!".encode("utf-8"))
    ws.send(b"!!!Close!!!")
    with open("avatar.mp4", "wb") as video:
        while True:
            chunk = ws.recv(timeout=120)
            if chunk == b"!!!Close!!!":
                break
            video.write(chunk)
```

## WebSocket /ws/continuous

Persistent, low-latency video streaming with smooth transitions between silence and speech. Ideal for real-time conversational applications with automatic turn-taking.

### Endpoint

```
wss://api.avatartalk.ai/ws/continuous
```

### Query Parameters

| Parameter | Type | Required | Description | Valid Values |
|-----------|------|----------|-------------|--------------|
| `avatar` | string | Yes | Avatar character to use | Use an avatar enabled for streaming on your account, such as `mexican_woman`. See [Avatar Options](#avatar-options) |
| `expression` | string | No | Initial expression (defaults to `"neutral"`) | `"happy"`, `"neutral"`, `"serious"` |
| `language` | string | No | Language code (defaults to `"en"`) | Use a language supported by the selected avatar and voice |
| `tts_provider` | string | No | Speech synthesis provider | `elevenlabs` (default), `xtts` |

See the [browser streaming demo](browser/) for a working browser client with microphone and text input.

### Authentication

Authentication methods:

**Bearer Token**:
```
Authorization: Bearer {your_api_key}
```

### Protocol

The continuous streaming endpoint uses a unified WebSocket for both control messages and video data:

- **Client → Server (Text frames)**: JSON control messages
- **Server → Client (Text frames)**: JSON responses
- **Server → Client (Binary frames)**: MP4 video chunks

### Message Types

| Type | Direction | Description |
|------|-----------|-------------|
| `session_start` | Client → Server | Initialize streaming session |
| `text_input` | Client → Server | Send text to synthesize |
| `text_append` | Client → Server | Append text to ongoing generation |
| `text_stream_done` | Client → Server | Finish the current text stream |
| `buffer_status` | Client → Server | Report the browser playback position and remaining buffer |
| `turn_start` | Client → Server | Trigger end-of-turn pregen segment |
| `session_ready` | Server → Client | Session successfully started |
| `state_change` | Server → Client | State machine transition |
| `ready_to_listen` | Server → Client | Client can enable microphone |

---

### Message Format

All messages use JSON envelope:
```json
{"type": "<message_type>", "data": {...}}
```

---

### Client → Server Messages

#### session_start

Initialize streaming session. **Must be sent first.**

```json
{
  "type": "session_start",
  "data": {
    "avatar_name": "mexican_woman",
    "expression": "neutral",
    "language": "en",
    "expressive_mode": false,
    "target_buffer_ms": 2000,
    "min_buffer_ms": 500,
    "max_buffer_ms": 5000
  }
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `avatar_name` | string | **required** | Avatar identifier |
| `expression` | string | **required** | `happy`, `neutral`, `serious` |
| `language` | string | `"en"` | Language code |
| `expressive_mode` | bool | `false` | Dynamically change expressions|
| `target_buffer_ms` | int | `2000` | Target buffer level |
| `min_buffer_ms` | int | `500` | Minimum buffer |
| `max_buffer_ms` | int | `5000` | Maximum buffer |

---

#### text_input

Send text for speech generation.

```json
{
  "type": "text_input",
  "data": {
    "text": "Hello, how are you?",
    "expression": "happy",
    "mode": "dynamic_only"
  }
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `text` | string | **required** | Text to synthesize |
| `expression` | string | current | Change expression |
| `mode` | string | `"full"` | `"full"` or `"dynamic_only"` |

---

#### text_append

Append to ongoing generation (streaming LLM).

```json
{
  "type": "text_append",
  "data": {"text": "Additional sentence."}
}
```

---

#### text_stream_done

Signal text stream complete.

```json
{"type": "text_stream_done", "data": {}}
```

---

#### turn_start

Trigger End-of-Turn pregenerated segment.

```json
{
  "type": "turn_start",
  "data": {"expression": "neutral"}
}
```

---

#### buffer_status

Report client buffer level.

```json
{
  "type": "buffer_status",
  "data": {"buffered_ms": 1500, "playback_position": 10.5}
}
```

---

#### session_end

End session gracefully.

```json
{"type": "session_end", "data": {}}
```

---

### Server → Client Messages

#### session_ready

Session initialized.

```json
{
  "type": "session_ready",
  "data": {"session_id": "abc123", "initial_buffer_ms": 2000}
}
```

---

#### state_change

State transition.

```json
{
  "type": "state_change",
  "data": {"from": "silence", "to": "dynamic_speech", "timestamp": 1699123456.789}
}
```

**States:** `initial`, `silence`, `silence_to_pregen`, `pregen_video`, `pregen_to_dynamic`, `dynamic_speech`, `dynamic_to_silence`, `terminated`

---

#### ready_to_listen

The renderer is ready for the next turn. Before enabling the microphone, wait until the browser has played the speech fragments received up to this point.

```json
{"type": "ready_to_listen", "data": {"timestamp": 1699123456.789}}
```

---

#### text_queued / text_appended / text_stream_completed

Acknowledgments.

```json
{"type": "text_queued", "data": {"session_id": "abc123", "text_length": 45}}
{"type": "text_appended", "data": {"session_id": "abc123", "text_length": 25}}
{"type": "text_stream_completed", "data": {"session_id": "abc123"}}
```

---

#### buffer_warning

Buffer critical.

```json
{"type": "buffer_warning", "data": {"level": "critical", "buffer_ms": 200}}
```

---

#### billing_error

User out of credits.

```json
{
  "type": "billing_error",
  "data": {"session_id": "abc123", "message": "Insufficient credits", "error_code": "insufficient_credits"}
}
```

| Error Code | Description |
|------------|-------------|
| `insufficient_credits` | No credits remaining |
| `session_not_found` | Billing session not found |
| `billing_error` | Other billing error |

---

#### error

General error.

```json
{"type": "error", "data": {"message": "Session not found", "session_id": "abc123"}}
```

---

### Binary Frames

Binary WebSocket frames contain **fMP4 (fragmented MP4)** video chunks.

| Property | Value |
|----------|-------|
| Codec | H.264 |
| Container | fMP4 |
| Frame rate | 25 FPS |
| Resolution | 512×512 |
| Audio | AAC @ 48kHz |

---

## LiveKit Session Management

Manage real-time avatar sessions using LiveKit for video conferencing and interactive applications.

### Create LiveKit Session

Put an avatar into your LiveKit room. The avatar joins as a participant, receives your agent's audio in the room and publishes its video and voice there. The response arrives once the avatar is in the room.

#### Endpoint

```
POST https://api.avatartalk.ai/livekit/create-session
```

#### Request Body

```json
{
  "room_name": "my-meeting-room",
  "room_token": "avatar_participant_token",
  "agent_identity": "my-agent",
  "livekit_url": "wss://livekit.example.com",
  "avatar": "european_woman",
  "emotion": "neutral"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `room_name` | string | Yes | LiveKit room identifier |
| `room_token` | string | Yes | LiveKit token the avatar joins the room with. Its identity is the avatar participant. |
| `agent_identity` | string | Yes | Identity of the participant that sends the audio, normally your agent. The avatar accepts audio and interruptions from this participant only. |
| `livekit_url` | string | Yes | WebSocket URL of LiveKit server |
| `avatar` | string | Yes | Avatar character to use (see [Avatar Options](#avatar-options)) |
| `emotion` | string | Yes | Avatar emotional expression (`"happy"`, `"neutral"`, `"serious"`, `"expressive"`) |
| `listener_token` | string | No | Deprecated, see below. |

**Note**: If `emotion` is set to `"expressive"`, it will be automatically converted to `"neutral"` for the avatar.

The avatar worker joins LiveKit directly. Give the avatar an identity distinct from your agent. Issue its `room_token` with `kind` set to `agent` and `lk.publish_on_behalf` set to `agent_identity`. Send `lk.audio_stream` and `lk.clear_buffer` to the avatar identity in that token.

If you build your own LiveKit Agents integration, use the avatar's video publication as the readiness signal and `lk.playback_started` for playback timing.

```python
from livekit import rtc
from livekit.agents.voice.avatar import DataStreamAudioOutput

output = DataStreamAudioOutput(
    room=room,
    destination_identity=avatar_identity,
    sample_rate=16000,
    wait_remote_track=rtc.TrackKind.KIND_VIDEO,
    wait_playback_start=True,
)
```

The [LiveKit Agents example](livekit/agents/) uses the agent's voice detection to interrupt. The worker reports `lk.playback_finished` for both completed and interrupted speech. Configure voice interruption in your agent. The `interruptible` field and `interrupt` message belong to `/ws/continuous` only. [Webchat](livekit/webchat/) publishes a separate stream to a room without running an agent.

> **Deprecated field `listener_token`**
>
> Existing clients that send this field still get a second participant named `listener`. Those responses include a `Deprecation` header, a `Link` to this section and a `deprecation` field. Keep using the routing built into your installed plugin. To migrate a custom integration, omit `listener_token` and switch the audio and clear requests to the avatar in the same change. The end of support will be announced here and in a `Sunset` response header.

#### Response

```json
{
  "task_id": "550e8400-e29b-41d4-a716-446655440000"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `task_id` | string | Identifier of the session (use this to delete the session) |
| `deprecation` | string | Only when the request contained `listener_token`: what to change |

**Errors**: `401` without a Bearer API key. `502` or `504` when the avatar could not join the room, for example with a wrong `livekit_url` or an expired `room_token`. `503` when no avatar worker is free; try again shortly.

#### Example Request

```bash
curl -X POST https://api.avatartalk.ai/livekit/create-session \
  -H "Authorization: Bearer $AVATARTALK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "room_name": "demo-room",
    "room_token": "eyJhbGc...",
    "agent_identity": "my-agent",
    "livekit_url": "wss://my-livekit.com",
    "avatar": "japanese_woman",
    "emotion": "happy"
  }'
```

### Delete LiveKit Session

End a LiveKit session. The avatar leaves the room. Use the API key that created the session; another key gets `404`.

A session also ends by itself when the room closes, or about 30 seconds after your agent has left the room.

#### Endpoint

```
DELETE https://api.avatartalk.ai/livekit/delete-session/{task_id}
```

#### Path Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `task_id` | string | Yes | The task ID returned from session creation |

#### Response

**Success (200)**, also when the session has ended already:
```json
{
  "status": "Task 550e8400-e29b-41d4-a716-446655440000 deleted successfully"
}
```

**Error (404)**:
```json
{
  "detail": "Task 550e8400-e29b-41d4-a716-446655440000 not found"
}
```

#### Example Request

```bash
curl -X DELETE https://api.avatartalk.ai/livekit/delete-session/550e8400-e29b-41d4-a716-446655440000 \
  -H "Authorization: Bearer $AVATARTALK_API_KEY"
```

## Error Responses

All endpoints return standardized JSON error responses:

### 400 Bad Request - Invalid Parameters

```json
{
  "status": "error",
  "error_code": "INVALID_PARAMETERS",
  "message": "Request parameters are invalid",
  "details": {}
}
```

### 401 Unauthorized - Invalid API Key

```json
{
  "status": "error",
  "error_code": "INVALID_API_KEY",
  "message": "Invalid or missing API key"
}
```

### 403 Forbidden - Insufficient Credits

```json
{
  "status": "error",
  "error_code": "INSUFFICIENT_CREDITS",
  "message": "Insufficient video time to process request"
}
```

### 404 Not Found

```json
{
  "detail": "Resource not found"
}
```

### 500 Internal Server Error - Processing Failed

```json
{
  "status": "error",
  "error_code": "INFERENCE_FAILED",
  "message": "Inference processing failed"
}
```

## Lightning Network Payment Endpoints

Pay for avatar video generation using Bitcoin Lightning Network payments. This payment flow uses BOLT11 invoices.

### Payment Flow Overview

1. Submit text or a WAV file to get a BOLT11 invoice and the price in satoshis.
2. Pay the exact invoice with a Lightning wallet.
3. Check `GET /lightning/payment/{invoice}`. A signed notification from Spark changes the status from `pending` to `paid`. If you have already paid and the notification is delayed, you can supply the payment preimage from your wallet in the next step.
4. Call `POST /lightning/generate-video` with the same invoice to download the MP4. Each request can be redeemed once.

The quote, individual status and video endpoints are public. Only the administrative payment list requires a load-balancer API key. Spark sends settlement notifications to `POST /lightning/spark/webhook`. The video client only needs the invoice and, optionally, its payment preimage.

### POST /lightning/request-video/text

Create a video request from text and receive a Lightning invoice for payment.

#### Endpoint

```
POST https://api.avatartalk.ai/lightning/request-video/text
```

#### Request Body

```json
{
  "text": "Hello! This is the text that will be spoken by the avatar."
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `text` | string | Yes | Text content to be converted to speech |

#### Response

```json
{
  "duration": 4.5,
  "bolt11_invoice": "lnbc4500n1p3...",
  "amount": 450
}
```

| Field | Type | Description |
|-------|------|-------------|
| `duration` | number | Estimated video duration in seconds |
| `bolt11_invoice` | string | Lightning Network BOLT11 invoice string |
| `amount` | integer | Payment amount in satoshis |

#### Example Request

```bash
curl -X POST https://api.avatartalk.ai/lightning/request-video/text \
  -H "Content-Type: application/json" \
  -d '{
    "text": "Welcome to AvatarTalk! This is a demonstration of our text-to-speech technology."
  }'
```

### POST /lightning/request-video/audio

Create a video request from an audio file and receive a Lightning invoice for payment.

#### Endpoint

```
POST https://api.avatartalk.ai/lightning/request-video/audio
```

#### Request Parameters

Multipart form data with an audio file:

| Field | Type | Required | Description | Format |
|-------|------|----------|-------------|--------|
| `audio` | file | Yes | Audio file to be processed | WAV format, 16kHz, mono, 16-bit |

#### Audio File Requirements

- **Format**: WAV (`.wav`)
- **Sample Rate**: 16kHz
- **Channels**: Mono
- **Bit Depth**: 16-bit
- **Minimum Size**: 44 bytes (valid WAV header)

#### Response

```json
{
  "duration": 8.2,
  "bolt11_invoice": "lnbc8200n1p3...",
  "amount": 820
}
```

| Field | Type | Description |
|-------|------|-------------|
| `duration` | number | Actual audio duration in seconds |
| `bolt11_invoice` | string | Lightning Network BOLT11 invoice string |
| `amount` | integer | Payment amount in satoshis |

#### Error Responses

Omitting the required multipart field `audio` returns HTTP 422. Invoice creation for both text and audio can return HTTP 503 when the payment service or USD exchange rate is unavailable.

**400 Bad Request - Empty Filename**:
```json
{
  "detail": "Audio file is required"
}
```

**400 Bad Request - Invalid Format**:
```json
{
  "detail": "Only WAV files are supported. Please upload a .wav file."
}
```

**400 Bad Request - Invalid WAV**:
```json
{
  "detail": "Invalid WAV file: too small"
}
```

#### Example Request

```bash
curl -X POST https://api.avatartalk.ai/lightning/request-video/audio \
  -F "audio=@speech.wav"
```

### POST /lightning/generate-video

Generate and retrieve the video after paying the Lightning invoice.

#### Endpoint

```
POST https://api.avatartalk.ai/lightning/generate-video
```

#### Request Body

```json
{
  "bolt11_invoice": "lnbc4500n1p3...",
  "avatar": "european_woman",
  "emotion": "happy",
  "language": "en"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `bolt11_invoice` | string | Yes | The BOLT11 invoice from the request step (must be paid) |
| `payment_preimage` | string | No | Proof from the paying wallet, encoded as 64 hexadecimal characters. Supply it if the invoice still shows `pending` after payment. |
| `avatar` | string | No | Defaults to `european_woman`. See [Avatar Options](#avatar-options) to choose another deployed avatar. |
| `emotion` | string | No | Defaults to `neutral`. Supported expressions include `"happy"`, `"neutral"`, `"serious"`, `"expressive"` |
| `language` | string | No | Language code for speech synthesis (see [Language Options](#language-options)) |

**Note**: If `emotion` is set to `"expressive"`, it will be automatically converted to `"neutral"` for processing.

#### Response

Returns a single-use MP4 download. Save the response as it arrives. If the connection is interrupted, the invoice cannot retrieve the video again.

**Headers**:
```
Content-Type: video/mp4
Cache-Control: no-cache
```

**Body**: Binary MP4 video data (streamed)

#### Error Responses

**400 Bad Request - Invoice Not Paid**:
```json
{
  "detail": "Invoice is not paid yet"
}
```

A mismatched proof or an already redeemed request also returns HTTP 400. A malformed proof returns HTTP 422. HTTP 409 means generation is busy or timed out.

**404 Not Found - Invoice Not Found**:
```json
{
  "detail": "Invoice lnbc4500n1... not found."
}
```

#### Example Request

```bash
curl -fsS -X POST https://api.avatartalk.ai/lightning/generate-video \
  -H "Content-Type: application/json" \
  -d '{
    "bolt11_invoice": "lnbc4500n1p3...",
    "avatar": "japanese_woman",
    "emotion": "happy",
    "language": "en"
  }' \
  --output video.mp4
```

### GET /lightning/payment/{invoice}

Check the payment status of a specific Lightning invoice.

#### Endpoint

```
GET https://api.avatartalk.ai/lightning/payment/{invoice}
```

#### Path Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `invoice` | string | Yes | The BOLT11 invoice string |

#### Response

The status response includes the price in USD (`amount`) and the invoiced amount in satoshis (`amount_sat`).

```json
{
  "id": 1,
  "bolt11_invoice": "lnbc4500n1p3...",
  "amount": 0.0075,
  "currency": "USD",
  "amount_sat": 450,
  "status": "paid"
}
```

#### Error Responses

**404 Not Found**:
```json
{
  "detail": "Payment not found"
}
```

#### Example Request

```bash
curl -fsS "https://api.avatartalk.ai/lightning/payment/$INVOICE"
```

### GET /lightning/payments

Lists all payment records as a JSON array. Each item has the same fields as the individual status response. This administrative endpoint requires the `X-API-Key` header and returns HTTP 403 for a missing or invalid key.

```bash
curl -fsS https://api.avatartalk.ai/lightning/payments \
  -H "X-API-Key: $LOAD_BALANCER_API_KEY"
```

### Lightning Payment Example Workflow

Run these Bash snippets in the same terminal with `curl` and `jq` installed. Set `BASE_URL` to use a local or staging API.

```bash
BASE_URL=${BASE_URL:-https://api.avatartalk.ai}
QUOTE=$(curl -fsS "$BASE_URL/lightning/request-video/text" \
  -H 'Content-Type: application/json' \
  -d '{"text":"Hello from AvatarTalk!"}')
INVOICE=$(jq -er '.bolt11_invoice' <<< "$QUOTE")
jq -r '"Pay \(.amount) satoshis to:\n\(.bolt11_invoice)"' <<< "$QUOTE"
```

Pay the displayed invoice in your wallet, then run the following block. If the status is still `pending`, paste the payment preimage from the wallet receipt or press Enter and run this block again after confirmation.

```bash
(
  set -euo pipefail
  STATUS=$(curl -fsS "$BASE_URL/lightning/payment/$INVOICE" | jq -er '.status')
  PAYLOAD=$(jq -n --arg invoice "$INVOICE" '{bolt11_invoice: $invoice, avatar: "european_woman"}')
  case "$STATUS" in
    paid) ;;
    pending)
      read -rs -p 'Payment preimage (Enter to wait): ' PROOF
      printf '\n'
      [[ -n "$PROOF" ]] || exit 0
      PAYLOAD=$(jq --arg proof "$PROOF" '. + {payment_preimage: $proof}' <<< "$PAYLOAD")
      ;;
    *) printf 'Payment status: %s\n' "$STATUS" >&2; exit 1 ;;
  esac
  curl -fsS "$BASE_URL/lightning/generate-video" \
    -H 'Content-Type: application/json' \
    --data-binary @- --output my_video.mp4 <<< "$PAYLOAD"
)
```

## Costs

### Standard API Endpoints

Each successful inference consumes video time from your account:

- **1 second of generated video = 1 second of video time**

Video time is consumed when:
- Regular `/inference` request completes successfully (for an audio upload, one second per started second of the recording)
- Delayed request URLs (`mp4_url` or `html_url`) are accessed
- WebSocket streaming generates video output
- LiveKit sessions are active

Check your account balance through the AvatarTalk dashboard to monitor remaining video time.

### Lightning Network Payments

The service prices video by duration using a configurable USD rate (default $0.10 per minute). For text it estimates speech duration. For WAV input it measures the recording. It converts the USD price to satoshis using the BTC/USD rate from Spark and applies its invoice limits.

Use `amount` in the **invoice creation response** for the price to pay in satoshis. In the **payment status response**, `amount` is the USD price and `amount_sat` is the invoiced number of satoshis.
