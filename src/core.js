'use strict';

const NORMALIZED_KEYS = Object.freeze([
  'signal_id',
  'normalized_value',
  'unit',
  'source_name',
  'source_url',
  'source_time',
  'fetched_at',
  'record_timezone',
  'record_date'
]);

const ERROR_CODES = Object.freeze([
  'timeout',
  'auth',
  'rate_limit',
  'offline',
  'schema_error'
]);

const ERROR_GUIDE = Object.freeze({
  none: {
    title: '정상 수신 (Fresh)',
    description: '외부 공개 데이터 원천에서 최신 값을 정상적으로 수신했습니다.',
    next_action: '추가 조치가 필요하지 않습니다. 다음 기준일(Asia/Seoul)에 다시 조회하면 전일 대비 변화가 자동 계산됩니다.'
  },
  timeout: {
    title: '외부 응답 지연 (Timeout)',
    description: '외부 데이터 원천이 제한 시간(deadline) 내에 응답하지 않아 마지막 정상값을 유지하고 있습니다.',
    next_action: '잠시 후 [다시 시도] 버튼을 눌러 재조회하거나 외부 원천의 응답 지연 상태를 확인하세요.'
  },
  auth: {
    title: '외부 원천 접근 거부 (401/403 Auth)',
    description: '외부 데이터 원천이 인증·권한 오류(HTTP 401/403)로 요청을 거절했습니다. 마지막 정상값은 보존됩니다.',
    next_action: '서버 환경변수(UPSTREAM_API_KEY 등)의 키 유효성·권한과 외부 원천의 공개 정책을 점검한 뒤 재시도하세요.'
  },
  rate_limit: {
    title: '외부 원천 호출 제한 (429 Rate Limit)',
    description: '단시간 과다 호출로 외부 데이터 원천이 요청을 제한했습니다. 마지막 정상값은 보존됩니다.',
    next_action: 'Retry-After 안내 시간만큼 대기한 뒤 재시도하고, 불필요한 반복 호출 간격을 늘리세요.'
  },
  offline: {
    title: '네트워크 오프라인 (Offline)',
    description: '서버에서 외부 네트워크로 연결할 수 없어 조회에 실패했습니다. 마지막 정상값은 보존됩니다.',
    next_action: '서버의 인터넷 연결 및 DNS/방화벽 상태를 확인한 뒤 [다시 시도]를 실행하세요.'
  },
  schema_error: {
    title: '응답 형식 변경 (Schema Error)',
    description: '외부 원천 응답의 필드 구조나 데이터 타입이 예상 스키마와 달라 반영을 중단했습니다. 마지막 정상값은 보존됩니다.',
    next_action: '원본 응답 구조를 확인해 서버 정규화(normalizer) 매핑 규칙을 업데이트한 뒤 재시도하세요.'
  }
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function kstDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError('fetched_at must be a valid ISO-8601 date-time');
  }
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function validateNormalizedReading(reading) {
  if (!reading || typeof reading !== 'object' || Array.isArray(reading)) {
    throw new TypeError('normalized reading must be an object');
  }

  const actualKeys = Object.keys(reading).sort();
  const expectedKeys = [...NORMALIZED_KEYS].sort();
  if (
    actualKeys.length !== expectedKeys.length ||
    actualKeys.some((key, index) => key !== expectedKeys[index])
  ) {
    throw new TypeError(`normalized reading keys must be exactly: ${NORMALIZED_KEYS.join(', ')}`);
  }

  if (!/^[a-z0-9][a-z0-9._-]*$/.test(reading.signal_id) || reading.signal_id.length > 100) {
    throw new TypeError('signal_id is invalid');
  }
  if (typeof reading.normalized_value !== 'number' || !Number.isFinite(reading.normalized_value)) {
    throw new TypeError('normalized_value must be a finite number');
  }
  for (const field of ['unit', 'source_name']) {
    if (typeof reading[field] !== 'string' || reading[field].trim() === '') {
      throw new TypeError(`${field} must be a non-empty string`);
    }
  }

  let sourceUrl;
  try {
    sourceUrl = new URL(reading.source_url);
  } catch {
    throw new TypeError('source_url must be an absolute URL');
  }
  if (sourceUrl.protocol !== 'https:') {
    throw new TypeError('source_url must use HTTPS');
  }

  if (reading.source_time !== null && Number.isNaN(new Date(reading.source_time).getTime())) {
    throw new TypeError('source_time must be a valid date-time or null');
  }
  if (Number.isNaN(new Date(reading.fetched_at).getTime())) {
    throw new TypeError('fetched_at must be a valid date-time');
  }
  if (reading.record_timezone !== 'Asia/Seoul') {
    throw new TypeError('record_timezone must be Asia/Seoul');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reading.record_date) || reading.record_date !== kstDate(reading.fetched_at)) {
    throw new TypeError('record_date must be the Asia/Seoul date derived from fetched_at');
  }

  return true;
}

function createEmptyBoardState(mode = 'live') {
  return {
    schema_version: 'aleph-t04-evaluation-state-v1',
    mode,
    daily_readings: [],
    current_reading: null,
    status: null,
    last_delta: null,
    last_comparison: {
      state: 'insufficient',
      direction: null,
      magnitude: null,
      signed_delta: null,
      unit: null
    },
    last_raw_snapshot: null,
    last_run: null,
    sequence: 0
  };
}

