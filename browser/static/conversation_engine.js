// Adapted from AvatarTalk Practice. The renderer runs ahead of playback.
// Open the microphone only after both the server and local player are ready.
const MAX_SEGMENT_QUEUE_BYTES = 32 * 1024 * 1024;
const MAX_STALL_RECOVERY_ATTEMPTS = 3;
const WATCHDOG_INTERVAL_MS = 2000;
const BUFFER_REPORT_INTERVAL_MS = 200;
const STALL_RECOVERY_GRACE_MS = 300;
// How long to wait for the backend to confirm an explicit stop before
// tearing down anyway.
const STOP_ACKNOWLEDGEMENT_TIMEOUT_MS = 5000;
// A link that dies silently (a phone leaving Wi-Fi, a sleeping laptop)
// leaves the socket looking open for minutes. Video cannot stand in for
// proof of life: the renderer sends a whole answer ahead of playback and
// is then quiet for ten seconds or more. So the browser asks, and a link
// that carries nothing back in this long is treated as gone.
const HEARTBEAT_INTERVAL_MS = 5000;
const HEARTBEAT_TIMEOUT_MS = 12000;

// H.264 profiles the renderer may emit, in the order we prefer them.
const CODECS = [
    'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',
    'video/mp4; codecs="avc1.64001E, mp4a.40.2"',
    'video/mp4; codecs="avc1.4d401f, mp4a.40.2"',
    'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
];

const SERVER_MESSAGE_TYPES = new Set([
    'error', 'session_ready', 'status', 'conversation_turn',
    'session_ended', 'no_speech_detected', 'pong',
]);

function supportedMimeType() {
    if (typeof MediaSource === 'undefined') return null;
    return CODECS.find((codec) => MediaSource.isTypeSupported(codec)) || null;
}

function parseServerMessage(rawMessage) {
    const message = JSON.parse(rawMessage);
    if (!message || typeof message.type !== 'string') {
        throw new Error('Server message is missing a type');
    }
    if (!SERVER_MESSAGE_TYPES.has(message.type)) {
        throw new Error(`Unknown server message type: ${message.type}`);
    }
    return message;
}

function microphoneError(cause) {
    if (cause && (cause.name === 'NotFoundError' || cause.name === 'DevicesNotFoundError')) {
        return 'No microphone was found. Connect one and try again.';
    }
    if (cause && (cause.name === 'NotAllowedError' || cause.name === 'PermissionDeniedError')) {
        return 'Microphone access was blocked. In Chrome, open the site controls next to the address, allow Microphone, then try again. If it is still blocked, check your operating system’s microphone privacy settings.';
    }
    if (cause && (cause.name === 'NotReadableError' || cause.name === 'TrackStartError')) {
        return 'The microphone is busy or could not be opened. Close other apps using it and check your operating system’s microphone settings, then try again.';
    }
    return 'The microphone could not be started.';
}

// Captures at Deepgram's conversational rate. Left unspecified, Chrome
// picks 48 kHz, which triples PCM traffic and makes hands-free turns trail
// real speech by seconds.
const WORKLET_SOURCE = `
    class AvatarTalkAudioProcessor extends AudioWorkletProcessor {
        constructor() {
            super();
            this.targetSamples = Math.round(sampleRate * 0.08);
            if (!Number.isFinite(this.targetSamples) || this.targetSamples <= 0) {
                this.targetSamples = 128;
            }
            this.buffer = new Int16Array(this.targetSamples);
            this.offset = 0;
            this.open = false;
            this.port.onmessage = ({data}) => {
                // A new turn must never inherit samples recorded while muted.
                if (data === 'finish') {
                    const tail = this.buffer.slice(0, this.offset);
                    this.port.postMessage({tail: tail.buffer}, [tail.buffer]);
                }
                this.offset = 0;
                this.open = data === 'open';
            };
        }
        process(inputs) {
            if (!this.open) return true;
            const input = inputs[0];
            if (input && input.length > 0) {
                const channel = input[0];
                for (let i = 0; i < channel.length; i++) {
                    const sample = Math.max(-1, Math.min(1, channel[i]));
                    this.buffer[this.offset++] = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
                    if (this.offset >= this.targetSamples) {
                        const chunk = this.buffer.slice(0, this.targetSamples);
                        this.port.postMessage(chunk.buffer, [chunk.buffer]);
                        this.offset = 0;
                    }
                }
            }
            return true;
        }
    }
    registerProcessor('avatartalk-audio-processor', AvatarTalkAudioProcessor);
`;

