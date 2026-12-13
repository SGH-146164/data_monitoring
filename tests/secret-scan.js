'use strict';

const fs = require('fs');
const path = require('path');

const ROOT =
  path.join(__dirname, '..');

const IGNORE_DIRS =
  new Set([
    'node_modules',
    '.git',
    'fixtures'
  ]);

const SECRET_PATTERNS = [

  // OpenAI
  /sk-[A-Za-z0-9]{20,}/,

  // AWS
  /AKIA[0-9A-Z]{16}/,

  // GitHub classic PAT
  /ghp_[A-Za-z0-9]{20,}/,

  // GitHub fine-grained PAT
  /github_pat_[A-Za-z0-9_]{40,}/,

  // Google API Key
  /AIza[0-9A-Za-z\-_]{30,}/,

  // Slack Tokens
  /xox[baprs]-[A-Za-z0-9-]{20,}/,

  // Hard-coded env secrets
  /UPSTREAM_API_KEY\s*=\s*[^\s#]+/,

  // Email
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,

  // Korean mobile
  /\b01[016789]-?\d{3,4}-?\d{4}\b/

];

let hits = 0;

function scanFile(filePath) {

  let content = '';

  try {

    content = fs.readFileSync(
      filePath,
      'utf-8'
    );

  } catch {

    return;

  }

  for (const pattern of SECRET_PATTERNS) {

    if (pattern.test(content)) {

      console.error(
        `[SECRET MATCH] ${path.relative(ROOT, filePath)} matched ${pattern}`
      );

      hits += 1;
    }
  }
}

function walk(dir) {

  const entries =
    fs.readdirSync(
      dir,
      {
        withFileTypes: true
      }
    );

  for (const entry of entries) {

    if (
      IGNORE_DIRS.has(
        entry.name
      )
    ) {
      continue;
    }

    const fullPath =
      path.join(
        dir,
        entry.name
      );

    if (
      entry.isDirectory()
    ) {

      walk(fullPath);

      continue;
    }

    if (
      entry.isFile() &&
      fullPath !== __filename
    ) {

      scanFile(fullPath);

    }
  }
}

walk(ROOT);

if (hits > 0) {

  console.error(
    `SECRET SCAN FAILED (${hits} hit(s))`
  );

  process.exit(1);
}

console.log(
  'SECRET SCAN PASSED: 0 secret patterns found.'
);