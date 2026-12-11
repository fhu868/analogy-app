const form = document.getElementById('form');
const situationEl = document.getElementById('situation');
const submitBtn = document.getElementById('submitBtn');
const errorEl = document.getElementById('error');
const loadingEl = document.getElementById('loading');
const resultsWrap = document.getElementById('resultsWrap');
const resultsEl = document.getElementById('results');
const template = document.getElementById('resultTemplate');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const setLabel = document.getElementById('setLabel');
const moreBtn = document.getElementById('moreBtn');
const emailAllBtn = document.getElementById('emailAllBtn');
const shareBtn = document.getElementById('shareBtn');
const gmailBtn = document.getElementById('gmailBtn');
const outlookBtn = document.getElementById('outlookBtn');

const STORAGE_KEY = 'analogize_state_v1';
const MAX_SETS = 15;

// state.sets: [{ situation, topic, analogies: [{title, text}] }]
let state = { sets: [], index: 0 };

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.error('Service worker registration failed:', err);
    });
  });
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch { /* storage full or unavailable; app still works */ }
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.sets) && saved.sets.length) {
      state = {
        sets: saved.sets,
        index: Math.min(Math.max(saved.index | 0, 0), saved.sets.length - 1),
      };
    }
  } catch { /* ignore corrupt data */ }
}

function showError(msg) {
  errorEl.textContent = msg;
  errorEl.hidden = false;
}

function clearError() {
  errorEl.hidden = true;
  errorEl.textContent = '';
}

function stopSpeaking() {
  speechSynthesis.cancel();
  document.querySelectorAll('.speakBtn.active').forEach(b => {
    b.classList.remove('active');
    b.textContent = '🔊 Listen';
  });
}

function setBusy(busy) {
  submitBtn.disabled = busy;
  moreBtn.disabled = busy;
  loadingEl.hidden = !busy;
}

function render() {
  stopSpeaking();
  const set = state.sets[state.index];
  if (!set) {
    resultsWrap.hidden = true;
    return;
  }

  resultsEl.innerHTML = '';
  set.analogies.forEach((a, i) => {
    const node = template.content.cloneNode(true);
    const card = node.querySelector('.card');
    node.querySelector('.card-title').textContent = a.title || `Analogy ${i + 1}`;
    node.querySelector('.card-text').textContent = a.text || '';

    const copyBtn = node.querySelector('.copyBtn');
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(a.text || '');
        copyBtn.textContent = 'Copied!';
      } catch {
        copyBtn.textContent = 'Copy failed';
      }
      setTimeout(() => (copyBtn.textContent = 'Copy'), 1500);
    });

    const speakBtn = node.querySelector('.speakBtn');
    speakBtn.addEventListener('click', () => {
      const isActive = speakBtn.classList.contains('active');
      stopSpeaking();
      if (isActive) return; // was playing, now stopped

      const utter = new SpeechSynthesisUtterance(a.text || '');
      utter.onend = () => {
        speakBtn.classList.remove('active');
        speakBtn.textContent = '🔊 Listen';
      };
      speakBtn.classList.add('active');
      speakBtn.textContent = '⏸ Stop';
      speechSynthesis.speak(utter);
    });

    resultsEl.appendChild(card);
  });

  setLabel.textContent = `Set ${state.index + 1} of ${state.sets.length}`;
  prevBtn.disabled = state.index === 0;
  nextBtn.disabled = state.index === state.sets.length - 1;
  updateEmailLink();
  resultsWrap.hidden = false;
}

async function fetchAnalogies(situation, avoid) {
  const res = await fetch('/api/analogize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ situation, avoid }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  if (!data.analogies || !data.analogies.length) {
    throw new Error('No analogies could be generated. Try rephrasing your situation.');
  }
  return data;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();

  const situation = situationEl.value.trim();
  if (!situation) {
    showError('Please describe a situation first.');
    return;
  }

  stopSpeaking();
  resultsWrap.hidden = true;
  setBusy(true);
  try {
    const data = await fetchAnalogies(situation, []);
    state = { sets: [{ situation, topic: data.topic || '', analogies: data.analogies }], index: 0 };
    saveState();
    render();
  } catch (err) {
    showError(err.message === 'Failed to fetch'
      ? 'Network error. Please check your connection and try again.'
      : err.message);
  } finally {
    setBusy(false);
  }
});

