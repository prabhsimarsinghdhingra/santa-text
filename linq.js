// Thin Linq Partner API v3 client + defensive webhook parsing.
const BASE = 'https://api.linqapp.com/api/partner/v3';
const TOKEN = process.env.LINQ_TOKEN;
const FROM = process.env.LINQ_FROM;

async function sendText(to, text, chatId, fx) {
  if (!TOKEN) return { mock: true };
  // Preferred: reply inside the existing chat (works with the inbound-first sandbox).
  if (chatId) {
    // Screen effects are best-effort (LINQ_EFFECTS=on): if Linq rejects the effect field we resend plain.
    const send = (withFx) => fetch(`${BASE}/chats/${chatId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ parts: [{ type: 'text', value: text }] }, withFx ? { effect: { type: 'screen', name: fx } } : {})),
    });
    let r = await send(!!fx && process.env.LINQ_EFFECTS === 'on');
    if (!r.ok && fx && process.env.LINQ_EFFECTS === 'on') r = await send(false);
    if (r.ok) return r.json();
    console.error('chat reply failed', r.status, (await r.text()).slice(0, 200));
  }
  if (!FROM) return { mock: true };
  const res = await fetch(`${BASE}/chats`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], message: { parts: [{ type: 'text', value: text }] } }),
  });
  if (!res.ok) throw new Error(`Linq ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

// Webhook payload shapes vary by version; try the likely paths and log if none match.
function parseInbound(body) {
  const d = (body && (body.data || body)) || {};
  const msg = d.message || d;
  const direction = String(d.direction || msg.direction || '').toLowerCase();
  if (direction === 'outbound' || d.is_from_me === true) return null;
  const from =
    (d.sender_handle && d.sender_handle.handle) || (msg.sender_handle && msg.sender_handle.handle) ||
    (d.from && (d.from.handle || d.from)) || (msg.from && (msg.from.handle || msg.from)) || d.sender || null;
  const parts = msg.parts || d.parts || [];
  let text = typeof msg.text === 'string' ? msg.text : typeof msg.body === 'string' ? msg.body : '';
  if (!text) text = parts.filter((p) => p.type === 'text').map((p) => p.value || p.text || '').join(' ');
  const chatId = d.chat_id || (d.chat && d.chat.id) || msg.chat_id || null;
  if (!from || typeof from !== 'string' || !text) return null;
  if (FROM && from === FROM) return null;
  return { from, text, chatId };
}

module.exports = { sendText, parseInbound };
