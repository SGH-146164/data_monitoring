'use strict';

const { applyError, applySuccessfulReading, kstDate } = require('./core');

const SIGNAL_ID = 'seoul-air-temperature-c';
const SOURCE_NAME = 'Open-Meteo Public Weather API (Seoul)';
const PUBLIC_SOURCE_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.9780&current=temperature_2m&timezone=Asia%2FSeoul';

function resolveTargetUrl(customUrl) {
  if (!customUrl || typeof customUrl !== 'string' || !customUrl.trim()) {
    return PUBLIC_SOURCE_URL;
  }
  const parsed = new URL(customUrl.trim());
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS API URLs are allowed');
  }
  return parsed.toString();
}

function normalizeOpenMeteoPayload(rawJson, fetchedAtIso, sourceUrl = PUBLIC_SOURCE_URL) {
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
    source_url: sourceUrl,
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

  let targetUrl;
  try {
    targetUrl = resolveTargetUrl(options.apiUrl);
  } catch {
    return applyError(currentState, 'schema_error', { virtual_now: nowIso });
  }

  const serverOnlyKey = process.env.UPSTREAM_API_KEY || '';
  const headers = { Accept: 'application/json' };
  if (serverOnlyKey) {
    headers['Authorization'] = `Bearer ${serverOnlyKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetchImpl(targetUrl, {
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
    const normalized = normalizeOpenMeteoPayload(rawJson, nowIso, targetUrl);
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
  normalizeOpenMeteoPayload,
  resolveTargetUrl
};