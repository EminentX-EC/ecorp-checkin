/**
 * ECORP Check-in
 * Core: Supabase checkins -> Google Sheet CHECKIN
 *
 * Google Sheet CHECKIN columns (A:J):
 * A Timestamp
 * B Email
 * C Latitude
 * D Longitude
 * E Accuracy
 * F Ảnh
 * G Cảm xúc
 * H Lý do
 * I Đi khảo sát
 * J CheckinId
 */

const SHEET_NAME = 'CHECKIN';
const { randomUUID } = require('node:crypto');
const { supabaseRequest } = require('../lib/supabase');
const BATCH_SIZE = 500;

async function syncCheckins() {
  const token = randomUUID();
  const claimed = await supabaseRequest('/rest/v1/rpc/claim_checkin_sync', {
    method: 'POST',
    body: JSON.stringify({ lock_token: token })
  });
  if (!claimed) return { success: true, skipped: true };

  try {
    const query = new URLSearchParams({
      sheet_synced_at: 'is.null',
      select: 'id,checkin_id,email,timestamp,latitude,longitude,accuracy,emotion,emotion_reason,survey',
      order: 'created_at.asc,id.asc',
      limit: String(BATCH_SIZE)
    });
    const rows = await supabaseRequest('/rest/v1/checkins?' + query);
    if (!rows.length) return { success: true, appended: 0 };

    const sheetId = requiredEnv('GOOGLE_SHEET_ID');
    const accessToken = await getGoogleAccessToken(parseServiceAccount());
    const { startRow, existingIds } = await readSheetPosition(accessToken, sheetId);
    const pending = rows.filter(row => !existingIds.has(row.checkin_id));
    await appendToSheet(accessToken, sheetId, pending.map(toSheetRow), startRow);

    const ids = rows.map(row => row.id);
    for (let offset = 0; offset < ids.length; offset += 100) {
      const batch = ids.slice(offset, offset + 100);
      const filter = new URLSearchParams({ id: 'in.(' + batch.join(',') + ')' });
      await supabaseRequest('/rest/v1/checkins?' + filter, {
        method: 'PATCH',
        body: JSON.stringify({ sheet_synced_at: new Date().toISOString() })
      });
    }
    return { success: true, appended: pending.length, alreadyPresent: rows.length - pending.length };
  } finally {
    await supabaseRequest('/rest/v1/checkin_sync_lock?name=eq.sheets&token=eq.' + token, {
      method: 'DELETE'
    });
  }
}

function toSheetRow(row) {
  return [
    formatVietnamDateTime(row.timestamp),
    row.email ?? '',
    row.latitude ?? '',
    row.longitude ?? '',
    row.accuracy ?? '',
    '',
    row.emotion ?? '',
    row.emotion_reason ? "'" + row.emotion_reason : '',
    row.survey === true ? 'x' : '',
    row.checkin_id ?? ''
  ];
}


function formatVietnamDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${map.day}/${map.month}/${map.year} ${map.hour}:${map.minute}:${map.second}`;
}

async function appendToSheet(accessToken, sheetId, values, startRow) {
  if (!values.length) return;
  // Write only A:J so the existing formulas in K and later columns stay in place.
  const endRow = startRow + values.length - 1;
  const range = `${SHEET_NAME}!A${startRow}:J${endRow}`;

  // A direct values.update does not create new grid rows. If the sheet has
  // reached its current row limit, expand the grid first. This only adds
  // empty grid rows; it does NOT insert/move any existing rows, so K+ and
  // their ARRAYFORMULA remain untouched.
  await ensureSheetRows(accessToken, sheetId, endRow);

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`;

  const response = await fetch(url, {
    method: 'PUT',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      range,
      majorDimension: 'ROWS',
      values
    })
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(`Google Sheets lỗi khi ghi CHECKIN: ${data.error?.message || 'không ghi được dữ liệu'}`);
  }

  return data;
}

async function ensureSheetRows(accessToken, sheetId, requiredRow) {
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))`;

  const metaResponse = await fetch(metaUrl, {
    method: 'GET',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  const meta = await metaResponse.json();
  if (!metaResponse.ok) {
    throw new Error(`Google Sheets lỗi khi đọc cấu hình CHECKIN: ${meta.error?.message || 'không đọc được cấu hình sheet'}`);
  }

  const sheet = meta.sheets?.find(s => s.properties?.title === SHEET_NAME);
  if (!sheet) {
    throw new Error(`Không tìm thấy sheet ${SHEET_NAME}`);
  }

  const sheetNumericId = sheet.properties.sheetId;
  const currentRowCount = Number(sheet.properties.gridProperties?.rowCount || 0);

  if (requiredRow <= currentRowCount) return;

  // Add a little headroom so the next few check-ins do not immediately need
  // another grid expansion. appendDimension expands the grid only; it does
  // not insert data rows or move any existing content/formulas.
  const rowsToAdd = Math.max(requiredRow - currentRowCount, 20);
  const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`;

  const response = await fetch(batchUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      requests: [{
        appendDimension: {
          sheetId: sheetNumericId,
          dimension: 'ROWS',
          length: rowsToAdd
        }
      }]
    })
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(`Google Sheets lỗi khi mở rộng số dòng CHECKIN: ${data.error?.message || 'không thể mở rộng sheet'}`);
  }
}

async function readSheetPosition(accessToken, sheetId) {
  const ranges = new URLSearchParams({ majorDimension: 'COLUMNS' });
  ranges.append('ranges', SHEET_NAME + '!A:A');
  ranges.append('ranges', SHEET_NAME + '!J:J');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?${ranges}`;
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + accessToken },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Google Sheets HTTP ' + response.status);
  const { valueRanges } = await response.json();
  const timestamps = valueRanges[0]?.values?.[0] || [];
  const ids = valueRanges[1]?.values?.[0] || [];
  return {
    startRow: Math.max(1, timestamps.length, ids.length) + 1,
    existingIds: new Set(ids.slice(1).map(id => String(id).trim().toLowerCase()))
  };
}

function parseServiceAccount() {
  const raw = String(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) throw new Error('Thiếu GOOGLE_SERVICE_ACCOUNT_JSON.');

  try {
    const account = JSON.parse(raw);
    if (!account.client_email || !account.private_key) {
      throw new Error('Service Account JSON thiếu client_email hoặc private_key.');
    }
    return account;
  } catch (error) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON không hợp lệ: ' + error.message);
  }
}

async function getGoogleAccessToken(account) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }));

  const unsigned = `${header}.${payload}`;
  const signer = require('crypto').createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(account.private_key);
  const assertion = `${unsigned}.${base64url(signature)}`;

  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    })
  });

  const data = await tokenResponse.json();
  if (!tokenResponse.ok || !data.access_token) {
    throw new Error(`Google OAuth lỗi: ${data.error_description || data.error || 'không lấy được access token'}`);
  }

  return data.access_token;
}

function requiredEnv(name) {
  const value = String(process.env[name] || '').trim();
  if (!value) throw new Error(`Thiếu ${name}.`);
  return value;
}

function base64url(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buffer.toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

module.exports = { syncCheckins };
