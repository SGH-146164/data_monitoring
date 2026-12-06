'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const IGNORE_DIRS = new Set(['node_modules', '.git', 'fixtures']);
const SECRET_PATTERNS = [
  /sk-[a-zA-Z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /ghp_[a-zA-Z0-9]{20,}/,
  /AIza[0-9A-Za-z-_]{30,}/,
  /UPSTREAM_API_KEY\s*=\s*[^\s#]+/
];

let hits = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile()) {
      if (full === __filename) continue;
      const content = fs.readFileSync(full, 'utf-8');
      for (const pat of SECRET_PATTERNS) {
        if (pat.test(content)) {
          console.error(`[SECRET MATCH] ${path.relative(ROOT, full)} matched ${pat}`);
          hits += 1;
        }
      }
    }
  }
}

walk(ROOT);
if (hits > 0) process.exit(1);
console.log('SECRET SCAN PASSED: 0 secret patterns found in repository files.');