import {createConversation} from './conversation_engine.js';

const $ = selector => document.querySelector(selector);
const session = $('#session');
const talk = $('#talk');
const message = $('#message');
const log = $('#log');
const notice = $('#notice');
const modes = $('fieldset');
const mode = () => $(':checked').value;
let conversation;
let listening = false;
let held = false;

function hint() {
    $('#hint').textContent = {
        hands_free: 'Speak naturally. Pause to let the avatar respond.',
        push_to_talk: 'Hold the talk button or Space while speaking. Release to send.',
        text: 'Type a message to hear it spoken. No microphone required.',
    }[mode()];
}

function updateSend() {
    $('#send').disabled = !listening || held || !message.value.trim();
}

function status(state) {
    listening = state === 'listening';
    const ready = mode() === 'hands_free' ? 'Listening' : 'Ready';
    $('#status').textContent = {
        offline: 'Offline', connecting: 'Connecting…', listening: ready,
        thinking: 'Thinking…', speaking: 'Speaking', stopping: 'Ending…',
    }[state];
    $('#status').classList.toggle('live', listening || state === 'speaking');
    updateSend();
}

function turn({role, text}) {
    const row = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = role === 'user' ? 'You' : 'Avatar';
    row.append(name, text);
    log.append(row);
    log.scrollTop = log.scrollHeight;
    $('#clear').disabled = false;
}

function clearLog() {
    log.replaceChildren();
    $('#clear').disabled = true;
}

function ended() {
    conversation = null;
    held = false;
    session.disabled = modes.disabled = false;
    session.classList.remove('running');
    session.textContent = 'Start session';
    talk.hidden = talk.disabled = message.disabled = true;
    message.value = '';
    status('offline');
}

session.onclick = () => {
    if (conversation) {
        session.disabled = talk.disabled = true;
        status('stopping');
        conversation.stop();
        return;
    }
    clearLog();
    notice.textContent = '';
    modes.disabled = true;
    session.textContent = 'End session';
    session.classList.add('running');
    talk.hidden = mode() !== 'push_to_talk';
    const url = new URL('/ws', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    conversation = createConversation({
        video: $('video'), url, micMode: mode(),
        on: {
            connecting: () => status('connecting'),
            ready: () => { message.disabled = false; },
            status, turn, ended,
            error: text => { notice.textContent = text; },
            noSpeech: () => { notice.textContent = 'No speech detected. Try holding the button longer.'; },
            pttReady: ready => { talk.disabled = !ready; },
            micState: open => {
                if (mode() !== 'push_to_talk') return;
                held = open;
                talk.classList.toggle('pressed', open);
                talk.textContent = open ? 'Release to send' : 'Hold to talk';
                if (open) {
                    notice.textContent = '';
                    $('#status').textContent = 'Listening';
                }
                updateSend();
            },
        },
    });
    conversation.start();
};

modes.onchange = hint;
$('#clear').onclick = clearLog;
message.oninput = updateSend;
$('form').onsubmit = event => {
    event.preventDefault();
    if (conversation?.submitText(message.value)) {
        message.value = '';
        notice.textContent = '';
        updateSend();
    }
};

talk.onpointerdown = event => {
    if (event.isPrimary && event.button === 0 && conversation?.pttStart()) {
        talk.setPointerCapture(event.pointerId);
    }
};
function release() { conversation?.pttEnd(); }
talk.onpointerup = talk.onpointercancel = talk.onlostpointercapture = release;
talk.oncontextmenu = event => event.preventDefault();
window.addEventListener('keydown', event => {
    if (event.code !== 'Space' || event.target === message || talk.hidden || !conversation) return;
    event.preventDefault();
    if (!event.repeat) conversation.pttStart();
});
window.addEventListener('keyup', event => {
    if (event.code === 'Space') release();
});
window.addEventListener('blur', release);
window.addEventListener('pagehide', () => conversation?.stop());

try {
    const config = await (await fetch('/config')).json();
    $('#avatar').textContent = config.avatar.replaceAll('_', ' ');
    $('#language').textContent = config.language.toUpperCase();
    if (config.avatar !== 'mexican_woman') $('video').removeAttribute('poster');
    if (!config.voice) {
        $('[value=text]').checked = true;
        for (const radio of modes.querySelectorAll('input:not(:checked)')) radio.disabled = true;
        notice.textContent = 'Add DEEPGRAM_API_KEY in .env and restart to enable voice.';
    }
    hint();
    modes.disabled = false;
    session.disabled = !config.configured;
    if (!config.configured) notice.textContent = 'Set AVATARTALK_API_KEY in .env and restart. Add DEEPGRAM_API_KEY for voice.';
} catch {
    notice.textContent = 'Could not load the demo settings. Reload to try again.';
}
