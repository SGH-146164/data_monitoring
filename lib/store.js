'use strict';

const fs = require('fs');
const path = require('path');
const { createEmptyBoardState, kstDate } = require('./core');

const DATA_DIR = process.env.VERCEL
  ? '/tmp/t04-data'
  : path.join(__dirname, '..', 'data');
const LIVE_STATE_FILE = path.join(DATA_DIR, 'live-state.json');
const USAGE_FILE = path.join(DATA_DIR, 'api-usage.json');
const DEFAULT_MONTHLY_LIMIT = 20;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function writeJsonAtomic(filePath, data) {
  ensureDataDir();
  const tmpFile = `${filePath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpFile, filePath);
}

function getMonthlyLimit(overrideLimit) {
  const raw = overrideLimit ?? process.env.MONTHLY_API_LIMIT ?? DEFAULT_MONTHLY_LIMIT;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_MONTHLY_LIMIT;
  return Math.floor(parsed);
}

function currentKstMonth(nowIso = new Date().toISOString()) {
  return kstDate(nowIso).slice(0, 7);
}

function loadUsageState(nowIso = new Date().toISOString(), overrideLimit) {
  ensureDataDir();
  const month = currentKstMonth(nowIso);
  const limit = getMonthlyLimit(overrideLimit);
  let stored = { month, count: 0, limit, updated_at: nowIso };
  if (fs.existsSync(USAGE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf-8'));
      if (parsed && parsed.month === month && typeof parsed.count === 'number') {
        stored = { month, count: parsed.count, limit, updated_at: parsed.updated_at || nowIso };
      }
    } catch {
      // 손상된 사용량 파일은 당월 0건으로 초기화
    }
  }
  stored.limit = limit;
  return stored;
}

function consumeMonthlyQuota(nowIso = new Date().toISOString(), overrideLimit) {
  const usage = loadUsageState(nowIso, overrideLimit);
  if (usage.count >= usage.limit) {
    return { allowed: false, usage };
  }
  const next = {
    month: usage.month,
    count: usage.count + 1,
    limit: usage.limit,
    updated_at: nowIso
  };
  writeJsonAtomic(USAGE_FILE, next);
  return { allowed: true, usage: next };
}

function loadLiveState() {
  ensureDataDir();
  if (!fs.existsSync(LIVE_STATE_FILE)) {
    const initial = createEmptyBoardState('live');
    saveLiveState(initial);
    return initial;
  }
  try {
    return JSON.parse(fs.readFileSync(LIVE_STATE_FILE, 'utf-8'));
  } catch {
    const fallback = createEmptyBoardState('live');
    saveLiveState(fallback);
    return fallback;
  }
}

function saveLiveState(state) {
  writeJsonAtomic(LIVE_STATE_FILE, state);
}

module.exports = {
  DATA_DIR,
  DEFAULT_MONTHLY_LIMIT,
  LIVE_STATE_FILE,
  USAGE_FILE,
  consumeMonthlyQuota,
  getMonthlyLimit,
  loadLiveState,
  loadUsageState,
  saveLiveState
};