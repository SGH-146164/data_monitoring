'use strict';

const { applyError, applySuccessfulReading, kstDate } = require('./core');

// 비개인 공개 데이터 소스: Open-Meteo Seoul 현재 기온(°C)
// 비밀키(API Key)가 전혀 필요하지 않으며, 서버 측에서만 외부 URL을 호출합니다.
const SIGNAL_ID = 'seoul-air-temperature-c';
const SOURCE_NAME = 'Open-Meteo Public Weather API (Seoul)';
const PUBLIC_SOURCE_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.9780&current=temperature_2m&timezone=Asia%2FSeoul';

function normalizeOpenMeteoPayload(rawJson, fetchedAtIso) {
  if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
    throw new TypeError('Invalid root JSON object');
  }
  const current = rawJson.current;
  const units = rawJson.current_units;
  if (!current || typeof current !== 'object' || !units || typeof units !== 'object') {
    throw new TypeError('Missing current or current_units block');
  }
  const temp = current.temperature_2m;
  if (typeof temp !== 'number' || !Number.isFinite(temp)) {
    throw new TypeError('temperature_2m must be a finite number');
  }
  const rawTime = current.time;
  if (typeof rawTime !== 'string' || rawTime.trim() === '') {
    throw new TypeError('current.time must be a non-empty string');
  }
  const sourceTimeIso = /([zZ]|[+-]\d{2}:\d{2})$/.test(rawTime) ? rawTime : `${rawTime}:00+09:00`;
  if (Number.isNaN(new Date(sourceTimeIso).getTime())) {
    throw new TypeError('Invalid source_time format');
  }

  return {
    signal_id: SIGNAL_ID,
    normalized_value: temp,
    unit: typeof units.temperature_2m === 'string' && units.temperature_2m.trim() ? units.temperature_2m.trim() : '°C',
    source_name: SOURCE_NAME,
    source_url: PUBLIC_SOURCE_URL,
    source_time: new Date(sourceTimeIso).toISOString(),
    fetched_at: fetchedAtIso,
    record_timezone: 'Asia/Seoul',
    record_date: kstDate(fetchedAtIso)
  };
}

async function fetchAndApplyLiveReading(currentState, options = {}) {
  const timeoutMs = Number(options.timeoutMs || process.env.UPSTREAM_TIMEOUT_MS || 5000);
  const fetchImpl = options.fetchImpl || global.fetch;
  const nowIso = options.nowIso || new Date().toISOString();

  // 선택적 서버 전용 환경변수 예시 (브라우저로 절대 전달하지 않음)
  const serverOnlyKey = process.env.UPSTREAM_API_KEY || '';
  const headers = { Accept: 'application/json' };
  if (serverOnlyKey) {
    headers['Authorization'] = `Bearer ${serverOnlyKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetchImpl(PUBLIC_SOURCE_URL, {
      method: 'GET',
      headers,
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(timer);
    if (err && err.name === 'AbortError') {
      return applyError(currentState, 'timeout', { virtual_now: nowIso });
    }
    return applyError(currentState, 'offline', { virtual_now: nowIso });
  }
  clearTimeout(timer);

  if (response.status === 401 || response.status === 403) {
    return applyError(currentState, 'auth', { virtual_now: nowIso });
  }
  if (response.status === 429) {
    const retryAfter = response.headers && typeof response.headers.get === 'function'
      ? Number(response.headers.get('retry-after')) || null
      : null;
    return applyError(currentState, 'rate_limit', {
      virtual_now: nowIso,
      retry_after_seconds: retryAfter
    });
  }
  if (!response.ok) {
    return applyError(currentState, 'schema_error', { virtual_now: nowIso });
  }

  try {
    const rawJson = await response.json();
    const normalized = normalizeOpenMeteoPayload(rawJson, nowIso);
    return applySuccessfulReading(currentState, normalized, {
      virtual_now: nowIso,
      raw_payload: rawJson
    });
  } catch {
    return applyError(currentState, 'schema_error', { virtual_now: nowIso });
  }
}

module.exports = {
  PUBLIC_SOURCE_URL,
  SIGNAL_ID,
  SOURCE_NAME,
  fetchAndApplyLiveReading,
  normalizeOpenMeteoPayload
};