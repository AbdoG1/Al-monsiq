require('dotenv').config({ path: ['.env.local', '.env'] });
const fs = require('fs'), path = require('path');
const { makePool } = require('./db');
// نستخدم الرابط المباشر (غير المجمّع) لتنفيذ المخطط
const db = makePool(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL, 1);
db.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'))
  .then(() => { console.log('schema applied'); return db.end(); })
  .catch(e => { console.error(e.message); process.exit(1); });
