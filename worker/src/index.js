/**
 * Logbook UC — Cloudflare Worker backend
 *
 * Routes:
 *   GET  /                              health check
 *   POST /                              submit form (JSON body, formType field routes to table)
 *   GET  /export?type=para_changes      XLSX download (opens directly in Excel)
 *   GET  /export?type=downtimes         XLSX download (opens directly in Excel)
 *   GET  /rows?list=para_changes|downtimes|damaged_parts&from=YYYY-MM-DD&to=YYYY-MM-DD
 *                                       one quarter (at most) of a list as JSON;
 *                                       viewer.html shows it and builds its Excel
 *                                       file in the browser. (/export above is
 *                                       the old full rebuild, kept for bookmarks.)
 *
 * Bindings (configured in wrangler.toml):
 *   env.DB                  D1 database
 *   env.TEAMS_WEBHOOK_URL   optional, set via `wrangler secret put TEAMS_WEBHOOK_URL`
 */

import ExcelJS from 'exceljs';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    if (request.method === 'GET' && url.pathname === '/') {
      return jsonResponse({ status: 'alive', time: new Date().toISOString() });
    }

    if (request.method === 'GET' && url.pathname === '/export') {
      return await handleExport(url, env);
    }

    if (request.method === 'GET' && url.pathname === '/rows') {
      return await handleRows(url, env);
    }

    if (request.method === 'GET' && url.pathname === '/send-test-email') {
      return await handleSendTestEmail(url, env);
    }

    if (request.method === 'POST' && url.pathname === '/') {
      return await handleSubmit(request, env);
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404);
  },

  // Cron handler — runs on the schedule defined in wrangler.toml.
  // Currently unwired (no `crons` set yet); will fire daily once enabled.
  async scheduled(_event, env, _ctx) {
    try {
      await sendDailyEmail(env);
    } catch (e) {
      console.error('Daily email failed:', e.message);
    }
  },
};

