// Pure bot logic: (state, phone, text) -> list of outgoing messages. No I/O here.
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

function derangement(ids, bad = () => false) {
  // Random single loop; retry until no forbidden giver->receiver pair. null if impossible.
  for (let t = 0; t < 400; t++) {
    const a = [...ids];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    const pairs = {}; let ok = true;
    a.forEach((p, i) => { const r = a[(i + 1) % a.length]; if (bad(p, r)) ok = false; pairs[p] = r; });
    if (ok) return pairs;
  }
  return null;
}

const HELP = `🎅 Santa Text — Secret Santa over text.

NEW <group name>  start a group
JOIN <CODE> <your name>  join one
WISH <ideas>  set your wishlist
WHO  see who's in
DRAW  (organizer) draw names
MYMATCH  remind me who I got
ASK <question>  anonymously ask your giftee
LOGIN  get a link to your organizer dashboard
IDEAS  AI gift ideas · POEM [style]  AI gift tag
BUDGET <amt> · DATE <when> · AVOID <a> <b> · NUDGE · REVEAL  (organizer)
STOP  stop all texts (START to resume)
REPLY <answer>  answer your Santa
LEAVE  leave the group`;

const KNOWN = ['HELP','HI','HELLO','SANTA','START','STOP','UNSUBSCRIBE','NEW','NAME','JOIN','WISH','WHO','DRAW','MYMATCH','ASK','REPLY','LEAVE','LOGIN','IDEAS','POEM','BUDGET','DATE','AVOID','NUDGE','REVEAL'];

