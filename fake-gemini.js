// Local stand-in for the Gemini API so tests need no key or network.
const http = require('http');
module.exports = () => { const st = { calls: 0, last: null, delay: 0, status: 200, bad: false, modelStatus: {}, modelDelay: {} };
  const LIST = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-1.5-flash-001', 'gemini-2.5-pro', 'gemini-live-2.5-flash', 'gemini-embedding-001'];
  const server = http.createServer((req, res) => { if (req.method === 'GET' && req.url.startsWith('/v1beta/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ models: LIST.map((n) => ({ name: 'models/' + n, supportedGenerationMethods: n.includes('embedding') ? ['embedContent'] : ['generateContent'] })) })); }
    const model = (/models\/([^:]+):/.exec(req.url) || [])[1]; let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    st.calls++; const body = JSON.parse(b || '{}'); st.last = body; const sys = body.systemInstruction.parts[0].text, user = body.contents[0].parts[0].text;
    const send = () => { if (st.rejectBudget && body.generationConfig.thinkingConfig && 'thinkingBudget' in body.generationConfig.thinkingConfig) { res.writeHead(400); return res.end('{}'); } const code = st.modelStatus[model] || st.status; if (code !== 200) { res.writeHead(code); return res.end('{}'); }
      let text;
      if (sys.includes('health check')) text = JSON.stringify({ ok: true });
      else if (sys.includes('gift advisor')) text = st.bad ? JSON.stringify({ gifts: 'nope' }) : JSON.stringify({ gifts: [1, 2, 3, 4, 5].map((i) => ({ gift: 'Gift ' + i, why: 'Because ' + i, approx_price: '₹' + i * 100 })) });
      else if (sys.includes('casual text')) { const m = /code (\w{5})/i.exec(user); text = JSON.stringify(m ? { command: `JOIN ${m[1].toUpperCase()} Zed`, reply: '' } : { command: '', reply: 'Try texting HELP' }); }
      else text = 'Line one\nLine two\nLine three\nLine four\nLine five';
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] })); };
    const dl = st.modelDelay[model] || st.delay; dl ? setTimeout(send, dl) : send(); }); });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, st, url: 'http://127.0.0.1:' + server.address().port }))); };
