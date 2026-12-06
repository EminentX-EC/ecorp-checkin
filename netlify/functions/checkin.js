const { OAuth2Client } = require('google-auth-library');
const { supabaseRequest } = require('../lib/supabase');

const google = new OAuth2Client();
const emotions = new Set(['Chưa tốt lắm', 'Bình thường', 'Tốt', 'Tuyệt vời']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) return fail(503, 'Netlify chưa cấu hình GOOGLE_CLIENT_ID.');
  if (event.httpMethod === 'GET' && event.queryStringParameters?.config === '1') {
    return json(200, { success: true, googleClientId: clientId });
  }
  if (event.httpMethod !== 'POST') return fail(405, 'Method không được hỗ trợ.');

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return fail(400, 'Dữ liệu gửi lên không hợp lệ.');
  }
  if (!['getCurrentUser', 'submitCheckin'].includes(body?.action) ||
      typeof body.idToken !== 'string' || body.idToken.length > 8192) {
    return fail(400, 'Thiếu thông tin xác thực hoặc dữ liệu điểm danh.');
  }

  let account;
  try {
    const ticket = await google.verifyIdToken({ idToken: body.idToken, audience: clientId });
    account = ticket.getPayload();
  } catch {
    return fail(401, 'Phiên đăng nhập Google không hợp lệ. Vui lòng đăng nhập lại.');
  }
  if (!account?.email_verified || typeof account.email !== 'string') {
    return fail(401, 'Google chưa xác minh email.');
  }

  try {
    const email = account.email.trim().toLowerCase();
    const employeeQuery = new URLSearchParams({
      email: 'eq.' + email,
      active: 'eq.true',
      select: 'email,name,department,employee_id'
    });
    const [row] = await supabaseRequest('/rest/v1/employees?' + employeeQuery);
    if (!row) return fail(403, 'Email không có trong danh sách nhân viên đang hoạt động.');
    const employee = {
      email: row.email,
      name: row.name,
      department: row.department,
      employeeId: row.employee_id
    };
    if (body.action === 'getCurrentUser') return json(200, { success: true, employee });

    const data = body.data;
    const reason = typeof data?.emotionReason === 'string' ? data.emotionReason.trim() : '';
    if (typeof data?.checkinId !== 'string' || !uuid.test(data.checkinId) ||
        !Number.isFinite(data.latitude) || Math.abs(data.latitude) > 90 ||
        !Number.isFinite(data.longitude) || Math.abs(data.longitude) > 180 ||
        !Number.isFinite(data.accuracy) || data.accuracy < 0 ||
        !emotions.has(data.emotion) || reason.length > 2000 ||
        (data.emotion === 'Chưa tốt lắm' && !reason)) {
      return fail(422, 'Thông tin điểm danh chưa hợp lệ.');
    }

    const inserted = await supabaseRequest('/rest/v1/checkins?on_conflict=checkin_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({
        checkin_id: data.checkinId,
        email,
        latitude: data.latitude,
        longitude: data.longitude,
        accuracy: data.accuracy,
        emotion: data.emotion,
        emotion_reason: data.emotion === 'Chưa tốt lắm' ? reason : '',
        survey: data.diKhaoSat === true
      })
    });
    if (!inserted.length) {
      const query = new URLSearchParams({
        checkin_id: 'eq.' + data.checkinId,
        email: 'eq.' + email,
        select: 'id'
      });
      const [existing] = await supabaseRequest('/rest/v1/checkins?' + query);
      if (!existing) return fail(409, 'Mã điểm danh đã được sử dụng.');
    }
    return json(200, { success: true, employee });
  } catch (error) {
    console.error('checkin:', error.message);
    return fail(502, 'Không thể xử lý yêu cầu điểm danh. Vui lòng thử lại.');
  }
};

function fail(status, message) {
  return json(status, { success: false, message });
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body)
  };
}
