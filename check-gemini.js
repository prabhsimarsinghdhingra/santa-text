// Usage: put GEMINI_API_KEY in .env (or set it in the terminal), then run: node check-gemini.js
require('./loadenv');
// Usage:  set GEMINI_API_KEY=...   then   node check-gemini.js
const { discover } = require('./gemini-check');
(async () => {
  console.log('Checking your Gemini key...\n');
  const r = await discover();
  console.log(`Models listed for this key: ${r.totalListed}. Text models you can call: ${r.available.length}\n`);
  console.log('Tested (best candidates first):');
  for (const x of r.results) console.log(`  ${x.ok ? (x.fast ? '✅⚡' : '✅🐢') : '❌  '} ${x.model.padEnd(30)} ${String(x.ms).padStart(5)}ms  ${x.note}`);
  console.log(`  (⚡ = under ${r.fastMs}ms, good for texting. 🐢 = works but slow.)`);
  const untested = r.available.slice(r.results.length);
  if (untested.length) console.log(`\nNot tested (lower priority): ${untested.join(', ')}`);
  if (r.best) { const b = r.results.find((x) => x.model === r.best); console.log(`\n👉 Recommended: GEMINI_MODEL=${r.best}  (${b.ms}ms)\n   (the app also picks this automatically at startup if GEMINI_MODEL is empty)`); if (!b.fast) console.log(`⚠️  Even the best working model is slow (>${r.fastMs}ms). AI replies will take a few seconds; the bot still works.`); }
  else { console.log('\n⚠️  No model worked. Common causes: key invalid, free quota used up (wait a minute), or region/billing limits. See the notes above.'); process.exitCode = 1; }
})().catch((e) => { console.error('Error:', e.message); process.exit(1); });
