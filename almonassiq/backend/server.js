require('dotenv').config({ path: ['.env.local', '.env'] });
const express = require('express'), cors = require('cors'), path = require('path');
const bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken');
const multer = require('multer'), XLSX = require('xlsx');
const admin = require('firebase-admin'), { makePool } = require('./db');

const db = makePool(process.env.DATABASE_URL);
if (process.env.FIREBASE_SERVICE_ACCOUNT) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) admin.initializeApp({ credential: admin.credential.applicationDefault() });

const app = express(), upload = multer({ storage: multer.memoryStorage() });
app.use(cors(), express.json());
app.use(express.static(path.join(__dirname, 'public')));

const sign = u => jwt.sign({ id: u.id, admin: u.is_admin }, process.env.JWT_SECRET, { expiresIn: '30d' });
const auth = (req, res, next) => {
  try { req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'سجّل الدخول أولاً' }); }
};
const onlyAdmin = (req, res, next) => req.user.admin ? next() : res.status(403).json({ error: 'للمشرف فقط' });
const wrap = f => (q, s) => f(q, s).catch(e => { console.error(e); s.status(500).json({ error: 'حدث خطأ في الخادم' }); });
const rows = buf => { const wb = XLSX.read(buf); return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]); };

async function push(tokens, title, body) {
  if (!admin.apps.length || !tokens.length) return;
  for (let i = 0; i < tokens.length; i += 500)
    await admin.messaging().sendEachForMulticast({ tokens: tokens.slice(i, i + 500), notification: { title, body } });
}

// ---------- الحساب ----------
app.post('/api/register', wrap(async (req, res) => {
  const { student_no, name, password, year } = req.body;
  if (!student_no || !name || !password || password.length < 6) return res.status(400).json({ error: 'أكمل البيانات (كلمة المرور 6 أحرف على الأقل)' });
  const { rows: [u] } = await db.query(
    `INSERT INTO students(student_no,name,password_hash,year) VALUES($1,$2,$3,$4)
     ON CONFLICT DO NOTHING RETURNING *`,
    [student_no.trim(), name.trim(), await bcrypt.hash(password, 10), year || 1]);
  if (!u) return res.status(409).json({ error: 'هذا الرقم مسجّل مسبقاً' });
  res.json({ token: sign(u) });
}));

app.post('/api/login', wrap(async (req, res) => {
  const { rows: [u] } = await db.query('SELECT * FROM students WHERE student_no=$1', [(req.body.student_no || '').trim()]);
  if (!u || !(await bcrypt.compare(req.body.password || '', u.password_hash))) return res.status(401).json({ error: 'الرقم أو كلمة المرور غير صحيحة' });
  res.json({ token: sign(u) });
}));

app.get('/api/me', auth, wrap(async (req, res) => {
  const { rows: [u] } = await db.query('SELECT student_no,name,year,current_subject,is_admin FROM students WHERE id=$1', [req.user.id]);
  res.json(u);
}));
app.put('/api/me', auth, wrap(async (req, res) => {
  await db.query('UPDATE students SET current_subject=$1, year=COALESCE($2,year) WHERE id=$3', [req.body.current_subject || null, req.body.year || null, req.user.id]);
  res.json({ ok: true });
}));
app.post('/api/fcm', auth, wrap(async (req, res) => {
  await db.query('UPDATE students SET fcm_token=$1 WHERE id=$2', [req.body.token, req.user.id]);
  res.json({ ok: true });
}));

// ---------- النتائج والجدول ----------
app.get('/api/results', auth, wrap(async (req, res) => {
  const { rows } = await db.query(
    `SELECT r.subject,r.grade,r.max_grade,r.credits,r.term,r.published_at FROM results r
     JOIN students s ON s.student_no=r.student_no WHERE s.id=$1 ORDER BY r.term, r.subject`, [req.user.id]);
  res.json(rows);
}));
app.get('/api/schedule', auth, wrap(async (req, res) => {
  const { rows } = await db.query(
    `SELECT sc.day,sc.start_time,sc.end_time,sc.subject,sc.place FROM schedule sc
     JOIN students s ON s.year=sc.year WHERE s.id=$1 ORDER BY sc.id`, [req.user.id]);
  res.json(rows);
}));

