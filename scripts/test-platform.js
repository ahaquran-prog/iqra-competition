'use strict';
// اختبارات المنصة الموحّدة: ترقية قاعدة بيانات قائمة، والأدوار المتعددة، وولي الأمر وأبنائه.
// تبدأ بقاعدة بيانات بالمخطط القديم (قبل دور «member») لتتحقق من أن الترقية لا تفقد الحسابات ولا الجلسات.
// التشغيل: npm test
const os = require('os');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iqra-platform-'));
const file = path.join(tmp, 'iqra.db');
process.env.DATA_DIR = tmp;
process.env.IQRA_DB_FILE = file;
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD = 'Admin-12345';

// ---- قاعدة بيانات بالمخطط السابق، فيها إدارة عليا ومتسابق وجلسة ----
{
  const old = new Database(file);
  old.exec(`
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, login TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK (role IN ('contestant','judge','coordinator','chief','exec','top','screen')),
    section TEXT NOT NULL DEFAULT '' CHECK (section IN ('','M','F')), specialty TEXT NOT NULL DEFAULT '',
    pass_hash TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, created_by INTEGER, last_login INTEGER);
  CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
  CREATE TABLE people (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER UNIQUE REFERENCES users(id), national_id TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL, phone TEXT NOT NULL, phone2 TEXT NOT NULL DEFAULT '', birth_year INTEGER,
    gender TEXT NOT NULL DEFAULT '' CHECK (gender IN ('','M','F')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);`);
  const now = Date.now(), h = bcrypt.hashSync('Admin-12345', 4), hc = bcrypt.hashSync('Contest-123', 4);
  old.prepare("INSERT INTO users(id,login,name,role,pass_hash,created_at) VALUES (1,'admin','الإدارة العليا','top',?,?)").run(h, now);
  old.prepare("INSERT INTO users(id,login,name,phone,role,pass_hash,created_at) VALUES (2,'880101001','أحمد محمد علي حسن','33000001','contestant',?,?)").run(hc, now);
  old.prepare("INSERT INTO people(user_id,national_id,full_name,phone,birth_year,gender,created_at,updated_at) VALUES (2,'880101001','أحمد محمد علي حسن','33000001',2012,'M',?,?)").run(now, now);
  old.prepare("INSERT INTO sessions VALUES ('old-session',2,?,?)").run(now, now + 3600e3);
  old.close();
}

const app = require('../server');
const db = require('../lib/db');
const P = require('../lib/platform');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name, extra !== undefined ? JSON.stringify(extra) : ''); } };
function client(base) {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'X-Iqra': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
}

