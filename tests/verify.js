'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const {
  createEmptyBoardState,
  kstDate,
  runFixture
} = require('../lib/core');

const {
  normalizeOpenMeteoPayload
} = require('../lib/live-adapter');

const {
  getMonthlyLimit,
  consumeMonthlyQuota
} = require('../lib/store');

const FIXTURES_DIR =
  path.join(
    __dirname,
    '..',
    'fixtures'
  );

function loadFix(name) {

  return JSON.parse(
    fs.readFileSync(
      path.join(
        FIXTURES_DIR,
        name
      ),
      'utf-8'
    )
  );

}

/*
 * 정상 시나리오
 */

let state =
  createEmptyBoardState(
    'sandbox'
  );

state =
  runFixture(
    state,
    loadFix(
      'normal-d1-a.json'
    )
  );

assert.strictEqual(
  state.daily_readings.length,
  1
);

assert.strictEqual(
  state.current_reading
    .normalized_value,
  100
);

const d1RecordId =
  state.daily_readings[0]
    .record_id;

state =
  runFixture(
    state,
    loadFix(
      'normal-d1-b.json'
    )
  );

assert.strictEqual(
  state.daily_readings.length,
  1
);

assert.strictEqual(
  state.daily_readings[0]
    .record_id,
  d1RecordId
);

assert.strictEqual(
  state.current_reading
    .normalized_value,
  105
);

state =
  runFixture(
    state,
    loadFix(
      'normal-d2.json'
    )
  );

assert.strictEqual(
  state.daily_readings.length,
  2
);

assert.strictEqual(
  state.current_reading
    .normalized_value,
  120
);

assert.strictEqual(
  state.last_delta,
  15
);

/*
 * 실패 시 stale 유지
 */

for (
  const [
    file,
    expectedCode
  ] of [

    [
      'timeout.json',
      'timeout'
    ],

    [
      'auth-401.json',
      'auth'
    ],

    [
      'rate-429.json',
      'rate_limit'
    ],

    [
      'offline.json',
      'offline'
    ],

    [
      'schema-break.json',
      'schema_error'
    ]

  ]
) {

  let s =
    createEmptyBoardState(
      'sandbox'
    );

  s =
    runFixture(
      s,
      loadFix(
        'normal-d1-a.json'
      )
    );

  s =
    runFixture(
      s,
      loadFix(
        'normal-d1-b.json'
      )
    );

  s =
    runFixture(
      s,
      loadFix(file)
    );

  assert.strictEqual(
    s.status.freshness,
    'stale'
  );

  assert.strictEqual(
    s.status.error_code,
    expectedCode
  );

  assert.strictEqual(
    s.daily_readings.length,
    1
  );

  assert.strictEqual(
    s.current_reading
      .normalized_value,
    105
  );

}

/*
 * stale -> fresh 복구
 */

let rec =
  createEmptyBoardState(
    'sandbox'
  );

rec =
  runFixture(
    rec,
    loadFix(
      'normal-d1-a.json'
    )
  );

rec =
  runFixture(
    rec,
    loadFix(
      'normal-d1-b.json'
    )
  );

rec =
  runFixture(
    rec,
    loadFix(
      'timeout.json'
    )
  );

rec =
  runFixture(
    rec,
    loadFix(
      'recover-d2.json'
    )
  );

assert.strictEqual(
  rec.status.freshness,
  'fresh'
);

assert.strictEqual(
  rec.status.error_code,
  'none'
);

assert.strictEqual(
  rec.daily_readings.length,
  2
);

assert.strictEqual(
  rec.daily_readings[1]
    .record_date,
  '2026-08-25'
);

assert.strictEqual(
  rec.current_reading
    .normalized_value,
  120
);

assert.strictEqual(
  rec.last_delta,
  15
);

/*
 * KST 날짜 변환
 */

assert.strictEqual(
  kstDate(
    '2026-08-24T14:59:59.000Z'
  ),
  '2026-08-24'
);

assert.strictEqual(
  kstDate(
    '2026-08-24T15:00:00.000Z'
  ),
  '2026-08-25'
);

/*
 * Open-Meteo 정규화
 */

const norm =
  normalizeOpenMeteoPayload(
    {
      current_units: {
        temperature_2m:
          '°C'
      },
      current: {
        time:
          '2026-12-06T20:47',
        temperature_2m:
          3.5
      }
    },
    '2026-12-06T11:47:00.000Z'
  );

assert.strictEqual(
  norm.normalized_value,
  3.5
);

assert.strictEqual(
  norm.record_date,
  '2026-12-06'
);

/*
 * 월 API 제한
 */

assert.strictEqual(
  getMonthlyLimit(),
  20
);

const quota =
  consumeMonthlyQuota(
    '2026-12-01T00:00:00.000Z',
    1
  );

assert.strictEqual(
  quota.allowed,
  true
);

assert.strictEqual(
  quota.usage.count,
  1
);

assert.strictEqual(
  quota.usage.limit,
  1
);

/*
 * 완료
 */

console.log(
  'ALL T04 VERIFICATION CHECKS PASSED!'
);