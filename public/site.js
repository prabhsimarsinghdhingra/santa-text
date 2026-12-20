// Shared nav, footer, reveal-on-scroll, countdown.
const pages = [['index.html', 'Home'], ['group.html', 'My group'], ['dashboard.html', 'Organizer'], ['how.html', 'How it works'], ['ideas.html', 'Gift ideas']];
const here = location.pathname.split('/').pop() || 'index.html';
document.body.insertAdjacentHTML('afterbegin', `<nav><b>🎅 Santa Text</b>${pages.map(([h, n]) => `<a href="${h}" class="${h === here ? 'on' : ''}">${n}</a>`).join('')}</nav>`);
document.body.insertAdjacentHTML('beforeend', `<footer>Made for Merry Shipmas 2026 · Powered by the Linq iMessage/SMS API · No app, no signup 🎄</footer>`);
const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.classList.add('in')), { threshold: .15 });
document.querySelectorAll('.fade').forEach((el) => io.observe(el));
const cd = document.getElementById('countdown');
if (cd) { const tick = () => { const d = new Date(new Date().getFullYear(), 11, 25) - new Date(); cd.textContent = d > 0 ? `${Math.ceil(d / 864e5)} days until Christmas` : 'Merry Christmas! 🎉'; }; tick(); }
const fmtStats = (s) => { for (const [k, v] of [['s1', s.groups], ['s2', s.people], ['s3', s.drawn]]) { const el = document.getElementById(k); if (!el) continue; let n = 0; const iv = setInterval(() => { n += Math.max(1, Math.ceil(v / 30)); if (n >= v) { n = v; clearInterval(iv); } el.textContent = n; }, 30); if (!v) el.textContent = 0; } };
window.santa = { fmtStats };
