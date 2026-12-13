'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const {
  ERROR_GUIDE,
  createEmptyBoardState,
  runFixture
} = require('../lib/core');

const {
  fetchAndApplyLiveReading
} = require('../lib/live-adapter');

const {
  loadLiveState,
  saveLiveState,
  consumeMonthlyQuota,
  loadUsageState
} = require('../lib/store');

const ROOT_DIR = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const FIXTURES_DIR = path.join(ROOT_DIR, 'fixtures');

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

let sandboxState = createEmptyBoardState('sandbox');

function loadFixtureById(fixtureId) {
  const filename = FIXTURE_FILE_MAP[fixtureId];

  if (!filename) return null;

  const fullPath = path.join(
    FIXTURES_DIR,
    filename
  );

  if (!fs.existsSync(fullPath))
    return null;

  return JSON.parse(
    fs.readFileSync(fullPath, 'utf-8')
  );
}

function getAssetIntegritySummary() {

  const manifestPath = path.join(
    FIXTURES_DIR,
    'asset-manifest.json'
  );

  if (!fs.existsSync(manifestPath)) {
    return {
      package_id:
        'aleph-t04-real-information-board-public-contract-v2',
      all_matched: false,
      checks: []
    };
  }

  const manifest = JSON.parse(
    fs.readFileSync(
      manifestPath,
      'utf-8'
    )
  );

  const checks =
    manifest.files.map((entry) => {

      const filePath = path.join(
        FIXTURES_DIR,
        entry.path
      );

      if (!fs.existsSync(filePath)) {
        return {
          path: entry.path,
          expected: entry.sha256,
          actual: null,
          match: false
        };
      }

      const buf =
        fs.readFileSync(filePath);

      const actual =
        crypto
          .createHash('sha256')
          .update(buf)
          .digest('hex');

      return {
        path: entry.path,
        bytes: buf.length,
        expected: entry.sha256,
        actual,
        match:
          actual === entry.sha256
      };

    });

  return {
    package_id:
      manifest.package_id,
    all_matched:
      checks.length > 0 &&
      checks.every(
        (c) => c.match
      ),
    checks
  };
}

function sendJson(
  res,
  statusCode,
  data
) {

  res.statusCode = statusCode;

  res.setHeader(
    'Content-Type',
    'application/json; charset=utf-8'
  );

  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  res.end(
    JSON.stringify(
      data,
      null,
      2
    )
  );
}

function readJsonBody(req) {

  if (
    req.body &&
    typeof req.body === 'object'
  ) {
    return Promise.resolve(req.body);
  }

  return new Promise(
    (
      resolve,
      reject
    ) => {

      let raw = '';

      req.on(
        'data',
        (chunk) => {

          raw += chunk;

          if (
            raw.length >
            1024 * 1024
          ) {
            reject(
              new Error(
                'Payload too large'
              )
            );
          }

        }
      );

      req.on(
        'end',
        () => {

          if (!raw) {
            return resolve({});
          }

          try {

            resolve(
              JSON.parse(raw)
            );

          } catch (err) {

            reject(err);

          }

        }
      );

      req.on(
        'error',
        reject
      );

    }
  );
}

function serveStaticFile(
  res,
  relFile
) {

  const resolved =
    path.normalize(
      path.join(
        PUBLIC_DIR,
        relFile
      )
    );

  if (
    !resolved.startsWith(
      PUBLIC_DIR
    )
  ) {
    res.statusCode = 403;
    return res.end(
      'Forbidden'
    );
  }

  if (
    !fs.existsSync(resolved) ||
    fs.statSync(resolved)
      .isDirectory()
  ) {
    res.statusCode = 404;
    return res.end(
      'Not Found'
    );
  }

  const ext =
    path.extname(resolved);

  const mime =
    ext === '.html'
      ? 'text/html; charset=utf-8'
      : ext === '.css'
      ? 'text/css; charset=utf-8'
      : ext === '.js'
      ? 'application/javascript; charset=utf-8'
      : 'application/octet-stream';

  res.statusCode = 200;

  res.setHeader(
    'Content-Type',
    mime
  );

  fs.createReadStream(
    resolved
  ).pipe(res);

}

module.exports =
async (req, res) => {

  const urlObj =
    new URL(
      req.url || '/',
      `http://${req.headers.host || 'localhost'}`
    );

  const pathname =
    urlObj.pathname;

  try {

    if (
      req.method === 'GET' &&
      pathname === '/api/state'
    ) {

      return sendJson(
        res,
        200,
        {
          live:
            loadLiveState(),

          sandbox:
            sandboxState,

          error_guide:
            ERROR_GUIDE,

          fixtures:
            Object.keys(
              FIXTURE_FILE_MAP
            ),

          assets:
            getAssetIntegritySummary(),

          usage:
            loadUsageState()
        }
      );

    }

    if (
      req.method === 'POST' &&
      pathname === '/api/live/fetch'
    ) {

      const body =
        await readJsonBody(req);

      const quota =
        consumeMonthlyQuota();

      if (!quota.allowed) {

        return sendJson(
          res,
          429,
          {
            error:
              'monthly_api_limit_reached',
            usage:
              quota.usage
          }
        );

      }

      const nextLive =
        await fetchAndApplyLiveReading(
          loadLiveState(),
          {
            apiUrl:
              body.api_url
          }
        );

      saveLiveState(
        nextLive
      );

      return sendJson(
        res,
        200,
        {
          live:
            nextLive,
          usage:
            quota.usage,
          error_guide:
            ERROR_GUIDE
        }
      );

    }

    if (
      req.method === 'POST' &&
      pathname === '/api/sandbox/reset'
    ) {

      sandboxState =
        createEmptyBoardState(
          'sandbox'
        );

      return sendJson(
        res,
        200,
        {
          sandbox:
            sandboxState,
          error_guide:
            ERROR_GUIDE
        }
      );

    }

    if (
      req.method === 'POST' &&
      pathname === '/api/sandbox/replay'
    ) {

      const body =
        await readJsonBody(req);

      const fixtureId =
        body.fixture_id;

      const fixture =
        loadFixtureById(
          fixtureId
        );

      if (!fixture) {

        return sendJson(
          res,
          400,
          {
            error:
              `Unknown or missing fixture: ${fixtureId}`
          }
        );

      }

      sandboxState =
        runFixture(
          sandboxState,
          fixture
        );

      return sendJson(
        res,
        200,
        {
          fixture_id:
            fixtureId,

          expected:
            fixture.expected,

          sandbox:
            sandboxState,

          error_guide:
            ERROR_GUIDE
        }
      );

    }

    if (
      req.method === 'GET'
    ) {

      if (
        pathname === '/' ||
        pathname === '/index.html'
      ) {
        return serveStaticFile(
          res,
          'index.html'
        );
      }

      if (
        pathname === '/styles.css'
      ) {
        return serveStaticFile(
          res,
          'styles.css'
        );
      }

      if (
        pathname === '/app.js'
      ) {
        return serveStaticFile(
          res,
          'app.js'
        );
      }

      if (
        pathname === '/favicon.ico' ||
        pathname === '/favicon.png'
      ) {
        res.statusCode = 204;
        return res.end();
      }

      return serveStaticFile(
        res,
        'index.html'
      );

    }

    res.statusCode = 405;
    res.end(
      'Method Not Allowed'
    );

  } catch (err) {

    sendJson(
      res,
      500,
      {
        error:
          err.message ||
          'Internal Server Error'
      }
    );

  }

};