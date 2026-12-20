const assert = require('assert');
const { handle, derangement } = require('./bot');
const db = { users: {}, groups: {}, stats: {} };
const ppl = ['+11','+12','+13','+14','+15'];
let out = handle(db, ppl[0], 'NAME Ann'); 
out = handle(db, ppl[0], 'NEW Test');
const c = Object.keys(db.groups)[0];
ppl.slice(1).forEach((p,i)=>handle(db,p,`JOIN ${c.toLowerCase()} P${i}`));
handle(db, ppl[1], 'WISH socks');
assert.equal(handle(db, ppl[1], 'DRAW')[0].text, 'Only the organizer can draw.');
out = handle(db, ppl[0], 'DRAW');
assert.equal(out.length, 5);
const g = db.groups[c];
ppl.forEach(p => { assert.notEqual(g.pairs[p], p); });
assert.equal(new Set(Object.values(g.pairs)).size, 5);
out = handle(db, ppl[0], 'ASK favorite color?');
assert.equal(out[0].to, g.pairs[ppl[0]]);
assert(!out[0].text.includes('Ann'));
out = handle(db, g.pairs[ppl[0]], 'REPLY blue');
assert.equal(out[0].to, ppl[0]);
for (let n=2;n<30;n++){const d=derangement(Array.from({length:n},(_,i)=>i));Object.entries(d).forEach(([k,v])=>assert.notEqual(+k,v));}
// --- new features ---
{
  const d = { users: {}, groups: {}, stats: {} }; const P = ['+21', '+22', '+23', '+24'];
  handle(d, P[0], 'NEW Fam'); const c2 = Object.keys(d.groups)[0];
  handle(d, P[0], 'NAME Ann'); ['Bob', 'Cy', 'Di'].forEach((n, i) => handle(d, P[i + 1], `JOIN ${c2} ${n}`));
  assert(/Only the organizer/.test(handle(d, P[1], 'BUDGET 5')[0].text), 'budget is organizer-only');
  handle(d, P[0], 'BUDGET 500'); handle(d, P[0], 'DATE 24 Dec');
  assert(/won't draw each other/.test(handle(d, P[0], 'AVOID Ann Bob')[0].text));
  assert(/exact names/.test(handle(d, P[0], 'AVOID Ann Zed')[0].text));
  for (let k = 0; k < 40; k++) { const g = d.groups[c2]; g.drawn = false; g.pairs = {}; const o = handle(d, P[0], 'DRAW'); assert.equal(o.length, 4); assert(o[0].fx === 'confetti'); assert(/Budget: 500/.test(o[0].text) && /24 Dec/.test(o[0].text)); assert(g.pairs[P[0]] !== P[1] && g.pairs[P[1]] !== P[0], 'AVOID respected'); }
  { const nz = handle(d, P[0], 'NUDGE'); assert(nz[nz.length - 1].text.includes('Nudged 3'), 'nudge count'); }
  const rv = handle(d, P[0], 'REVEAL'); assert.equal(rv.length, 5); assert(rv.some((m) => /secret Santa was Ann/.test(m.text) || /secret Santa was/.test(m.text)));
  const st = handle(d, P[1], 'STOP'); assert(st[0].force && d.users[P[1]].optOut, 'STOP opts out');
  assert(/Welcome back/.test(handle(d, P[1], 'START')[0].text) && !d.users[P[1]].optOut);
  const d3 = { users: {}, groups: {}, stats: {} }; handle(d3, '+31', 'NEW T'); const c3 = Object.keys(d3.groups)[0]; handle(d3, '+31', 'NAME A'); handle(d3, '+32', `JOIN ${c3} B`); handle(d3, '+33', `JOIN ${c3} C`); handle(d3, '+31', 'AVOID A B');
  assert(/impossible/.test(handle(d3, '+31', 'DRAW')[0].text), 'impossible rules reported');
}
console.log('all tests passed');