/** Create one session. Call start() from a click and stop() on teardown. */
export function createConversation({video, url, micMode, on = {}}) {
    const captureMicrophone = micMode !== 'text';
    let socket = null;
    let mediaSource = null;
    let sourceBuffer = null;
    let mediaObjectUrl = null;
    let segmentQueue = [];
    let segmentQueueBytes = 0;
    let receivedVideoSegmentCount = 0;
    let appendedVideoSegmentCount = 0;
    let lastSegmentEnd = 0;
    let bufferEvictionPending = false;
    let lastBufferEvictionTime = 0;

    let audioContext = null;
    let audioWorklet = null;
    let mediaStream = null;
    let isAudioPaused = true;
    let audioConfigSent = false;

    let bufferMonitorInterval = null;
    let lastReportedBufferMs = null;
    let playbackWatchdogInterval = null;
    let lastPlaybackTime = 0;
    let stallRecoveryAttempts = 0;
    let stallRecoveryTimeout = null;

    let heartbeatInterval = null;
    let pingSentAt = null;
    let messagesAtPing = 0;
    let serverMessages = 0;

    let pendingListeningTransition = null;
    let pendingListeningTimeoutId = null;
    let stopTimeoutId = null;

    let active = false;
    let stopping = false;
    let finished = false;
    let pttReady = false;
    let pttActive = false;
    let currentStatus = null;

    function emit(name, ...args) {
        const handler = on[name];
        if (typeof handler === 'function') handler(...args);
    }

    function isCurrent(expectedSocket) {
        return active && socket === expectedSocket;
    }

    // --- Video (MSE) ---

    function setupMediaSource(expectedSocket) {
        return new Promise((resolve, reject) => {
            const mimeType = supportedMimeType();
            if (!mimeType) {
                reject(new Error('This browser cannot play the avatar video.'));
                return;
            }

            let settled = false;
            const timeoutId = setTimeout(() => {
                settled = true;
                reject(new Error('The avatar video stream timed out.'));
            }, 5000);

            const localMediaSource = new MediaSource();
            mediaSource = localMediaSource;
            mediaObjectUrl = URL.createObjectURL(localMediaSource);
            video.src = mediaObjectUrl;

            localMediaSource.addEventListener('sourceopen', () => {
                if (settled || !isCurrent(expectedSocket) || mediaSource !== localMediaSource) return;
                clearTimeout(timeoutId);
                settled = true;
                try {
                    const localSourceBuffer = localMediaSource.addSourceBuffer(mimeType);
                    sourceBuffer = localSourceBuffer;
                    // Segments carry independent timestamps, so play them in
                    // append order rather than trusting the timeline.
                    localSourceBuffer.mode = 'sequence';
                    localSourceBuffer.addEventListener('updateend', () => {
                        if (!isCurrent(expectedSocket) || sourceBuffer !== localSourceBuffer) return;
                        if (bufferEvictionPending) {
                            bufferEvictionPending = false;
                        } else {
                            appendedVideoSegmentCount++;
                            const lastRange = localSourceBuffer.buffered.length - 1;
                            lastSegmentEnd = lastRange >= 0
                                ? localSourceBuffer.buffered.end(lastRange)
                                : video.currentTime;
                        }
                        // Apply a pending listening boundary before appending
                        // later silence segments: those belong to the next idle
                        // stream and must not delay opening the microphone.
                        scheduleListeningAfterPlayback(expectedSocket);
                        pumpSegmentQueue();
                        if (video.readyState < 3) scheduleStallRecovery();
                    });
                    pumpSegmentQueue();
                    resolve();
                } catch (cause) {
                    reject(cause);
                }
            }, { once: true });
        });
    }

    function pumpSegmentQueue() {
        if (!sourceBuffer || !mediaSource || mediaSource.readyState !== 'open' || sourceBuffer.updating) return;

        // Keep only a short history. A long conversation otherwise hits the
        // browser's MSE quota and the avatar silently freezes.
        const currentTime = video.currentTime || 0;
        if (!bufferEvictionPending && sourceBuffer.buffered.length && currentTime > 45 && currentTime - lastBufferEvictionTime >= 10) {
            const removeEnd = Math.min(currentTime - 30, sourceBuffer.buffered.end(0));
            if (removeEnd > sourceBuffer.buffered.start(0)) {
                bufferEvictionPending = true;
                try {
                    sourceBuffer.remove(sourceBuffer.buffered.start(0), removeEnd);
                    // remove() may retain a keyframe before removeEnd. Do
                    // not repeatedly evict that same range and starve appends.
                    lastBufferEvictionTime = currentTime;
                    return;
                } catch (cause) {
                    bufferEvictionPending = false;
                }
            }
        }

        const segment = segmentQueue.shift() || null;
        if (!segment) return;
        segmentQueueBytes -= segment.byteLength;
        try {
            sourceBuffer.appendBuffer(segment);
        } catch (cause) {
            if (cause && cause.name === 'QuotaExceededError' && sourceBuffer.buffered.length) {
                try {
                    const removeStart = sourceBuffer.buffered.start(0);
                    const removeEnd = Math.min(sourceBuffer.buffered.end(0), currentTime - 5);
                    if (removeEnd <= removeStart) throw cause;
                    segmentQueue.unshift(segment);
                    segmentQueueBytes += segment.byteLength;
                    bufferEvictionPending = true;
                    sourceBuffer.remove(removeStart, removeEnd);
                    return;
                } catch (removeError) {
                    bufferEvictionPending = false;
                }
            }
            fail('The live avatar video could not continue.');
        }
    }

    function getPlaybackDrainSnapshot() {
        if (!video.buffered || video.buffered.length === 0) {
            return { bufferedMs: 0, position: 'drained' };
        }
        const currentTime = video.currentTime;
        for (let i = 0; i < video.buffered.length; i++) {
            const start = video.buffered.start(i);
            const end = video.buffered.end(i);
            if (currentTime >= start - 0.1 && currentTime <= end) {
                const bufferedMs = Math.max(0, (end - currentTime) * 1000);
                return { bufferedMs, position: bufferedMs <= 50 ? 'drained' : 'buffered' };
            }
        }
        // AAC uses 21.3ms samples and video uses 40ms frames. Chromium can
        // stop one sample beyond the shared A/V range without an internal gap.
        const finalEnd = video.buffered.end(video.buffered.length - 1);
        if (currentTime >= finalEnd && currentTime - finalEnd <= 0.05) {
            return { bufferedMs: 0, position: 'drained' };
        }
        return { bufferedMs: Number.POSITIVE_INFINITY, position: 'gap' };
    }

    function getVideoBufferDelayMs() {
        return getPlaybackDrainSnapshot().bufferedMs;
    }

    function findCurrentBufferIndex() {
        const currentTime = video.currentTime;
        for (let i = 0; i < video.buffered.length; i++) {
            if (currentTime >= video.buffered.start(i) && currentTime <= video.buffered.end(i)) {
                return i;
            }
        }
        return -1;
    }

    function clearStallRecovery() {
        if (stallRecoveryTimeout !== null) {
            clearTimeout(stallRecoveryTimeout);
            stallRecoveryTimeout = null;
        }
    }

    function scheduleStallRecovery() {
        if (!active || stopping || stallRecoveryTimeout !== null) return;
        const position = video.currentTime;
        stallRecoveryTimeout = setTimeout(() => {
            stallRecoveryTimeout = null;
            // A short refill is normal for 200ms fragments. Only nudge a
            // playhead that remained stuck, never a recovered live stream.
            if (active && !stopping && Math.abs(video.currentTime - position) < 0.01) attemptStallRecovery();
        }, STALL_RECOVERY_GRACE_MS);
    }

    function attemptStallRecovery() {
        if (!active || stopping || stallRecoveryAttempts >= MAX_STALL_RECOVERY_ATTEMPTS || !Number.isFinite(video.currentTime)) return;
        if (video.paused) {
            stallRecoveryAttempts++;
            video.play().catch(() => {});
            return;
        }
        const position = video.currentTime;
        const index = findCurrentBufferIndex();
        let target = null;
        if (index >= 0 && video.buffered.end(index) - position > 0.1) {
            // One video frame is enough to unstick a decoder. Never clamp
            // to an old range end: that can seek backwards at an AAC tail.
            target = position + 0.04;
        } else {
            for (let i = 0; i < video.buffered.length; i++) {
                const start = video.buffered.start(i);
                if (start > position && start - position < 0.5) {
                    target = Math.min(start + 0.01, video.buffered.end(i));
                    break;
                }
            }
        }
        if (target === null || target <= position) return;
        stallRecoveryAttempts++;
        video.currentTime = target;
        video.play().catch(() => {});
    }

    function startPlaybackWatchdog() {
        stopPlaybackWatchdog();
        lastPlaybackTime = video.currentTime;
        stallRecoveryAttempts = 0;
        playbackWatchdogInterval = setInterval(() => {
            if (!active) return;
            const currentTime = video.currentTime;
            const hasBuffer = getVideoBufferDelayMs() > 100;
            if (!video.paused && !video.ended && hasBuffer && video.readyState >= 2) {
                if (Math.abs(currentTime - lastPlaybackTime) < 0.01) scheduleStallRecovery();
            }
            lastPlaybackTime = currentTime;
        }, WATCHDOG_INTERVAL_MS);
    }

    function stopPlaybackWatchdog() {
        clearStallRecovery();
        if (playbackWatchdogInterval) {
            clearInterval(playbackWatchdogInterval);
            playbackWatchdogInterval = null;
        }
    }

    function reportBufferStatus() {
        if (!socket || socket.readyState !== WebSocket.OPEN) return;
        if (!video.buffered || video.buffered.length === 0) return;
        const bufferedMs = getVideoBufferDelayMs();
        // JSON serializes Infinity/NaN to null. A decoder gap must not be
        // reported as an empty buffer, which would grant readiness early.
        if (!Number.isFinite(bufferedMs)) return;
        try {
            socket.send(JSON.stringify({
                type: 'buffer_status',
                data: {
                    buffered_ms: bufferedMs,
                    playback_position: video.currentTime || 0,
                },
            }));
            lastReportedBufferMs = bufferedMs;
        } catch (cause) {
            /* the socket is closing; the next tick will stop */
        }
    }

    function startBufferMonitoring() {
        stopBufferMonitoring();
        lastReportedBufferMs = null;
        reportBufferStatus();
        bufferMonitorInterval = setInterval(reportBufferStatus, BUFFER_REPORT_INTERVAL_MS);
    }

    function stopBufferMonitoring() {
        if (bufferMonitorInterval) {
            clearInterval(bufferMonitorInterval);
            bufferMonitorInterval = null;
        }
    }

    function stopHeartbeat() {
        if (heartbeatInterval) {
            clearInterval(heartbeatInterval);
            heartbeatInterval = null;
        }
        pingSentAt = null;
    }

    function startHeartbeat(expectedSocket) {
        stopHeartbeat();
        heartbeatInterval = setInterval(() => {
            if (!isCurrent(expectedSocket) || stopping) return;
            const now = Date.now();
            if (pingSentAt !== null) {
                // Anything that arrived since the question was asked is an
                // answer to it. Counted rather than timed: a background
                // tab's timers may be a minute apart, and on a fast link
                // the reply lands in the same millisecond as the ping.
                if (serverMessages > messagesAtPing) {
                    pingSentAt = null;
                } else if (now - pingSentAt >= HEARTBEAT_TIMEOUT_MS) {
                    fail('The connection to the assistant was lost.');
                    return;
                } else {
                    return;
                }
            }
            if (expectedSocket.readyState !== WebSocket.OPEN) return;
            try {
                expectedSocket.send(JSON.stringify({ type: 'ping' }));
                pingSentAt = now;
                messagesAtPing = serverMessages;
            } catch (cause) {
                /* the socket is closing; onclose reports it */
            }
        }, HEARTBEAT_INTERVAL_MS);
    }

    function onTimeUpdate() {
        if (!active) return;
        const bufferedMs = getVideoBufferDelayMs();
        if (bufferMonitorInterval && bufferedMs < 500 && (lastReportedBufferMs === null || lastReportedBufferMs >= 500)) {
            reportBufferStatus();
        }
        scheduleListeningAfterPlayback(socket);
        // Gap recovery belongs to a confirmed stall, not timeupdate:
        // seeking near a range end discards still-playable speech.
    }

    function onPause() {
        if (!active) return;
        if (getVideoBufferDelayMs() > 100) {
            setTimeout(() => {
                if (active && video.paused && !video.ended) video.play().catch(() => {});
            }, 100);
        }
    }

    function onPlaying() {
        clearStallRecovery();
        stallRecoveryAttempts = 0;
    }

    function onWaiting() {
        scheduleStallRecovery();
    }

    // --- Audio ---

    // The backend configures ASR from this, so it must arrive once the
    // socket is open, whether the microphone was granted before that (from
    // a click, which is the only reliable way to raise the prompt) or after.
    function sendAudioConfig() {
        if (audioConfigSent || !audioContext) return;
        if (!socket || socket.readyState !== WebSocket.OPEN) return;
        try {
            socket.send(JSON.stringify({
                type: 'audio_config',
                data: { sample_rate: audioContext.sampleRate, channel_count: 1 },
            }));
            audioConfigSent = true;
        } catch (cause) {
            /* the socket is closing; start() will not proceed either */
        }
    }

    async function startAudioCapture() {
        try {
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                throw new Error('A microphone needs HTTPS or localhost. Open this page securely and try again.');
            }
            const acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            // Permission may resolve after Stop/pagehide. Never retain a late
            // stream or restart an already-finished conversation.
            if (finished) {
                for (const track of acquiredStream.getTracks()) track.stop();
                return false;
            }
            mediaStream = acquiredStream;

            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            audioContext = new AudioContextClass({ sampleRate: 16000 });

            const workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], {type: 'application/javascript'}));
            try {
                await audioContext.audioWorklet.addModule(workletUrl);
            } finally {
                URL.revokeObjectURL(workletUrl);
            }

            if (finished) return false;
            const source = audioContext.createMediaStreamSource(mediaStream);
            audioWorklet = new AudioWorkletNode(audioContext, 'avatartalk-audio-processor');
            audioWorklet.port.onmessage = (event) => {
                if (stopping || socket?.readyState !== WebSocket.OPEN) return;
                if (event.data.tail) {
                    if (event.data.tail.byteLength) socket.send(event.data.tail);
                    socket.send(JSON.stringify({type: 'user_turn_end'}));
                } else if (!isAudioPaused) {
                    socket.send(event.data);
                }
            };
            source.connect(audioWorklet);
            return true;
        } catch (cause) {
            if (!finished) fail(cause.message?.startsWith('A microphone needs') ? cause.message : microphoneError(cause));
            return false;
        }
    }

    function stopAudioCapture() {
        if (mediaStream) {
            for (const track of mediaStream.getTracks()) track.stop();
            mediaStream = null;
        }
        if (audioWorklet) {
            audioWorklet.port.onmessage = null;
            try { audioWorklet.disconnect(); } catch (cause) { /* already torn down */ }
            audioWorklet = null;
        }
        if (audioContext) {
            try { audioContext.close(); } catch (cause) { /* already closed */ }
            audioContext = null;
        }
    }

    function pauseAudioCapture() {
        isAudioPaused = true;
        audioWorklet?.port.postMessage('close');
        emit('micState', false);
    }

    function resumeAudioCapture() {
        isAudioPaused = false;
        audioWorklet.port.postMessage('open');
        // The context is often created suspended by the autoplay policy. A
        // mouse press resumes it implicitly, a Space keydown does not, so the
        // worklet would never run and no audio would be sent.
        if (audioContext && audioContext.state === 'suspended') {
            audioContext.resume().catch(() => {});
        }
        emit('micState', true);
    }

    // --- Status, and the listening gate ---

    function clearPendingListeningTransition() {
        pendingListeningTransition = null;
        if (pendingListeningTimeoutId) {
            clearTimeout(pendingListeningTimeoutId);
            pendingListeningTimeoutId = null;
        }
    }

    function scheduleListeningAfterPlayback(expectedSocket) {
        if (!pendingListeningTransition || !isCurrent(expectedSocket) || stopping) return;
        if (pendingListeningTimeoutId) {
            clearTimeout(pendingListeningTimeoutId);
            pendingListeningTimeoutId = null;
        }

        const targetSegmentCount = pendingListeningTransition.targetSegmentCount;
        if (appendedVideoSegmentCount < targetSegmentCount) {
            // updateend retries after every segment through this boundary
            // has actually been appended, including queued segments.
            return;
        }

        pendingListeningTransition.boundarySeconds ??= lastSegmentEnd;
        const boundarySeconds = pendingListeningTransition.boundarySeconds;
        const delayMs = Math.max(0, (boundarySeconds - video.currentTime) * 1000);
        const drain = getPlaybackDrainSnapshot();

        // Later idle segments must not move the captured turn boundary.
        // A gap or invalid timestamp is not evidence of completed playback.
        if (Number.isFinite(delayMs) && delayMs === 0 && Number.isFinite(drain.bufferedMs)) {
            clearPendingListeningTransition();
            applyStatusImmediate('listening');
            return;
        }

        // Timers only request another observation: a frozen/paused playhead
        // must never open the microphone just because wall time elapsed.
        pendingListeningTimeoutId = setTimeout(() => {
            pendingListeningTimeoutId = null;
            scheduleListeningAfterPlayback(expectedSocket);
        }, Number.isFinite(delayMs) ? Math.max(50, Math.min(delayMs, 250)) : 250);
    }

    function applyStatusImmediate(status) {
        currentStatus = status;
        const isPTT = micMode === 'push_to_talk';

        if (status === 'listening' && captureMicrophone) {
            if (isPTT) {
                pauseAudioCapture();
                setPttReady(true);
            } else {
                setPttReady(false);
                resumeAudioCapture();
            }
        } else {
            setPttReady(false);
            pauseAudioCapture();
        }

        emit('status', status);
    }

    function capturePlaybackBoundary() {
        const lastRange = video.buffered.length - 1;
        return {
            targetSegmentCount: receivedVideoSegmentCount,
            boundarySeconds: receivedVideoSegmentCount > appendedVideoSegmentCount
                ? null
                : lastRange >= 0 ? video.buffered.end(lastRange) : video.currentTime,
        };
    }

    function setStatus(status, expectedSocket) {
        clearPendingListeningTransition();
        if (status === 'listening') {
            pendingListeningTransition = capturePlaybackBoundary();
            scheduleListeningAfterPlayback(expectedSocket);
        } else if (status === 'thinking' || status === 'speaking') {
            applyStatusImmediate(status);
        } else {
            fail('Invalid conversation status.');
        }
    }

    function setPttReady(ready) {
        pttReady = ready;
        emit('pttReady', ready);
    }

    // --- Lifecycle ---

    function fail(message) {
        if (finished) return;
        emit('error', message);
        finish('error');
    }

    function finish(reason) {
        if (finished) return;
        finished = true;
        stopping = true;
        active = false;

        clearPendingListeningTransition();
        stopBufferMonitoring();
        stopPlaybackWatchdog();
        stopHeartbeat();
        if (stopTimeoutId) {
            clearTimeout(stopTimeoutId);
            stopTimeoutId = null;
        }
        stopAudioCapture();
        video.removeEventListener('timeupdate', onTimeUpdate);
        video.removeEventListener('pause', onPause);
        video.removeEventListener('playing', onPlaying);
        video.removeEventListener('waiting', onWaiting);

        if (socket) {
            const current = socket;
            socket = null;
            try { current.close(); } catch (cause) { /* already closing */ }
        }

        segmentQueue = [];
        segmentQueueBytes = 0;
        sourceBuffer = null;
        mediaSource = null;
        if (mediaObjectUrl) {
            URL.revokeObjectURL(mediaObjectUrl);
            mediaObjectUrl = null;
        }
        video.removeAttribute('src');
        try { video.load(); } catch (cause) { /* nothing was loaded */ }

        emit('ended', reason);
    }

    async function start() {
        if (active || finished) return false;
        active = true;

        video.addEventListener('timeupdate', onTimeUpdate);
        video.addEventListener('pause', onPause);
        video.addEventListener('playing', onPlaying);
        video.addEventListener('waiting', onWaiting);

        emit('connecting');

        if (captureMicrophone && !await startAudioCapture()) return false;
        if (finished) return false;
        const openedSocket = new WebSocket(url);
        socket = openedSocket;
        openedSocket.binaryType = 'arraybuffer';

        openedSocket.onopen = async () => {
            if (!isCurrent(openedSocket) || stopping) return;
            try {
                await setupMediaSource(openedSocket);
                if (!isCurrent(openedSocket) || stopping) return;
            } catch (cause) {
                fail(cause && cause.message ? cause.message : 'The avatar video could not start.');
                return;
            }

            openedSocket.send(JSON.stringify({type: 'init', data: {mic_mode: micMode}}));
            sendAudioConfig();
        };

        openedSocket.onmessage = async (event) => {
            if (!isCurrent(openedSocket)) return;
            serverMessages += 1;

            if (event.data instanceof ArrayBuffer) {
                const chunk = new Uint8Array(event.data);
                receivedVideoSegmentCount++;
                segmentQueueBytes += chunk.byteLength;
                if (segmentQueueBytes > MAX_SEGMENT_QUEUE_BYTES) {
                    fail('The live video buffer fell too far behind.');
                    return;
                }
                segmentQueue.push(chunk);
                pumpSegmentQueue();
                if (video.paused) video.play().catch(() => {});
                return;
            }

            let message;
            try {
                message = parseServerMessage(event.data);
            } catch (cause) {
                fail('The live session received an invalid server response.');
                return;
            }

            if (message.type === 'session_ready') {
                // Play muted first to satisfy autoplay, then unmute.
                video.muted = true;
                const playPromise = video.play();
                if (playPromise !== undefined) {
                    playPromise.then(() => {
                        if (isCurrent(openedSocket)) video.muted = false;
                    }).catch(() => {});
                }
                startBufferMonitoring();
                startPlaybackWatchdog();
                // Only now: until the session is ready the server is busy
                // starting it and is not reading this socket.
                startHeartbeat(openedSocket);

                emit('ready', message.data || {});
            } else if (message.type === 'status' && !stopping) {
                setStatus(message.data, openedSocket);
            } else if (message.type === 'conversation_turn') {
                emit('turn', message.data || {});
            } else if (message.type === 'session_ended') {
                finish((message.data && message.data.reason) || 'stopped');
            } else if (message.type === 'pong') {
                /* its arrival is the whole message */
            } else if (message.type === 'no_speech_detected') {
                emit('noSpeech');
            } else if (message.type === 'error') {
                const text = typeof message.data === 'string'
                    ? message.data
                    : (message.data && message.data.message) || 'The live session reported an error.';
                fail(text);
            }
        };

        openedSocket.onerror = () => {
            if (!isCurrent(openedSocket)) return;
            fail('A network error interrupted the live session.');
        };

        openedSocket.onclose = () => {
            if (!isCurrent(openedSocket)) return;
            fail('The live connection closed unexpectedly.');
        };

        return true;
    }

    function stop() {
        if (!active || !socket) {
            finish('stopped');
            return;
        }
        stopping = true;
        clearPendingListeningTransition();
        if (socket && socket.readyState === WebSocket.OPEN) {
            // Let the backend close the session so it can flush the last
            // turn, but never wait forever: if the acknowledgement does not
            // arrive the monitors would keep running and the microphone
            // would stay open on a screen the visitor has walked away from.
            try {
                socket.send(JSON.stringify({ type: 'end_session_now', data: {} }));
                pauseAudioCapture();
                stopTimeoutId = setTimeout(() => finish('stopped'), STOP_ACKNOWLEDGEMENT_TIMEOUT_MS);
                return;
            } catch (cause) { /* fall through to a local close */ }
        }
        finish('stopped');
    }

    function submitText(text) {
        text = text.trim();
        if (!text || text.length > 180 || !active || stopping || pttActive ||
            currentStatus !== 'listening' || pendingListeningTransition || socket.readyState !== WebSocket.OPEN) {
            return false;
        }
        applyStatusImmediate('thinking');
        socket.send(JSON.stringify({type: 'ask_question', data: {text}}));
        return true;
    }

    function pttStart() {
        if (stopping || pttActive) return false;
        if (!(active && captureMicrophone && micMode === 'push_to_talk' && pttReady)) return false;
        pttActive = true;
        resumeAudioCapture();
        return true;
    }

    function pttEnd() {
        if (!pttActive || !active || stopping) return;
        pttActive = false;
        audioWorklet.port.postMessage('finish');
        applyStatusImmediate('thinking');
    }

    return {
        start,
        stop,
        submitText,
        pttStart,
        pttEnd,
    };
}
