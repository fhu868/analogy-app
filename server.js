require('dotenv').config();
const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
const PORT = process.env.PORT || 3000;

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

app.use(express.json());
app.use(express.static('public'));

// Simple per-IP rate limiting to control API cost
const RATE_WINDOW_MS = 60 * 1000;
const requestLog = new Map();
const emailLog = new Map();

function makeLimiter(store, limit) {
  return (ip) => {
    const now = Date.now();
    const entries = (store.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
    entries.push(now);
    store.set(ip, entries);
    return entries.length > limit;
  };
}

const isRateLimited = makeLimiter(requestLog, 10);
// Emails are stricter: an open "send email" endpoint is a spam-relay target.
const isEmailRateLimited = makeLimiter(emailLog, 3);

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

app.post('/api/email', async (req, res) => {
  if (isEmailRateLimited(req.ip)) {
    return res.status(429).json({ error: 'Too many emails sent. Please wait a minute and try again.' });
  }
  if (!process.env.RESEND_API_KEY) {
    return res.status(503).json({ error: 'Email is not configured yet.' });
  }

  const { to, title, text } = req.body || {};
  if (typeof to !== 'string' || !EMAIL_RE.test(to.trim()) || to.length > 254) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (typeof text !== 'string' || !text.trim() || text.length > 2000) {
    return res.status(400).json({ error: 'Nothing to send.' });
  }
  const safeTitle = typeof title === 'string' ? title.slice(0, 120) : 'Your analogy';

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'Analogize <onboarding@resend.dev>',
        to: [to.trim()],
        subject: `Analogy: ${safeTitle}`,
        text: `${safeTitle}\n\n${text}\n\n— Made with Analogize`,
        html: `<h2>${escapeHtml(safeTitle)}</h2><p style="font-size:16px;line-height:1.5">${escapeHtml(text)}</p><p style="color:#888">— Made with Analogize</p>`,
      }),
    });
    if (!r.ok) {
      console.error('Resend error', r.status, await r.text());
      return res.status(502).json({ error: 'Could not send the email. Please try again.' });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not send the email. Please try again.' });
  }
});

app.post('/api/analogize', async (req, res) => {
  const ip = req.ip;
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
  }

  const { situation } = req.body;
  if (!situation || typeof situation !== 'string' || !situation.trim()) {
    return res.status(400).json({ error: 'Please describe a situation first.' });
  }
  if (situation.length > 4000) {
    return res.status(400).json({ error: 'Description is too long (max 4000 characters).' });
  }

  try {
    const message = await anthropic.messages.create({
      model: 'claude-sonnet-4-5',
      max_tokens: 1024,
      system: `You translate complex business or occupational situations into simple, relatable everyday-life analogies that any consumer can understand. For each situation, produce exactly 3 distinct analogies. Each analogy should be 2-4 sentences: state the analogy clearly, then briefly map it back to the original situation. Respond ONLY with valid JSON in this exact shape, no markdown, no commentary:
{"analogies": [{"title": "short label", "text": "the analogy"}, {"title": "...", "text": "..."}, {"title": "...", "text": "..."}]}`,
      messages: [{ role: 'user', content: situation.trim() }],
    });

    const raw = message.content[0]?.text || '';
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      const match = raw.match(/\{[\s\S]*\}/);
      parsed = match ? JSON.parse(match[0]) : null;
    }

    if (!parsed || !Array.isArray(parsed.analogies)) {
      throw new Error('Could not parse model response');
    }

    res.json({ analogies: parsed.analogies.slice(0, 3) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong generating analogies. Please try again.' });
  }
});

app.listen(PORT, () => console.log(`Analogy app running on http://localhost:${PORT}`));
