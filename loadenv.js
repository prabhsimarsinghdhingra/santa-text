// Tiny .env loader (no dependencies). Real environment variables always win; empty values are skipped.
const fs = require('fs');
try {
  for (const line of fs.readFileSync(require('path').join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line); if (!m) continue;
    let v = m[2].trim();
    if (/^(['"])/.test(v)) { const q = v[0], end = v.indexOf(q, 1); v = end > 0 ? v.slice(1, end) : v.slice(1); } else v = v.replace(/\s+#.*$/, '').trim();
    if (v !== '' && process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
} catch (_) { /* no .env file: fine (e.g. on Render) */ }
