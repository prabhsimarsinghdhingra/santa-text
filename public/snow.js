// Snow that reacts to the cursor, lands, and stacks into drifts you can plow with the mouse.
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas'); c.id = 'snow'; document.body.appendChild(c);
  const x = c.getContext('2d'), COL = 4; let W, H, pile, flakes = [], m = { x: -999, y: -999, vx: 0 };
  const size = () => { W = c.width = innerWidth; H = c.height = innerHeight; const n = Math.ceil(W / COL) + 2; const old = pile || []; pile = Array.from({ length: n }, (_, i) => old[i] || 0); };
  const mk = (top) => ({ x: Math.random() * W, y: top ? -10 : Math.random() * H, r: 1.5 + Math.random() * 3, vy: .6 + Math.random() * 1.2, vx: 0, ph: Math.random() * 6 });
  size(); addEventListener('resize', size);
  const N = Math.min(160, Math.floor(innerWidth / 8)); for (let i = 0; i < N; i++) flakes.push(mk(false));
  addEventListener('pointermove', (e) => { m.vx = e.clientX - m.x; m.x = e.clientX; m.y = e.clientY; });
  addEventListener('pointerleave', () => (m.x = m.y = -999));
  let t = 0;
  (function loop() {
    t += .02; x.clearRect(0, 0, W, H);
    // plow: cursor near the ground pushes snow sideways and kicks up flakes
    const gi = Math.floor(m.x / COL);
    if (m.y > H - 140 && gi >= 0) for (let k = -14; k <= 14; k++) { const i = gi + k; if (pile[i] > 1 && m.y > H - pile[i] - 40) { const d = Math.min(pile[i], 1.2); pile[i] -= d; const j = i + Math.sign(m.vx || k || 1) * 3; if (pile[j] != null) pile[j] += d * .9; if (Math.random() < .25 && flakes.length < 320) { const f = mk(false); f.x = i * COL; f.y = H - pile[i] - 4; f.vx = (m.vx || 2) * .2 + (Math.random() - .5) * 3; f.vy = -2 - Math.random() * 2; flakes.push(f); } } }
    x.fillStyle = 'rgba(255,255,255,.9)';
    for (const f of flakes) {
      f.ph += .03; f.vy += (f.vy < 1 ? .05 : 0); f.x += f.vx + Math.sin(f.ph) * .4; f.y += f.vy; f.vx *= .96;
      const dx = f.x - m.x, dy = f.y - m.y, d2 = dx * dx + dy * dy; if (d2 < 10000 && d2 > 1) { const d = Math.sqrt(d2), p = (100 - d) / 100; f.vx += dx / d * p * 1.2; f.y += dy / d * p * 1.5; }
      const i = Math.max(0, Math.min(pile.length - 1, Math.floor(f.x / COL)));
      if (f.y >= H - pile[i] - 1 && f.vy > 0) { // landed: add to the drift (spread to neighbors)
        for (let k = -2; k <= 2; k++) if (pile[i + k] != null && pile[i + k] < 90) pile[i + k] += .35 * f.r / 3;
        if (flakes.length > N) { flakes.splice(flakes.indexOf(f), 1); continue; } Object.assign(f, mk(true)); continue; }
      if (f.x < -10) f.x = W + 10; if (f.x > W + 10) f.x = -10;
      x.beginPath(); x.arc(f.x, f.y, f.r, 0, 6.3); x.fill();
    }
    for (let i = 1; i < pile.length - 1; i++) pile[i] += ((pile[i - 1] + pile[i + 1]) / 2 - pile[i]) * .02; // settle
    x.beginPath(); x.moveTo(0, H); for (let i = 0; i < pile.length; i++) x.lineTo(i * COL, H - pile[i]); x.lineTo(W, H); x.closePath();
    const g = x.createLinearGradient(0, H - 90, 0, H); g.addColorStop(0, '#fff'); g.addColorStop(1, '#cfe3ff'); x.fillStyle = g; x.fill();
    requestAnimationFrame(loop);
  })();
})();
