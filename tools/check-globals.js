'use strict';
// The scripts in web/js share one global scope, so a name declared twice breaks the app. Run: node tools/check-globals.js
const fs = require('node:fs'), path = require('node:path'), dir = path.join(__dirname, '..', 'web', 'js');
const seen = new Map(); let bad = 0;
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.js')).sort())
  for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
    const m = line.match(/^(?:const|let|function\*?|async function|class)\s+([A-Za-z_$][\w$]*)/);
    if (!m) continue;
    if (seen.has(m[1])) { console.error(`"${m[1]}" is declared in both ${seen.get(m[1])} and ${f}`); bad++; } else seen.set(m[1], f);
  }
console.log(bad ? `${bad} duplicate name(s)` : `ok: ${seen.size} top-level names, no duplicates`); process.exit(bad ? 1 : 0);