async function handleSubmit(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
  }

  const { formType } = body;
  if (!formType) {
    return jsonResponse({ ok: false, error: 'Missing formType' }, 400);
  }

  // process tags the row as PKG or LnS so the two logbook pages stay
  // independently filterable on export. Old clients may not send it;
  // default to PKG for backward compatibility.
  const VALID_PROCESSES = new Set(['PKG', 'LnS']);
  const process = VALID_PROCESSES.has(body.process) ? body.process : 'PKG';

  try {
    let result;
    if (formType === 'para_change') {
      result = await env.DB.prepare(
        `INSERT INTO para_changes
         (client_timestamp, process, site, line, section, anode_cathode, unit, assy, change_time, changed_by, param, previous_value, new_value, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        body.client_timestamp ?? null,
        process,
        body.site ?? null,
        body.line ?? null,
        body.section ?? null,
        body.anode_cathode ?? null,
        body.unit ?? null,
        body.assy ?? null,
        body.change_time ?? null,
        body.changed_by ?? null,
        body.param ?? null,
        body.previous_value ?? null,
        body.new_value ?? null,
        body.reason ?? null
      ).run();
    } else if (formType === 'downtime') {
      result = await env.DB.prepare(
        `INSERT INTO downtimes
         (client_timestamp, process, site, line, section, anode_cathode, unit, assy, type, occurrence_time, recovery_time, duration_minutes, technician, symptom, cause, countermeasure)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        body.client_timestamp ?? null,
        process,
        body.site ?? null,
        body.line ?? null,
        body.section ?? null,
        body.anode_cathode ?? null,
        body.unit ?? null,
        body.assy ?? null,
        body.type ?? null,
        body.occurrence_time ?? null,
        body.recovery_time ?? null,
        body.duration_minutes ?? null,
        body.technician ?? null,
        body.symptom ?? null,
        body.cause ?? null,
        body.countermeasure ?? null
      ).run();
    } else if (formType === 'damaged_part') {
      const { row, quantity, invalid } = readDamagedPart(body);
      if (invalid.length) {
        return jsonResponse({ ok: false, error: `Missing or invalid: ${invalid.join(', ')}` }, 400);
      }
      result = await env.DB.prepare(
        `INSERT INTO damaged_parts
         (client_timestamp, process, site, occurred_date, section, anode_cathode, unit, assy, axis,
          part_name, part_number, maker, quantity, affected_line, donor_line, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        body.client_timestamp == null ? null : String(body.client_timestamp).slice(0, 40),
        process, row.site, row.occurred_date, row.section, row.anode_cathode, row.unit, row.assy,
        row.axis, row.part_name, row.part_number, row.maker, quantity, row.affected_line,
        row.donor_line, row.remarks
      ).run();
    } else {
      return jsonResponse({ ok: false, error: `Unknown formType: ${formType}` }, 400);
    }

    const insertedId = result?.meta?.last_row_id;

    if (env.TEAMS_WEBHOOK_URL) {
      try {
        await postToTeams(env.TEAMS_WEBHOOK_URL, formType, body);
      } catch (e) {
        console.error('Teams webhook failed:', e.message);
      }
    }

    return jsonResponse({ ok: true, id: insertedId });
  } catch (e) {
    return jsonResponse({ ok: false, error: e.message }, 500);
  }
}

// 파손 부품 기록 (damaged parts): every field the form sends, with its length
// cap. `required` ones must be non-blank; the rest are stored as NULL when
// missing.
const DAMAGED_PART_FIELDS = [
  { k: 'site',          max: 50 },
  { k: 'occurred_date', max: 10,   required: true },
  { k: 'section',       max: 100,  required: true },
  { k: 'anode_cathode', max: 20 },
  { k: 'unit',          max: 200,  required: true },
  { k: 'assy',          max: 100,  required: true },
  { k: 'axis',          max: 50 },
  { k: 'part_name',     max: 200,  required: true },
  { k: 'part_number',   max: 100,  required: true },
  { k: 'maker',         max: 100 },
  { k: 'affected_line', max: 20,   required: true },
  { k: 'donor_line',    max: 20 },
  { k: 'remarks',       max: 2000 },
];

function readDamagedPart(body) {
  const row = {};
  const invalid = [];
  for (const f of DAMAGED_PART_FIELDS) {
    const raw = body[f.k];
    const v = raw == null ? '' : String(raw).trim().slice(0, f.max);
    if (f.required && !v) invalid.push(f.k);
    row[f.k] = v || null;
  }
  const quantity = Number(body.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) invalid.push('quantity');
  if (row.occurred_date && !isDateString(row.occurred_date)) invalid.push('occurred_date');
  // 탈거 호기 is the machine the part was taken from, so it can't be the
  // machine it went into.
  if (row.donor_line && row.donor_line === row.affected_line) invalid.push('donor_line');
  return { row, quantity, invalid };
}

function isDateString(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

const TEAMS_CARDS = {
  para_change: {
    title: 'Parameter Change Logged', color: 'Accent',
    fields: ['site', 'line', 'section', 'anode_cathode', 'unit', 'assy', 'change_time', 'changed_by', 'param', 'previous_value', 'new_value', 'reason'],
  },
  downtime: {
    title: 'Downtime Event Logged', color: 'Attention',
    fields: ['site', 'line', 'section', 'anode_cathode', 'unit', 'assy', 'type', 'occurrence_time', 'recovery_time', 'duration_minutes', 'technician', 'symptom', 'cause', 'countermeasure'],
  },
  damaged_part: {
    title: 'Damaged Part Logged', color: 'Warning',
    fields: ['site', 'occurred_date', 'section', 'anode_cathode', 'unit', 'assy', 'axis', 'part_name', 'part_number', 'maker', 'quantity', 'affected_line', 'donor_line', 'remarks'],
  },
};

async function postToTeams(webhookUrl, formType, body) {
  const cardCfg = TEAMS_CARDS[formType] || TEAMS_CARDS.downtime;
  const title = cardCfg.title;
  const fields = cardCfg.fields;

  const facts = [];
  for (const f of fields) {
    if (body[f] !== undefined && body[f] !== null && body[f] !== '') {
      facts.push({ title: f, value: String(body[f]) });
    }
  }

  const card = {
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard',
        version: '1.4',
        body: [
          { type: 'TextBlock', text: title, weight: 'Bolder', size: 'Large', color: cardCfg.color },
          { type: 'FactSet', facts },
        ],
      },
    }],
  };

  await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(card),
  });
}

// Column metadata for the XLSX export — DB column names mapped to friendly
// header labels and sensible Excel column widths (in characters).
const EXPORT_COLUMNS = {
  para_changes: {
    sheetName: 'Parameter Changes',
    dbColumns: ['id', 'server_timestamp', 'client_timestamp', 'process', 'site', 'line', 'section', 'anode_cathode', 'unit', 'assy', 'change_time', 'changed_by', 'param', 'previous_value', 'new_value', 'reason'],
    headers:   ['ID', 'Logged At (Server)', 'Logged At (Client)', 'Process', 'Site', 'Line', 'Section', 'A/C',          'Unit', 'Component', 'Change Time', 'Changed By', 'Parameter', 'Previous Value', 'New Value', 'Reason'],
    widths:    [ 6,    22,                   22,                   8,         14,     8,      18,        8,              40,     22,          18,            16,           22,          18,               18,          50 ],
  },
  downtimes: {
    sheetName: 'Downtime Log',
    dbColumns: ['id', 'server_timestamp', 'client_timestamp', 'process', 'site', 'line', 'section', 'anode_cathode', 'unit', 'assy', 'type', 'occurrence_time', 'recovery_time', 'duration_minutes', 'technician', 'symptom', 'cause', 'countermeasure'],
    headers:   ['ID', 'Logged At (Server)', 'Logged At (Client)', 'Process', 'Site', 'Line', 'Section', 'A/C',          'Unit', 'Component', 'Type', 'Occurrence',     'Recovery',       'Duration (min)',   'Technician', 'Symptom', 'Cause', 'Countermeasure'],
    widths:    [ 6,    22,                   22,                   8,         14,     8,      18,        8,              40,     22,          28,     18,                18,                14,                 16,           50,        50,      50 ],
  },
};

async function handleExport(url, env) {
  // Optional &process=PKG or &process=LnS narrows the export to one logbook.
  // Omitted = full export (PKG + LnS combined).
  const VALID_PROCESSES = new Set(['PKG', 'LnS']);
  const procParam = url.searchParams.get('process');
  const processFilter = VALID_PROCESSES.has(procParam) ? procParam : null;

  // ?type= picks one table; omitted/invalid = bundle both as separate tabs
  // (the default for the UI download link — one click, one file, two tabs).
  const ALL_TYPES = ['para_changes', 'downtimes'];
  const typeParam = url.searchParams.get('type');
  const types = ALL_TYPES.includes(typeParam) ? [typeParam] : ALL_TYPES;

  const buffer = await buildXlsxBuffer(types, env, processFilter);
  const today = new Date().toISOString().slice(0, 10);
  const slug = types.length === 1 ? `-${types[0]}` : '';
  const procSlug = processFilter ? `-${processFilter}` : '';
  const filename = `logbook-uc${procSlug}${slug}-${today}.xlsx`;

  return new Response(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      ...CORS_HEADERS,
    },
  });
}

// ───────────────────────── /rows (plain JSON, one quarter) ─────────────────────────
//
// Lists the viewer reads a quarter at a time. The Worker sends plain data and
// never builds an Excel file for these: on the Workers free plan a request
// gets 10 ms of CPU, and an xlsx build costs about 40 ms per 1,000 rows.
// viewer.html builds the Excel file in the browser instead.
const ROW_LISTS = {
  para_changes: {
    dateCol: 'change_time',
    columns: EXPORT_COLUMNS.para_changes.dbColumns,
  },
  downtimes: {
    dateCol: 'occurrence_time',
    columns: EXPORT_COLUMNS.downtimes.dbColumns,
  },
  damaged_parts: {
    dateCol: 'occurred_date',
    columns: ['id', 'server_timestamp', 'client_timestamp', 'process', 'site', 'occurred_date', 'section',
      'anode_cathode', 'unit', 'assy', 'axis', 'part_name', 'part_number', 'maker', 'quantity',
      'affected_line', 'donor_line', 'remarks'],
  },
};

// One request covers at most a quarter, so its cost stays small however big
// the table gets.
const MAX_RANGE_DAYS = 92;

async function handleRows(url, env) {
  const list = url.searchParams.get('list');
  const cfg = Object.prototype.hasOwnProperty.call(ROW_LISTS, list) ? ROW_LISTS[list] : null;
  if (!cfg) return jsonResponse({ ok: false, error: 'Unknown list' }, 400);

  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  if (!isDateString(from) || !isDateString(to) || to < from) {
    return jsonResponse({ ok: false, error: 'from and to must be YYYY-MM-DD, from <= to' }, 400);
  }
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > MAX_RANGE_DAYS) {
    return jsonResponse({ ok: false, error: `At most ${MAX_RANGE_DAYS} days per request` }, 400);
  }
  // `< day after to` keeps the whole `to` day even if the column holds a time.
  const toExclusive = new Date(Date.parse(to) + 86400000).toISOString().slice(0, 10);

  const [rows, first] = await env.DB.batch([
    env.DB.prepare(
      `SELECT ${cfg.columns.join(', ')} FROM ${list}
       WHERE ${cfg.dateCol} >= ? AND ${cfg.dateCol} < ? ORDER BY id DESC`
    ).bind(from, toExclusive),
    // earliest and latest dates in the table, so the viewer knows which
    // quarter tabs to show (a mistyped future date still gets a tab)
    env.DB.prepare(`SELECT MIN(${cfg.dateCol}) AS first, MAX(${cfg.dateCol}) AS last FROM ${list}`),
  ]);
  const span = (first.results && first.results[0]) || {};

  return new Response(JSON.stringify({
    ok: true,
    rows: rows.results || [],
    first: span.first || null,
    last: span.last || null,
  }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS_HEADERS },
  });
}

// Generates a styled XLSX ArrayBuffer with one sheet per table type.
// Reused by both the /export endpoint (download) and the daily email path.
// processFilter (optional) narrows to one logbook (PKG / LnS).
async function buildXlsxBuffer(typeOrTypes, env, processFilter = null) {
  const types = Array.isArray(typeOrTypes) ? typeOrTypes : [typeOrTypes];

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Logbook UC';
  wb.created = new Date();

  for (const type of types) {
    const cfg = EXPORT_COLUMNS[type];
    if (!cfg) continue;

    const sql = processFilter
      ? `SELECT ${cfg.dbColumns.join(', ')} FROM ${type} WHERE process = ? ORDER BY server_timestamp DESC`
      : `SELECT ${cfg.dbColumns.join(', ')} FROM ${type} ORDER BY server_timestamp DESC`;
    const stmt = processFilter
      ? env.DB.prepare(sql).bind(processFilter)
      : env.DB.prepare(sql);
    const result = await stmt.all();

    const ws = wb.addWorksheet(cfg.sheetName, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    ws.columns = cfg.dbColumns.map((dbCol, i) => ({
      header: cfg.headers[i],
      key: dbCol,
      width: cfg.widths[i],
    }));

    for (const row of (result.results || [])) {
      const rowObj = {};
      for (const col of cfg.dbColumns) {
        rowObj[col] = row[col] == null ? '' : row[col];
      }
      ws.addRow(rowObj);
    }

    const headerRow = ws.getRow(1);
    headerRow.height = 22;
    headerRow.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.alignment = { horizontal: 'left', vertical: 'middle' };
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF003DA5' } };
      cell.border = { bottom: { style: 'thin', color: { argb: 'FF002A73' } } };
    });
  }

  return await wb.xlsx.writeBuffer();
}

// ───────────────────────── Daily email (Resend) ─────────────────────────

async function sendDailyEmail(env) {
  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY secret is not set');

  const recipientsRaw = env.RECIPIENT_EMAILS || '';
  const recipients = recipientsRaw.split(',').map(s => s.trim()).filter(Boolean);
  if (recipients.length === 0) throw new Error('RECIPIENT_EMAILS secret is not set');

  // Counts in the last 24 hours for the email body.
  const paraCount = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM para_changes WHERE server_timestamp >= datetime('now', '-1 day')"
  ).first();
  const dtCount = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM downtimes WHERE server_timestamp >= datetime('now', '-1 day')"
  ).first();

  const today = new Date().toISOString().slice(0, 10);
  const subject = `Logbook UC — Daily Export (${today})`;

  // Generate both Excel files
  const paraXlsx = await buildXlsxBuffer('para_changes', env);
  const dtXlsx = await buildXlsxBuffer('downtimes', env);

  const text = [
    `Logbook UC — daily export for ${today}.`,
    ``,
    `Last 24 hours:`,
    `  • Parameter changes: ${paraCount.c}`,
    `  • Downtime entries: ${dtCount.c}`,
    ``,
    `Two Excel files are attached. Each contains the full history (not just the last 24 hours).`,
    ``,
    `— Logbook UC (automated)`,
  ].join('\n');

  const html = `
    <p>Logbook UC — daily export for <strong>${today}</strong>.</p>
    <p><strong>Last 24 hours:</strong></p>
    <ul>
      <li>Parameter changes: <strong>${paraCount.c}</strong></li>
      <li>Downtime entries: <strong>${dtCount.c}</strong></li>
    </ul>
    <p>Two Excel files are attached. Each contains the full history (not just the last 24 hours).</p>
    <p style="color:#888;font-size:12px;margin-top:24px">— Logbook UC (automated)</p>
  `;

  const payload = {
    from: 'Logbook UC <onboarding@resend.dev>',
    to: recipients,
    subject,
    text,
    html,
    attachments: [
      {
        filename: `logbook-uc-para_changes-${today}.xlsx`,
        content: arrayBufferToBase64(paraXlsx),
      },
      {
        filename: `logbook-uc-downtimes-${today}.xlsx`,
        content: arrayBufferToBase64(dtXlsx),
      },
    ],
  };

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Resend ${res.status}: ${err}`);
  }
  return await res.json();
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function handleSendTestEmail(url, env) {
  // Lightweight protection: require ?token=<TEST_EMAIL_TOKEN secret>
  const token = url.searchParams.get('token');
  const expected = env.TEST_EMAIL_TOKEN;
  if (!expected) return jsonResponse({ ok: false, error: 'TEST_EMAIL_TOKEN secret is not set' }, 500);
  if (token !== expected) return jsonResponse({ ok: false, error: 'Invalid or missing token' }, 401);

  try {
    const result = await sendDailyEmail(env);
    return jsonResponse({ ok: true, resend: result });
  } catch (e) {
    return jsonResponse({ ok: false, error: e.message }, 500);
  }
}

