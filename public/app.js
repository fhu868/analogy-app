const form = document.getElementById('form');
const situationEl = document.getElementById('situation');
const submitBtn = document.getElementById('submitBtn');
const errorEl = document.getElementById('error');
const loadingEl = document.getElementById('loading');
const resultsEl = document.getElementById('results');
const template = document.getElementById('resultTemplate');

let currentUtterance = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.error('Service worker registration failed:', err);
    });
  });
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

function renderResults(analogies) {
  resultsEl.innerHTML = '';
  analogies.forEach((a, i) => {
    const node = template.content.cloneNode(true);
    const card = node.querySelector('.card');
    node.querySelector('.card-title').textContent = a.title || `Analogy ${i + 1}`;
    node.querySelector('.card-text').textContent = a.text || '';

    const copyBtn = node.querySelector('.copyBtn');
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(a.text || '');
      copyBtn.textContent = 'Copied!';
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
      currentUtterance = utter;
      speakBtn.classList.add('active');
      speakBtn.textContent = '⏸ Stop';
      speechSynthesis.speak(utter);
    });

    const emailBtn = node.querySelector('.emailBtn');
    const emailForm = node.querySelector('.emailForm');
    const emailInput = node.querySelector('.emailInput');
    const emailStatus = node.querySelector('.emailStatus');
    const emailSend = node.querySelector('.emailSend');
    emailInput.value = localStorage.getItem('analogize_last_email') || '';
    emailBtn.addEventListener('click', () => {
      emailForm.hidden = !emailForm.hidden;
      if (!emailForm.hidden) emailInput.focus();
    });
    emailForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      emailSend.disabled = true;
      emailStatus.className = 'emailStatus';
      emailStatus.textContent = 'Sending...';
      try {
        const res = await fetch('/api/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: emailInput.value.trim(), title: a.title, text: a.text }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not send.');
        localStorage.setItem('analogize_last_email', emailInput.value.trim());
        emailStatus.textContent = 'Sent!';
      } catch (err) {
        emailStatus.className = 'emailStatus err';
        emailStatus.textContent = err.message;
      } finally {
        emailSend.disabled = false;
      }
    });

    resultsEl.appendChild(card);
  });
  resultsEl.hidden = false;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();
  stopSpeaking();
  resultsEl.hidden = true;

  const situation = situationEl.value.trim();
  if (!situation) {
    showError('Please describe a situation first.');
    return;
  }

  submitBtn.disabled = true;
  loadingEl.hidden = false;

  try {
    const res = await fetch('/api/analogize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ situation }),
    });
    const data = await res.json();

    if (!res.ok) {
      showError(data.error || 'Something went wrong. Please try again.');
      return;
    }

    if (!data.analogies || !data.analogies.length) {
      showError('No analogies could be generated. Try rephrasing your situation.');
      return;
    }

    renderResults(data.analogies);
  } catch (err) {
    showError('Network error. Please check your connection and try again.');
  } finally {
    submitBtn.disabled = false;
    loadingEl.hidden = true;
  }
});
