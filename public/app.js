'use strict';

let cachedErrorGuide = {};

function formatDelta(comparison) {
  if (!comparison || comparison.state !== 'comparable') {
    return '전일 대비 변화: 비교 기준일 부족 (1일차)';
  }
  const sign = comparison.signed_delta > 0 ? '+' : '';
  const dirKo =
    comparison.direction === 'increase'
      ? '상승'
      : comparison.direction === 'decrease'
      ? '하락'
      : '변동 없음';
  return `전일 대비 변화: ${sign}${comparison.signed_delta} ${comparison.unit} (${dirKo}, 절대값 ${comparison.magnitude})`;
}

function renderStatusBadges(status) {
  if (!status) {
    return '<span class="badge-pill">상태: 미조회</span>';
  }
  const freshBadge =
    status.freshness === 'fresh'
      ? '<span class="badge-pill badge-fresh">fresh (최신 정상)</span>'
      : '<span class="badge-pill badge-stale">stale (오래된 값 유지)</span>';
  const errBadge =
    status.error_code === 'none'
      ? '<span class="badge-pill">error_code: none</span>'
      : `<span class="badge-pill badge-err">error_code: ${status.error_code}</span>`;
  return `${freshBadge} ${errBadge}`;
}

function renderErrorBanner(bannerEl, status, lastRun) {
  if (!status || status.error_code === 'none') {
    bannerEl.classList.add('hidden');
    bannerEl.innerHTML = '';
    return;
  }
  const guide = cachedErrorGuide[status.error_code] || {
    title: status.error_code,
    description: '외부 데이터 조회 오류가 발생했습니다.',
    next_action: '다시 시도를 실행하세요.'
  };
  const retryNote =
    lastRun && lastRun.retry_after_seconds
      ? ` (서버 권장 대기 시간 Retry-After: ${lastRun.retry_after_seconds}초)`
      : '';
  bannerEl.classList.remove('hidden');
  bannerEl.innerHTML = `
    <strong>[${status.freshness.toUpperCase()} / ${status.error_code}] ${guide.title}${retryNote}</strong>
    <div>원인: ${guide.description}</div>
    <div>다음 조치: ${guide.next_action}</div>
  `;
}