function recordIdFor(reading, prefix = 'rec') {
  return `${prefix}-${reading.signal_id}-${reading.record_date}`;
}

function comparisonFor(rows, current) {
  if (!current) {
    return { state: 'insufficient', direction: null, magnitude: null, signed_delta: null, unit: null };
  }
  const previous = rows
    .filter((row) => row.signal_id === current.signal_id && row.record_date < current.record_date)
    .sort((left, right) => right.record_date.localeCompare(left.record_date))[0];
  if (!previous) {
    return { state: 'insufficient', direction: null, magnitude: null, signed_delta: null, unit: null };
  }
  if (previous.unit !== current.unit) {
    return { state: 'unit_mismatch', direction: null, magnitude: null, signed_delta: null, unit: null };
  }
  const signed = Number((current.normalized_value - previous.normalized_value).toFixed(6));
  return {
    state: 'comparable',
    direction: signed > 0 ? 'increase' : signed < 0 ? 'decrease' : 'unchanged',
    magnitude: Math.abs(signed),
    signed_delta: signed,
    unit: current.unit
  };
}

function applySuccessfulReading(inputState, reading, runMeta = {}) {
  validateNormalizedReading(reading);
  const state = clone(inputState);
  const idPrefix = state.mode === 'sandbox' ? 'demo' : 'live';
  const existingIndex = state.daily_readings.findIndex(
    (row) => row.signal_id === reading.signal_id && row.record_date === reading.record_date
  );
  const existing = existingIndex >= 0 ? state.daily_readings[existingIndex] : null;
  const row = {
    record_id: existing ? existing.record_id : recordIdFor(reading, idPrefix),
    signal_id: reading.signal_id,
    record_date: reading.record_date,
    normalized_value: reading.normalized_value,
    unit: reading.unit,
    source_name: reading.source_name,
    source_url: reading.source_url,
    source_time: reading.source_time,
    record_timezone: reading.record_timezone,
    first_fetched_at: existing ? existing.first_fetched_at : reading.fetched_at,
    last_fetched_at: reading.fetched_at,
    reading: clone(reading)
  };

  if (existingIndex >= 0) {
    state.daily_readings[existingIndex] = row;
  } else {
    state.daily_readings.push(row);
  }
  state.daily_readings.sort((left, right) => left.record_date.localeCompare(right.record_date));

  state.current_reading = clone(reading);
  state.status = { freshness: 'fresh', error_code: 'none' };
  state.last_comparison = comparisonFor(state.daily_readings, row);
  state.last_delta = state.last_comparison.magnitude;
  state.sequence += 1;
  if (runMeta.raw_payload !== undefined) {
    state.last_raw_snapshot = {
      captured_at: reading.fetched_at,
      source_url: reading.source_url,
      raw_payload: clone(runMeta.raw_payload),
      stored_record: clone(row)
    };
  }
  state.last_run = {
    fixture_id: runMeta.fixture_id || null,
    virtual_now: runMeta.virtual_now || reading.fetched_at,
    outcome: 'success',
    error_code: 'none',
    retry_after_seconds: null
  };
  return state;
}

function applyError(inputState, errorCode, runMeta = {}) {
  if (!ERROR_CODES.includes(errorCode)) {
    throw new TypeError(`unsupported error code: ${errorCode}`);
  }
  const state = clone(inputState);
  state.status = { freshness: 'stale', error_code: errorCode };
  state.sequence += 1;
  state.last_run = {
    fixture_id: runMeta.fixture_id || null,
    virtual_now: runMeta.virtual_now || null,
    outcome: 'error',
    error_code: errorCode,
    retry_after_seconds: runMeta.retry_after_seconds ?? null
  };
  return state;
}

function runFixture(inputState, fixture) {
  const meta = {
    fixture_id: fixture.fixture_id,
    virtual_now: fixture.virtual_now,
    retry_after_seconds:
      fixture.transport && fixture.transport.headers && fixture.transport.headers['retry-after']
        ? Number(fixture.transport.headers['retry-after'])
        : null,
    raw_payload: fixture.payload
  };

  if (fixture.transport.mode === 'timeout') return applyError(inputState, 'timeout', meta);
  if (fixture.transport.mode === 'offline') return applyError(inputState, 'offline', meta);
  if (fixture.transport.status === 401 || fixture.transport.status === 403) {
    return applyError(inputState, 'auth', meta);
  }
  if (fixture.transport.status === 429) return applyError(inputState, 'rate_limit', meta);
  if (fixture.transport.status >= 200 && fixture.transport.status < 300) {
    try {
      return applySuccessfulReading(inputState, fixture.payload, meta);
    } catch {
      return applyError(inputState, 'schema_error', meta);
    }
  }
  return applyError(inputState, 'schema_error', meta);
}

module.exports = {
  ERROR_CODES,
  ERROR_GUIDE,
  NORMALIZED_KEYS,
  applyError,
  applySuccessfulReading,
  comparisonFor,
  createEmptyBoardState,
  kstDate,
  runFixture,
  validateNormalizedReading
};