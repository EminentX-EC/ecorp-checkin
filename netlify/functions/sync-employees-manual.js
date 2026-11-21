const { syncEmployees, jsonResponse } = require("./sync-employees-core");
exports.handler = async (event) => {
  if (process.env.ENABLE_SUPABASE_SYNC !== 'true') {
    return { statusCode: 404, body: '' };
  }

  const secret = String(event.queryStringParameters?.secret || event.headers?.["x-sync-secret"] || event.headers?.["X-Sync-Secret"] || "").trim(); const expected = String(process.env.SYNC_SECRET || "").trim(); if (!expected) return jsonResponse(500,{success:false,message:"Server chưa cấu hình SYNC_SECRET."}); if (!secret || secret !== expected) return jsonResponse(401,{success:false,message:"Không được phép."}); try { return jsonResponse(200, await syncEmployees()); } catch (error) { console.error(error); return jsonResponse(500,{success:false,message:"Đồng bộ thất bại.",error:error.message||String(error)}); } };
