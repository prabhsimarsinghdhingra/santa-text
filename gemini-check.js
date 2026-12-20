// Finds which Gemini models your key can list AND actually call with the features this app uses
// (system prompt + JSON schema output). Used by check-gemini.js, the admin page and startup auto-pick.
const E = process.env;
const base = () => E.GEMINI_BASE || 'https://generativelanguage.googleapis.com';
const EXCLUDE = /embed|imagen|image|tts|audio|live|aqa|learnlm|veo|robotics|computer-use|native|omni|transcribe|banana|customtools|gemini-4-|helium|argon|carbon|hydrogen|neon/i;
const FAST_MS = () => +E.AI_FAST_MS || 4000;
const THINK = [{ thinkingBudget: 0 }, { thinkingLevel: 'low' }, null], THINK_NOTE = ['thinking off', 'low thinking', 'default thinking'];
const isText = (n) => /^gemini-/.test(n) && !EXCLUDE.test(n);
function score(n) { // prefer newer, stable, fast "flash" models (free-tier friendly)
  const v = parseFloat((/gemini-(\d+(?:\.\d+)?)/.exec(n) || [])[1] || 0);
  return (/flash/.test(n) ? 30 : /pro/.test(n) ? 15 : 0) + (/lite/.test(n) ? -8 : 0) + (/preview|exp|thinking/.test(n) ? -10 : 0) + v * 5;
}
async function listModels(key) {
  const out = []; let tok = '';
  for (let i = 0; i < 5; i++) {
    const r = await fetch(`${base()}/v1beta/models?pageSize=200${tok ? '&pageToken=' + tok : ''}`, { headers: { 'x-goog-api-key': key } });
    if (!r.ok) throw new Error(`Listing models failed: HTTP ${r.status}${r.status === 400 || r.status === 403 ? ' (check that the API key is valid)' : ''}`);
    const d = await r.json(); out.push(...(d.models || [])); tok = d.nextPageToken; if (!tok) break;
  }
  return out;
}
async function probe(key, model) {
  const url = `${base()}/v1beta/models/${model}:generateContent`; const t0 = Date.now();
  const mk = (th) => ({ systemInstruction: { parts: [{ text: 'You are a health check. Reply only with the requested JSON.' }] }, contents: [{ role: 'user', parts: [{ text: 'Return {"ok": true}' }] }],
    generationConfig: Object.assign({ temperature: 0, maxOutputTokens: 50, responseMimeType: 'application/json', responseSchema: { type: 'OBJECT', properties: { ok: { type: 'BOOLEAN' } }, required: ['ok'] } }, th ? { thinkingConfig: th } : {}) });
  for (let vi = 0; vi < THINK.length; vi++) {
    try {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), +E.PROBE_TIMEOUT_MS || 8000);
      const r = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(mk(THINK[vi])) }).finally(() => clearTimeout(to));
      if (r.status === 400 && vi < THINK.length - 1) continue; // this model wants a different thinking setting
      const ms = Date.now() - t0;
      if (r.status === 429) return { model, ok: false, status: 429, ms, note: 'exists but quota/rate-limited on this key' };
      if (r.status === 404) return { model, ok: false, status: 404, ms, note: 'not available to this key' };
      if (r.status === 403) return { model, ok: false, status: 403, ms, note: 'no permission' };
      if (!r.ok) return { model, ok: false, status: r.status, ms, note: 'request rejected' };
      const d = await r.json(); const txt = ((((d.candidates || [])[0] || {}).content || {}).parts || []).map((p) => p.text || '').join('');
      let okJson = false; try { okJson = JSON.parse(txt).ok === true; } catch (_) {}
      return { model, ok: okJson, status: 200, ms, fast: ms <= FAST_MS(), think: vi, note: okJson ? `works with structured output (${THINK_NOTE[vi]})` : 'answered, but not valid structured JSON' };
    } catch (e) { return { model, ok: false, status: 0, ms: Date.now() - t0, note: e.name === 'AbortError' ? 'timed out (too slow)' : 'network error' }; }
  }
}
// Best = highest-ranked model that works AND is fast enough for texting; otherwise the fastest one that works.
function pickBest(results) {
  const ok = results.filter((r) => r.ok); if (!ok.length) return null;
  const fast = ok.filter((r) => r.ms <= FAST_MS());
  return (fast.length ? fast.sort((a, b) => score(b.model) - score(a.model)) : ok.sort((a, b) => a.ms - b.ms))[0].model;
}
async function discover(key = E.GEMINI_API_KEY, { max = 8 } = {}) {
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const models = await listModels(key);
  const available = models.filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, '')).filter(isText).sort((a, b) => score(b) - score(a));
  const first = available.slice(0, 5); const cands = first.concat(available.filter((n) => /lite|latest/.test(n) && !first.includes(n)).slice(0, max - 5));
  const results = [];
  for (const m of cands.slice(0, max)) { results.push(await probe(key, m)); if (results.filter((r) => r.ok && r.ms <= FAST_MS()).length >= 2) break; }
  return { totalListed: models.length, available, results, best: pickBest(results), fastMs: FAST_MS() };
}
module.exports = { discover, listModels, probe, score, isText, pickBest };