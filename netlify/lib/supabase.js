async function supabaseRequest(path, options = {}) {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) throw new Error('Thiếu cấu hình Supabase.');

  const response = await fetch(url + path, {
    ...options,
    signal: AbortSignal.timeout(8000),
    headers: {
      apikey: key,
      ...(key.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + key }),
      'Content-Type': 'application/json',
      ...options.headers
    }
  });
  if (!response.ok) throw new Error('Supabase HTTP ' + response.status);
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}

module.exports = { supabaseRequest };
