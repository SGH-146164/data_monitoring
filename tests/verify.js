'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createEmptyBoardState, kstDate, runFixture } = require('../src/core');
const { normalizeOpenMeteoPayload } = require('../src/live-adapter');

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');

function loadFix(name) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf-8'));
}

// 1. 정상 시퀀스 (D1-A -> D1-B -> D2)
let state = createEmptyBoardState('sandbox');
state = runFixture(state, loadFix('normal-d1-a.json'));
assert.strictEqual(state.daily_readings.length, 1);
assert.strictEqual(state.current_reading.normalized_value, 100);

const d1RecordId = state.daily_readings[0].record_id;
state = runFixture(state, loadFix('normal-d1-b.json'));
assert.strictEqual(state.daily_readings.length, 1, '같은 날짜 재실행 시 행 1개 유지');
assert.strictEqual(state.daily_readings[0].record_id, d1RecordId, '같은 record_id 유지');
assert.strictEqual(state.current_reading.normalized_value, 105);

state = runFixture(state, loadFix('normal-d2.json'));
assert.strictEqual(state.daily_readings.length, 2, '다음 날짜 실행 시 행 2개');
assert.strictEqual(state.current_reading.normalized_value, 120);
assert.strictEqual(state.last_delta, 15, '전일 대비 변화 절대값 15');

// 2. 실패 유형 5종 재현 및 마지막 정상값 105 보존 검증
const failureCases = [
  ['timeout.json', 'timeout'],
  ['auth-401.json', 'auth'],
  ['rate-429.json', 'rate_limit'],
  ['offline.json', 'offline'],
  ['schema-break.json', 'schema_error']
];

for (const [file, expectedCode] of failureCases) {
  let s = createEmptyBoardState('sandbox');
  s = runFixture(s, loadFix('normal-d1-a.json'));
  s = runFixture(s, loadFix('normal-d1-b.json'));
  s = runFixture(s, loadFix(file));
  assert.strictEqual(s.status.freshness, 'stale');
  assert.strictEqual(s.status.error_code, expectedCode);
  assert.strictEqual(s.daily_readings.length, 1);
  assert.strictEqual(s.current_reading.normalized_value, 105);
}

// 3. 복구 시퀀스 (TIMEOUT -> RECOVER-D2)
let rec = createEmptyBoardState('sandbox');
rec = runFixture(rec, loadFix('normal-d1-a.json'));
rec = runFixture(rec, loadFix('normal-d1-b.json'));
rec = runFixture(rec, loadFix('timeout.json'));
assert.strictEqual(rec.status.freshness, 'stale');
assert.strictEqual(rec.status.error_code, 'timeout');

rec = runFixture(rec, loadFix('recover-d2.json'));
assert.strictEqual(rec.status.freshness, 'fresh');
assert.strictEqual(rec.status.error_code, 'none');
assert.strictEqual(rec.daily_readings.length, 2);
assert.strictEqual(rec.daily_readings[1].record_date, '2026-08-25');
assert.strictEqual(rec.current_reading.normalized_value, 120);
assert.strictEqual(rec.last_delta, 15);

// 4. Asia/Seoul 자정 경계 날짜 키 검증 (UTC 15:00 = KST 다음날 00:00)
assert.strictEqual(kstDate('2026-08-24T14:59:59.000Z'), '2026-08-24');
assert.strictEqual(kstDate('2026-08-24T15:00:00.000Z'), '2026-08-25');

// 5. Open-Meteo 실제 응답 정규화 검증
const sampleRaw = {
  current_units: { temperature_2m: '°C' },
  current: { time: '2026-12-06T19:00', temperature_2m: 4.2 }
};
const norm = normalizeOpenMeteoPayload(sampleRaw, '2026-12-06T10:15:00.000Z');
assert.strictEqual(norm.normalized_value, 4.2);
assert.strictEqual(norm.unit, '°C');
assert.strictEqual(norm.record_timezone, 'Asia/Seoul');
assert.strictEqual(norm.record_date, '2026-12-06');

console.log('ALL T04 VERIFICATION CHECKS PASSED!');