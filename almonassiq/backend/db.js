const { Pool } = require('pg');
// pg لا يدعم channel_binding، فنحذفه من الرابط ونبقي SSL مفعّلاً
function makePool(url, max = 10) {
  if (!url) throw new Error('DATABASE_URL غير موجود. شغّل neon deploy أو أنشئ .env.local');
  const u = new URL(url);
  u.searchParams.delete('channel_binding');
  return new Pool({ connectionString: u.toString(), ssl: { rejectUnauthorized: true }, max });
}
module.exports = { makePool };
