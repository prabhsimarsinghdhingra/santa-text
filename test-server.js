// Integration test: boots the real server; covers DB persistence, login, admin, rate limits, webhook signature.
const { spawn } = require('child_process'); const assert = require('assert'); const os = require('os'); const path = require('path'); const crypto = require('crypto'); const fs = require('fs');
const PORT = 3200 + Math.floor(Math.random() * 500); const base = `http://127.0.0.1:${PORT}`;
const DB_FILE = path.join(os.tmpdir(), `santa-${PORT}.db`); const env = { ...process.env, PORT, DB_FILE, DATA_FILE: DB_FILE + '.json', LINQ_WEBHOOK_SECRET: 's3cret', LINQ_SIGNING_SECRET: 'sig', ADMIN_TOKEN: 'adm', SESSION_SECRET: 'sess', PUBLIC_URL: base, LINQ_TOKEN: '', LINQ_FROM: '', DATABASE_URL: '' };
const fake = require('./fake-gemini'); let FK;
const start = () => spawn('node', ['--no-warnings', 'server.js'], { env, stdio: 'inherit' });
let srv;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (p, o = {}) => fetch(base + p, o);
const post = (p, b, h = {}) => J(p, { method: 'POST', body: JSON.stringify(b), headers: h });
const sim = async (id, text) => { await post('/api/sim', { id, text }); return (await (await J(`/api/sim?id=${id}`)).json()).msgs; };
const up = async () => { for (let i = 0; i < 60; i++) { try { if ((await J('/healthz')).ok) return; } catch (_) {} await sleep(100); } throw new Error('server did not start'); };
const run = async () => {
  FK = await fake(); env.GEMINI_API_KEY = 'k'; env.GEMINI_BASE = FK.url; env.AI_RPM = '100'; srv = start();
  await up();
  assert.equal((await J('/style.css')).headers.get('content-type').split(';')[0], 'text/css');
  for (const f of ['/', '/group.html', '/how.html', '/ideas.html', '/dashboard.html', '/admin.html']) assert.equal((await J(f)).status, 200, f);
  assert.equal((await J('/nope')).status, 404);

  // game flow
  const ids = ['userone1', 'usertwo2', 'userthree3'];
  let m = await sim(ids[0], 'NEW Party'); const code = m[0].text.match(/code: (\w{5})/)[1];
  await sim(ids[0], 'NAME Ann'); await sim(ids[1], `JOIN ${code} Bob`); await sim(ids[2], `JOIN ${code} Cy`);

  // organizer login via texted magic link, then draw from the dashboard
  assert.equal((await J('/api/me')).status, 401, 'needs login');
  m = await sim(ids[0], 'LOGIN'); const link = m.find((x) => /\/auth\?t=/.test(x.text)).text.match(/(http\S+)/)[1];
  const a = await fetch(link, { redirect: 'manual' }); assert.equal(a.status, 302); const cookie = a.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(link, { redirect: 'manual' })).headers.get('set-cookie'), null, 'link is one-use');
  const me = await (await J('/api/me', { headers: { cookie } })).json(); assert.equal(me.groups[0].members.length, 3);
  assert.equal((await post('/api/me/draw', { code }, { cookie })).status, 403, 'csrf header required');
  assert.equal((await post('/api/me/draw', { code }, { cookie, 'x-csrf': '1' })).status, 200);
  for (const id of ids) { const r = await (await J(`/api/sim?id=${id}`)).json(); assert(r.msgs.some((x) => /Santa for/.test(x.text)), 'match texted to ' + id); }
  assert.equal((await post('/api/me/draw', { code: 'ZZZZZ' }, { cookie, 'x-csrf': '1' })).status, 404);
  assert.equal((await J('/api/me', { headers: { cookie: cookie.slice(0, -3) + 'abc' } })).status, 401, 'tampered cookie');

  // natural-language routing through (fake) Gemini
  m = await sim('owner0001', 'NEW Later'); const code2 = m[0].text.match(/code: (\w{5})/)[1];
  m = await sim('nlu00001', `hey could you put me in the party with code ${code2}, thanks!`); assert(m.some((x) => /You're in/.test(x.text)), 'NLU joined the group');
  m = await sim('nlu00001', 'qwerty zzz'); assert(m.some((x) => /Try texting HELP/.test(x.text)), 'NLU hint reply');
  m = await sim('nlu00001', 'DRAW'); assert(m.some((x) => /Only the organizer/.test(x.text)), 'plain commands still bypass AI');
  // IDEAS and new organizer API actions
  m = await sim(ids[1], 'IDEAS'); assert(m.some((x) => /Ideas for/.test(x.text)), 'ideas reply');
  m = await sim(ids[1], 'POEM'); assert(m.some((x) => /Gift tag for/.test(x.text)), 'poem reply');
  assert.equal((await (await J(`/api/group?code=${code}`)).json()).ring, undefined, 'pairings hidden before reveal');
  assert.equal((await post('/api/me/nudge', { code }, { cookie, 'x-csrf': '1' })).status, 200);
  assert.equal((await post('/api/me/reveal', { code }, { cookie, 'x-csrf': '1' })).status, 200);
  const rv = await (await J('/api/sim?id=usertwo2')).json(); assert(rv.msgs.some((x) => /Reveal time/.test(x.text)), 'reveal delivered');
  const rg = (await (await J(`/api/group?code=${code}`)).json()).ring; assert.equal(rg.length, 3, 'ring after reveal'); assert(rg.every((x) => x.f !== x.t));
  // admin
  assert.equal((await J('/api/admin/overview')).status, 401);
  const ov = await (await J('/api/admin/overview', { headers: { 'x-admin-token': 'adm' } })).json();
  assert.equal(ov.groups.length, 2); assert(ov.ai.ok >= 3 && ov.ai.nlu >= 2, 'ai stats'); assert(!JSON.stringify(ov).includes('+sim'), 'no phone leak'); assert(['sqlite', 'json-file'].includes(ov.backend));

  // webhook: secret + HMAC signature
  const body = JSON.stringify({ data: { direction: 'inbound', chat_id: 'c1', sender_handle: { handle: '+15550001111' }, message: { parts: [{ type: 'text', value: 'HELP' }] } } });
  const sig = crypto.createHmac('sha256', 'sig').update(body).digest('hex');
  assert.equal((await J('/webhooks/linq', { method: 'POST', body })).status, 401, 'no secret');
  assert.equal((await J('/webhooks/linq?secret=s3cret', { method: 'POST', body })).status, 401, 'no signature');
  assert.equal((await J('/webhooks/linq?secret=s3cret', { method: 'POST', body, headers: { 'x-webhook-signature': 'sha256=' + sig } })).status, 200, 'valid signature');

  // persistence: restart and confirm data survived
  await sleep(600); srv.kill(); await sleep(400); srv = start(); await up();
  assert.equal((await (await J(`/api/group?code=${code}`)).json()).drawn, true, 'data survived restart');

  // rate limiting
  let got429 = false; for (let i = 0; i < 70; i++) { if ((await post('/api/sim', { id: 'spammer1', text: 'HELP' })).status === 429) { got429 = true; break; } }
  assert(got429, 'rate limit kicks in');
  console.log('server integration tests passed');
};
run().then(() => { FK.server.close(); srv.kill(); process.exit(0); }).catch((e) => { console.error('FAIL:', e.message); srv.kill(); process.exit(1); });