(async () => {
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    console.log('ترقية قاعدة البيانات القائمة');
    ok('قيد الدور في جدول الحسابات صار يقبل «member»', db.prepare("SELECT sql FROM sqlite_master WHERE name='users'").get().sql.includes("'member'"));
    ok('بقيت الحسابات كما هي', db.prepare('SELECT COUNT(*) n FROM users').get().n === 2 && db.prepare('SELECT role FROM users WHERE id=2').get().role === 'contestant');
    ok('بقيت الجلسات ومرجعها إلى الحسابات', db.prepare("SELECT user_id FROM sessions WHERE token_hash='old-session'").get().user_id === 2);
    ok('لا مراجع مكسورة بعد الترقية', db.pragma('foreign_key_check').length === 0);
    ok('الجداول الجديدة موجودة', ['user_roles', 'guardians'].every((t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t)));
    ok('حذف حساب ما زال يحذف جلساته (المرجع سليم بعد إعادة البناء)', (() => { const t = db.transaction(() => { db.prepare("INSERT INTO users(id,login,name,role,pass_hash,created_at) VALUES (99,'tmpx','x','judge','x',0)").run(); db.prepare("INSERT INTO sessions VALUES ('s99',99,0,0)").run(); db.prepare('DELETE FROM users WHERE id=99').run(); return !db.prepare("SELECT 1 FROM sessions WHERE token_hash='s99'").get(); }); return t(); })());

    const admin = client(base);
    let r = await admin('POST', '/api/login', { login: 'admin', password: 'Admin-12345' });
    ok('الإدارة العليا تدخل بكلمة مرورها القديمة بعد الترقية', r.status === 200 && r.data.user.role === 'top');
    const contestant = client(base);
    r = await contestant('POST', '/api/login', { login: '880101001', password: 'Contest-123' });
    ok('المتسابق القديم يدخل كما كان', r.status === 200 && r.data.user.role === 'contestant');
    r = await contestant('GET', '/api/me');
    ok('حسابي يعرض أدواره في المنصة: المتسابق دوره في المسابقة فقط', r.status === 200 && r.data.platform.roles.length === 1 && r.data.platform.roles[0].module === 'competition');

    console.log('حساب ولي الأمر');
    const parent = client(base);
    r = await parent('POST', '/api/signup', { kind: 'member', nationalId: '٧٥٠٢٠٢٠٠٢', fullName: 'فاطمة عبدالله أحمد سالم', phone: '33000002', password: 'Parent-123' });
    ok('إنشاء حساب ولي أمر بدور «عضو المنصة»', r.status === 200 && r.data.user.role === 'member', r.data);
    r = await parent('GET', '/api/me');
    ok('لولي الأمر ملف في السجل، ولا أدوار له في المسابقة', r.data.platform.personId && r.data.platform.roles.length === 0);
    ok('عضو المنصة لا يصل إلى صفحات المتسابق', (await parent('GET', '/api/my')).status === 403);
    ok('ولا إلى قائمة المسجلين', (await parent('GET', '/api/registrations')).status === 403);
    ok('ولا إلى حسابات الكادر', (await parent('GET', '/api/users')).status === 403);
    ok('ولا يُعامل معاملة الإدارة في القرعة', (await parent('GET', '/api/my/draws')).status === 403);

    const kid = { nationalId: '150505005', fullName: 'يوسف علي حسن محمد', birthYear: '٢٠١٥', gender: 'M', relation: 'mother' };
    r = await parent('POST', '/api/family/children', kid);
    ok('إضافة ابن (والأرقام العربية في سنة الميلاد تُقبل)', r.status === 200 && r.data.child.birthYear === 2015 && r.data.child.relationName === 'الأم' && !r.data.child.hasAccount, r.data);
    const kidId = r.data.child && r.data.child.id;
    ok('الابن بلا حساب، وهاتف التواصل هاتف ولي أمره', (() => { const p = db.prepare('SELECT * FROM people WHERE id=?').get(kidId); return p && p.user_id === null && p.phone === '33000002'; })());
    ok('لا يُضاف رقم هوية مكرر', (await parent('POST', '/api/family/children', kid)).status === 409);
    ok('لا يربط ولي الأمر نفسه بملف موجود لغيره (يحتاج تحقق الإدارة)', (await parent('POST', '/api/family/children', { ...kid, nationalId: '880101001' })).status === 409);
    ok('رفض الاسم غير الرباعي', (await parent('POST', '/api/family/children', { ...kid, nationalId: '150505006', fullName: 'يوسف علي' })).status === 400);
    ok('رفض سنة ميلاد غير صحيحة', (await parent('POST', '/api/family/children', { ...kid, nationalId: '150505006', birthYear: '1800' })).status === 400);
    ok('رفض صلة قرابة غير معروفة', (await parent('POST', '/api/family/children', { ...kid, nationalId: '150505006', relation: 'uncle' })).status === 400);
    r = await parent('GET', '/api/family');
    ok('أبنائي يعرض الابن', r.status === 200 && r.data.children.length === 1 && r.data.children[0].fullName === kid.fullName);
    r = await parent('PATCH', `/api/family/children/${kidId}`, { birthYear: 2016 });
    ok('ولي الأمر يصحح بيانات ابنه', r.status === 200 && r.data.child.birthYear === 2016);
    ok('غيره لا يرى الابن ولا يعدّله (ولا يعرف بوجوده)', (await contestant('PATCH', `/api/family/children/${kidId}`, { birthYear: 2014 })).status === 404);
    r = await contestant('POST', '/api/family/children', { ...kid, nationalId: '160606006', fullName: 'مريم أحمد محمد علي', gender: 'F', relation: 'father' });
    ok('المتسابق ولي أمر أيضًا: يضيف أبناءه من حسابه', r.status === 200);
    ok('كادر بلا ملف في السجل لا يضيف أبناء', (await admin('POST', '/api/family/children', { ...kid, nationalId: '170707007' })).status === 409);

    console.log('أدوار الوحدات');
    r = await admin('POST', '/api/users', { login: 'teacher.salem', name: 'سالم خالد يوسف', role: 'member' });
    ok('إنشاء حساب معلم متطوع بدور «عضو المنصة» دون قسم', r.status === 200 && r.data.user.role === 'member', r.data);
    const tid = r.data.user.id;
    r = await admin('POST', `/api/admin/users/${tid}/roles`, { module: 'education', role: 'teacher', section: 'M' });
    ok('منح دور معلم في التعليم القرآني لقسم الرجال', r.status === 200 && r.data.role.roleName === 'معلم' && r.data.role.section === 'M', r.data);
    const roleId = r.data.role && r.data.role.id;
    ok('لا يُمنح الدور نفسه مرتين', (await admin('POST', `/api/admin/users/${tid}/roles`, { module: 'education', role: 'teacher', section: 'M' })).status === 409);
    ok('رفض وحدة أو دور غير معروف', (await admin('POST', `/api/admin/users/${tid}/roles`, { module: 'education', role: 'judge' })).status === 400);
    r = await admin('POST', `/api/admin/users/2/roles`, { module: 'risali', role: 'trainee' });
    ok('حساب واحد بأكثر من دور: متسابق ومتدرب في الرسالي', r.status === 200 && r.data.roles.map((x) => x.module).join(',') === 'competition,risali');
    const tUser = db.prepare('SELECT * FROM users WHERE id=?').get(tid);
    ok('فحص الدور على الخادم: معلم في قسمه', P.hasRole(tUser, 'education', 'teacher', 'M'));
    ok('ولا يمتد إلى القسم الآخر', !P.hasRole(tUser, 'education', 'teacher', 'F'));
    ok('ولا إلى دور آخر', !P.hasRole(tUser, 'education', 'supervisor', 'M'));
    ok('غير الإدارة العليا لا تمنح الأدوار', (await parent('POST', `/api/admin/users/${tid}/roles`, { module: 'education', role: 'supervisor' })).status === 403);
    r = await admin('DELETE', `/api/admin/users/${tid}/roles/${roleId}`);
    ok('سحب الدور', r.status === 200 && r.data.roles.length === 0 && !P.hasRole(tUser, 'education', 'teacher', 'M'));

    console.log('ربط ولي الأمر بابن موجود (الإدارة)');
    r = await admin('POST', '/api/admin/guardians', { guardianNationalId: '750202002', childNationalId: '880101001', relation: 'mother', reason: 'تحقق من شهادة الميلاد' });
    ok('الإدارة تربط ملفًا موجودًا بولي أمره بعد التحقق', r.status === 200 && r.data.children.length === 2);
    ok('لا يتكرر الربط', (await admin('POST', '/api/admin/guardians', { guardianNationalId: '750202002', childNationalId: '880101001', relation: 'mother' })).status === 409);
    ok('ولا يُربط في الاتجاه المعاكس', (await admin('POST', '/api/admin/guardians', { guardianNationalId: '880101001', childNationalId: '750202002', relation: 'father' })).status === 409);
    const gp = db.prepare("SELECT id FROM people WHERE national_id='750202002'").get().id, cp = db.prepare("SELECT id FROM people WHERE national_id='880101001'").get().id;
    r = await admin('GET', `/api/admin/people/${cp}/family`);
    ok('ملف الشخص يعرض أولياء أمره', r.status === 200 && r.data.guardians.length === 1 && r.data.guardians[0].relationName === 'الأم');
    ok('فك الربط يحتاج سببًا', (await admin('DELETE', `/api/admin/guardians/${gp}/${cp}`, {})).status === 400);
    ok('فك الربط بسبب مكتوب', (await admin('DELETE', `/api/admin/guardians/${gp}/${cp}`, { reason: 'ربط خاطئ' })).status === 200);
    ok('كل ذلك في سجل التدقيق', ['grant', 'revoke', 'link', 'unlink'].every((a) => db.prepare('SELECT 1 FROM audit WHERE action=?').get(a)));
    r = await parent('PATCH', `/api/family/children/${cp}`, { birthYear: 2010 });
    ok('بعد فك الربط لا يصل ولي الأمر إلى الملف', r.status === 404);
  } catch (e) { fail++; console.error(e); }
  srv.close();
  console.log(`\n${pass} نجح، ${fail} أخفق`);
  process.exit(fail ? 1 : 0);
})();