moreBtn.addEventListener('click', async () => {
  clearError();
  const current = state.sets[state.index];
  if (!current) return;

  // Avoid every analogy already shown for this same situation.
  const avoid = state.sets
    .filter(s => s.situation === current.situation)
    .flatMap(s => s.analogies.map(a => a.title));

  setBusy(true);
  try {
    const data = await fetchAnalogies(current.situation, avoid);
    state.sets.push({
      situation: current.situation,
      topic: current.topic || data.topic || '',
      analogies: data.analogies,
    });
    if (state.sets.length > MAX_SETS) state.sets.shift();
    state.index = state.sets.length - 1;
    saveState();
    render();
  } catch (err) {
    showError(err.message === 'Failed to fetch'
      ? 'Network error. Please check your connection and try again.'
      : err.message);
  } finally {
    setBusy(false);
  }
});

prevBtn.addEventListener('click', () => {
  if (state.index > 0) {
    state.index--;
    saveState();
    render();
  }
});

nextBtn.addEventListener('click', () => {
  if (state.index < state.sets.length - 1) {
    state.index++;
    saveState();
    render();
  }
});

// Builds the email for the set currently shown.
function buildEmail(set, maxSituation) {
  const topic = set.topic || set.situation.split(/\s+/).slice(0, 5).join(' ');
  const situation = set.situation.length > maxSituation
    ? set.situation.slice(0, maxSituation).trimEnd() + '…'
    : set.situation;
  const body = [
    'BUSINESS SITUATION',
    situation,
    '',
    ...set.analogies.flatMap((a, i) => [`ANALOGY ${i + 1}: ${a.title}`, a.text, '']),
    '— Made with Analogize',
  ].join('\n');
  return { subject: `Analogize: ${topic}`, body };
}

// A real mailto: link (kept up to date) opens the device's own mail app and
// works inside an installed phone app, where script-driven navigation may not.
// Very long situations are shortened to keep the link within mail-app limits.
function updateEmailLink() {
  const set = state.sets[state.index];
  if (!set) return;
  const { subject, body } = buildEmail(set, 600);
  const s = encodeURIComponent(subject);
  const b = encodeURIComponent(body);
  emailAllBtn.href = `mailto:?subject=${s}&body=${b}`;
  gmailBtn.href = `https://mail.google.com/mail/?view=cm&fs=1&su=${s}&body=${b}`;
  outlookBtn.href = `https://outlook.live.com/mail/0/deeplink/compose?subject=${s}&body=${b}`;
}

// Desktops often have no default mail program, so offer web-mail links there.
// Phones (touch, coarse pointer) use their own mail app via the button above.
if (window.matchMedia('(pointer: fine)').matches) {
  gmailBtn.hidden = false;
  outlookBtn.hidden = false;
}

// Share sheet lets the user pick any app (Gmail, Outlook, Messages...), full text.
if (navigator.share) {
  shareBtn.hidden = false;
  shareBtn.addEventListener('click', async () => {
    const set = state.sets[state.index];
    if (!set) return;
    const { subject, body } = buildEmail(set, 4000);
    try {
      await navigator.share({ title: subject, text: `${subject}\n\n${body}` });
    } catch { /* user cancelled */ }
  });
}

// Share the app link itself (native share sheet, else copy to clipboard).
const shareAppBtn = document.getElementById('shareAppBtn');
const shareAppStatus = document.getElementById('shareAppStatus');
const installTip = document.getElementById('installTip');

// Already running as an installed app: no need for install instructions.
if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
  installTip.hidden = true;
}

shareAppBtn.addEventListener('click', async () => {
  const url = location.origin + '/';
  const text = 'Analogize turns complex work situations into everyday analogies anyone can understand.';
  shareAppStatus.textContent = '';
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Analogize', text, url });
    } catch { /* user cancelled */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    shareAppStatus.textContent = 'Link copied. Paste it into a message or email.';
  } catch {
    shareAppStatus.textContent = url;
  }
});

loadState();
if (state.sets.length) {
  situationEl.value = state.sets[state.index].situation;
  render();
}
