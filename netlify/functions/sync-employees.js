const { syncEmployees } = require("./sync-employees-core");
exports.handler = async () => {
  if (process.env.ENABLE_SUPABASE_SYNC !== 'true') {
    return { statusCode: 404, body: '' };
  }

  try { const result = await syncEmployees(); return { statusCode: 200, body: JSON.stringify(result) }; } catch (error) { console.error(error); throw error; } };
