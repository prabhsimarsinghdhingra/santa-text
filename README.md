# 🎅 Santa Text: Secret Santa over iMessage/SMS (Merry Shipmas 2026, Linq challenge)

Pages: Home (demo phone) · My group · Organizer dashboard · How it works · Gift ideas · /admin.html
Commands: NEW JOIN NAME WISH WHO DRAW MYMATCH ASK REPLY IDEAS LOGIN LEAVE STOP START · organizer: BUDGET DATE AVOID NUDGE REVEAL
Security: HMAC webhook signature check, URL secret, rate limits, signed HttpOnly session cookies, CSRF header, one-use login links.
Storage: Postgres (DATABASE_URL) → SQLite file → JSON file.

    npm install && npm test     # unit + integration tests
    npm start                   # http://localhost:3000 (works with no keys; demo phone only)

Copy `.env.example` to `.env` values into your host's environment variables. Never commit secrets.

## AI (Gemini, free tier)
ai.js: structured JSON output + schema validation, 24h cache, global RPM cap (AI_RPM), timeout + one retry, link stripping, safe fallbacks.
Features: IDEAS (uses wishlist + anonymous answers + budget), POEM [style], and plain-English routing to a whitelist of safe commands.
Tests use fake-gemini.js, so `npm test` needs no key.
Model check: `node check-gemini.js` (needs GEMINI_API_KEY) lists models your key can call and recommends GEMINI_MODEL; admin page has a Scan button; if GEMINI_MODEL is empty the app auto-picks at startup.