function renderDailyRows(tbodyEl, rows, emptyMsg) {
  if (!rows || rows.length === 0) {
    tbodyEl.innerHTML = `<tr><td colspan="6" class="empty">${emptyMsg}</td></tr>`;
    return;
  }
  tbodyEl.innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td class="mono">${r.record_date}</td>
        <td class="mono">${r.record_id}</td>
        <td><strong>${r.normalized_value}</strong></td>
        <td>${r.unit}</td>
        <td class="mono">${r.source_time || 'null'}</td>
        <td class="mono">${r.last_fetched_at}</td>
      </tr>
    `
    )
    .join('');
}

function renderLive(live) {
  document.getElementById('live-status-badges').innerHTML = renderStatusBadges(live.status);
  renderErrorBanner(document.getElementById('live-error-banner'), live.status, live.last_run);

  const cur = live.current_reading;
  if (cur) {
    const staleTag = live.status && live.status.freshness === 'stale' ? ' [STALE]' : '';
    document.getElementById('live-value').textContent = `${cur.normalized_value} ${cur.unit}${staleTag}`;
    document.getElementById('live-delta').textContent = formatDelta(live.last_comparison);
    document.getElementById('live-source-name').textContent = cur.source_name;
    const link = document.getElementById('live-source-url');
    link.textContent = cur.source_url;
    link.href = cur.source_url;
    document.getElementById('live-source-time').textContent = cur.source_time || 'null';
    document.getElementById('live-fetched-at').textContent = cur.fetched_at;
    document.getElementById('live-timezone').textContent = cur.record_timezone;
    document.getElementById('live-record-date').textContent = cur.record_date;
  } else {
    document.getElementById('live-value').textContent = '-';
    document.getElementById('live-delta').textContent = '전일 대비 변화: -';
    document.getElementById('live-source-name').textContent = 'Open-Meteo Public Weather API (Seoul)';
    document.getElementById('live-source-url').textContent = '조회 전';
    document.getElementById('live-source-time').textContent = '-';
    document.getElementById('live-fetched-at').textContent = '-';
    document.getElementById('live-record-date').textContent = '-';
  }

  renderDailyRows(
    document.getElementById('live-daily-rows'),
    live.daily_readings,
    '아직 저장된 실제 기록이 없습니다. 상단 조회 버튼을 눌러 첫 조회를 실행하세요.'
  );

  const snapEl = document.getElementById('live-snapshot-box');
  if (live.last_raw_snapshot) {
    snapEl.textContent = JSON.stringify(
      {
        captured_at: live.last_raw_snapshot.captured_at,
        displayed_value: cur ? `${cur.normalized_value} ${cur.unit}` : null,
        stored_record: live.last_raw_snapshot.stored_record,
        raw_upstream_response: live.last_raw_snapshot.raw_payload
      },
      null,
      2
    );
  }
}

function renderSandbox(sb) {
  const statusBar = document.getElementById('sandbox-status-bar');
  const lastFixture = sb.last_run && sb.last_run.fixture_id ? `마지막 실행: ${sb.last_run.fixture_id}` : '실행 전';
  statusBar.innerHTML = `${renderStatusBadges(sb.status)} <span class="badge-pill">${lastFixture}</span>`;
  renderErrorBanner(document.getElementById('sandbox-error-banner'), sb.status, sb.last_run);

  const cur = sb.current_reading;
  if (cur) {
    const staleTag = sb.status && sb.status.freshness === 'stale' ? ' [STALE - 마지막 정상값 유지]' : '';
    document.getElementById('sb-value').textContent = `${cur.normalized_value} ${cur.unit}${staleTag}`;
    document.getElementById('sb-delta').textContent = formatDelta(sb.last_comparison);
    document.getElementById('sb-source').textContent = `${cur.source_name} (${cur.record_timezone})`;
    document.getElementById('sb-times').textContent = `출처: ${cur.source_time || 'null'} | 조회: ${cur.fetched_at}`;
    document.getElementById('sb-record-date').textContent = `최근 기준일: ${cur.record_date}`;
  } else {
    document.getElementById('sb-value').textContent = '-';
    document.getElementById('sb-delta').textContent = '전일 대비 변화: -';
    document.getElementById('sb-source').textContent = '-';
    document.getElementById('sb-times').textContent = '-';
    document.getElementById('sb-record-date').textContent = '-';
  }
  document.getElementById('sb-row-count').textContent = `${(sb.daily_readings || []).length}건`;

  renderDailyRows(
    document.getElementById('sb-daily-rows'),
    sb.daily_readings,
    '합성 상태가 비어 있습니다. T04-NORMAL-D1-A부터 실행해 보세요.'
  );
}

function renderAssets(assets) {
  if (!assets) return;
  document.getElementById('asset-package-id').textContent = `Package ID: ${assets.package_id}`;
  const badge = document.getElementById('asset-summary-badge');
  badge.textContent = assets.all_matched ? 'SHA-256 전체 일치' : '불일치 항목 있음';
  badge.className = `badge-pill ${assets.all_matched ? 'badge-fresh' : 'badge-err'}`;

  document.getElementById('asset-rows').innerHTML = assets.checks
    .map(
      (c) => `
      <tr>
        <td class="mono">${c.path}</td>
        <td>${c.bytes ?? '-'}</td>
        <td class="mono">${c.actual || '-'}</td>
        <td>${c.match ? '일치 (OK)' : '불일치'}</td>
      </tr>
    `
    )
    .join('');
}

async function replayFixture(fixtureId) {
  const res = await fetch('/api/sandbox/replay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fixture_id: fixtureId })
  });
  const data = await res.json();
  if (data.sandbox) renderSandbox(data.sandbox);
}

async function resetSandbox() {
  const res = await fetch('/api/sandbox/reset', { method: 'POST' });
  const data = await res.json();
  if (data.sandbox) renderSandbox(data.sandbox);
}

function setupFixtureButtons(fixtureIds) {
  const container = document.getElementById('fixture-buttons');
  container.innerHTML = fixtureIds
    .map((id) => {
      const isOk = id.includes('NORMAL') || id.includes('RECOVER');
      return `<button class="btn ${isOk ? 'fixture-ok' : 'fixture-fail'}" data-fixture="${id}">${id}</button>`;
    })
    .join('');

  container.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => replayFixture(btn.dataset.fixture));
  });
}

async function init() {
  const res = await fetch('/api/state');
  const data = await res.json();
  cachedErrorGuide = data.error_guide || {};
  setupFixtureButtons(data.fixtures || []);
  renderLive(data.live);
  renderSandbox(data.sandbox);
  renderAssets(data.assets);

  document.getElementById('btn-live-fetch').addEventListener('click', async () => {
    const btn = document.getElementById('btn-live-fetch');
    btn.disabled = true;
    btn.textContent = '조회 중...';
    try {
      const r = await fetch('/api/live/fetch', { method: 'POST' });
      const d = await r.json();
      if (d.live) renderLive(d.live);
    } finally {
      btn.disabled = false;
      btn.textContent = '실시간 공개 데이터 조회 / 다시 시도';
    }
  });

  document.getElementById('btn-sandbox-reset').addEventListener('click', resetSandbox);

  document.getElementById('btn-seq-normal').addEventListener('click', async () => {
    await resetSandbox();
    await replayFixture('T04-NORMAL-D1-A');
    await replayFixture('T04-NORMAL-D1-B');
    await replayFixture('T04-NORMAL-D2');
  });

  document.getElementById('btn-seq-recover').addEventListener('click', async () => {
    await resetSandbox();
    await replayFixture('T04-NORMAL-D1-A');
    await replayFixture('T04-NORMAL-D1-B');
    await replayFixture('T04-TIMEOUT');
    await replayFixture('T04-RECOVER-D2');
  });
}

init();