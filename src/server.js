'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  ERROR_GUIDE,
  createEmptyBoardState,
  runFixture
} = require('./core');
const { fetchAndApplyLiveReading } = require('./live-adapter');
const { loadLiveState, saveLiveState } = require('./store');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');

const FIXTURE_FILE_MAP = Object.freeze({
  'T04-NORMAL-D1-A': 'normal-d1-a.json',
  'T04-NORMAL-D1-B': 'normal-d1-b.json',
  'T04-NORMAL-D2': 'normal-d2.json',
  'T04-TIMEOUT': 'timeout.json',
  'T04-AUTH-401': 'auth-401.json',
  'T04-RATE-429': 'rate-429.json',
  'T04-OFFLINE': 'offline.json',
  'T04-SCHEMA-BREAK': 'schema-break.json',
  'T04-RECOVER-D2': 'recover-d2.json'
});

// 합성 fixture 평가 상태는 메모리에 격리되어 실제(live) 저장소를 절대 덮어쓰지 않습니다.
let sandboxState = createEmptyBoardState('sandbox');

function loadFixtureById(fixtureId) {
  const filename = FIXTURE_FILE_MAP[fixtureId];
  if (!filename) return null;
  const fullPath = path.join(FIXTURES_DIR, filename);
  return JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
}

function getAssetIntegritySummary() {
  const manifestPath = path.join(FIXTURES_DIR, 'asset-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return { package_id: 'aleph-t04-real-information-board-public-contract-v2', all_matched: false, checks: [] };
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  const checks = manifest.files.map((entry) => {
    const filePath = path.join(FIXTURES_DIR, entry.path);
    if (!fs.existsSync(filePath)) {
      return { path: entry.path, expected: entry.sha256, actual: null, match: false };
    }
    const buf = fs.readFileSync(filePath);
    const actual = crypto.createHash('sha256').update(buf).digest('hex');
    return {
      path: entry.path,
      bytes: buf.length,
      expected: entry.sha256,
      actual,
      match: actual === entry.sha256
    };
  });
  return {
    package_id: manifest.package_id,
    all_matched: checks.every((c) => c.match),
    checks
  };
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404);
    return res.end('Not Found');
  }
  const ext = path.extname(resolved);
  const mime =
    ext === '.html'
      ? 'text/html; charset=utf-8'
      : ext === '.css'
      ? 'text/css; charset=utf-8'
      : ext === '.js'
      ? 'application/javascript; charset=utf-8'
      : 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(resolved).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, {
        live: loadLiveState(),
        sandbox: sandboxState,
        error_guide: ERROR_GUIDE,
        fixtures: Object.keys(FIXTURE_FILE_MAP),
        assets: getAssetIntegritySummary()
      });
    }

    if (req.method === 'POST' && pathname === '/api/live/fetch') {
      const nextLive = await fetchAndApplyLiveReading(loadLiveState());
      saveLiveState(nextLive);
      return sendJson(res, 200, { live: nextLive, error_guide: ERROR_GUIDE });
    }

    if (req.method === 'POST' && pathname === '/api/sandbox/reset') {
      sandboxState = createEmptyBoardState('sandbox');
      return sendJson(res, 200, { sandbox: sandboxState, error_guide: ERROR_GUIDE });
    }

    if (req.method === 'POST' && pathname === '/api/sandbox/replay') {
      const body = await readJsonBody(req);
      const fixture = loadFixtureById(body.fixture_id);
      if (!fixture) {
        return sendJson(res, 400, { error: `Unknown fixture_id: ${body.fixture_id}` });
      }
      sandboxState = runFixture(sandboxState, fixture);
      return sendJson(res, 200, {
        fixture_id: body.fixture_id,
        expected: fixture.expected,
        sandbox: sandboxState,
        error_guide: ERROR_GUIDE
      });
    }

    if (req.method === 'GET') {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(405);
    res.end('Method Not Allowed');
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`T04 오늘의 진짜 정보판 실행 중: http://localhost:${PORT}`);
  });
}

module.exports = { server };