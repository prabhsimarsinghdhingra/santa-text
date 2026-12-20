require('./loadenv');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const store = require('./store'); const { db, save } = store;
const { handle } = require('./bot'); const ai = require('./ai'); const { discover } = require('./gemini-check'); const linq = require('./linq');
const PORT = process.env.PORT || 3000;
const E = process.env;
const SESSION_SECRET = E.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!E.SESSION_SECRET) console.warn('SESSION_SECRET not set: logins reset on every restart.');
const sims = {}, chats = {}, events = [], started = Date.now();
const log = (type, info) => { events.push({ t: Date.now(), type, info: info || '' }); if (events.length > 100) events.shift(); };

// ---- rate limiting (sliding window, in memory) ----
const hits = new Map();
const limited = (key, max, ms) => { const n = Date.now(); const a = (hits.get(key) || []).filter((x) => n - x < ms); a.push(n); hits.set(key, a); return a.length > max; };
setInterval(() => { const n = Date.now(); for (const [k, a] of hits) if (!a.some((x) => n - x < 120000)) hits.delete(k); }, 60000).unref();
const ip = (req) => (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

// ---- security helpers ----
const eq = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const sign = (s) => crypto.createHmac('sha256', SESSION_SECRET).update(s).digest('base64url');
const mkSession = (phone) => { const p = Buffer.from(JSON.stringify({ p: phone, e: Date.now() + 7 * 864e5 })).toString('base64url'); return p + '.' + sign(p); };
function session(req) {
  const m = /(?:^|; )st=([^;]+)/.exec(req.headers.cookie || ''); if (!m) return null;
  const [p, s] = m[1].split('.'); if (!p || !s || !eq(s, sign(p))) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url')); return o.e > Date.now() ? o.p : null; } catch { return null; }
}
// Linq webhook signature: HMAC-SHA256 of the raw body with LINQ_SIGNING_SECRET. Header name configurable.
function validSignature(req, raw) {
  if (!E.LINQ_SIGNING_SECRET) return true;
  const hdr = (E.LINQ_SIGNATURE_HEADER || 'x-webhook-signature').toLowerCase();
  const got = String(req.headers[hdr] || req.headers['x-linq-signature'] || '').replace(/^sha256=/, '');
  if (!got) return false;
  const mac = (enc) => crypto.createHmac('sha256', E.LINQ_SIGNING_SECRET).update(raw).digest(enc);
  const hex = mac('hex'), b64 = mac('base64');
  return eq(got, hex) || eq(got, b64);
}

async function respond(phone, text, viaAI) {
  const m = /^(ideas|poem)\b\s*(.*)$/i.exec(text.trim());
  if (m) { // AI commands (async)
    const u = db.users[phone], g = u && u.groupId && db.groups[u.groupId];
    if (!g || !g.drawn) return deliver([{ to: phone, text: 'AI ideas unlock after names are drawn 🎲' }]);
    if (limited('ideas:' + phone, 8, 3600000)) return deliver([{ to: phone, text: 'That is 8 AI requests this hour, try again later 🎅' }]);
    const r = db.users[g.pairs[phone]] || {}; const args = { name: r.name || 'your giftee', wish: r.wish, budget: g.budget, qa: r.qa, style: m[2] };
    return deliver([{ to: phone, text: m[1].toLowerCase() === 'poem' ? await ai.poem(args) : await ai.ideas(args) }]);
  }
  const out = handle(db, phone, text);
  if (out.unknown && !viaAI && E.GEMINI_API_KEY && !limited('nlu:' + phone, 12, 3600000)) { // natural language -> safe command
    const u = db.users[phone] || {}, g = u.groupId && db.groups[u.groupId];
    const r = await ai.interpret(text, { inGroup: !!g, groupName: g ? g.name : null, drawn: !!(g && g.drawn), hasName: !!u.name });
    if (r && r.command) { log('nlu', r.command.split(' ')[0]); return respond(phone, r.command, true); }
    if (r && r.reply) return deliver([{ to: phone, text: r.reply }]);
  }
  return deliver(out);
}
async function deliver(msgs) {
  for (const m of msgs) {
    if (!m.force && db.users[m.to] && db.users[m.to].optOut) continue;
    db.stats.messagesOut++; log('out');
    if (m.to.startsWith('+sim')) { (sims[m.to] = sims[m.to] || []).push({ text: m.text, t: Date.now() }); continue; }
    try { await linq.sendText(m.to, m.text, chats[m.to], m.fx); } catch (e) { console.error('send failed:', e.message); }
  }
  save();
}
const readRaw = (req) => new Promise((r) => { let s = ''; req.on('data', (c) => { s += c; if (s.length > 1e6) req.destroy(); }); req.on('end', () => r(s)); });
const parse = (s) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
const json = (res, code, obj, h) => { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json' }, h)); res.end(JSON.stringify(obj)); };
const last4 = (p) => '••' + String(p).slice(-4);
const ownerGroups = (phone) => Object.values(db.groups).filter((g) => g.owner === phone).map((g) => ({ code: g.code, name: g.name, drawn: g.drawn, budget: g.budget || '', date: g.date || '', members: g.members.map((p, i) => ({ i, name: (db.users[p] && db.users[p].name) || 'Someone', wish: (db.users[p] && db.users[p].wish) || '', owner: p === g.owner })) }));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const P = url.pathname;
  try {
    if (limited('ip:' + ip(req), 240, 60000)) return json(res, 429, { error: 'slow down' });
    if (req.method === 'POST' && P === '/webhooks/linq') {
      if (E.LINQ_WEBHOOK_SECRET && !eq(url.searchParams.get('secret') || '', E.LINQ_WEBHOOK_SECRET)) return json(res, 401, { error: 'bad secret' });
      const raw = await readRaw(req);
      if (!validSignature(req, raw)) { log('bad-signature'); return json(res, 401, { error: 'bad signature' }); }
      json(res, 200, { ok: true });
      const inbound = linq.parseInbound(parse(raw));
      if (!inbound) { console.log('ignored webhook:', raw.slice(0, 400)); return; }
      if (limited('ph:' + inbound.from, 20, 60000)) { log('rate-limited'); if (!limited('ph-warn:' + inbound.from, 1, 60000)) await deliver([{ to: inbound.from, text: 'Whoa, slow down 🎅 Try again in a minute.' }]); return; }
      if (inbound.chatId) chats[inbound.from] = inbound.chatId;
      db.stats.messagesIn++; log('in');
      return await respond(inbound.from, inbound.text);
    }
    if (P === '/api/sim') {
      if (limited('sim:' + ip(req), 60, 60000)) return json(res, 429, { error: 'slow down' });
      if (req.method === 'POST') {
        const { id, text } = parse(await readRaw(req));
        if (!/^[a-z0-9]{4,20}$/.test(id || '')) return json(res, 400, { error: 'bad id' });
        db.stats.messagesIn++; log('in', 'sim');
        await respond('+sim' + id, String(text || '').slice(0, 500));
        return json(res, 200, { ok: true });
      }
      const phone = '+sim' + url.searchParams.get('id'); const msgs = sims[phone] || []; sims[phone] = [];
      return json(res, 200, { msgs });
    }
    // ---- organizer login (magic link texted by the bot) ----
    if (P === '/auth') {
      if (limited('auth:' + ip(req), 10, 60000)) return json(res, 429, { error: 'slow down' });
      const t = (db.tokens || {})[url.searchParams.get('t')];
      if (!t || t.exp < Date.now()) { res.writeHead(302, { Location: '/dashboard.html?expired=1' }); return res.end(); }
      delete db.tokens[url.searchParams.get('t')]; save(); log('login');
      res.writeHead(302, { Location: '/dashboard.html', 'Set-Cookie': `st=${mkSession(t.phone)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${E.PUBLIC_URL && E.PUBLIC_URL.startsWith('https') ? '; Secure' : ''}` });
      return res.end();
    }
    if (P.startsWith('/api/me')) {
      const phone = session(req); if (!phone) return json(res, 401, { error: 'login' });
      if (req.method === 'GET' && P === '/api/me') return json(res, 200, { name: (db.users[phone] || {}).name || null, groups: ownerGroups(phone) });
      if (req.method !== 'POST' || req.headers['x-csrf'] !== '1') return json(res, 403, { error: 'csrf' });
      if (P === '/api/me/logout') return json(res, 200, { ok: true }, { 'Set-Cookie': 'st=; Path=/; Max-Age=0' });
      const b = parse(await readRaw(req)); const g = db.groups[String(b.code || '').toUpperCase()];
      if (!g || g.owner !== phone) return json(res, 404, { error: 'not your group' });
      if (P === '/api/me/draw') { if (g.drawn || g.members.length < 3) return json(res, 400, { error: 'cannot draw' }); await deliver(handle(db, phone, 'DRAW')); return json(res, 200, { ok: true }); }
      if (P === '/api/me/reveal' || P === '/api/me/nudge') { await deliver(handle(db, phone, P.endsWith('reveal') ? 'REVEAL' : 'NUDGE')); return json(res, 200, { ok: true }); }
      if (P === '/api/me/remove') { const m = g.members[b.i]; if (g.drawn || !m || m === phone) return json(res, 400, { error: 'cannot remove' }); g.members.splice(b.i, 1); if (db.users[m]) db.users[m].groupId = null; save(); return json(res, 200, { ok: true }); }
      if (P === '/api/me/delete') { g.members.forEach((m) => { if (db.users[m]) db.users[m].groupId = null; }); delete db.groups[g.code]; save(); return json(res, 200, { ok: true }); }
    }
    // ---- admin ----
    if (P.startsWith('/api/admin')) {
      if (limited('adm:' + ip(req), 20, 60000)) return json(res, 429, { error: 'slow down' });
      if (!E.ADMIN_TOKEN || !eq(req.headers['x-admin-token'] || '', E.ADMIN_TOKEN)) return json(res, 401, { error: 'admin token' });
      if (P === '/api/admin/overview') return json(res, 200, { backend: store.name(), uptimeMin: Math.round((Date.now() - started) / 60000), stats: db.stats, ai: Object.assign({ model: ai.model() }, ai.stats, { avgMs: ai.stats.ok ? Math.round(ai.stats.ms / ai.stats.ok) : 0 }), users: Object.keys(db.users).length, groups: Object.values(db.groups).map((g) => ({ code: g.code, name: g.name, owner: last4(g.owner), count: g.members.length, drawn: g.drawn, createdAt: g.createdAt })), events: events.slice(-40).reverse() });
      if (P === '/api/admin/gemini-scan' && req.method === 'POST' && req.headers['x-csrf'] === '1') {
        if (limited('scan', 3, 60000)) return json(res, 429, { error: 'wait a minute' });
        try { const r = await discover(undefined, { max: 6 }); if (r.best && !E.GEMINI_MODEL) ai.setModel(r.best); return json(res, 200, Object.assign(r, { active: ai.model(), pinned: !!E.GEMINI_MODEL })); } catch (e) { return json(res, 200, { error: e.message }); }
      }
      if (P === '/api/admin/delete' && req.method === 'POST' && req.headers['x-csrf'] === '1') { const b = parse(await readRaw(req)); const g = db.groups[b.code]; if (!g) return json(res, 404, { error: 'nf' }); g.members.forEach((m) => { if (db.users[m]) db.users[m].groupId = null; }); delete db.groups[b.code]; save(); log('admin-delete', b.code); return json(res, 200, { ok: true }); }
      return json(res, 404, { error: 'nf' });
    }
    if (P === '/api/stats') return json(res, 200, { groups: Object.keys(db.groups).length, people: Object.keys(db.users).length, drawn: Object.values(db.groups).filter((g) => g.drawn).length, number: E.PUBLIC_NUMBER_DISPLAY || null, sms: E.LINQ_FROM || null, live: !!E.LINQ_TOKEN });
    if (P === '/api/group') {
      const g = db.groups[(url.searchParams.get('code') || '').toUpperCase()]; if (!g) return json(res, 404, { error: 'not found' });
      return json(res, 200, { code: g.code, name: g.name, count: g.members.length, drawn: g.drawn, members: g.members.map((p) => (db.users[p] && db.users[p].name) || 'Someone'), sms: E.LINQ_FROM || null, ring: g.revealed ? g.members.map((p, i) => ({ f: i, t: g.members.indexOf(g.pairs[p]) })) : undefined });
    }
    if (P === '/healthz') return json(res, 200, { ok: true, db: store.name() });
    const file = path.join(__dirname, 'public', P === '/' ? 'index.html' : P.replace(/\.\./g, ''));
    fs.readFile(file, (e, data) => {
      if (e) { res.writeHead(404); return res.end('not found'); }
      const T = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
      res.writeHead(200, { 'Content-Type': (T[path.extname(file)] || 'text/plain') + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' }); res.end(data);
    });
  } catch (e) { console.error(e); if (!res.headersSent) json(res, 500, { error: 'server' }); }
});
store.init().then(() => server.listen(PORT, () => {
  console.log(`Santa Text on :${PORT} (db: ${store.name()})`);
  if (E.GEMINI_API_KEY && !E.GEMINI_MODEL) discover().then((r) => { if (r.best) { ai.setModel(r.best); console.log('Gemini model auto-selected:', r.best); } else console.warn('No working Gemini model found; AI will use fallbacks. Run: node check-gemini.js'); }).catch((e) => console.warn('Gemini scan failed:', e.message));
}));
process.on('SIGTERM', async () => { await store.flush().catch(() => {}); process.exit(0); });
