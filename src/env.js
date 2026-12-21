'use strict';
/**
 * Loads `.env` before configuration reads the environment.
 *
 * Why a loader and not `node --env-file`: the app has five entry points (`src/server.js`,
 * `src/db/migrate.js`, `src/db/seed.js`, the scripts under `scripts/`, and the test
 * harness). A flag only helps the one command it is typed on, so a `npm run migrate`
 * would read a different environment from `npm start`. Requiring this module from
 * `src/config.js` puts the file in front of every entry point at once, and the format is
 * the one `.env.example` already uses.
 *
 * Rules, deliberately the boring ones:
 *   - a variable already set in the real environment always wins; a file in the checkout
 *     never overrides systemd, Docker or CI;
 *   - `KEY=value`, `export KEY=value`, `#` comments, blank lines, and single- or
 *     double-quoted values are understood;
 *   - anything else on a line is ignored rather than guessed at.
 */
const fs = require('node:fs');
const path = require('node:path');

function parse(text) {
  const out = {};
  for (const rawLine of String(text == null ? '' : text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    let value = match[2].trim();
    const quote = value[0];
    if (quote === '"' || quote === "'") {
      // A quoted value ends at its closing quote; anything after it is a comment.
      const end = value.indexOf(quote, 1);
      if (end !== -1) {
        value = value.slice(1, end);
        if (quote === '"') value = value.replace(/\\n/g, '\n').replace(/\\"/g, '"');
      }
    } else {
      // An unquoted value ends at the first " #", so `PORT=3000 # local` is 3000.
      const comment = value.search(/\s#/);
      if (comment !== -1) value = value.slice(0, comment).trim();
    }
    out[key] = value;
  }
  return out;
}

function load(file = process.env.ENV_FILE || path.join(__dirname, '..', '.env')) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { file, loaded: false, applied: [] };
  }
  const applied = [];
  for (const [key, value] of Object.entries(parse(text))) {
    if (process.env[key] !== undefined) continue;
    process.env[key] = value;
    applied.push(key);
  }
  return { file, loaded: true, applied };
}

const result = load();

module.exports = { ...result, parse, load };