// ---------- مهام وملاحظات وامتحانات وحضور ----------
const KINDS = ['task', 'note', 'exam', 'attendance'];
const okData = d => d && typeof d === 'object' && JSON.stringify(d).length < 5000;
app.get('/api/items', auth, wrap(async (req, res) => {
  const { rows } = await db.query('SELECT id,kind,data FROM items WHERE student_id=$1 AND ($2::text IS NULL OR kind=$2) ORDER BY id', [req.user.id, req.query.kind || null]);
  res.json(rows);
}));
app.post('/api/items', auth, wrap(async (req, res) => {
  if (!KINDS.includes(req.body.kind) || !okData(req.body.data)) return res.status(400).json({ error: 'بيانات غير صحيحة' });
  const { rows: [r] } = await db.query('INSERT INTO items(student_id,kind,data) VALUES($1,$2,$3) RETURNING id,kind,data', [req.user.id, req.body.kind, JSON.stringify(req.body.data)]);
  res.json(r);
}));
app.put('/api/items/:id', auth, wrap(async (req, res) => {
  if (!okData(req.body.data)) return res.status(400).json({ error: 'بيانات غير صحيحة' });
  const { rowCount } = await db.query('UPDATE items SET data=$1 WHERE id=$2 AND student_id=$3', [JSON.stringify(req.body.data), +req.params.id, req.user.id]);
  res.json({ ok: rowCount > 0 });
}));
app.delete('/api/items/:id', auth, wrap(async (req, res) => {
  await db.query('DELETE FROM items WHERE id=$1 AND student_id=$2', [+req.params.id, req.user.id]);
  res.json({ ok: true });
}));

// ---------- المشرف: رفع ملف النتائج (الأعمدة: student_no, subject, grade, max_grade, term, credits اختياري) ----------
app.post('/api/admin/results', auth, onlyAdmin, upload.single('file'), wrap(async (req, res) => {
  const data = rows(req.file.buffer).filter(r => r.student_no && r.subject && r.grade !== undefined);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    for (const r of data)
      await client.query(
        `INSERT INTO results(student_no,subject,grade,max_grade,term,credits) VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT (student_no,subject,term) DO UPDATE SET grade=EXCLUDED.grade,max_grade=EXCLUDED.max_grade,credits=EXCLUDED.credits,published_at=now()`,
        [String(r.student_no).trim(), r.subject, r.grade, r.max_grade || 100, r.term || 'الفصل الأول', r.credits || 1]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  const nos = [...new Set(data.map(r => String(r.student_no).trim()))];
  const { rows: t } = await db.query('SELECT fcm_token FROM students WHERE student_no=ANY($1) AND fcm_token IS NOT NULL', [nos]);
  await push(t.map(x => x.fcm_token), 'نزلت نتيجتك 🎓', 'افتح المنسق لرؤية درجاتك بالتفصيل');
  res.json({ imported: data.length, students: nos.length });
}));

// الأعمدة: year, day, start, end, subject, place
app.post('/api/admin/schedule', auth, onlyAdmin, upload.single('file'), wrap(async (req, res) => {
  const data = rows(req.file.buffer).filter(r => r.year && r.day && r.subject);
  const years = [...new Set(data.map(r => +r.year))];
  await db.query('DELETE FROM schedule WHERE year=ANY($1)', [years]);
  for (const r of data)
    await db.query('INSERT INTO schedule(year,day,start_time,end_time,subject,place) VALUES($1,$2,$3,$4,$5,$6)',
      [r.year, r.day, String(r.start || ''), String(r.end || ''), r.subject, r.place || null]);
  res.json({ imported: data.length });
}));

// body: [{subject:"التشريح", text:"..."}] — subject اختياري للرسائل العامة
app.post('/api/admin/motivations', auth, onlyAdmin, wrap(async (req, res) => {
  for (const m of req.body) await db.query('INSERT INTO motivations(subject,text) VALUES($1,$2)', [m.subject || null, m.text]);
  res.json({ ok: true });
}));

// ---------- إشعار تحفيزي يومي حسب المادة الحالية ----------
async function sendDaily() {
  const { rows: subs } = await db.query('SELECT DISTINCT current_subject s FROM students WHERE current_subject IS NOT NULL AND fcm_token IS NOT NULL');
  let n = 0;
  for (const { s } of subs) {
    const { rows: [m] } = await db.query('SELECT text FROM motivations WHERE subject=$1 OR subject IS NULL ORDER BY (subject=$1) DESC, random() LIMIT 1', [s]);
    if (!m) continue;
    const { rows: t } = await db.query('SELECT fcm_token FROM students WHERE current_subject=$1 AND fcm_token IS NOT NULL', [s]);
    await push(t.map(x => x.fcm_token), `رحلتك في ${s}`, m.text);
    n += t.length;
  }
  return n;
}
// تستدعيه Vercel Cron يومياً (الجدولة في vercel.json) مع Authorization: Bearer CRON_SECRET
app.get('/api/cron/daily', wrap(async (req, res) => {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'unauthorized' });
  res.json({ sent: await sendDaily() });
}));

if (require.main === module) app.listen(process.env.PORT || 3000, () => console.log('المنسق API running'));
module.exports = app;
