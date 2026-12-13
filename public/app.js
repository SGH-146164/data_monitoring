function formatDelta(comp) {

  if (!comp) return '-';

  if (comp.state !== 'comparable') {
    return '-';
  }

  const sign =
    comp.signed_delta > 0
      ? '+'
      : '';

  return `${sign}${comp.signed_delta} ${comp.unit}`;
}

function renderUsage(usage) {

  const el =
    document.getElementById(
      'monthly-usage'
    );

  if (!el || !usage) return;

  el.textContent =
    `${usage.count}/${usage.limit}`;
}

async function loadState() {

  const res =
    await fetch('/api/state');

  const data =
    await res.json();

  if (data.usage) {
    renderUsage(data.usage);
  }

  return data;
}

async function fetchLiveData() {

  const apiUrl =
    document.getElementById(
      'api-url'
    )?.value;

  const res =
    await fetch(
      '/api/live/fetch',
      {
        method: 'POST',
        headers: {
          'Content-Type':
            'application/json'
        },
        body: JSON.stringify({
          api_url: apiUrl
        })
      }
    );

  const data =
    await res.json();

  if (data.usage) {
    renderUsage(data.usage);
  }

  if (res.status === 429) {

    alert(
      '월 API 호출 한도를 초과했습니다.'
    );

    return;
  }

  alert(
    '실시간 데이터 조회 완료'
  );
}

function downloadTxtReport(
  live
) {

  const lines = [

    '=== 외부 데이터 모니터링 기록 (KST) ===',

    `현재값: ${
      live.current_reading
        ? `${live.current_reading.normalized_value} ${live.current_reading.unit}`
        : '-'
    }`,

    `출처: ${
      live.current_reading
        ? `${live.current_reading.source_name} (${live.current_reading.source_url})`
        : '-'
    }`,

    `출처 시각: ${
      live.current_reading
        ? live.current_reading.source_time
        : '-'
    }`,

    `조회 시각: ${
      live.current_reading
        ? live.current_reading.fetched_at
        : '-'
    }`,

    '기준 시간대: Asia/Seoul',

    `전일 대비: ${
      formatDelta(
        live.last_comparison
      )
    }`,

    '',

    '[일별 기록]',

    ...(live.daily_readings || [])
      .map(
        (r) =>
          `${r.record_date} | ${r.record_id} | ${r.normalized_value} ${r.unit} | source:${r.source_time} | fetched:${r.last_fetched_at}`
      )

  ];

  const blob =
    new Blob(
      [lines.join('\n')],
      {
        type:
          'text/plain;charset=utf-8'
      }
    );

  const url =
    URL.createObjectURL(blob);

  const a =
    document.createElement('a');

  a.href = url;

  a.download =
    `monitoring-log-${
      new Date()
        .toISOString()
        .slice(0, 10)
    }.txt`;

  a.click();

  URL.revokeObjectURL(url);
}

function downloadSummaryPng(
  live
) {

  const canvas =
    document.createElement(
      'canvas'
    );

  canvas.width = 900;
  canvas.height = 460;

  const ctx =
    canvas.getContext('2d');

  ctx.fillStyle =
    '#ffffff';

  ctx.fillRect(
    0,
    0,
    canvas.width,
    canvas.height
  );

  ctx.fillStyle =
    '#1b2430';

  ctx.font =
    'bold 22px sans-serif';

  ctx.fillText(
    '데이터 모니터링 요약 (Asia/Seoul)',
    36,
    54
  );

  const cur =
    live.current_reading;

  ctx.font =
    '18px sans-serif';

  const rows = [

    `현재 값: ${
      cur
        ? `${cur.normalized_value} ${cur.unit}`
        : '-'
    }`,

    `전일 대비: ${
      formatDelta(
        live.last_comparison
      )
    }`,

    `출처: ${
      cur
        ? cur.source_name
        : '-'
    }`,

    `출처 시각: ${
      cur
        ? cur.source_time
        : '-'
    }`,

    `조회 시각: ${
      cur
        ? cur.fetched_at
        : '-'
    }`,

    `저장 기록 수: ${
      (
        live.daily_readings ||
        []
      ).length
    }건`

  ];

  rows.forEach(
    (
      text,
      idx
    ) => {

      ctx.fillText(
        text,
        36,
        110 +
          idx * 46
      );

    }
  );

  const a =
    document.createElement(
      'a'
    );

  a.href =
    canvas.toDataURL(
      'image/png'
    );

  a.download =
    `monitoring-summary-${
      new Date()
        .toISOString()
        .slice(0, 10)
    }.png`;

  a.click();
}

document
  .getElementById(
    'btn-live-fetch'
  )
  ?.addEventListener(
    'click',
    fetchLiveData
  );

document
  .getElementById(
    'btn-download-txt'
  )
  ?.addEventListener(
    'click',
    async () => {

      const state =
        await loadState();

      downloadTxtReport(
        state.live
      );

    }
  );

document
  .getElementById(
    'btn-download-png'
  )
  ?.addEventListener(
    'click',
    async () => {

      const state =
        await loadState();

      downloadSummaryPng(
        state.live
      );

    }
  );

loadState();