'use strict';

const fs = require('fs');
const path = require('path');
const { createEmptyBoardState } = require('./core');

const DATA_DIR = process.env.VERCEL
  ? '/tmp/t04-data'
  : path.join(__dirname, '..', 'data');
const LIVE_STATE_FILE = path.join(DATA_DIR, 'live-state.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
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
  ensureDataDir();
  const tmpFile = `${LIVE_STATE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpFile, LIVE_STATE_FILE);
}

module.exports = {
  LIVE_STATE_FILE,
  loadLiveState,
  saveLiveState
};