function handle(db, phone, raw) {
  const out = [];
  const say = (to, text, fx) => out.push({ to, text, fx });
  const text = (raw || '').trim();
  const [cmdRaw, ...rest] = text.split(/\s+/);
  const cmd = (cmdRaw || '').toUpperCase();
  const arg = rest.join(' ').trim();
  const user = db.users[phone];
  const group = user && user.groupId ? db.groups[user.groupId] : null;
  const nameOf = (p) => (db.users[p] && db.users[p].name) || 'someone';

  if (!text || ['HI', 'HELLO', 'HELP', 'SANTA', '?'].includes(cmd)) {
    say(phone, HELP);
    return out;
  }

  if (cmd === 'STOP' || cmd === 'UNSUBSCRIBE') { db.users[phone] = Object.assign(user || {}, { optOut: true }); out.push({ to: phone, text: "You're unsubscribed from Santa Text. Reply START to resume.", force: true }); return out; }
  if (cmd === 'START') { const was = user && user.optOut; db.users[phone] = Object.assign(user || {}, { optOut: false }); if (was) say(phone, 'Welcome back! 🎅 Text HELP for commands.'); else say(phone, HELP); return out; }

  if (cmd === 'NEW') {
    if (!arg) { say(phone, 'Give your group a name, e.g. NEW Office Party. Then tell me your name with NAME <you>.'); return out; }
    let c; do { c = code(); } while (db.groups[c]);
    db.groups[c] = { code: c, name: arg, owner: phone, members: [phone], drawn: false, pairs: {}, createdAt: Date.now() };
    db.users[phone] = Object.assign(user || {}, { groupId: c, name: (user && user.name) || null });
    say(phone, `🎄 "${arg}" created! Invite code: ${c}\nFriends text this number: JOIN ${c} <their name>\n${db.users[phone].name ? '' : 'First, tell me your name: NAME <you>\n'}When everyone is in, text DRAW.`);
    return out;
  }

  if (cmd === 'NAME') {
    if (!arg) { say(phone, 'Text NAME <your name>.'); return out; }
    db.users[phone] = Object.assign(user || {}, { name: arg.slice(0, 40) });
    say(phone, `Nice to meet you, ${arg.slice(0, 40)}! 🎁`);
    return out;
  }

  if (cmd === 'JOIN') {
    const [c, ...nm] = rest;
    const g = c && db.groups[c.toUpperCase()];
    if (!g) { say(phone, "Hmm, I can't find that code. Check it and try JOIN <CODE> <your name>."); return out; }
    if (g.drawn) { say(phone, 'That group already drew names. Ask the organizer to start a new one.'); return out; }
    const name = nm.join(' ').trim() || (user && user.name);
    if (!name) { say(phone, `Almost! Add your name: JOIN ${g.code} <your name>`); return out; }
    db.users[phone] = Object.assign(user || {}, { name: name.slice(0, 40), groupId: g.code });
    if (!g.members.includes(phone)) g.members.push(phone);
    say(phone, `🎅 You're in "${g.name}", ${name}! Add a wishlist: WISH <ideas>`);
    if (g.owner !== phone) say(g.owner, `${name} joined "${g.name}" (${g.members.length} people).`);
    return out;
  }

  if (!user || !group) { say(phone, 'You\'re not in a group yet. Text NEW <group name> or JOIN <CODE> <your name>.'); out.unknown = !KNOWN.includes(cmd); return out; }

  const owner = group.owner === phone;
  const matchMsg = (giver) => { const r = group.pairs[giver]; return `🎅 You're Santa for ${nameOf(r)}!\nWishlist: ${db.users[r].wish || '(none yet, text ASK to find out)'}${group.budget ? '\nBudget: ' + group.budget : ''}${group.date ? '\nGift day: ' + group.date : ''}\nShh, it's a secret. ASK <question> chats anonymously; IDEAS suggests gifts.`; };
  if (['BUDGET', 'DATE', 'AVOID', 'NUDGE', 'REVEAL'].includes(cmd) && !owner) { say(phone, 'Only the organizer can do that.'); return out; }
  if (cmd === 'BUDGET' || cmd === 'DATE') {
    if (!arg) { say(phone, `Text ${cmd} <value>, e.g. ${cmd === 'BUDGET' ? 'BUDGET ₹500' : 'DATE 24 Dec'}`); return out; }
    group[cmd.toLowerCase()] = arg.slice(0, 30); say(phone, `${cmd === 'BUDGET' ? '💰 Budget' : '📅 Gift day'} set: ${arg.slice(0, 30)}. It will be shown in every match.`); return out;
  }
  if (cmd === 'AVOID') {
    if (group.drawn) { say(phone, 'Too late, names are already drawn.'); return out; }
    const pr = arg.includes('&') ? arg.split('&').map((s) => s.trim()) : rest.slice(0, 2);
    const find = (n) => group.members.find((p) => (nameOf(p) || '').toLowerCase() === (n || '').toLowerCase());
    const [x, y] = [find(pr[0]), find(pr[1])];
    if (!x || !y || x === y) { say(phone, 'Use exact names of two members: AVOID Ann Bob (or AVOID Ann Lee & Bob Ray).'); return out; }
    group.avoid = (group.avoid || []).concat([[x, y]]); say(phone, `👍 ${nameOf(x)} and ${nameOf(y)} won't draw each other.`); return out;
  }
  if (cmd === 'NUDGE') {
    const lazy = group.members.filter((p) => p !== phone && !(db.users[p] || {}).wish);
    lazy.forEach((p) => say(p, `🎁 ${nameOf(phone)} is waiting for your wishlist for "${group.name}". Text WISH <ideas>`));
    say(phone, lazy.length ? `Nudged ${lazy.length} ${lazy.length === 1 ? 'person' : 'people'} 🔔` : 'Everyone already has a wishlist 🎉'); return out;
  }
  if (cmd === 'REVEAL') {
    if (!group.drawn) { say(phone, 'Draw names first.'); return out; }
    group.revealed = true;
    group.members.forEach((g) => say(group.pairs[g], `🎉 Reveal time! Your secret Santa was ${nameOf(g)}. Merry Christmas! 🎄`, 'confetti'));
    say(phone, 'Reveal sent to everyone 🎉'); return out;
  }

  if (cmd === 'LOGIN') {
    const tok = require('crypto').randomBytes(16).toString('hex');
    db.tokens = db.tokens || {};
    for (const k in db.tokens) if (db.tokens[k].exp < Date.now()) delete db.tokens[k];
    db.tokens[tok] = { phone, exp: Date.now() + 10 * 60 * 1000 };
    say(phone, `🔐 Organizer dashboard link (one use, 10 min):\n${process.env.PUBLIC_URL || 'http://localhost:3000'}/auth?t=${tok}`);
    return out;
  }

  if (cmd === 'WISH') {
    if (!arg) { say(phone, 'Text WISH <ideas>, e.g. WISH books, dark chocolate, wool socks'); return out; }
    user.wish = arg.slice(0, 300);
    say(phone, 'Wishlist saved 🎁 Your Santa will see it.');
    if (group.drawn) { const santa = Object.keys(group.pairs).find((s) => group.pairs[s] === phone); if (santa) say(santa, `🎁 Your giftee updated their wishlist: ${user.wish}`); }
    return out;
  }

  if (cmd === 'WHO') {
    say(phone, `"${group.name}" (${group.code}) has ${group.members.length}: ${group.members.map(nameOf).join(', ')}.${group.drawn ? ' Names are drawn ✅' : ''}`);
    return out;
  }

  if (cmd === 'DRAW') {
    if (group.owner !== phone) { say(phone, 'Only the organizer can draw.'); return out; }
    if (group.drawn) { say(phone, 'Already drawn! Members can text MYMATCH if they forgot.'); return out; }
    if (group.members.length < 3) { say(phone, 'You need at least 3 people. Share your code!'); return out; }
    const bad = (g, r) => (group.avoid || []).some(([a, c]) => (a === g && c === r) || (a === r && c === g));
    const pairs = derangement(group.members, bad);
    if (!pairs) { say(phone, "Those AVOID rules make a draw impossible. Remove some or add more people."); return out; }
    group.pairs = pairs; group.drawn = true;
    for (const g of group.members) say(g, `Names drawn for "${group.name}"!
` + matchMsg(g), 'confetti');
    return out;
  }

  if (cmd === 'MYMATCH') {
    if (!group.drawn) { say(phone, 'Names haven\'t been drawn yet.'); return out; }
    say(phone, matchMsg(phone));
    return out;
  }

  if (cmd === 'ASK') {
    if (!group.drawn) { say(phone, 'Wait until names are drawn.'); return out; }
    if (!arg) { say(phone, 'Text ASK <question>.'); return out; }
    if (db.users[group.pairs[phone]]) db.users[group.pairs[phone]].lastAsk = arg;
    say(group.pairs[phone], `🎅 Your secret Santa asks: "${arg}"\nAnswer with REPLY <text> (they won't know who you are).`);
    say(phone, 'Sent anonymously ✅');
    return out;
  }

  if (cmd === 'REPLY') {
    if (!group.drawn || !arg) { say(phone, 'Text REPLY <your answer> after your Santa asks something.'); return out; }
    user.qa = (user.qa || []).concat([{ q: user.lastAsk || 'a question', a: arg }]).slice(-5); user.lastAsk = null;
    const santa = Object.keys(group.pairs).find((s) => group.pairs[s] === phone);
    say(santa, `🎁 ${nameOf(phone)} answers: "${arg}"`);
    say(phone, 'Sent to your Santa ✅');
    return out;
  }

  if (cmd === 'LEAVE') {
    if (group.drawn) { say(phone, 'Names are already drawn, so you can\'t leave now. Tell the organizer.'); return out; }
    group.members = group.members.filter((m) => m !== phone);
    user.groupId = null;
    say(phone, 'You left the group.');
    return out;
  }

  say(phone, "I didn't get that. Text HELP for commands.");
  out.unknown = true;
  return out;
}

module.exports = { handle, derangement };
