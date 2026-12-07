# المنسق

## تشغيل السيرفر + الويب
1. أنشئ قاعدة PostgreSQL ونفّذ `backend/schema.sql`.
2. انسخ `backend/.env.example` إلى `.env` وعدّل القيم، وضع ملف Firebase Service Account.
3. `cd backend && npm install && npm start` (الويب يُقدَّم من نفس السيرفر على `/`).
4. اجعل حسابك مشرفاً: `UPDATE students SET is_admin=true WHERE student_no='رقمك';`
5. من تبويب «حسابي» ارفع ملف النتائج، فيصل إشعار لكل طالب مطابق.

## تطبيق Flutter
1. `flutter create .` داخل مجلد flutter ثم استبدل `lib/main.dart` و`pubspec.yaml`.
2. شغّل `flutterfire configure` لربط Firebase.
3. غيّر `api` في main.dart لعنوان السيرفر.

## الرسائل التحفيزية
أضفها عبر `POST /api/admin/motivations` بجسم `[{"subject":"التشريح","text":"..."}]`. تُرسل يومياً 9 صباحاً (القاهرة) حسب مادة كل طالب.
