'use strict';
// اختبارات القبول الأساسية للتسجيل والصلاحيات. تعمل على قاعدة بيانات مؤقتة ولا تمس البيانات الفعلية.
// التشغيل: npm test
const os = require('os');
const fs = require('fs');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iqra-test-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_PASSWORD = 'Admin-12345';
process.env.ADMIN_USERNAME = 'admin';
const app = require('../server');
const db = require('../lib/db');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name, extra !== undefined ? JSON.stringify(extra) : ''); } };

function client(base) {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'X-Iqra': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    if (/spreadsheetml/.test(res.headers.get('content-type') || '')) return { status: res.status, data: Buffer.from(await res.arrayBuffer()), headers: res.headers };
    const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
}

(async () => {
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const admin = client(base);
  try {
    console.log('سلامة الواجهة');
    { const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
      const heads = [...src.matchAll(/else if \(a === '([\w-]+)'/g)].map((m) => m[1]);
      const dup = heads.filter((x, i) => heads.indexOf(x) !== i);
      ok('لا يتكرر اسم زر في معالج النقرات (كل زر يصل إلى صفحته)', !dup.length, dup); }
    console.log('الدخول والحسابات');
    let r = await admin('POST', '/api/login', { login: 'admin', password: 'Admin-12345' });
    ok('دخول الإدارة العليا', r.status === 200 && r.data.user.role === 'top');
    r = await admin('GET', '/api/registrations');
    ok('إلزام تغيير كلمة المرور المؤقتة', r.status === 403 && r.data.mustChange);
    const admin2 = client(base); await admin2('POST', '/api/login', { login: 'admin', password: 'Admin-12345' });
    r = await admin('POST', '/api/password', { current: 'Admin-12345', next: 'NewAdmin-2026' });
    ok('تغيير كلمة المرور', r.status === 200);
    r = await admin('GET', '/api/me');
    ok('تغيير كلمة المرور لا يُخرج صاحبها: جلسته الحالية باقية', r.status === 200 && r.data.user.mustChange === false);
    ok('وتنتهي جلساته على الأجهزة الأخرى', (await admin2('GET', '/api/me')).status === 401);
    const csrf = await fetch(base + '/api/logout', { method: 'POST' });
    ok('رفض الطلب دون ترويسة الحماية', csrf.status === 403);

    const mk = async (login, role, section, specialty) => {
      const x = await admin('POST', '/api/users', { login, name: 'حساب ' + login, role, section, specialty });
      const c = client(base); await c('POST', '/api/login', { login, password: x.data.tempPassword }); await c('POST', '/api/password', { current: x.data.tempPassword, next: 'Staff-pass-1' });
      return c;
    };
    r = await admin('POST', '/api/users', { login: '٥٦٨١٢٢٢٣٢', name: 'عبدالله أبوالحسن', role: 'top' });
    ok('اسم المستخدم يقبل الرقم الشخصي (ويُطبَّع من الأرقام العربية)', r.status === 200 && r.data.user.login === '568122232', r.data);
    { const cn = client(base); const lr = await cn('POST', '/api/login', { login: '568122232', password: r.data.tempPassword }); ok('الدخول بالرقم الشخصي لحساب الكادر', lr.status === 200 && lr.data.user.role === 'top'); }
    ok('لا يتكرر الرقم الشخصي في حسابين', (await admin('POST', '/api/users', { login: '568122232', name: 'x', role: 'top' })).status === 409);
    ok('اسم المستخدم بحروف وأرقام مختلطة غير صالح إن بدأ برقم', (await admin('POST', '/api/users', { login: '12ab', name: 'x', role: 'top' })).status === 400);
    r = await admin('POST', '/api/users', { login: 'execx', name: 'تنفيذي', role: 'exec' });
    ok('رفض حساب تنفيذي بلا قسم', r.status === 400);
    const execM = await mk('exec.m', 'exec', 'M'), execF = await mk('exec.f', 'exec', 'F'), chiefM = await mk('chief.m', 'chief', 'M'), judgeM = await mk('judge.m', 'judge', 'M', 'محكم جودة الحفظ الأول');

    console.log('التسجيل والأهلية');
    const ahmad = client(base);
    r = await ahmad('POST', '/api/signup', { nationalId: '٠١٢٣٤٥٦٧٨٩', fullName: '  أحمد   محمد علي الكعبي ', phone: '٠٥٠ ١٢٣ ٤٥٦٧', password: 'Ahmad-2026' });
    ok('إنشاء حساب متسابق بأرقام عربية', r.status === 200 && r.data.user.login === '0123456789', r.data);
    r = await client(base)('POST', '/api/signup', { nationalId: '0123456789', fullName: 'شخص آخر بالاسم نفسه', phone: '0500000000', password: 'Other-2026' });
    ok('REG02: الهوية نفسها لا تنشئ حسابًا ثانيًا', r.status === 409);
    r = await ahmad('GET', '/api/eligibility?year=2022');
    ok('AGE01: البراعم يرون الحفظ وحده', r.status === 200 && r.data.category.name === 'البراعم' && r.data.branches.map((b) => b.code).join() === 'hifz', r.data);
    r = await ahmad('GET', '/api/eligibility?year=2014');
    ok('اليافعون: الحفظ والتلاوة والتفسير', r.data.branches.map((b) => b.code).join() === 'hifz,tilawa,tafsir');
    const tilawa = r.data.branches.find((b) => b.code === 'tilawa');
    ok('التلاوة: ترتيل وتدوير بمقطع الفئة', tilawa.tracks.length === 2 && tilawa.tracks[0].content.includes('الزخرف'));
    ok('الحفظ: مقرر الفئة والمسارات لكل الأعمار', r.data.branches[0].tracks.map((t) => t.track).join() === 'cat,j5,j10,full');
    r = await ahmad('GET', '/api/eligibility?year=2025');
    ok('AGE03: سنة لا تقابل فئة', r.status === 400);
    r = await ahmad('POST', '/api/my/registration', { birthYear: 2022, gender: 'M', entries: [{ branch: 'hifz', track: 'cat' }, { branch: 'tilawa', track: 'tartil' }] });
    ok('AGE01: الخادم يرفض التلاوة للبراعم', r.status === 400);
    r = await ahmad('POST', '/api/my/registration', { birthYear: 2014, gender: 'M', entries: [{ branch: 'hifz', track: 'j5' }, { branch: 'tafsir', track: 'main' }] });
    ok('REG01: شخص واحد ومشاركتان', r.status === 200 && r.data.registration.entries.length === 2, r.data);
    const [r1, r2] = await Promise.all([1, 2].map(() => ahmad('POST', '/api/my/registration', { birthYear: 2014, gender: 'M', entries: [{ branch: 'hifz', track: 'j5' }, { branch: 'tafsir', track: 'main' }] })));
    ok('REG02: تكرار التأكيد لا ينشئ تسجيلًا ثانيًا', r1.status === 200 && r2.status === 200 && db.prepare('SELECT COUNT(*) n FROM registrations').get().n === 1);
    r = await ahmad('POST', '/api/my/registration', { birthYear: 2022, gender: 'M', entries: [{ branch: 'hifz', track: 'cat' }] });
    ok('AGE02: التحول إلى البراعم يزيل التفسير ويعيد المقرر', r.status === 200 && r.data.registration.categoryName === 'البراعم'
      && r.data.registration.entries.find((e) => e.branch === 'tafsir').status === 'withdrawn' && r.data.registration.entries.find((e) => e.branch === 'hifz').curriculum.includes('القدر'), r.data);
    const regId = r.data.registration.id;

    const sara = client(base);
    await sara('POST', '/api/signup', { nationalId: '987654321', fullName: 'سارة خالد عبدالله المري', phone: '+97333001122', password: 'Sara-2026' });
    r = await sara('POST', '/api/my/registration', { birthYear: 2010, gender: 'F', entries: [{ branch: 'tilawa', track: 'tadweer' }] });
    const saraReg = r.data.registration.id;
    ok('تسجيل متسابقة في قسم النساء', r.status === 200 && r.data.registration.section === 'F');

    console.log('الصلاحيات والأقسام');
    r = await ahmad('GET', '/api/registrations');
    ok('المتسابق لا يرى قائمة التسجيلات', r.status === 403);
    r = await ahmad('GET', '/api/registrations/' + saraReg);
    ok('المتسابق لا يفتح ملف متسابق آخر', r.status === 403);
    r = await judgeM('GET', '/api/registrations');
    ok('المحكم لا يرى التسجيلات', r.status === 403);
    r = await execM('GET', '/api/registrations');
    ok('التنفيذية (رجال) ترى قسمها فقط', r.data.total === 1 && r.data.rows[0].section === 'M');
    r = await execM('GET', '/api/registrations?section=F');
    ok('التنفيذية لا تتجاوز قسمها بتغيير المرشح', r.data.total === 1 && r.data.rows[0].section === 'M');
    r = await execM('GET', '/api/registrations/' + saraReg);
    ok('SEC02: سجل قسم النساء مرفوض لتنفيذية الرجال حتى مع معرفة المعرف', r.status === 404);
    r = await execF('POST', `/api/registrations/${regId}/correct`, { birthYear: 2014 });
    ok('تنفيذية النساء لا تصحح تسجيل رجال', r.status === 404);
    r = await chiefM('GET', '/api/registrations');
    ok('رئيس التحكيم: اطلاع بلا هوية أو هاتف', r.status === 200 && r.data.rows[0].nationalId === '' && r.data.rows[0].phone === '');
    r = await chiefM('POST', `/api/registrations/${regId}/correct`, { birthYear: 2014 });
    ok('رئيس التحكيم لا يصحح بيانات التسجيل', r.status === 403);
    r = await chiefM('GET', '/api/registrations.csv');
    ok('رئيس التحكيم لا يصدّر', r.status === 403);
    { const chiefB = await mk('chief.b', 'chief', '');
      const me = (await chiefB('GET', '/api/me')).data;
      const all = (await chiefB('GET', '/api/registrations')).data, onlyF = (await chiefB('GET', '/api/registrations?section=F')).data, mOnly = (await chiefM('GET', '/api/registrations?section=F')).data;
      ok('رئيس التحكيم للقسمين: يرى الرجال والنساء ويصفّي بالقسم', all.rows.some((x) => x.section === 'F') && all.rows.some((x) => x.section === 'M') && onlyF.rows.length && onlyF.rows.every((x) => x.section === 'F'), { me, n: all.rows.length });
      ok('رئيس التحكيم لقسم واحد يبقى في قسمه مهما طلب', mOnly.rows.every((x) => x.section === 'M'));
      ok('رئيس التحكيم للقسمين يرى سجل النساء ولا يصححه', (await chiefB('GET', '/api/registrations/' + saraReg)).status === 200 && (await chiefB('POST', `/api/registrations/${saraReg}/correct`, { birthYear: 2014 })).status === 403);
      ok('حساب التنفيذية ما زال يتطلب القسم', (await admin('POST', '/api/users', { login: 'exec.x', name: 'س', role: 'exec' })).status === 400); }
    r = await execM('GET', '/api/admin/competition');
    ok('التنفيذية لا تفتح إعداد الدورة', r.status === 403);
    r = await execM('GET', '/api/users');
    ok('التنفيذية لا تدير الحسابات', r.status === 403);
    r = await admin('GET', '/api/registrations');
    ok('الإدارة العليا ترى القسمين', r.data.total === 2);
    r = await admin('GET', '/api/registrations?section=F');
    ok('الإدارة العليا تصفي بقسم', r.data.total === 1 && r.data.rows[0].section === 'F');

    console.log('المراجعة والتصحيح');
    r = await execM('POST', `/api/registrations/${regId}/status`, { status: 'accepted' });
    ok('لا يوجد مسار لمراجعة الطلبات أو قبولها', r.status === 404);
    r = await execM('POST', `/api/registrations/${regId}/correct`, { birthYear: 2014 });
    ok('معاينة أثر تغيير سنة الميلاد قبل التطبيق', r.status === 200 && r.data.preview.category.to === 'اليافعون' && r.data.preview.recurr.length === 1, r.data);
    r = await execM('POST', `/api/registrations/${regId}/correct`, { birthYear: 2014, confirm: true });
    ok('التصحيح يحتاج سببًا', r.status === 400);
    r = await execM('POST', `/api/registrations/${regId}/correct`, { birthYear: 2014, confirm: true, reason: 'خطأ في إدخال سنة الميلاد حسب الهوية' });
    ok('تطبيق التصحيح وتحديث المقرر', r.status === 200 && r.data.registration.categoryName === 'اليافعون');
    r = await execM('POST', `/api/registrations/${regId}/correct`, { gender: 'F', confirm: true, reason: 'نقل إلى قسم آخر' });
    ok('التنفيذية لا تنقل المتسابق للقسم الآخر', r.status === 403);
    r = await execM('GET', '/api/registrations/' + regId);
    ok('السجل يحفظ التصحيح بالسبب والقيم السابقة', r.data.history.some((h) => h.action === 'correct' && h.reason && h.before.birthYear === 2022));
    r = await execM('GET', '/api/registrations.csv');
    ok('تصدير CSV ضمن القسم', r.status === 200 && typeof r.data === 'string' && r.data.includes('أحمد') && !r.data.includes('سارة'));
    r = await execM('GET', '/api/registrations.xlsx');
    { const xr = require('../lib/xlsx').read(r.data); ok('تصدير المسجلين إلى Excel ضمن القسم، ورقم الهوية نصًا', r.status === 200 && xr[0][1] === 'الاسم الرباعي' && xr.some((x) => x[1].includes('أحمد')) && !xr.some((x) => x[1].includes('سارة')) && /^\d{10}$/.test(xr[1][2]), xr.slice(0, 2)); }
    const bad = await admin('POST', '/api/audit', {});
    ok('سجل التدقيق لا يُكتب من الواجهة', bad.status === 404);
    let threw = false; try { db.prepare('DELETE FROM audit').run(); } catch { threw = true; }
    ok('سجل التدقيق غير قابل للحذف في قاعدة البيانات', threw);

    console.log('اللجان والحضور والطوابير والنداء');
    const coordM = await mk('coord.m', 'coordinator', 'M'), screenM = await mk('screen.m', 'screen', 'M'), screenF = await mk('screen.f', 'screen', 'F');
    const ppl = {};
    for (const [k, nid, name, entries] of [['c1', '2000000001', 'بلال سامي عادل العمري', [['hifz', 'cat'], ['tilawa', 'tartil']]], ['c2', '2000000002', 'زياد فهد خالد الشمري', [['hifz', 'cat']]], ['c3', '2000000003', 'ثامر علي حسن الدوسري', [['tilawa', 'tartil']]], ['c4', '2000000004', 'ياسر نايف محمد العنزي', [['hifz', 'cat']]]]) {
      const c = client(base); await c('POST', '/api/signup', { nationalId: nid, fullName: name, phone: '05' + nid.slice(2), password: 'Pass-2026' });
      const x = await c('POST', '/api/my/registration', { birthYear: 2014, gender: 'M', entries: entries.map(([branch, track]) => ({ branch, track })) });
      ppl[k] = { c, reg: x.data.registration };
    }
    ok('التسجيل يُثبَّت مباشرة دون مراجعة أو قبول', ppl.c1.reg.status === 'accepted' && ppl.c1.reg.statusName === 'مسجّل');
    r = await execM('GET', '/api/committees');
    const hifzY = r.data.committees.find((x) => x.name === 'الحفظ: اليافعون'), tarY = r.data.committees.find((x) => x.name === 'الترتيل: اليافعون');
    ok('اللجان المبدئية: سبع لجان لقسم الرجال (لجان الفئات لمقرر الفئة، ولجنة الأجزاء والقرآن)', r.data.committees.length === 7 && hifzY && tarY);
    r = await execF('GET', '/api/committees');
    ok('تنفيذية النساء ترى لجان قسمها فقط', r.data.committees.length === 7 && r.data.committees.every((x) => x.section === 'F'));
    r = await execM('GET', '/api/reception?q=' + encodeURIComponent('ياسر'));
    ok('ATT01: البحث يجد الاسم أيًّا كان موضعه الأبجدي', r.data.total === 1 && r.data.rows[0].entries[0].candidates.length === 1);
    { const all = (await execM('GET', '/api/reception')).data.total;
      const pairs = db.prepare("SELECT DISTINCT e.branch, e.track FROM entries e JOIN registrations r ON r.id=e.registration_id WHERE r.section='M' AND r.status='accepted' AND e.status='active'").all();
      let good = pairs.length > 1, sum = 0;
      for (const x of pairs) {
        const t = (await execM('GET', `/api/reception?track=${x.branch}:${x.track}`)).data;
        const want = db.prepare("SELECT COUNT(DISTINCT r.id) n FROM entries e JOIN registrations r ON r.id=e.registration_id WHERE r.section='M' AND r.status='accepted' AND e.status='active' AND e.branch=? AND e.track=?").get(x.branch, x.track).n;
        if (t.total !== want || !t.rows.every((row) => row.entries.length)) good = false; sum += t.total;
      }
      ok('تصفية الاستقبال بالمسار تعطي من سجّلوا فيه فقط', good && sum >= all, pairs); }

    { const pub = (await client(base)('GET', '/api/public')).data, c = pub.competition;
      const exp = c.regClose ? Date.parse(c.regClose + 'T00:00:00+03:00') + 86400000 : null;
      ok('عداد التسجيل: موعد الانتهاء نهاية يوم الإغلاق بتوقيت المسابقة، ووقت الخادم مرسل', c.regCloseAt === exp && typeof pub.now === 'number', { regClose: c.regClose, at: c.regCloseAt, exp }); }
    console.log('لجنة التسجيل');
    const regM = await mk('desk.m', 'reg', 'M');
    r = await admin('POST', '/api/users', { login: 'desk.x', name: 'بلا قسم', role: 'reg' });
    ok('حساب لجنة التسجيل يتطلب القسم', r.status === 400);
    r = await regM('GET', '/api/reception');
    ok('لجنة التسجيل ترى الاستقبال في قسمها فقط', r.status === 200 && r.data.rows.length && r.data.rows.every((x) => x.section === 'M' || x.sectionName === 'قسم الرجال'));
    r = await regM('GET', '/api/stats');
    ok('لجنة التسجيل ترى أعداد لوحة القسم', r.status === 200 && r.data.total > 0 && r.data.accounts === undefined);
    { const blocked = [];
      for (const p of ['/api/registrations', '/api/committees/coverage', '/api/days', '/api/admin/materials', '/api/staff', '/api/sessions', '/api/users', '/api/results'])
        if ((await regM('GET', p)).status !== 403) blocked.push(p);
      ok('لجنة التسجيل لا تدخل غير الاستقبال ولوحة القسم', !blocked.length, blocked); }
    { const fr = db.prepare("SELECT id FROM registrations WHERE section='F' AND status='accepted' LIMIT 1").get();
      r = await regM('POST', '/api/checkin', { registrationId: fr.id, items: [] });
      ok('لجنة تسجيل الرجال لا تسجّل حضور قسم النساء', r.status === 404); }

    console.log('توزيع المتسابقين على أيام التصفيات');
    r = await execM('GET', '/api/days');
    const gH = r.data.groups.find((g) => g.label === 'الحفظ · اليافعون'), gT = r.data.groups.find((g) => g.label === 'التلاوة · ترتيل · اليافعون'), gJ = r.data.groups.find((g) => g.label === 'الحفظ · حفظ خمسة أجزاء');
    ok('التوزيع: مجموعة لكل مقرر — فئات الحفظ و5 و10 أجزاء والقرآن كاملًا، والترتيل والتدوير لكل فئة (دون التفسير)', r.data.groups.length === 14 && gH.registered === 4 && gJ.registered === 0 && gT.registered === 2
      && r.data.groups.some((g) => g.label === 'الحفظ · كامل القرآن') && r.data.groups.some((g) => g.label === 'التلاوة · تدوير · الكبار') && !r.data.groups.some((g) => g.branch === 'tafsir') && r.data.unassigned === 6, r.data.groups.map((g) => g.label + '=' + g.registered));
    { const f = (await execF('GET', '/api/days')).data; ok('التوزيع لقسم التنفيذية فقط', f.section === 'F' && f.entries === 1 && (await execM('GET', '/api/days?section=F')).data.section === 'M', f.entries); }
    const capsBody = (d1h, d1t, d2h, d2t) => ({ days: [{ date: '2026-12-03' }, { date: '2026-12-04' }], caps: [
      { dayNo: 1, curriculumId: gH.curriculumId, cap: d1h }, { dayNo: 1, curriculumId: gT.curriculumId, cap: d1t },
      { dayNo: 2, curriculumId: gH.curriculumId, cap: d2h }, { dayNo: 2, curriculumId: gT.curriculumId, cap: d2t }] });
    ok('رفض تاريخين متكررين', (await execM('PUT', '/api/days', { days: [{ date: '2026-12-03' }, { date: '2026-12-03' }] })).status === 400);
    r = await execM('PUT', '/api/days', capsBody(2, 1, 1, 1));
    ok('حفظ الأيام والسعة لكل مقرر', r.status === 200 && r.data.days.length === 2 && r.data.days[0].cap === 3 && r.data.days[0].label.includes('3 ديسمبر'), r.data);
    r = await execM('POST', '/api/days/distribute', { mode: 'all', order: 'registration' });
    ok('التوزيع يحترم السعة ويذكر من لم تتسع له', r.status === 200 && r.data.result.assigned === 5 && r.data.result.unassigned === 1, r.data.result);
    const dayOf = (k) => db.prepare('SELECT d.day_no n FROM day_assign a JOIN prelim_days d ON d.id=a.day_id WHERE a.entry_id=?').all(ppl[k].reg.entries[0].id).map((x) => x.n)[0];
    const c1d = db.prepare('SELECT DISTINCT d.day_no n FROM day_assign a JOIN prelim_days d ON d.id=a.day_id WHERE a.entry_id IN (?,?)').all(ppl.c1.reg.entries[0].id, ppl.c1.reg.entries[1].id);
    ok('صاحب المشاركتين يُجمع في يوم واحد', c1d.length === 1 && c1d[0].n === 1);
    ok('بأسبقية التسجيل: الأسبق في اليوم الأول ومن زاد عن السعة غير موزّع', dayOf('c2') === 2 && dayOf('c3') === 2 && dayOf('c4') === undefined, [dayOf('c2'), dayOf('c3'), dayOf('c4')]);
    ok('لا يرى المتسابق يومه قبل النشر', (await ppl.c1.c('GET', '/api/my/day')).data.days.length === 0);
    r = await execM('POST', '/api/days/publish', {});
    ok('اعتماد التوزيع ونشره يُشعر الموزعين', r.status === 200 && r.data.notified === 4 && r.data.published && !r.data.changed, r.data.notified);
    r = await ppl.c1.c('GET', '/api/my/day');
    ok('المتسابق يرى يومه وتاريخه وفروعه', r.data.days.length === 1 && r.data.days[0].name === 'اليوم الأول' && r.data.days[0].branches.length === 2);
    ok('إشعار يوم الحضور', (await ppl.c1.c('GET', '/api/notifications')).data.rows.some((n) => n.event === 'prelim_day' && n.title === 'يوم حضورك للتصفيات الأولية'));
    ok('إعادة النشر دون تغيير لا تكرر الإشعار', (await execM('POST', '/api/days/publish', {})).data.notified === 0);
    r = await execM('POST', '/api/days/move', { registrationId: ppl.c4.reg.id, dayId: (await execM('GET', '/api/days')).data.days[1].id });
    ok('نقل متسابق يدويًا (ولو تجاوز السعة) ويُعلَّم التوزيع بأنه تغيّر', r.status === 200 && dayOf('c4') === 2 && (await execM('GET', '/api/days')).data.changed);
    r = await execM('POST', '/api/days/distribute', { mode: 'fill' });
    ok('توزيع غير الموزعين يُبقي التوزيع القائم', r.data.result.assigned === 0 && dayOf('c2') === 2 && dayOf('c4') === 2);
    r = await execM('POST', '/api/days/move', { registrationId: ppl.c2.reg.id, dayId: (await execM('GET', '/api/days')).data.days[0].id });
    r = await execM('POST', '/api/days/publish', {});
    ok('بعد النقل: يُشعر من تغيّر يومه ومن أُضيف فقط', r.data.notified === 2, r.data.notified);
    ok('إشعار التغيير بعنوان واضح', (await ppl.c2.c('GET', '/api/notifications')).data.rows.some((n) => n.title === 'تغيّر يوم حضورك للتصفيات الأولية'));
    r = await execM('GET', '/api/reception?q=' + encodeURIComponent('بلال'));
    ok('الاستقبال يعرض يوم المتسابق', r.data.rows[0].entries[0].day && r.data.rows[0].entries[0].day.name === 'اليوم الأول');
    r = await execM('GET', '/api/days/people?day=' + (await execM('GET', '/api/days')).data.days[0].id);
    ok('قائمة اليوم', r.data.rows.some((p) => p.name.startsWith('بلال')) && r.data.rows.some((p) => p.name.startsWith('زياد')));
    r = await execM('GET', '/api/days.xlsx');
    { const xr = require('../lib/xlsx').read(r.data); ok('تنزيل التوزيع Excel (ورقة لكل يوم)', r.status === 200 && xr[0][2] === 'الاسم' && xr.length >= 3); }
    ok('المحكم لا يدخل التوزيع', (await judgeM('GET', '/api/days')).status === 403);
    const ci = (k, idx) => execM('POST', '/api/checkin', { registrationId: ppl[k].reg.id, items: idx.map((i) => ({ entryId: ppl[k].reg.entries[i].id })) });
    const a1 = await ci('c1', [0, 1]), a1b = await ci('c1', [0, 1]);
    ok('ATT03: تثبيت الحضور مرتين يعطي التذكرة ورقم الوصول نفسيهما', a1.status === 200 && a1b.data.tickets[0].id === a1.data.tickets[0].id && a1b.data.tickets[0].seq === a1.data.tickets[0].seq);
    r = await regM('POST', '/api/checkin', { registrationId: ppl.c1.reg.id, items: [{ entryId: ppl.c1.reg.entries[0].id }] });
    ok('لجنة التسجيل تثبّت الحضور (التذكرة نفسها دون تكرار)', r.status === 200 && r.data.tickets[0].id === a1.data.tickets[0].id);
    ok('لجنة التسجيل لا تُسند إلى لجنة', (await regM('POST', `/api/tickets/${a1.data.tickets[0].id}/assign`, { committeeId: 1 })).status === 403);
    ok('الحضور يُسند تلقائيًا للجنة المطابقة الوحيدة', a1.data.tickets[0].committee === 'الحفظ: اليافعون' && a1.data.tickets[1].committee === 'الترتيل: اليافعون');
    await ci('c3', [0]); const a2 = await ci('c2', [0]);
    ok('ATT02: الوصول الجديد يضاف إلى نهاية الطابور', a2.data.tickets[0].seq > a1.data.tickets[1].seq);
    r = await coordM('POST', `/api/committees/${hifzY.id}/next`);
    ok('المنسق غير المكلَّف لا ينادي', r.status === 404);
    await execM('POST', `/api/committees/${hifzY.id}/members`, { userId: (await admin('GET', '/api/users?role=coordinator')).data.users[0].id, kind: 'coordinator' });
    const judgeId = (await admin('GET', '/api/users?role=judge')).data.users.find((u) => u.section === 'M').id;
    r = await execM('POST', `/api/committees/${hifzY.id}/members`, { userId: judgeId, kind: 'judge' });
    ok('تكليف محكم في اللجنة', r.status === 200 && r.data.committee.members.length === 2);
    r = await judgeM('POST', `/api/committees/${hifzY.id}/next`);
    ok('المحكم لا ينادي (النداء للمنسق المكلَّف)', r.status === 404);
    r = await judgeM('GET', '/api/queues');
    ok('المحكم يرى طابور لجنته فقط', r.status === 200 && r.data.committees.length === 1 && r.data.committees[0].id === hifzY.id);
    const [n1, n2] = await Promise.all([coordM('POST', `/api/committees/${hifzY.id}/next`), coordM('POST', `/api/committees/${hifzY.id}/next`)]);
    ok('QUE01: ضغط «التالي» مرتين يحجز متسابقًا واحدًا', [n1.status, n2.status].sort().join() === '200,409');
    const called = (n1.status === 200 ? n1 : n2).data.ticket;
    ok('النداء لأقدم منتظر', called.name === 'بلال سامي عادل العمري');
    r = await chiefM('POST', `/api/committees/${tarY.id}/next`);
    ok('QUE02: الشخص المنادى في لجنة لا يُنادى في أخرى، وتنتقل للمنتظر التالي', r.status === 200 && r.data.ticket.name === 'ثامر علي حسن الدوسري', r.data);
    const t3 = r.data.ticket;
    r = await screenM('GET', '/api/screen');
    const scr = JSON.stringify(r.data);
    ok('الشاشة تعرض الاسم واللجنة والقاعة', r.status === 200 && r.data.calls.length === 2 && r.data.calls[0].hall && r.data.committees.find((x) => x.id === hifzY.id).current.name === 'بلال سامي عادل العمري');
    ok('الشاشة لا تعرض الهوية أو الهاتف', !scr.includes('2000000001') && !scr.includes('0500000001'));
    r = await screenF('GET', '/api/screen');
    ok('DSP01: شاشة النساء لا تعرض نداء الرجال', r.data.calls.length === 0 && !JSON.stringify(r.data).includes('بلال'));
    r = await screenF('GET', '/api/screen?section=M');
    ok('شاشة النساء لا تتجاوز قسمها بالمرشح', r.data.section === 'F');
    r = await screenM('GET', '/api/registrations');
    ok('حساب الشاشة لا يصل إلى التسجيلات', r.status === 403);
    r = await ppl.c1.c('GET', '/api/queues');
    ok('المتسابق لا يرى الطوابير', r.status === 403);
    r = await execF('POST', `/api/committees/${hifzY.id}/next`);
    ok('تنفيذية النساء لا تشغّل لجنة رجال', r.status === 404);
    r = await chiefM('POST', `/api/tickets/${t3.id}/action`, { action: 'noshow' });
    ok('QUE03: «لم يستجب» يعيده إلى نهاية الطابور مع حفظ وقت حضوره', r.status === 200 && r.data.ticket.status === 'waiting' && r.data.ticket.seq > a2.data.tickets[0].seq && r.data.ticket.arrivedAt === t3.arrivedAt && r.data.ticket.calls === 1);
    r = await coordM('POST', `/api/committees/${hifzY.id}/next`);
    ok('لا نداء جديد واللجنة لديها متسابق حالي', r.status === 409);
    r = await coordM('POST', `/api/tickets/${called.id}/action`, { action: 'finish' });
    ok('لا ينتهي الاختبار قبل بدئه', r.status === 400);
    await coordM('POST', `/api/tickets/${called.id}/action`, { action: 'recall' });
    await coordM('POST', `/api/tickets/${called.id}/action`, { action: 'start' });
    r = await coordM('POST', `/api/tickets/${called.id}/action`, { action: 'finish' });
    ok('إعادة النداء ثم بدء الاختبار ثم إنهاؤه', r.status === 200 && r.data.ticket.status === 'done' && r.data.ticket.calls === 2);
    r = await ppl.c2.c('GET', '/api/my/queue');
    ok('المتسابق يرى حالته ولجنته وعدد من قبله', r.data.tickets[0].status === 'waiting' && r.data.tickets[0].committee === 'الحفظ: اليافعون' && r.data.tickets[0].ahead === 0);
    r = await execM('POST', '/api/committees', { name: 'الحفظ: اليافعون 2', branch: 'hifz', categories: [hifzY.categories[0]], hall: 'القاعة 7' });
    ok('لكل مسار في كل فئة لجنة واحدة: رفض لجنة ثانية تشمل مسارات اليافعون في الحفظ', r.status === 409 && r.data.error.includes('اليافعون · مقرر الفئة') && r.data.error.includes('«الحفظ: اليافعون»'), r.data);
    r = await execM('POST', '/api/committees', { name: 'الحفظ: اليافعون خمسة أجزاء', branch: 'hifz', tracks: ['j5'], categories: [], hall: 'القاعة 7' });
    ok('رفض لجنة لمسار واحد لكل الفئات وهو من اختصاص لجان قائمة', r.status === 409);
    { const tadw = (await execM('GET', '/api/committees')).data.committees.find((k) => k.name === 'التدوير: جميع الفئات');
      r = await execM('PUT', `/api/committees/${tadw.id}`, { ...tadw, tracks: ['tadweer', 'tartil'] });
      ok('رفض تعديل لجنة بما يتداخل مع لجنة أخرى', r.status === 409 && r.data.error.includes('الترتيل')); }
    // بيانات سابقة متداخلة (قبل منع التداخل): لا يُسند الحاضر تلقائيًا، وتُعرض في صفحة اللجان
    const extraId = db.prepare("INSERT INTO committees(comp_id,section,stage,name,branch,tracks,categories,hall,sort,created_at) SELECT comp_id,section,stage,'الحفظ: اليافعون 2',branch,tracks,categories,'القاعة 7',50,1 FROM committees WHERE id=?").run(hifzY.id).lastInsertRowid;
    const extra = (await execM('GET', '/api/committees')).data.committees.find((k) => k.id === extraId);
    r = await execM('GET', '/api/committees/coverage');
    ok('صفحة اللجان تكشف التداخل القائم باسم المسار واللجنتين', r.status === 200 && r.data.sections.length === 1 && r.data.sections[0].conflicts.some((k) => k.cells.includes('اليافعون · مقرر الفئة') && k.committees.some((m) => m.name === 'الحفظ: اليافعون 2' && m.scope === 'مقرر الفئة · اليافعون')), r.data);
    ok('ولا مسارات بلا لجنة في الإعداد المرجعي', r.data.sections[0].missing.length === 0, r.data.sections[0].missing);
    ok('التغطية للإدارة فقط', (await judgeM('GET', '/api/committees/coverage')).status === 403);
    // رمز QR للحضور: المتسابق يعرضه، والإدارة التنفيذية تمسحه فيُسجَّل حضوره
    r = await ppl.c4.c('GET', '/api/my/qr');
    const qr4 = r.data.qr;
    ok('رمز QR في حساب المتسابق: رابط برمز عشوائي وصورة SVG', qr4 && /#qr\/[A-Za-z0-9_-]{20,}$/.test(qr4.url) && qr4.svg.startsWith('<svg'));
    ok('الرمز ثابت للمتسابق', (await ppl.c4.c('GET', '/api/my/qr')).data.qr.url === qr4.url);
    r = await execM('GET', '/api/checkin/qr?code=' + encodeURIComponent(qr4.url));
    ok('معاينة صاحب الرمز: الاسم والمشاركات المستحقة دون رقم الهوية كاملًا', r.status === 200 && r.data.name.startsWith('ياسر') && r.data.stage === 'prelim' && r.data.entries.length === 1 && !r.data.entries[0].checkedIn && r.data.nationalIdTail.length === 4 && !JSON.stringify(r.data).includes('2000000004'), r.data);
    ok('الرمز لا يُقرأ من القسم الآخر', (await execF('GET', '/api/checkin/qr?code=' + encodeURIComponent(qr4.url))).status === 403);
    ok('المتسابق لا يمسح الرموز', (await ppl.c2.c('POST', '/api/checkin/qr', { code: qr4.url, stage: 'prelim' })).status === 403);
    ok('رمز غير صحيح', (await execM('POST', '/api/checkin/qr', { code: 'abc', stage: 'prelim' })).status === 400 && (await execM('POST', '/api/checkin/qr', { code: 'x'.repeat(22), stage: 'prelim' })).status === 404);
    ok('غير المتأهل لا يُسجَّل حضوره في النهائي بالرمز', (await execM('POST', '/api/checkin/qr', { code: qr4.url, stage: 'final' })).status === 409);
    r = await execM('POST', '/api/checkin/qr', { code: qr4.url.split('/#qr/')[1], stage: 'prelim' });
    ok('مسح الرمز يسجّل الحضور مباشرة (برابط أو برمز مجرد)', r.status === 200 && !r.data.already && r.data.tickets.length === 1 && r.data.tickets[0].seq > 0 && r.data.entries[0].checkedIn, r.data);
    const seq4 = r.data.tickets[0].seq;
    r = await execM('POST', '/api/checkin/qr', { code: qr4.url, stage: 'prelim' });
    ok('المسح المكرر لا ينشئ حضورًا جديدًا', r.data.already && r.data.tickets[0].seq === seq4);
    ok('تسجيل الحضور بالرمز في سجل التدقيق', db.prepare("SELECT 1 FROM audit WHERE action='checkin' AND summary LIKE '%بمسح رمز QR%'").get());
    r = await ci('c4', [0]);
    ok('مع تداخل لجنتين (بيانات سابقة): لا تخمين، بانتظار تحديد اللجنة', r.data.tickets[0].status === 'needs_committee');
    r = await chiefM('POST', `/api/tickets/${r.data.tickets[0].id}/assign`, { committeeId: tarY.id });
    ok('رفض إسناد إلى لجنة لا تطابق الفرع', r.status === 400);
    const t4 = (await execM('GET', '/api/queues')).data.needsCommittee[0];
    r = await chiefM('POST', `/api/tickets/${t4.id}/assign`, { committeeId: extra.id });
    ok('إسناد اللجنة مع الحفاظ على رقم الوصول', r.status === 200 && r.data.ticket.status === 'waiting' && r.data.ticket.seq === t4.seq);
    r = await execM('PUT', `/api/committees/${hifzY.id}`, { ...hifzY, branch: 'tilawa', tracks: ['tartil'] });
    ok('لا يُغيَّر اختصاص لجنة بعد بدء الحضور فيها', r.status === 409);
    r = await execM('DELETE', `/api/committees/${hifzY.id}`);
    ok('لا تُحذف لجنة لها سجل حضور', r.status === 409);

    console.log('الرصد والاحتساب');
    const RB = require('../lib/rubrics');
    const seg = (o) => ({ segments: [o, {}, {}] });
    let x1 = RB.compute('hifz_quality', { ...seg({ haraka_t: 2, kalima_s: 1, taraddud: 3 }), vocab: 7 }, {}, true);
    ok('جودة الحفظ: كل مقطع من 70 ثم المتوسط: (64 + 70 + 70) ÷ 3 = 68', x1.raw === 68 && x1.extra === 7 && x1.detail.groups.hifz.segments[0].net === 64);
    ok('تُخصم أخطاء كل مقطع من 70 على حدة، والنتيجة متوسط المقاطع', RB.compute('hifz_quality', { segments: [{ ayat_s: 20 }, { ayat_s: 20 }, { ayat_s: 20 }], vocab: 4 }).raw === 30 && Math.abs(RB.compute('hifz_quality', { segments: [{ haraka_t: 1 }, { kalima_t: 2 }, { ayat_s: 5 }] }).raw - (69 + 67 + 60) / 3) < 1e-6);
    ok('SCR06: المفردات 0 أو 4 أو 7 أو 10، والصفر مقبول', RB.compute('hifz_quality', { segments: [], vocab: 5 }, {}, true).errors.length > 0 && RB.compute('hifz_quality', { segments: [] }, {}, true).errors.length > 0 && RB.compute('hifz_quality', { segments: [], vocab: 0 }, {}, true).errors.length === 0 && RB.compute('hifz_quality', { segments: [], vocab: 0 }, {}, true).extra === 0);
    ok('عدد الأخطاء عدد صحيح غير سالب', RB.compute('hifz_quality', { segments: [{ kalima_t: -1 }], vocab: 4 }).errors.length > 0 && RB.compute('hifz_quality', { segments: [{ kalima_t: 1.5 }], vocab: 4 }).errors.length > 0);
    x1 = RB.compute('hifz_tajweed', { segments: [{ sifat_tark: 2, naqis: 2 }, {}, { waqf: 0 }] });
    ok('التجويد والوقف للحفظ: 30 + 10، ولا ينزل أي قسم عن نصف رصيده', x1.raw === 37 && RB.compute('hifz_tajweed', { segments: [{ qabih: 50 }] }).raw === 35 && RB.compute('hifz_tajweed', { segments: [{ qabih: 50, sifat_tark: 99 }] }).raw === 20);
    ok('الحد الأدنى: درجة المقطع لا تنزل عن صفر', Math.abs(RB.compute('hifz_quality', { segments: [{ ayat_s: 99 }], vocab: 0 }).raw - 140 / 3) < 1e-5 && RB.compute('hifz_quality', { segments: [{ ayat_s: 99 }, { ayat_s: 99 }, { ayat_s: 99 }] }).raw === 0);
    { const v = RB.compute('tilawa_voice', { ...Object.fromEntries(RB.RUBRICS.tilawa_voice.criteria.map((c) => [c.k, 5])), deductions: { nashaz: 40 } }, {}, true); ok('الحد الأدنى: الصوت والنغم 30% من الرصيد', v.raw === 30 && v.detail.floored); }
    { const v = RB.compute('hifz_voice', { ...Object.fromEntries(RB.RUBRICS.hifz_voice.criteria.map((c) => [c.k, c.max / 2])), deductions: { nashaz: 30 } }, {}, true); ok('الحد الأدنى: صوت الحفظ 30 من 100', v.raw === 30); }
    { const t = RB.compute('tilawa_tajweed', { rows: { 1: { jali_f: 30 } } }, { track: 'tartil', stage: 'prelim', ayat: [1, 2] }); const t2 = RB.compute('tilawa_tajweed', { rows: { 1: { jali_f: 30 } } }, { track: 'tadweer', stage: 'final', ayat: [1] }); ok('الحد الأدنى: تجويد التلاوة نصف الرصيد (25 من 50، و30 من 60 في نهائي التدوير)', t.raw === 25 && t2.raw === 30); }
    ok('الحد الأدنى: الوقف والابتداء 5 من 10', RB.compute('tilawa_waqf', { segments: [{ aqbah: 9 }] }).raw === 5 && RB.compute('tilawa_waqf', { segments: [{ qabih: 1, makth_h: 1 }] }).raw === 7.5);
    const full = (r) => Object.fromEntries(RB.RUBRICS[r].criteria.map((c) => [c.k, c.max]));
    ok('الصوت والنغم للحفظ: 100 ناقص موارد الخصم', RB.compute('hifz_voice', { ...full('hifz_voice'), deductions: { nashaz: 1, tawazun: 1 } }, {}, true).raw === 98);
    ok('SCR05: رفض درجة صوت دون النصف أو بغير مضاعف نصف درجة', RB.compute('hifz_voice', { ...full('hifz_voice'), jamal: 9 }).errors.length > 0 && RB.compute('tilawa_voice', { ...full('tilawa_voice'), jamal: 5.25 }).errors.length > 0);
    ok('الصوت: الإرسال يتطلب اختيار كل المعايير', RB.compute('tilawa_voice', { jamal: 10 }, {}, true).errors.length > 0);
    const ayat = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    ok('مصفوفة التلاوة: رصيد التدوير 65 والترتيل 50', RB.compute('tilawa_tajweed', { rows: { 1: { jali_f: 1 }, 3: { majhula: 4 } } }, { track: 'tadweer', ayat }).raw === 60 && RB.compute('tilawa_tajweed', { rows: {} }, { track: 'tartil', ayat }).raw === 50);
    ok('مصفوفة التلاوة: رفض آية خارج المقطع', RB.compute('tilawa_tajweed', { rows: { 16: { jali_t: 1 } } }, { track: 'tadweer', ayat }).errors.length > 0);
    const ev = (rubric, slot, raw, base, extra) => ({ rubric, slot, raw, base, extra, status: 'submitted' });
    let ag = RB.aggregate('prelim', 'hifz', [ev('hifz_quality', 1, 64, 70, 7), ev('hifz_quality', 2, 66, 70, 10), ev('hifz_tajweed', 1, 37, 40), ev('hifz_voice', 1, 98, 100)]);
    ok('مجموع الحفظ: 65 + 18.5 + 9.8 + 8.5 = 101.8 من 110', ag.complete && Math.abs(ag.total - 101.8) < 1e-6 && ag.max === 110, ag);
    ag = RB.aggregate('prelim', 'hifz', [ev('hifz_quality', 1, 64, 70, 7), ev('hifz_tajweed', 1, 37, 40), ev('hifz_voice', 1, 98, 100)]);
    ok('SCR01: محكم حفظ واحد من اثنين: النتيجة غير مكتملة ولا تُستبدل بصفر', !ag.complete && ag.total === null && ag.missing.length === 1);
    ag = RB.aggregate('prelim', 'tilawa', [ev('tilawa_tajweed', 1, 60, 65), ev('tilawa_tajweed', 2, 62, 65), ev('tilawa_voice', 1, 90, 100)]);
    ok('مثال الوثيقة: تجويد التدوير 60 و62 من 65 بوزن 50 + صوت 90 = 91.923', Math.abs(ag.total - 91.923077) < 1e-5);
    ok('نص المقطع من المصدر: سورة ق 1–15', RB.passage(50, 1, 15).ayat.length === 15 && RB.passage(50, 1, 46) === null);

    const mkJ = (login, specialty) => mk(login, 'judge', 'M', specialty);
    const jq1 = await mkJ('jq1', 'محكم جودة الحفظ الأول'), jq2 = await mkJ('jq2', 'محكم جودة الحفظ الثاني'), jtj = await mkJ('jtj', 'محكم التجويد الأول'), jvc = await mkJ('jvc', 'محكم الصوت والنغم');
    const jt1 = await mkJ('jt1', 'محكم التجويد الأول'), jt2 = await mkJ('jt2', 'محكم التجويد الثاني'), jtv = await mkJ('jtv', 'محكم الصوت والنغم');
    const users = (await admin('GET', '/api/users?role=judge')).data.users, uidOf = (l) => users.find((u) => u.login === l).id;
    r = await execM('POST', `/api/committees/${hifzY.id}/members`, { userId: uidOf('jq1'), kind: 'judge' });
    ok('لكل مقعد تحكيم محكم واحد في اللجنة', r.status === 409 && r.data.error.includes('مشغول'));
    await execM('DELETE', `/api/committees/${hifzY.id}/members/${judgeId}`);
    for (const l of ['jq1', 'jq2', 'jtj', 'jvc']) await execM('POST', `/api/committees/${hifzY.id}/members`, { userId: uidOf(l), kind: 'judge' });
    { const hc = (await execM('GET', '/api/committees')).data.committees.find((x) => x.id === hifzY.id);
      ok('لجنة الحفظ: أربعة مقاعد تحكيم مكتملة (جودة الحفظ الأول والثاني، التجويد، الصوت)', hc.seats.length === 4 && hc.seats.every((x) => x.judges.length === 1), hc.seats);
      ok('رفض مقعد لا يقابل استمارة في اللجنة', (await execM('POST', `/api/committees/${hifzY.id}/members`, { userId: judgeId, kind: 'judge', specialty: 'محكم الوقف والابتداء' })).status === 400); }
    { const sk = (await execM('GET', '/api/committees')).data.committees.find((x) => x.name === 'الحفظ: الشباب والكبار' && x.section === 'M');
      r = await execM('POST', `/api/committees/${sk.id}/members`, { userId: uidOf('jt2'), kind: 'judge', specialty: 'محكم التجويد الأول' });
      const wk = (await jt2('GET', '/api/judge/work')).data.committees.find((k) => k.id === sk.id);
      ok('المحكم يأخذ في كل لجنة مقعدًا قد يختلف عن تخصص حسابه، واستمارته بحسب مقعده', r.status === 200 && wk && wk.rubric === 'hifz_tajweed' && wk.seat === 'محكم التجويد الأول');
      await execM('DELETE', `/api/committees/${sk.id}/members/${uidOf('jt2')}`); }
    const tad = (await execM('GET', '/api/committees')).data.committees.find((x) => x.name === 'التدوير: جميع الفئات');
    for (const l of ['jt1', 'jt2', 'jtv']) await execM('POST', `/api/committees/${tad.id}/members`, { userId: uidOf(l), kind: 'judge' });
    let w = await jq1('GET', '/api/judge/work');
    const tk1 = w.data.committees[0].rows.find((r) => r.name === 'بلال سامي عادل العمري');
    ok('المحكم يرى من بدأ أو أنهى اختباره في لجنته', tk1 && tk1.evalStatus === 'none' && w.data.committees[0].rubric === 'hifz_quality');
    r = await jq1('GET', '/api/judge/form/' + tk1.ticketId);
    ok('المحكم يفتح استمارة تخصصه', r.status === 200 && r.data.rubric.key === 'hifz_quality' && r.data.slot === 1);
    r = await jq1('PUT', '/api/judge/form/' + tk1.ticketId, { data: seg({ haraka_t: 2 }) });
    ok('حفظ مسودة بلا مفردات', r.status === 200 && r.data.evaluation.status === 'draft');
    const v1 = r.data.evaluation.version;
    r = await jq1('PUT', '/api/judge/form/' + tk1.ticketId, { data: seg({ haraka_t: 2 }), submit: true, version: v1 });
    ok('الإرسال يتطلب المفردات', r.status === 400);
    r = await jq1('PUT', '/api/judge/form/' + tk1.ticketId, { data: seg({ haraka_t: 9 }), version: v1 - 0 + 5 });
    ok('كشف الكتابة فوق نسخة أحدث من جهاز آخر', r.status === 409 && r.data.conflict);
    const sub = { data: { ...seg({ haraka_t: 2, kalima_s: 1, taraddud: 3 }), vocab: 7 }, submit: true, version: v1 };
    r = await jq1('PUT', '/api/judge/form/' + tk1.ticketId, sub);
    const r2nd = await jq1('PUT', '/api/judge/form/' + tk1.ticketId, sub);
    ok('SCR02: إرسال النموذج مرتين: تقييم مرسل واحد', r.status === 200 && r.data.evaluation.raw === 68 && r2nd.status === 200 && r2nd.data.evaluation.id === r.data.evaluation.id);
    r = await jq1('PUT', '/api/judge/form/' + tk1.ticketId, { data: { ...seg({}), vocab: 10 }, submit: true });
    ok('لا تعديل بعد الإرسال', r.status === 409);
    r = await jq2('GET', '/api/judge/form/' + tk1.ticketId);
    ok('المحكم الثاني لا يرى تقييم الأول', r.status === 200 && r.data.slot === 2 && r.data.evaluation === null);
    r = await chiefM('GET', '/api/results');
    let grp = r.data.groups.find((g) => g.branch === 'hifz');
    ok('SCR01: النتيجة غير مكتملة حتى يرسل الجميع', grp && grp.ranked.length === 0 && grp.pending[0].missing.length === 3);
    await jq2('PUT', '/api/judge/form/' + tk1.ticketId, { data: { ...seg({ kalima_t: 2, haraka_t: 1 }), vocab: 10 }, submit: true });
    await jtj('PUT', '/api/judge/form/' + tk1.ticketId, { data: seg({ sifat_tark: 2, naqis: 2 }), submit: true });
    await jvc('PUT', '/api/judge/form/' + tk1.ticketId, { data: { ...full('hifz_voice'), deductions: { nashaz: 1, tawazun: 1 } }, submit: true });
    r = await chiefM('GET', '/api/results');
    grp = r.data.groups.find((g) => g.branch === 'hifz');
    ok('الاحتساب التلقائي بعد اكتمال الاستمارات: 68.333 + 18.5 + 9.8 + 8.5 = 105.133 من 110', grp.ranked.length === 1 && Math.abs(grp.ranked[0].total - 105.133333) < 1e-5 && grp.ranked[0].rank === 1, grp.ranked[0]);
    r = await execM('GET', '/api/results');
    ok('SEC01: التنفيذية لا ترى النتائج', r.status === 403);
    r = await execM('GET', '/api/results.csv');
    ok('SEC01: التنفيذية لا تصدّر الدرجات', r.status === 403);
    r = await jq1('GET', '/api/results');
    ok('المحكم لا يرى النتائج المجمعة', r.status === 403);
    r = await chiefM('GET', '/api/results/entry/' + grp.ranked[0].entryId);
    const qEval = r.data.evaluations.find((e) => e.rubric === 'hifz_quality' && e.slot === 1);
    r = await chiefM('POST', `/api/evaluations/${qEval.id}/reopen`, {});
    ok('إعادة الفتح تتطلب سببًا', r.status === 400);
    r = await chiefM('POST', `/api/evaluations/${qEval.id}/reopen`, { reason: 'خطأ في عدّ أخطاء المقطع الأول' });
    const after = await chiefM('GET', '/api/results');
    ok('إعادة الفتح تحفظ النسخة السابقة وتجعل النتيجة غير مكتملة', r.status === 200 && after.data.groups.find((g) => g.branch === 'hifz').ranked.length === 0);
    r = await chiefM('GET', '/api/results/entry/' + grp.ranked[0].entryId);
    ok('سجل نسخ التقييم بالسبب والقيمة السابقة', r.data.evaluations.find((e) => e.id === qEval.id).revisions[0].raw === 68);
    r = await jq1('PUT', '/api/judge/form/' + tk1.ticketId, { data: { ...seg({ haraka_t: 1 }), vocab: 7 }, submit: true });
    ok('المحكم يعيد الإرسال بعد إعادة الفتح', r.status === 200 && Math.abs(r.data.evaluation.raw - 209 / 3) < 1e-5);
    const c5 = client(base); await c5('POST', '/api/signup', { nationalId: '2000000005', fullName: 'سامي جواد علي الموسوي', phone: '0500000555', password: 'Pass-2026' });
    const reg5 = (await c5('POST', '/api/my/registration', { birthYear: 2014, gender: 'M', entries: [{ branch: 'tilawa', track: 'tadweer' }] })).data.registration;
    await ci('c1', [0]); await execM('POST', '/api/checkin', { registrationId: reg5.id, items: [{ entryId: reg5.entries[0].id }] });
    let nx = await chiefM('POST', `/api/committees/${tad.id}/next`);
    await chiefM('POST', `/api/tickets/${nx.data.ticket.id}/action`, { action: 'start' });
    r = await jt1('GET', '/api/judge/form/' + nx.data.ticket.id);
    ok('مصفوفة التلاوة: نص الآيات من المصدر للمقطع المقرر (ق 1–15)', r.status === 200 && r.data.passage.ayat.length === 15 && r.data.passage.name === 'ق' && r.data.passage.ayat[0].text.length > 0);
    await jt1('PUT', '/api/judge/form/' + nx.data.ticket.id, { data: { rows: { 1: { jali_f: 1 }, 3: { majhula: 4 } } }, submit: true });
    await jt2('PUT', '/api/judge/form/' + nx.data.ticket.id, { data: { rows: { 2: { jali_f: 1 } } }, submit: true });
    const tv = Object.fromEntries(RB.RUBRICS.tilawa_voice.criteria.map((c) => [c.k, 9]));
    r = await jtv('PUT', '/api/judge/form/' + nx.data.ticket.id, { data: tv, submit: true });
    r = await chiefM('GET', '/api/results?branch=tilawa');
    grp = r.data.groups.find((g) => g.name.includes('تدوير'));
    ok('التلاوة: 60 و62 من 65 بوزن 50، والصوت 90 بوزن 50 = 91.92', grp && Math.abs(grp.ranked[0].total - 91.923077) < 1e-5, grp);
    r = await chiefM('GET', '/api/results.csv');
    ok('تصدير كشف الترتيب والدرجات', r.status === 200 && r.data.includes('المجموع (110)') && r.data.includes('91.92'));
    r = await chiefM('GET', '/api/results.xlsx');
    { const xr = require('../lib/xlsx').read(r.data).flat(); ok('تصدير الكشف إلى Excel', r.status === 200 && xr.includes('المجموع (110)') && xr.includes('91.92')); }
    r = await jq1('GET', '/api/judge/form/' + nx.data.ticket.id);
    ok('المحكم لا يفتح متسابقًا خارج لجنته', r.status === 404);

    console.log('الاعتماد والنشر والتأهل والمراحل اللاحقة');
    const hifzKey = () => chiefM('GET', '/api/results?branch=hifz').then((x) => x.data.groups.find((g) => g.name.includes('اليافعون')));
    let hg = await hifzKey();
    r = await chiefM('POST', '/api/results/approve', { stage: 'prelim', groupKey: hg.key });
    ok('لا يُعتمد كشف وفي المجموعة من لم يُختبر', r.status === 409 && hg.untested > 0);
    // زياد (c2) يُختبر بتقييمات مطابقة لبلال لإحداث تعادل، وياسر (c4) يُلغى حضوره
    const c4t = (await execM('GET', '/api/queues')).data.committees.find((k) => k.id === extra.id).waiting[0];
    await execM('POST', `/api/tickets/${c4t.id}/cancel`, { reason: 'غادر قبل النداء' });
    let qn = await coordM('POST', `/api/committees/${hifzY.id}/next`);
    await coordM('POST', `/api/tickets/${qn.data.ticket.id}/action`, { action: 'start' });
    const same = { q1: { ...seg({ haraka_t: 1 }), vocab: 7 }, q2: { ...seg({ kalima_t: 2, haraka_t: 1 }), vocab: 10 }, tj: seg({ sifat_tark: 2, naqis: 2 }), vc: { ...full('hifz_voice'), deductions: { nashaz: 1, tawazun: 1 } } };
    for (const [j, k] of [[jq1, 'q1'], [jq2, 'q2'], [jtj, 'tj'], [jvc, 'vc']]) await j('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: same[k], submit: true });
    hg = await hifzKey();
    ok('تعادل: المتساويان يأخذان الترتيب نفسه', hg.ranked.length === 2 && hg.ranked.every((x) => x.rank === 1 && x.tie));
    r = await chiefM('POST', '/api/results/approve', { stage: 'prelim', groupKey: hg.key });
    ok('رئيس التحكيم يعتمد كشف مجموعته المكتمل', r.status === 200);
    r = await chiefM('POST', '/api/results/approve', { stage: 'prelim', groupKey: hg.key });
    ok('لا اعتماد مكرر لكشف لم يتغير', r.status === 409);
    const sheetId = (await hifzKey()).sheet.id;
    r = await chiefM('POST', '/api/results/publish', { sheetId });
    ok('النشر من صلاحية الإدارة العليا', r.status === 403);
    r = await ppl.c1.c('GET', '/api/my/results');
    ok('المتسابق لا يرى النتيجة قبل النشر', r.data.results.length === 0);
    { // تقرير المتسابق
      const eid = hg.ranked[0].entryId;
      let f = await chiefM('GET', `/api/feedback/entry/${eid}?stage=prelim`);
      const t0 = f.data.report && f.data.report.text;
      ok('تقرير المتسابق يُولَّد من الاستمارات بلا أرقام، ومشجّع، وفيه ما يُطوَّر', f.status === 200 && t0 && !/[0-9٠-٩]/.test(t0) && /بارك الله|التوفيق|وفّق/.test(t0) && /الاهتمام ب|العناية ب/.test(t0), t0);
      ok('التقرير لا يتضمن الدرجات في بياناته', !('total' in f.data.report) && !JSON.stringify(f.data.report).includes('raw'));
      ok('المتسابق لا يرى التقرير قبل نشر الكشف', (await ppl.c1.c('GET', '/api/my/feedback')).data.reports.length === 0);
      ok('لا يُقبل في التقرير رقم', (await chiefM('PUT', `/api/feedback/entry/${eid}`, { stage: 'prelim', text: 'حصل على 95 درجة' })).status === 400);
      f = await chiefM('PUT', `/api/feedback/entry/${eid}`, { stage: 'prelim', text: t0 + ' أحسنت.' });
      ok('رئيس التحكيم يعدّل نص التقرير', f.status === 200 && f.data.report.edited && f.data.report.text.endsWith('أحسنت.'));
      const chiefF = await mk('chief.fb', 'chief', 'F');
      ok('رئيس تحكيم قسم آخر لا يرى التقرير', (await chiefF('GET', `/api/feedback/entry/${eid}?stage=prelim`)).status === 404);
      ok('المتسابق لا يطلب تقارير غيره', (await ppl.c1.c('GET', `/api/feedback/entry/${eid}?stage=prelim`)).status === 403);
      const all = (await chiefM('GET', `/api/feedback?stage=prelim&ids=${hg.ranked.map((x) => x.entryId).join(',')}`)).data.reports;
      ok('تقارير المجموعة للطباعة', all.length === hg.ranked.length && all.every((x) => x.text && !/[0-9٠-٩]/.test(x.text)));
      globalThis.__fbEid = eid;
    }
    r = await admin('POST', '/api/results/publish', { sheetId });
    r = await ppl.c1.c('GET', '/api/my/results');
    ok('بعد النشر يرى المتسابق نسبته المئوية فقط، بلا مجموع خام ولا ترتيب', r.data.results.length === 1 && r.data.results[0].percent === Math.round((hg.ranked[0].total / 110) * 1000) / 10
      && !['rank', 'count', 'total', 'max'].some((k) => k in r.data.results[0]) && !JSON.stringify(r.data).includes('زياد'));
    { const fr = (await ppl.c1.c('GET', '/api/my/feedback')).data.reports;
      ok('بعد النشر يرى المتسابق تقريره بلا درجات (النص المعدَّل)', fr.length === 1 && fr[0].text.endsWith('أحسنت.') && !/[0-9٠-٩]/.test(fr[0].text) && !('total' in fr[0]));
      ok('تقرير المتسابق لا يكشف غيره', !JSON.stringify(fr).includes('زياد')); }
    r = await chiefM('POST', '/api/qualify/preview', { stage: 'prelim', groupKey: hg.key, mode: 'count', value: 1 });
    ok('RES02: التعادل على آخر مقعد يظهر ولا يُفصل أبجديًا', r.status === 200 && r.data.tie && r.data.rows.every((x) => x.tieAtCut && !x.proposed));
    r = await chiefM('POST', '/api/qualify/approve', { stage: 'prelim', groupKey: hg.key, mode: 'count', value: 1 });
    ok('RES02: لا يُعتمد التأهل دون قرار صريح في التعادل', r.status === 400);
    const [eB, eZ] = [hg.ranked.find((x) => x.name.startsWith('بلال')).entryId, hg.ranked.find((x) => x.name.startsWith('زياد')).entryId];
    r = await chiefM('POST', '/api/qualify/approve', { stage: 'prelim', groupKey: hg.key, mode: 'count', value: 1, decisions: [{ entryId: eB, qualified: true, reason: 'قرار اللجنة وفق اللائحة' }, { entryId: eZ, qualified: false, reason: 'قرار اللجنة وفق اللائحة' }] });
    ok('اعتماد قائمة التأهل بقرار موثق', r.status === 200);
    r = await execM('GET', '/api/reception?stage=final');
    ok('استقبال النهائي يعرض المتأهلين فقط', r.data.total === 1 && r.data.rows[0].name.startsWith('بلال'));
    r = await execM('POST', '/api/checkin', { registrationId: ppl.c2.reg.id, stage: 'final', items: [{ entryId: ppl.c2.reg.entries[0].id }] });
    ok('رفض حضور غير المتأهل في النهائي', r.status === 400);
    // RES01: تعديل لاحق يجعل الكشف بحاجة إلى إعادة اعتماد
    const zEv = (await chiefM('GET', '/api/results/entry/' + eZ)).data.evaluations.find((e) => e.rubric === 'hifz_voice');
    await chiefM('POST', `/api/evaluations/${zEv.id}/reopen`, { reason: 'مراجعة درجة الصوت' });
    await jvc('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: { ...full('hifz_voice'), deductions: { nashaz: 3 } }, submit: true });
    hg = await hifzKey();
    ok('RES01: تعديل نتيجة بعد الاعتماد يجعل الكشف «تحتاج إعادة اعتماد»', hg.sheet.stale);
    r = await chiefM('POST', '/api/qualify/preview', { stage: 'prelim', groupKey: hg.key, mode: 'count', value: 1 });
    ok('RES01: لا تأهل من كشف يحتاج إعادة اعتماد', r.status === 409);
    await chiefM('POST', '/api/results/approve', { stage: 'prelim', groupKey: hg.key });
    r = await ppl.c1.c('GET', '/api/my/results');
    ok('إعادة الاعتماد تُلغي نشر النسخة السابقة حتى يُعاد النشر', r.data.results.length === 0);
    // نهائي الحفظ: درجة التصفيات من الكشف المعتمد بنسبة 10
    const finHifz = (await execM('GET', '/api/committees?stage=final')).data.committees.find((k) => k.branch === 'hifz');
    for (const l of ['jq1', 'jq2', 'jtj', 'jvc']) await execM('POST', `/api/committees/${finHifz.id}/members`, { userId: uidOf(l), kind: 'judge' });
    await execM('POST', '/api/checkin', { registrationId: ppl.c1.reg.id, stage: 'final', items: [{ entryId: ppl.c1.reg.entries[0].id }] });
    qn = await chiefM('POST', `/api/committees/${finHifz.id}/next`); await chiefM('POST', `/api/tickets/${qn.data.ticket.id}/action`, { action: 'start' });
    await jq1('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: { ...seg({}), vocab: 10 }, submit: true });
    r = await chiefM('GET', '/api/results?stage=final');
    ok('FIN01: نموذج ناقص في النهائي لا يتحول إلى نتيجة أو ترتيب', r.data.groups[0].ranked.length === 0 && r.data.groups[0].pending.length === 1);
    await jq2('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: { ...seg({}), vocab: 10 }, submit: true });
    await jtj('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: seg({}), submit: true });
    await jvc('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: full('hifz_voice'), submit: true });
    r = await chiefM('GET', '/api/results?stage=final');
    const blalP = (await chiefM('GET', '/api/results?branch=hifz')).data.groups.find((g) => g.name.includes('اليافعون')).ranked.find((x) => x.entryId === eB).total;
    ok('نهائي الحفظ: 65 + 15 + 10 + (التصفيات ÷ 110 × 10) + 10 للمفردات', Math.abs(r.data.groups[0].ranked[0].total - (100 + blalP / 110 * 10)) < 1e-5, [r.data.groups[0].ranked[0].total, blalP]);
    { // كشف النهائي: لا يُعلن إلا بتأكيد مكتوب من الإدارة العليا (الحفل الختامي)
      const fg = r.data.groups[0];
      ok('رئيس التحكيم يعتمد كشف النهائي', (await chiefM('POST', '/api/results/approve', { stage: 'final', groupKey: fg.key })).status === 200);
      const fs = (await chiefM('GET', '/api/results?stage=final')).data.groups[0].sheet.id;
      ok('رئيس التحكيم لا ينشر كشف النهائي', (await chiefM('POST', '/api/results/publish', { sheetId: fs, confirm: 'إعلان النتائج النهائية' })).status === 403);
      const np = await admin('POST', '/api/results/publish', { sheetId: fs });
      ok('كشف النهائي لا يُنشر دون التأكيد المكتوب', np.status === 409 && /الحفل الختامي/.test(np.data.error));
      ok('المتسابق لا يرى نتيجة النهائي قبل إعلانها', !(await ppl.c1.c('GET', '/api/my/results')).data.results.some((x) => x.stageName === 'النهائي'));
      ok('الإدارة العليا تعلن كشف النهائي بالتأكيد المكتوب', (await admin('POST', '/api/results/publish', { sheetId: fs, confirm: 'إعلان النتائج النهائية' })).status === 200);
      ok('بعد الإعلان يرى المتسابق نسبته في النهائي', (await ppl.c1.c('GET', '/api/my/results')).data.results.some((x) => x.stageName === 'النهائي' && x.percent > 0));
      await admin('POST', '/api/results/publish', { sheetId: fs, publish: false });
    }
    // التلاوة: قبل النهائي بمقطع المرحلة ومحكمي صوت ومحكم وقف، ودرجة التصفيات 10
    await chiefM('POST', `/api/tickets/${nx.data.ticket.id}/action`, { action: 'finish' }); // إنهاء اختبار التصفيات
    let tg = (await chiefM('GET', '/api/results?branch=tilawa')).data.groups.find((g) => g.name.includes('تدوير'));
    let dbg = await chiefM('POST', '/api/results/approve', { stage: 'prelim', groupKey: tg.key }); if (dbg.status !== 200) console.log('approve', dbg.data);
    dbg = await chiefM('POST', '/api/qualify/approve', { stage: 'prelim', groupKey: tg.key, mode: 'count', value: 1 }); if (dbg.status !== 200) console.log('qualify', dbg.data);
    const sp = (await admin('GET', '/api/admin/stage-passages')).data.rows;
    const qY = sp.find((x) => x.name.includes('تدوير') && x.name.includes('اليافعون'));
    r = await admin('PUT', '/api/admin/stage-passages', { rows: [{ id: qY.id, semi: { surah: 50, ayahFrom: 16, ayahTo: 50 } }] });
    ok('رفض مقطع يتجاوز عدد آيات السورة', r.status === 400);
    // مقطع المجموعة الثابت مختلف عمدًا؛ مقطع القرعة المعتمد يتقدم عليه
    await admin('PUT', '/api/admin/stage-passages', { rows: [{ id: qY.id, semi: { surah: 50, ayahFrom: 16, ayahTo: 30 } }] });

    console.log('قرعة مقطع التلاوة');
    const X = require('../lib/xlsx'), e5 = reg5.entries[0].id;
    const myD = async () => (await c5('GET', '/api/my/draws')).data.rows.find((x) => x.entryId === e5 && x.stage === 'semi');
    ok('لا قرعة قبل إعلان التأهل', !(await myD()));
    const xfile = (rows) => ({ name: 'bank.xlsx', data: Buffer.from(X.write([{ name: 'بنك', rows }])).toString('base64') });
    const HEAD = ['المسار', 'الفئة', 'المرحلة', 'السورة', 'من الآية', 'إلى الآية', 'ملاحظة'];
    r = await admin('POST', '/api/admin/bank/import', { stage: 'semi', file: xfile([HEAD, ['تدوير', 'اليافعون', 'قبل النهائي', 'سورة ق', 16, 22], ['تدوير', 'اليافعون', '', 'الكهف', 1, 500], ['تدوير', 'المجهولون', '', 'ق', 1, 5]]) });
    ok('استيراد البنك يرفض الملف كله ويذكر أرقام الصفوف الخاطئة', r.status === 400 && /الصف 3/.test(r.data.error) && /الصف 4/.test(r.data.error) && (await admin('GET', '/api/admin/bank?stage=semi')).data.curricula.every((c) => !c.items.length), r.data);
    r = await chiefM('POST', '/api/admin/bank/import', { stage: 'semi', file: xfile([HEAD]) });
    ok('إدارة البنك للإدارة العليا فقط', r.status === 403);
    r = await admin('POST', '/api/admin/bank/import', { stage: 'semi', file: xfile([HEAD, ['تدوير', 'اليافعون', 'قبل النهائي', 'سورة ق', 16, 22, 'من بداية الربع'], ['تدوير', 'اليافعون', '', '50', '٢٣', '٢٩'], ['تدوير', 'اليافعون', '', 'الكَهْف', 1, 8], ['تدوير', 'اليافعون', '', 'يس', 1, 12], ['ترتيل', 'الشباب', '', 'مريم', 1, 11], ['تدوير', 'اليافعون', 'النهائي', 'طه', 1, 8], ['', '', '', '', '', '']]) });
    ok('استيراد البنك من Excel: السورة بالاسم أو الرقم والأرقام العربية، وتجاهل صفوف المرحلة الأخرى والفارغة', r.status === 200 && r.data.added === 5, r.data);
    r = await admin('POST', '/api/admin/bank/import', { stage: 'semi', file: xfile([HEAD, ['تدوير', 'اليافعون', '', 'يس', 1, 12]]) });
    ok('إعادة الاستيراد لا تكرر مقطعًا موجودًا', r.data.added === 0 && r.data.skipped === 1);
    let bk = (await admin('GET', '/api/admin/bank?stage=semi')).data.curricula.find((c) => c.name === 'تدوير · اليافعون');
    ok('بنك المقرر يعرض مقاطعه', bk.items.length === 4 && bk.items.some((i) => i.note === 'من بداية الربع'));
    r = await admin('POST', '/api/admin/bank', { stage: 'semi', curriculumId: bk.id, surah: 'يس', ayahFrom: 1, ayahTo: 12 });
    ok('إضافة مقطع مكرر يدويًا مرفوضة', r.status === 400);
    { const it = bk.items.find((i) => i.surah === 36 && i.ayahFrom === 1);
      ok('تعديل مقطع في البنك', (await admin('PUT', '/api/admin/bank/' + it.id, { surah: 36, ayahFrom: 1, ayahTo: 13, note: 'معدّل' })).status === 200 && (await admin('GET', '/api/admin/bank?stage=semi')).data.curricula.find((c) => c.id === bk.id).items.some((i) => i.ayahTo === 13 && i.note === 'معدّل'));
      ok('تعديل مقطع إلى مقطع موجود مرفوض', (await admin('PUT', '/api/admin/bank/' + it.id, { surah: bk.items.find((i) => i.id !== it.id).surah, ayahFrom: bk.items.find((i) => i.id !== it.id).ayahFrom, ayahTo: bk.items.find((i) => i.id !== it.id).ayahTo })).status === 400);
      await admin('PUT', '/api/admin/bank/' + it.id, { surah: 36, ayahFrom: 1, ayahTo: 12, note: it.note }); }
    r = await admin('GET', '/api/admin/bank.xlsx?stage=semi');
    const bx = X.read(r.data);
    ok('تنزيل البنك ملف Excel يصلح نموذجًا للاستيراد', r.status === 200 && bx[0][0] === 'المسار' && bx.filter((x) => x[0] === 'تدوير' && x[1] === 'اليافعون').length === 4 && bx.some((x) => x[1] === 'البراعم' || x[1] === 'الشباب'));
    ok('لا قرعة قبل نشر كشف التأهل', !(await myD()));
    const tSheet = (await chiefM('GET', '/api/results?branch=tilawa')).data.groups.find((g) => g.key === tg.key).sheet;
    r = await admin('POST', '/api/results/publish', { sheetId: tSheet.id });
    await new Promise((ok) => setTimeout(ok, 30));
    let d5 = await myD();
    ok('بعد نشر التأهل: القرعة متاحة للمتأهل وإشعار بها', d5 && d5.canDraw && d5.attempts === 0 && (await c5('GET', '/api/notifications')).data.rows.some((n) => n.event === 'draw_open'), d5);
    ok('إشعار القرعة لا يتكرر', (await execM('POST', '/api/admin/draws/notify', { stage: 'semi' })).data.notified === 0);
    // لا يتكرر المقطع لأكثر من متسابق في المقرر والمرحلة والقسم: مشاركة أخرى من الرجال سحبت ثلاثة مقاطع
    {
      const cur5 = db.prepare('SELECT curriculum_id c FROM entries WHERE id=?').get(e5).c;
      const other = db.prepare("SELECT e.id, e.curriculum_id c FROM entries e JOIN registrations r ON r.id=e.registration_id WHERE r.section='M' AND e.id<>? AND r.comp_id=(SELECT comp_id FROM registrations WHERE id=(SELECT registration_id FROM entries WHERE id=?)) LIMIT 1").get(e5, e5);
      db.prepare('UPDATE entries SET curriculum_id=? WHERE id=?').run(cur5, other.id);
      const items = db.prepare("SELECT * FROM passage_bank WHERE curriculum_id=? AND stage='semi' AND active=1 ORDER BY id").all(cur5);
      items.slice(0, 3).forEach((b, i) => db.prepare('INSERT INTO passage_draws(entry_id,stage,attempt,bank_id,surah,ayah_from,ayah_to,drawn_by,drawn_at) VALUES (?,?,?,?,?,?,?,1,?)').run(other.id, 'semi', i + 1, b.id, b.surah, b.ayah_from, b.ayah_to, Date.now()));
      d5 = await myD();
      const cap = (await admin('GET', '/api/admin/bank?stage=semi')).data.curricula.find((c) => c.id === cur5).capacity.find((x) => x.section === 'M');
      ok('المقاطع التي ظهرت لمتسابق آخر لا تظهر لغيره', d5.left === 1 && cap.taken === 3 && cap.free === 1, { left: d5.left, cap });
      r = await c5('POST', `/api/my/draws/${e5}/draw`, { stage: 'semi', expect: 1 });
      const last = items[3];
      ok('القرعة تختار من المقاطع التي لم تظهر لأحد فقط', r.status === 200 && r.data.state.current.label.includes(`${last.ayah_from}–${last.ayah_to}`) && !r.data.state.canDraw && r.data.state.left === 0);
      ok('ومن لم يبقَ له مقطع متاح يعتمد ما ظهر له', r.data.state.canApprove);
      ok('بنك لا يكفي ثلاث محاولات لكل متأهل يظهر للإدارة', cap.need === 3 * cap.qualified);
      db.prepare('DELETE FROM passage_draws WHERE entry_id=?').run(other.id);
      db.prepare('UPDATE entries SET curriculum_id=? WHERE id=?').run(other.c, other.id);
      await execM('POST', `/api/admin/draws/${e5}/reset`, { stage: 'semi', reason: 'تجربة' });
      ok('إعادة القرعة تعيد مقاطع المتسابق إلى البنك', (await myD()).left === 4);
    }
    r = await c5('POST', `/api/my/draws/${e5}/approve`, { stage: 'semi' });
    ok('لا اعتماد قبل السحب', r.status === 409);
    r = await c5('POST', `/api/my/draws/${e5}/draw`, { stage: 'semi', expect: 1 });
    ok('المحاولة الأولى: مقطع من بنك المقرر', r.status === 200 && r.data.drawn && r.data.state.attempts === 1 && r.data.state.canApprove && r.data.state.canDraw);
    r = await c5('POST', `/api/my/draws/${e5}/draw`, { stage: 'semi', expect: 1 });
    ok('الضغط المزدوج لا يستهلك محاولة', r.data.drawn === false && r.data.state.attempts === 1);
    r = await ppl.c1.c('POST', `/api/my/draws/${e5}/draw`, { stage: 'semi', expect: 2 });
    ok('لا يسحب متسابق لغيره', r.status === 404);
    r = await execF('POST', `/api/admin/draws/${e5}/draw`, { stage: 'semi', expect: 2 });
    ok('تنفيذية النساء لا تسحب لمتسابق من الرجال', r.status === 404);
    await c5('POST', `/api/my/draws/${e5}/draw`, { stage: 'semi', expect: 2 });
    r = await c5('POST', `/api/my/draws/${e5}/draw`, { stage: 'semi', expect: 3 });
    const labels = r.data.state.draws.map((x) => x.label);
    ok('المحاولة الثالثة لا خيار بعدها إلا الاعتماد', r.data.state.attempts === 3 && !r.data.state.canDraw && r.data.state.canApprove);
    ok('لا يتكرر مقطع في سحوبات المتسابق', new Set(labels).size === 3);
    ok('لا محاولة رابعة', (await c5('POST', `/api/my/draws/${e5}/draw`, { stage: 'semi', expect: 4 })).status === 409);
    r = await execM('GET', '/api/admin/draws?stage=semi');
    ok('الإدارة تتابع القرعة: سحب ولم يعتمد بعد', r.data.rows.find((x) => x.entryId === e5).status === 'pending' && r.data.counts.pending === 1);
    r = await execM('POST', `/api/admin/draws/${e5}/reset`, { stage: 'semi' });
    ok('إعادة القرعة تتطلب سببًا', r.status === 400);
    r = await execM('POST', `/api/admin/draws/${e5}/reset`, { stage: 'semi', reason: 'خطأ في البنك' });
    ok('إعادة القرعة تمنح ثلاث محاولات جديدة وتُشعر المتسابق', r.status === 200 && r.data.state.attempts === 0 && r.data.state.canDraw);
    ok('مهلة القرعة يومان وتظهر للمتسابق', (r.data.state.closesAt - Date.now()) > 47.9 * 3600e3 && (r.data.state.closesAt - Date.now()) <= 48 * 3600e3 && !!r.data.state.closes);
    const CF = require('../lib/config'), dh = CF.drawHours; CF.drawHours = 0.00005;
    await new Promise((ok) => setTimeout(ok, 300));
    d5 = await myD();
    r = await c5('POST', `/api/my/draws/${e5}/draw`, { stage: 'semi', expect: 1 });
    ok('بعد انتهاء المهلة لا يسحب المتسابق', d5.expired && !d5.canDraw && r.status === 409 && /انتهت مهلة القرعة/.test(r.data.error));
    r = await execM('POST', `/api/admin/draws/${e5}/draw`, { stage: 'semi', expect: 1 });
    ok('بعد المهلة تسحب الإدارة نيابة عنه', r.status === 200 && r.data.state.attempts === 1);
    ok('ولا يعتمد المتسابق بعد المهلة؛ يُعتمد آخر مقطع ظهر له', (await c5('POST', `/api/my/draws/${e5}/approve`, { stage: 'semi' })).status === 409);
    await execM('POST', `/api/admin/draws/${e5}/reset`, { stage: 'semi', reason: 'تمديد بقرار اللجنة' });
    CF.drawHours = dh;
    ok('إعادة القرعة تبدأ مهلة جديدة', (await myD()).canDraw);
    // يبقى في البنك مقطع واحد: ق 16–22
    bk = (await admin('GET', '/api/admin/bank?stage=semi')).data.curricula.find((c) => c.name === 'تدوير · اليافعون');
    for (const i of bk.items.filter((i) => !(i.surah === 50 && i.ayahFrom === 16))) await admin('DELETE', '/api/admin/bank/' + i.id);
    r = await c5('POST', `/api/my/draws/${e5}/draw`, { stage: 'semi', expect: 1 });
    ok('إن نفد البنك لا سحب آخر، والاعتماد متاح', r.data.state.current.label.includes('16–22') && !r.data.state.canDraw && r.data.state.canApprove && r.data.state.left === 0);
    r = await c5('POST', `/api/my/draws/${e5}/approve`, { stage: 'semi' });
    ok('اعتماد المقطع يقفل القرعة', r.status === 200 && r.data.state.status === 'approved' && !r.data.state.canDraw);
    ok('المقطع المعتمد يظهر للمتسابق بنص آياته', (await myD()).passage.ayat.length === 7);
    r = await execM('GET', '/api/admin/draws.xlsx?stage=semi');
    const dx = X.read(r.data);
    ok('تنزيل قائمة القرعة ملف Excel', r.status === 200 && dx[1].includes('معتمد') && dx[1].some((c) => /16–22/.test(c)));
    ok('القرعة في سجل التدقيق', db.prepare("SELECT COUNT(*) n FROM audit WHERE action IN ('draw','reset') AND entity='entry'").get().n >= 5);
    const jv2 = await mkJ('jv2', 'محكم الصوت والنغم الثاني'), jwq = await mkJ('jwq', 'محكم الوقف والابتداء');
    const users2 = (await admin('GET', '/api/users?role=judge')).data.users;
    const semiT = (await execM('GET', '/api/committees?stage=semi')).data.committees.find((k) => k.name.includes('التدوير'));
    for (const l of ['jt1', 'jt2', 'jtv', 'jv2', 'jwq']) await execM('POST', `/api/committees/${semiT.id}/members`, { userId: users2.find((u) => u.login === l).id, kind: 'judge' });
    dbg = await execM('POST', '/api/checkin', { registrationId: reg5.id, stage: 'semi', items: [{ entryId: reg5.entries[0].id }] }); if (dbg.status !== 200) console.log('checkin', dbg.data);
    ok('تُقفل القرعة بعد تسجيل الحضور', (await execM('POST', `/api/admin/draws/${e5}/reset`, { stage: 'semi', reason: 'x' })).status === 409 && (await myD()).locked);
    qn = await chiefM('POST', `/api/committees/${semiT.id}/next`); await chiefM('POST', `/api/tickets/${qn.data.ticket.id}/action`, { action: 'start' });
    r = await jt1('GET', '/api/judge/form/' + qn.data.ticket.id);
    ok('قبل النهائي: المصفوفة بمقطع القرعة المعتمد (ق 16–22) لا بمقطع المجموعة', r.status === 200 && r.data.passage.from === 16 && r.data.passage.ayat.length === 7);
    r = await jwq('GET', '/api/judge/form/' + qn.data.ticket.id);
    ok('محكم الوقف والابتداء يفتح استمارته في قبل النهائي', r.status === 200 && r.data.rubric.key === 'tilawa_waqf');
    await jt1('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: { rows: { 16: { jali_f: 1 }, 18: { majhula: 4 } } }, submit: true });
    await jt2('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: { rows: { 17: { jali_f: 1 } } }, submit: true });
    await jtv('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: tv, submit: true });
    await jv2('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: tv, submit: true });
    await jwq('PUT', '/api/judge/form/' + qn.data.ticket.id, { data: { segments: [{}] }, submit: true });
    r = await chiefM('GET', '/api/results?stage=semi');
    const semiTot = r.data.groups[0].ranked[0].total;
    ok('قبل النهائي: تجويد 40 + صوت 40 (محكمان) + وقف 10 + 10٪ من التصفيات', Math.abs(semiTot - (37.538462 + 36 + 10 + 9.192308)) < 1e-4, semiTot);

    console.log('اختبار التفسير الإلكتروني');
    const c6 = client(base); await c6('POST', '/api/signup', { nationalId: '2000000006', fullName: 'حسن عباس جعفر الحايكي', phone: '0500000666', password: 'Pass-2026' });
    const reg6 = (await c6('POST', '/api/my/registration', { birthYear: 2014, gender: 'M', entries: [{ branch: 'tafsir', track: 'main' }] })).data.registration;
    let tl = await admin('GET', '/api/tests');
    const tafY = tl.data.curricula.find((x) => x.kind === 'branch' && x.name.includes('اليافعون'));
    const tilY = tl.data.curricula.find((x) => x.kind === 'passage' && x.name.includes('تدوير') && x.name.includes('اليافعون'));
    r = await chiefM('POST', '/api/tests', { curriculumId: tafY.id, title: 'x', questionCount: 2, durationMin: 10 });
    ok('إنشاء الاختبارات من صلاحية الإدارة العليا', r.status === 403);
    r = await admin('POST', '/api/tests', { curriculumId: tafY.id, title: 'x', durationMin: 10 });
    ok('الاختبار الجديد افتراضيًا: 25 اختيار من متعدد و25 صح أو خطأ، ودرجتان لكل سؤال (100)', r.data.test.mcqCount === 25 && r.data.test.tfCount === 25 && r.data.test.points === 2 && r.data.test.max === 100 && r.data.test.questionCount === 50);
    db.prepare('DELETE FROM tests WHERE id=?').run(r.data.test.id);
    r = await admin('POST', '/api/tests', { curriculumId: tafY.id, title: 'اختبار فرع التفسير — اليافعون', reference: 'كتاب مرجعي، الطبعة الأولى', mcqCount: 1, tfCount: 1, points: 2, durationMin: 10 });
    const T = r.data.test;
    ok('إنشاء اختبار فرع التفسير لمقرر الفئة', r.status === 200 && T.kind === 'branch');
    const T2 = (await admin('POST', '/api/tests', { curriculumId: tilY.id, title: 'تفسير مقطع التدوير — اليافعون', mcqCount: 0, tfCount: 1, durationMin: 10 })).data.test;
    r = await admin('POST', `/api/tests/${T.id}/import`, { text: 'كم عدد آيات سورة الفاتحة؟\nأ) 6\nب) 7 *\nج) 8\n\nسورة النبأ مكية\nصح *\nخطأ\n\nسؤال بلا إجابة صحيحة\nأ) 1\nب) 2' });
    ok('الاستيراد يرفض سؤالًا بلا إجابة صحيحة معلَّمة', r.status === 400 && /علّم/.test(r.data.error));
    r = await admin('POST', `/api/tests/${T.id}/import`, { text: 'كم عدد آيات سورة الفاتحة؟\nأ) 6\nب) 7 *\nج) 8\n\nسورة النبأ مكية\nصح *\nخطأ\n\nكم عدد آيات سورة النبأ؟\nأ) 30\nب) 40 *\nج) 50' });
    ok('استيراد بنك الأسئلة من نص', r.status === 200 && r.data.imported === 3);
    r = await admin('PUT', `/api/tests/${T.id}`, { ...T, status: 'open' });
    ok('لا يُفتح الاختبار قبل اعتماد أسئلة كافية', r.status === 409);
    {
      const X = require('../lib/xlsx'), TX = (await admin('POST', '/api/tests', { curriculumId: tl.data.curricula.find((x) => x.kind === 'branch' && x.name.includes('الشباب')).id, title: 'اختبار Excel', mcqCount: 2, tfCount: 2, durationMin: 10 })).data.test;
      const file = (rows) => ({ name: 'bank.xlsx', data: Buffer.from(X.write([{ name: 'بنك', rows }])).toString('base64') });
      const H = ['النوع', 'السؤال', 'الخيار 1', 'الخيار 2', 'الخيار 3', 'الخيار 4', 'الإجابة الصحيحة', 'المصدر'];
      r = await admin('POST', `/api/tests/${TX.id}/import-xlsx`, { file: file([H, ['اختيار من متعدد', 'س1', 'أ', 'ب', 'ج', '', 5], ['صح أو خطأ', 'س2', '', '', '', '', 'ربما'], ['مقالي', 'س3']]) });
      ok('رفع البنك من Excel يرفض الملف كله ويذكر أرقام الصفوف', r.status === 400 && /الصف 2/.test(r.data.error) && /الصف 3/.test(r.data.error) && /الصف 4/.test(r.data.error) && (await admin('GET', `/api/tests/${TX.id}`)).data.questions.length === 0);
      r = await admin('POST', `/api/tests/${TX.id}/import-xlsx`, { file: file([H,
        ['اختيار من متعدد', 'في أي سورة آية الكرسي؟', 'آل عمران', 'البقرة', 'النساء', '', '٢', 'المرجع ص 3'],
        ['اختيار من متعدد', 'عدد آيات الفاتحة؟', '6', '7', '8', '', 'ب'],
        ['اختيار من متعدد', 'سورة مدنية؟', 'الحج', 'الكهف', '', '', 'الحج'],
        ['صح أو خطأ', 'سورة النبأ مكية', '', '', '', '', 'صح'], ['صح أو خطأ', 'سورة البقرة مكية', '', '', '', '', 'خطأ'], ['صح أو خطأ', 'الفاتحة سبع آيات', '', '', '', '', 'صح'], []]) });
      ok('رفع البنك من Excel: الإجابة رقمًا أو حرفًا أو نصًا، وصح أو خطأ', r.status === 200 && r.data.added === 6, r.data);
      let qx = (await admin('GET', `/api/tests/${TX.id}`)).data.questions;
      ok('الأسئلة المستوردة صحيحة المفتاح وتنتظر المراجعة', qx.find((q) => q.text.includes('الكرسي')).correct === 1 && qx.find((q) => q.text.includes('الفاتحة؟')).correct === 1 && qx.find((q) => q.text.includes('مدنية')).correct === 0 && qx.find((q) => q.text.includes('البقرة مكية')).correct === 1 && qx.every((q) => q.status === 'draft'));
      r = await admin('POST', `/api/tests/${TX.id}/import-xlsx`, { file: file([H, ['صح أو خطأ', 'سورة النبأ مكية', '', '', '', '', 'صح']]), approve: true });
      ok('لا يتكرر سؤال موجود', r.data.added === 0 && r.data.skipped === 1);
      ok('تنفيذية القسم لا ترفع البنك', (await execM('POST', `/api/tests/${TX.id}/import-xlsx`, { file: file([H]) })).status === 403);
      r = await chiefM('POST', `/api/tests/${TX.id}/approve-all`, {});
      ok('اعتماد كل الأسئلة بانتظار المراجعة دفعة واحدة', r.data.approved === 6);
      r = await admin('PUT', `/api/tests/${TX.id}`, { ...TX, mcqCount: 4, status: 'open' });
      ok('لا يُفتح الاختبار إن نقص نوع عن عدده (4 اختيار والمعتمد 3)', r.status === 409 && /3 و3/.test(r.data.error), r.data.error);
      r = await chiefM('GET', `/api/tests/${TX.id}/bank.xlsx`);
      const bx = X.read(r.data);
      ok('تنزيل البنك Excel يصلح للرفع من جديد', r.status === 200 && bx[0][0] === 'النوع' && bx.length === 7 && bx.some((x) => x[0] === 'صح أو خطأ' && x[6] === 'خطأ'));
      r = await admin('POST', `/api/tests/${TX.id}/import-xlsx`, { file: { name: 'b.xlsx', data: Buffer.from(X.write([{ name: 'b', rows: bx.map((x) => x.slice(0, 8)) }])).toString('base64') }, mode: 'replace', approve: true });
      ok('رفع الملف المنزَّل بالاستبدال يعيد البنك نفسه', r.status === 200 && r.data.added === 6 && r.data.removed === 6, r.data);
      db.prepare('DELETE FROM test_questions WHERE test_id=?').run(TX.id); db.prepare('DELETE FROM tests WHERE id=?').run(TX.id);
    }
    let bank = (await chiefM('GET', `/api/tests/${T.id}`)).data.questions;
    for (const q of bank) await chiefM('POST', `/api/questions/${q.id}/review`, { approve: true });
    r = await admin('PUT', `/api/tests/${T.id}`, { ...T, status: 'open' });
    ok('فتح الاختبار بعد مراجعة الأسئلة', r.status === 200 && r.data.test.status === 'open' && r.data.test.approved === 3);
    for (const q of (await admin('POST', `/api/tests/${T2.id}/questions`, { type: 'tf', text: 'سؤال المقطع', correct: 0 })) ? [] : []) void q;
    r = await c6('GET', '/api/my/tests');
    ok('المتسابق يرى اختبار مقرره فقط، لا اختبار مقطع التلاوة', r.data.tests.length === 1 && r.data.tests[0].id === T.id && !r.data.tests[0].attempt);
    r = await ppl.c1.c('GET', '/api/my/tests');
    ok('متسابق بلا فرع التفسير لا يرى الاختبار', r.data.tests.length === 0);
    r = await ppl.c1.c('POST', `/api/my/tests/${T.id}/start`);
    ok('لا يبدأ غير المسجَّل في المقرر الاختبار', r.status === 404);
    const [s1, s2] = await Promise.all([c6('POST', `/api/my/tests/${T.id}/start`), c6('POST', `/api/my/tests/${T.id}/start`)]);
    ok('بدء الاختبار مرتين ينشئ محاولة واحدة', s1.status === 200 && s2.status === 200 && db.prepare('SELECT COUNT(*) n FROM test_attempts WHERE test_id=?').get(T.id).n === 1);
    let at = await c6('GET', `/api/my/tests/${T.id}/attempt`);
    ok('المحاولة: أسئلة مسحوبة بلا مفتاح التصحيح', at.data.questions.length === 2 && at.data.questions.every((q) => q.correct === undefined) && !JSON.stringify(at.data).includes('"correct"'));
    ok('المحاولة: سؤال اختيار من متعدد ثم سؤال صح أو خطأ بالعدد المحدد، ودرجتان لكل سؤال', at.data.questions[0].type === 'mcq' && at.data.questions[1].type === 'tf' && at.data.questions.every((q) => q.points === 2));
    const qa = at.data.questions[0], key = db.prepare('SELECT correct FROM test_questions WHERE id=?').get(qa.id).correct;
    await c6('PUT', `/api/my/tests/${T.id}/answer`, { questionId: qa.id, choice: key });
    r = await c6('PUT', `/api/my/tests/${T.id}/answer`, { questionId: 999999, choice: 0 });
    ok('رفض إجابة لسؤال ليس في المحاولة', r.status === 400);
    const at2 = await c6('GET', `/api/my/tests/${T.id}/attempt`);
    ok('QUIZ01: إعادة التحميل تستعيد الإجابات المؤكدة والزمن نفسه', at2.data.questions[0].answer === key && at2.data.deadline === at.data.deadline);
    r = await c6('POST', `/api/my/tests/${T.id}/submit`);
    r = await c6('PUT', `/api/my/tests/${T.id}/answer`, { questionId: at.data.questions[1].id, choice: 0 });
    ok('لا تُقبل إجابة بعد الإرسال', r.status === 409);
    r = await c6('GET', '/api/my/tests');
    ok('الدرجة لا تظهر للمتسابق قبل نشر النتائج', r.data.tests[0].attempt.status === 'submitted' && r.data.tests[0].result === null);
    r = await chiefM('GET', `/api/tests/${T.id}/results`);
    ok('رئيس التحكيم يرى الدرجة (درجتان لكل سؤال) وزمن الحل والترتيب', r.data.rows[0].score === 2 && r.data.rows[0].max === 4 && r.data.rows[0].rank === 1 && r.data.rows[0].seconds >= 0);
    r = await execM('GET', `/api/tests/${T.id}/results`);
    ok('التنفيذية ترى «أُنجز» دون الدرجة', r.status === 200 && r.data.rows[0].status === 'submitted' && r.data.rows[0].score === undefined);
    {
      // التمايز: الدرجة أولًا، وعند التساوي الأسرع تسليمًا، والمراكز لكل قسم
      const pid = (nid) => db.prepare('SELECT id FROM people WHERE national_id=?').get(nid).id;
      const anyEntry = (nid) => db.prepare('SELECT e.id FROM entries e JOIN registrations r ON r.id=e.registration_id WHERE r.person_id=? LIMIT 1').get(pid(nid)).id;
      const base0 = Date.now() - 3600e3, ins = db.prepare("INSERT INTO test_attempts(test_id,entry_id,person_id,section,question_ids,answers,started_at,deadline,submitted_at,score,max,status) VALUES (?,?,?,?,',',?,?,?,?,?,4,'submitted')");
      ins.run(T.id, anyEntry('2000000001'), pid('2000000001'), 'M', '{}', base0, base0 + 600e3, base0 + 300e3, 2);   // درجة 2 في 5 دقائق
      ins.run(T.id, anyEntry('2000000002'), pid('2000000002'), 'M', '{}', base0, base0 + 600e3, base0 + 120500, 2);  // درجة 2 في دقيقتين ونصف ثانية
      ins.run(T.id, anyEntry('2000000003'), pid('2000000003'), 'M', '{}', base0, base0 + 600e3, base0 + 120400, 4);  // الأعلى درجة
      const sara0 = db.prepare("SELECT p.id, (SELECT e.id FROM entries e JOIN registrations r ON r.id=e.registration_id WHERE r.person_id=p.id LIMIT 1) e FROM people p JOIN registrations r ON r.person_id=p.id WHERE r.section='F' LIMIT 1").get();
      ins.run(T.id, sara0.e, sara0.id, 'F', '{}', base0, base0 + 600e3, base0 + 60e3, 1);
      const rs = (await admin('GET', `/api/tests/${T.id}/results`)).data.rows, rk = (n) => rs.find((x) => x.name.startsWith(n));
      ok('المركز الأول للأعلى درجة', rk('ثامر').rank === 1);
      ok('عند تساوي الدرجة يتقدم الأسرع تسليمًا (ولو بفارق جزء من الثانية)', rk('حسن').rank === 2 && rk('زياد').rank === 3 && rk('بلال').rank === 4 && rk('زياد').tie && !rk('زياد').tieExact, rs.map((x) => [x.name.split(' ')[0], x.rank, x.score, x.ms]));
      ok('المراكز لكل قسم على حدة', rs.find((x) => x.section === 'F').rank === 1);
      const cx = (await admin('GET', `/api/tests/${T.id}/results.xlsx`)).data, X = require('../lib/xlsx').read(cx);
      ok('تنزيل النتائج Excel بالمركز والدرجة والزمن', X[0][0] === 'المركز' && X[1][0] === 1 + '' && X.some((x) => x[7] && x[7].includes('التمايز بالزمن')));
    }
    r = await admin('POST', `/api/tests/${T.id}/publish`, {});
    ok('لا تُنشر النتائج قبل إغلاق الاختبار', r.status === 409);
    await admin('PUT', `/api/tests/${T.id}`, { ...T, status: 'closed' });
    r = await admin('POST', `/api/tests/${T.id}/publish`, {});
    ok('نتائج التفسير لا تُنشر دون التأكيد المكتوب (تُعلن في الحفل الختامي)', r.status === 409 && /الحفل الختامي/.test(r.data.error));
    ok('المتسابق لا يرى نتيجة التفسير قبل نشرها', (await c6('GET', '/api/my/tests')).data.tests[0].result === null);
    ok('رئيس التحكيم لا ينشر نتائج التفسير', (await chiefM('POST', `/api/tests/${T.id}/publish`, { confirm: 'إعلان النتائج النهائية' })).status === 403);
    r = await admin('POST', `/api/tests/${T.id}/publish`, { confirm: 'إعلان النتائج النهائية' });
    ok('الإدارة العليا تنشر نتائج التفسير بالتأكيد المكتوب', r.status === 200);
    r = await c6('GET', '/api/my/tests');
    { const res = r.data.tests[0].result, mx = r.data.tests[0].max;
      ok('بعد النشر يرى المتسابق نسبته المئوية فقط، بلا درجة خام ولا مركز', res && res.percent === Math.round((2 / mx) * 1000) / 10 && !['score', 'max', 'rank', 'count'].some((k) => k in res), res); }
    // انتهاء الوقت: إرسال آلي بزمن الخادم
    await admin('PUT', `/api/tests/${T2.id}`, { ...T2, status: 'draft' });
    const tq = (await admin('POST', `/api/tests/${T2.id}/questions`, { type: 'tf', text: 'سورة ق مكية', correct: 0 })).data.id;
    await chiefM('POST', `/api/questions/${tq}/review`, {});
    await admin('PUT', `/api/tests/${T2.id}`, { ...T2, status: 'open' });
    r = await c5('GET', '/api/my/tests');
    ok('متسابق التلاوة يرى اختبار تفسير مقطعه', r.data.tests.length === 1 && r.data.tests[0].kind === 'passage');
    await c5('POST', `/api/my/tests/${T2.id}/start`);
    db.prepare('UPDATE test_attempts SET deadline=? WHERE test_id=?').run(Date.now() - 1000, T2.id);
    r = await c5('GET', `/api/my/tests/${T2.id}/attempt`);
    ok('انتهاء الوقت يرسل المحاولة آليًا ويمنع الإجابة', r.data.status === 'submitted' && r.data.auto);
    r = await chiefM('PUT', `/api/questions/${tq}`, { type: 'tf', text: 'تعديل', correct: 1 });
    ok('السؤال الذي ظهر في محاولة لا يُعدَّل', r.status === 403 || r.status === 409);
    ok('تصحيح سؤال ظهر للمتسابقين يتطلب سببًا', (await admin('PUT', `/api/questions/${tq}`, { type: 'tf', text: 'سورة ق مكية', correct: 1 })).status === 400);
    ok('ولا يتغير نوعه', (await admin('PUT', `/api/questions/${tq}`, { type: 'mcq', text: 'x', options: ['أ', 'ب', 'ج'], correct: 1, reason: 'خطأ' })).status === 400);
    db.prepare('UPDATE test_attempts SET answers=? WHERE test_id=?').run(JSON.stringify({ [tq]: { c: 1 } }), T2.id); // المتسابق أجاب «خطأ»
    const sc0 = db.prepare('SELECT score FROM test_attempts WHERE test_id=?').get(T2.id).score;
    r = await admin('PUT', `/api/questions/${tq}`, { type: 'tf', text: 'سورة ق مكية', correct: 1, points: 1, reason: 'مفتاح الإجابة أُدخل خطأ' });
    const sc1 = db.prepare('SELECT score FROM test_attempts WHERE test_id=?').get(T2.id).score;
    ok('الإدارة العليا تصحح سؤالًا ظهر للمتسابقين فتُعاد درجات المحاولات', r.status === 200 && r.data.regraded === 1 && sc0 === 0 && sc1 > 0 && db.prepare("SELECT 1 FROM audit WHERE entity='question' AND action='correct'").get());
    r = await chiefM('GET', '/api/results?stage=prelim&branch=tilawa');
    ok('كشف التلاوة يُظهر تقديم اختبار تفسير المقطع', r.data.groups.find((g) => g.name.includes('تدوير')).ranked.some((x) => x.tafsir === 'done'));

    console.log('الإشعارات والمواعيد');
    const NT = require('../lib/notify'), CFG = require('../lib/config');
    const got = [];
    const http = require('http');
    const hook = http.createServer((q, s2) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { got.push({ auth: q.headers.authorization, ...JSON.parse(b) }); s2.writeHead(q.url === '/fail' ? 500 : 200); s2.end(q.url === '/fail' ? 'down' : 'ok-123'); }); }).listen(0);
    await new Promise((ok2) => hook.on('listening', ok2));
    CFG.sms.url = `http://127.0.0.1:${hook.address().port}/sms`; CFG.sms.token = 'tkn';
    const notes = async (c) => (await c('GET', '/api/notifications')).data;
    let nn = await notes(c6);
    ok('إشعار تأكيد التسجيل في حساب المتسابق', nn.rows.some((x) => x.event === 'register' && x.body.includes('التفسير')));
    ok('إشعار فتح اختبار التفسير', nn.rows.some((x) => x.event === 'test_open'));
    ok('إشعار نشر نتيجة اختبار التفسير', nn.rows.some((x) => x.event === 'test_result'));
    nn = await notes(ppl.c1.c);
    ok('إشعار النداء إلى اللجنة مع القاعة', nn.rows.some((x) => x.event === 'called' && x.body.includes('القاعة')));
    ok('إشعار نشر النتيجة بالنسبة المئوية وإشارة إلى التقرير، بلا ترتيب', nn.rows.some((x) => x.event === 'result' && /\d+(\.\d)?٪/.test(x.body) && /تقرير لجنة التحكيم/.test(x.body))
      && !nn.rows.some((x) => x.event === 'result' && /الترتيب| من 110/.test(x.body)), nn.rows.filter((x) => x.event === 'result').map((x) => x.body));
    ok('إشعار قرار التأهل بعد النشر', nn.rows.some((x) => x.event === 'qualify' && /تأهلت إلى النهائي/.test(x.body)));
    r = await execM('POST', '/api/sessions', { stage: 'prelim', branch: 'hifz', startsAt: Date.now() + 3 * 3600e3, location: 'مقر الجمعية — القاعة الكبرى' });
    ok('تحديد موعد التصفيات يُشعر المعنيين في القسم', r.status === 200 && r.data.notified > 0);
    const sid = r.data.session.id;
    r = await execM('POST', '/api/sessions', { stage: 'semi', branch: 'hifz', startsAt: Date.UTC(2026, 11, 3, 13, 0), days: 3, endTime: '21:00', location: 'مقر الجمعية' });
    ok('موعد بمدة أيام: يظهر من اليوم الأول إلى الأخير مع وقت الانتهاء', r.status === 200 && r.data.session.days === 3 && /3 أيام: من الخميس، 3 ديسمبر إلى السبت، 5 ديسمبر، يوميًا من 4:00 م إلى 9:00 م/.test(r.data.session.when.replace(/\u200f/g, '')), r.data.session && r.data.session.when);
    const sid3 = r.data.session.id;
    r = await execM('PUT', '/api/sessions/' + sid3, { startsAt: Date.UTC(2026, 11, 3, 13, 0), days: 1, endTime: '21:00', location: 'مقر الجمعية' });
    ok('تغيير المدة وحدها تعديل يُشعر به', r.status === 200 && r.data.session.version === 2 && /^الخميس، 3 ديسمبر، من 4:00 م إلى 9:00 م$/.test(r.data.session.when.replace(/\u200f/g, '')), r.data.session && r.data.session.when);
    ok('رفض مدة غير صحيحة', (await execM('PUT', '/api/sessions/' + sid3, { startsAt: Date.UTC(2026, 11, 3, 13, 0), days: 0, location: 'x' })).status === 400);
    ok('رفض وقت انتهاء قبل البدء', (await execM('PUT', '/api/sessions/' + sid3, { startsAt: Date.UTC(2026, 11, 3, 13, 0), days: 2, endTime: '15:00', location: 'x' })).status === 400);
    db.prepare('DELETE FROM stage_sessions WHERE id=?').run(sid3);
    r = await execF('PUT', '/api/sessions/' + sid, { startsAt: Date.now(), location: 'x' });
    ok('تنفيذية النساء لا تعدّل موعد قسم الرجال', r.status === 404);
    r = await execM('PUT', '/api/sessions/' + sid, { startsAt: Date.now() + 5 * 3600e3, location: 'مقر الجمعية — القاعة الكبرى' });
    ok('تغيير الموعد يرسل إشعار «تغيير الموعد»', r.data.notified > 0 && r.data.session.version === 2);
    r = await execM('PUT', '/api/sessions/' + sid, { startsAt: r.data.session.startsAt, location: 'مقر الجمعية — القاعة الكبرى' });
    ok('حفظ الموعد دون تغيير لا يكرر الإشعار', r.data.notified === 0);
    nn = await notes(ppl.c2.c);
    ok('المتسابق يرى الموعد والتغيير في إشعاراته', nn.rows.some((x) => x.event === 'session') && nn.rows.some((x) => x.event === 'session_change'));
    nn = await notes(c6);
    ok('موعد الحفظ لا يُرسل لمن ليس في الحفظ', !nn.rows.some((x) => x.event === 'session'));
    r = await ppl.c2.c('GET', '/api/my/schedule');
    ok('مواعيدي: موعد مرحلة المشاركة وموقعها', r.data.rows.some((x) => x.session && x.session.location.includes('القاعة الكبرى')));
    // التوزيع منشور لقسم الرجال: يُذكَّر كل متسابق قبل يومه، لا قبل اليوم الأول للجميع
    const sess = db.prepare('SELECT starts_at FROM stage_sessions WHERE id=?').get(sid).starts_at;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: CFG.timeZone }).format(new Date(sess));
    db.prepare("UPDATE prelim_days SET date=? WHERE section='M' AND day_no=1").run(today);
    db.prepare("UPDATE prelim_days SET date=? WHERE section='M' AND day_no=2").run(new Date(Date.parse(today + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10));
    const rm1 = NT.runReminders(), rm2 = NT.runReminders();
    ok('التذكير قبل الموعد يُرسل مرة واحدة', rm1 > 0 && rm2 === 0, [rm1, rm2]);
    ok('بعد نشر توزيع الأيام: التذكير لأصحاب اليوم القريب فقط', (await notes(ppl.c1.c)).rows.some((x) => x.event === 'reminder' && x.title.includes('يوم حضورك')) && !(await notes(ppl.c3.c)).rows.some((x) => x.event === 'reminder'));
    await NT.processQueue(); await new Promise((ok2) => setTimeout(ok2, 50));
    ok('الإرسال عبر مزود الرسائل برقم دولي ومفتاح', got.length > 0 && got.every((g) => g.to.startsWith('+973') && g.auth === 'Bearer tkn'));
    r = await admin('GET', '/api/admin/notifications');
    ok('سجل الإرسال: الحالة والمرجع من المزود', r.data.rows.some((d) => d.status === 'sent' && d.ref === 'ok-123') && r.data.channels.find((c) => c.key === 'sms').on);
    CFG.sms.url = `http://127.0.0.1:${hook.address().port}/fail`;
    r = await admin('POST', '/api/admin/announce', { section: 'F', title: 'تنبيه', body: 'يرجى الحضور مبكرًا' });
    ok('الإعلان يصل إلى جمهوره فقط (قسم النساء)', r.status === 200 && r.data.sent >= 1 && !(await notes(ppl.c1.c)).rows.some((x) => x.event === 'announce'));
    await NT.processQueue();
    let fl = (await admin('GET', '/api/admin/notifications?status=queued')).data.rows.find((d) => d.error.includes('500'));
    ok('فشل المزود يُسجَّل ويُعاد المحاولة لاحقًا دون تكرار الإشعار', fl && fl.attempts === 1);
    db.prepare("UPDATE deliveries SET attempts=3, status='failed' WHERE id=?").run(fl.id);
    CFG.sms.url = `http://127.0.0.1:${hook.address().port}/sms`;
    r = await admin('POST', `/api/admin/deliveries/${fl.id}/resend`);
    await NT.processQueue();
    ok('إعادة إرسال يدوية مضبوطة لما فشل', r.status === 200 && db.prepare('SELECT status FROM deliveries WHERE id=?').get(fl.id).status === 'sent');
    r = await admin('POST', `/api/admin/deliveries/${fl.id}/resend`);
    ok('لا يُعاد إرسال ما أُرسل', r.status === 409);
    r = await execM('GET', '/api/admin/notifications');
    ok('سجل الإرسال للإدارة العليا فقط', r.status === 403);
    r = await ppl.c1.c('POST', '/api/notifications/read', {});
    ok('تعليم الإشعارات مقروءة', (await notes(ppl.c1.c)).unread === 0);
    hook.close(); CFG.sms.url = '';

    console.log('مذكرات المقررات');
    const pdf = (t) => ({ name: 'مذكرة ' + t + '.pdf', data: Buffer.from('%PDF-1.4\n' + t + '\n%%EOF').toString('base64') });
    const myM = async (c) => (await c('GET', '/api/my/materials')).data.rows;
    r = await admin('POST', '/api/admin/materials', { title: 'مذكرة الحفظ', branch: 'hifz', publish: true, file: pdf('hifz') });
    ok('رفع مذكرة لفرع ونشرها يُشعر المسجلين فيه', r.status === 200 && r.data.notified >= 3 && r.data.material.published, r.data);
    const M1 = r.data.material;
    ok('مذكرات المتسابق: مذكرة فرعه تظهر في حسابه', (await myM(ppl.c1.c)).some((m) => m.id === M1.id));
    ok('مذكرة الحفظ لا تظهر لمتسابق التلاوة وحدها', !(await myM(c5)).some((m) => m.id === M1.id));
    r = await ppl.c1.c('GET', `/api/materials/${M1.id}/file`);
    ok('تنزيل المذكرة: الملف نفسه بنوعه واسمه', r.status === 200 && String(r.data).startsWith('%PDF-1.4\nhifz') && r.headers.get('content-type') === 'application/pdf' && /filename\*=UTF-8''/.test(r.headers.get('content-disposition')));
    r = await c5('GET', `/api/materials/${M1.id}/file`);
    ok('لا يُنزّل المذكرة من ليست له', r.status === 404);
    r = await admin('GET', '/api/admin/materials');
    ok('الإدارة ترى عدد من وصلتهم المذكرة ومن نزّلها', r.data.materials.find((m) => m.id === M1.id).downloads === 1 && r.data.materials.find((m) => m.id === M1.id).audience >= 3);
    ok('إشعار المذكرة في حساب المتسابق', (await notes(ppl.c1.c)).rows.some((x) => x.event === 'material' && x.title.includes('مذكرة الحفظ')));
    r = await admin('POST', '/api/admin/materials', { title: 'مسودة', branch: 'hifz', file: pdf('draft') });
    const M2 = r.data.material;
    ok('المسودة لا تُشعر أحدًا ولا يراها المتسابق', r.data.notified === 0 && !(await myM(ppl.c1.c)).some((m) => m.id === M2.id) && (await ppl.c1.c('GET', `/api/materials/${M2.id}/file`)).status === 404);
    ok('المسودة تعرض عدد من ستصلهم عند النشر', (await admin('GET', '/api/admin/materials')).data.materials.find((m) => m.id === M2.id).wouldReach >= 3);
    r = await admin('PUT', `/api/admin/materials/${M2.id}`, { ...M2, publish: true });
    ok('نشر المسودة لاحقًا يُشعر المعنيين', r.data.notified >= 3 && (await myM(ppl.c1.c)).some((m) => m.id === M2.id));
    r = await admin('PUT', `/api/admin/materials/${M2.id}`, { ...M2, publish: true });
    ok('حفظها مرة أخرى لا يكرر الإشعار', r.data.notified === 0);
    r = await admin('POST', '/api/admin/materials', { title: 'خطأ', branch: 'hifz', file: { name: 'x.pdf', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]).toString('base64') } });
    ok('رفض ملف لا يطابق محتواه امتداده', r.status === 400 && /لا يطابق/.test(r.data.error));
    r = await admin('POST', '/api/admin/materials', { title: 'خطأ', branch: 'hifz', file: { name: 'run.exe', data: 'TVqQ' } });
    ok('رفض نوع ملف غير مسموح', r.status === 400 && /غير مسموح/.test(r.data.error));
    const mx = CFG.materialMaxMB; CFG.materialMaxMB = 0.00001;
    r = await admin('POST', '/api/admin/materials', { title: 'كبير', branch: 'hifz', file: pdf('x'.repeat(200)) });
    CFG.materialMaxMB = mx;
    ok('رفض ملف أكبر من الحد', r.status === 413);
    r = await admin('POST', '/api/admin/materials', { title: 'بلا ملف', branch: 'hifz' });
    ok('لا مذكرة دون ملف', r.status === 400);
    // التخصيص بالمقرر والمرحلة
    const e1 = ppl.c1.reg.entries.find((e) => e.branch === 'tilawa');
    const cur1 = db.prepare('SELECT curriculum_id FROM entries WHERE id=?').get(e1.id).curriculum_id;
    r = await admin('POST', '/api/admin/materials', { title: 'مذكرة مقرر الترتيل لليافعين', branch: 'tilawa', curriculumId: cur1, publish: true, file: pdf('tartil') });
    const M3 = r.data.material;
    ok('مذكرة مقرر محدد تصل لأصحابه فقط', (await myM(ppl.c1.c)).some((m) => m.id === M3.id) && !(await myM(c5)).some((m) => m.id === M3.id));
    r = await admin('POST', '/api/admin/materials', { title: 'خطأ', branch: 'hifz', curriculumId: cur1, file: pdf('x') });
    ok('رفض مقرر من فرع آخر', r.status === 400);
    r = await admin('POST', '/api/admin/materials', { title: 'مقطع النهائي', branch: 'hifz', stage: 'final', publish: true, file: pdf('final') });
    const M4 = r.data.material;
    ok('مذكرة النهائي للمتأهلين إليه فقط', (await myM(ppl.c1.c)).some((m) => m.id === M4.id) && !(await myM(ppl.c4.c)).some((m) => m.id === M4.id) && r.data.notified < 3, r.data.notified);
    // الأقسام والصلاحيات
    r = await execF('POST', '/api/admin/materials', { title: 'مشتركة', branch: 'hifz', section: '', file: pdf('f') });
    ok('تنفيذية النساء ترفع لقسمها فقط', r.status === 200 && r.data.material.section === 'F');
    const M5 = r.data.material;
    ok('مذكرة قسم النساء لا تظهر للرجال', !(await myM(ppl.c1.c)).some((m) => m.id === M5.id));
    r = await execM('PUT', `/api/admin/materials/${M5.id}`, { ...M5, title: 'x' });
    ok('تنفيذية الرجال لا تعدّل مذكرة قسم النساء', r.status === 404);
    r = await execM('PUT', `/api/admin/materials/${M1.id}`, { ...M1, title: 'x' });
    ok('المذكرة المشتركة للقسمين تعدّلها الإدارة العليا فقط', r.status === 403);
    r = await execM('GET', '/api/admin/materials');
    ok('التنفيذية ترى مذكرات قسمها والمشتركة دون مذكرات القسم الآخر', r.data.materials.some((m) => m.id === M1.id) && !r.data.materials.some((m) => m.id === M5.id));
    r = await judgeM('GET', '/api/admin/materials');
    ok('المحكم لا يدخل إدارة المذكرات', r.status === 403);
    r = await ppl.c1.c('POST', '/api/admin/materials', { title: 'x', branch: 'hifz', file: pdf('x') });
    ok('المتسابق لا يرفع مذكرة', r.status === 403);
    // التحديث والحذف
    r = await admin('PUT', `/api/admin/materials/${M1.id}/file`, { file: pdf('hifz-v2') });
    ok('استبدال الملف يرفع النسخة ويُشعر بالتحديث', r.status === 200 && r.data.material.version === 2 && r.data.notified >= 3);
    let mm = (await myM(ppl.c1.c)).find((m) => m.id === M1.id);
    ok('المتسابق يرى أن المذكرة حُدّثت بعد تنزيله لها', mm.updatedSince && mm.version === 2);
    r = await ppl.c1.c('GET', `/api/materials/${M1.id}/file`);
    ok('التنزيل بعد التحديث يعطي النسخة الجديدة', String(r.data).includes('hifz-v2'));
    ok('رفع الملف نفسه مرة أخرى مرفوض', (await admin('PUT', `/api/admin/materials/${M1.id}/file`, { file: pdf('hifz-v2') })).status === 409);
    r = await admin('DELETE', `/api/admin/materials/${M2.id}`);
    ok('حذف المذكرة يخفيها عن المتسابق', r.status === 200 && !(await myM(ppl.c1.c)).some((m) => m.id === M2.id) && (await ppl.c1.c('GET', `/api/materials/${M2.id}/file`)).status === 404);
    ok('رفع المذكرات وتعديلها وحذفها في سجل التدقيق', db.prepare("SELECT COUNT(*) n FROM audit WHERE entity='material'").get().n >= 7);
    ok('الملف محفوظ في مجلد البيانات ببصمته', fs.readdirSync(path.join(tmp, 'files')).length >= 5);
    r = await ppl.c1.c('POST', '/api/my/withdraw', {});
    ok('المنسحب لا يرى المذكرات', r.status === 200 && (await myM(ppl.c1.c)).length === 0 && (await ppl.c1.c('GET', `/api/materials/${M1.id}/file`)).status === 404);

    console.log('بيانات التجربة قبل التدشين');
    {
      const realRegs = db.prepare('SELECT COUNT(*) n FROM registrations').get().n;
      ok('بيانات التجربة للإدارة العليا فقط', (await sara('POST', '/api/admin/trial', { perGroup: 1, password: 'Trial-2026' })).status === 403);
      ok('رفض كلمة مرور ضعيفة لحسابات التجربة', (await admin('POST', '/api/admin/trial', { perGroup: 1, password: '1' })).status === 400);
      r = await admin('POST', '/api/admin/trial', { perGroup: 2, password: 'Trial-2026', mixRatio: 100 });
      const tc = db.prepare("SELECT r.section, r.category_id, e.curriculum_id, COUNT(*) n FROM entries e JOIN registrations r ON r.id=e.registration_id JOIN people p ON p.id=r.person_id WHERE p.is_test=1 GROUP BY 1,2,3").all();
      const cmp = db.prepare("SELECT * FROM competitions WHERE is_current=1").get();
      const want = new Set(); for (const k of require('../lib/rules').categoriesOf(cmp.id)) for (const b of require('../lib/rules').optionsFor(cmp, k)) if (b.code !== 'research') for (const t2 of b.tracks) for (const sc of ['M', 'F']) want.add(`${sc}:${k.id}:${t2.curriculumId}`);
      const got = new Set(tc.map((x) => `${x.section}:${x.category_id}:${x.curriculum_id}`));
      ok('التجربة تغطي كل قسم وفئة ومقرر في كل الفروع', r.status === 200 && r.data.people > 0 && [...want].every((k) => got.has(k)), { missing: [...want].filter((k) => !got.has(k)) });
      ok('بعض المتسابقين التجريبيين في فرعين', r.data.entries > r.data.people);
      ok('كل التجريبيين مقبولون ومعلّمون', db.prepare("SELECT COUNT(*) n FROM registrations r JOIN people p ON p.id=r.person_id WHERE p.is_test=1 AND r.status='accepted'").get().n === r.data.people);
      const tp = db.prepare("SELECT p.national_id, p.user_id FROM people p WHERE is_test=1 LIMIT 1").get();
      const tcl = client(base); const lr = await tcl('POST', '/api/login', { login: tp.national_id, password: 'Trial-2026' });
      ok('المتسابق التجريبي يدخل برقمه وكلمة المرور الموحدة دون إلزام بتغييرها', lr.status === 200 && (await tcl('GET', '/api/my')).status === 200);
      require('../lib/notify').notify([tp.user_id], 'material', { title: 'ت', body: 'ت', key: 'trial-test' });
      ok('لا تُرسل رسائل خارجية لحسابات التجربة (أرقام وهمية)', db.prepare('SELECT COUNT(*) n FROM deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.user_id=?').get(tp.user_id).n === 0);
      const lst = await admin('GET', '/api/registrations?q=' + encodeURIComponent(tp.national_id));
      ok('علامة «تجريبي» في قائمة المسجلين', lst.status === 200 && lst.data.rows.some((x) => x.isTest));
      const xl = await admin('GET', '/api/admin/trial.xlsx');
      ok('تنزيل حسابات التجربة Excel', xl.status === 200 && require('../lib/xlsx').read(xl.data).length === r.data.people + 1);
      const tEnt = db.prepare("SELECT e.id, r.id rid, r.person_id FROM entries e JOIN registrations r ON r.id=e.registration_id JOIN people p ON p.id=r.person_id WHERE p.is_test=1 LIMIT 1").get();
      db.prepare("INSERT INTO tickets(comp_id,entry_id,registration_id,person_id,section,stage,status,seq,arrived_at,updated_at) SELECT ?,?,?,?, 'M','prelim','waiting',9999,1,1").run(cmp.id, tEnt.id, tEnt.rid, tEnt.person_id);
      { // البراعم · مقرر الفئة في قسم النساء من اختصاص لجنة واحدة: يُسجَّل فيها مباشرة، ولا تُقبل لجنة ثانية له
        const bar = db.prepare("SELECT id FROM categories WHERE comp_id=? AND name='البراعم'").get(cmp.id).id;
        const own = db.prepare("SELECT id FROM committees WHERE comp_id=? AND section='F' AND stage='prelim' AND name='الحفظ: البراعم والناشئة'").get(cmp.id).id;
        const dup = await admin('POST', '/api/committees', { section: 'F', name: 'الحفظ: البراعم مقرر الفئة', branch: 'hifz', tracks: ['cat'], categories: [bar], hall: 'ق9' });
        ok('لا تُنشأ لجنة ثانية لمسار البراعم · مقرر الفئة', dup.status === 409 && dup.data.error.includes('البراعم · ') && dup.data.error.includes('الحفظ: البراعم والناشئة'), dup.data);
        const z = db.prepare("SELECT r.id rid, e.id eid FROM registrations r JOIN people p ON p.id=r.person_id JOIN entries e ON e.registration_id=r.id WHERE p.is_test=1 AND r.section='F' AND r.category_id=? AND e.branch='hifz' AND e.track='cat' AND e.status='active' LIMIT 1").get(bar);
        const ci = await admin('POST', '/api/checkin', { registrationId: z.rid, stage: 'prelim', items: [{ entryId: z.eid }] });
        ok('تثبيت الحضور يسجّل المتسابقة مباشرة في لجنة فئتها ومسارها دون اختيار', ci.status === 200 && ci.data.tickets[0].committeeId === own && ci.data.tickets[0].status === 'waiting', ci.data);
      }
      console.log('نماذج اختبار الحفظ');
      {
        const H = require('../lib/hifz'), RBx = require('../lib/rubrics'); let r;
        ok('بنك نماذج الحفظ سري: لا يراه المنسق ولا المحكم ولا التنفيذية ولا المتسابق', (await coordM('GET', '/api/admin/hifz')).status === 403 && (await jq1('GET', '/api/admin/hifz')).status === 403 && (await execM('GET', '/api/admin/hifz')).status === 403 && (await sara('GET', '/api/admin/hifz')).status === 403);
        ok('رئيس التحكيم لا يحمّل النماذج (الإدارة العليا فقط)', (await chiefM('POST', '/api/admin/hifz/prepared', {})).status === 403);
        r = await admin('POST', '/api/admin/hifz/prepared', {});
        ok('تحميل النماذج المعدّة: 30 نموذجًا لكل مقرر حفظ في التصفيات والنهائي (480)', r.status === 200 && r.data.added === 480 && r.data.matched === 16, r.data);
        ok('تحميلها مرة ثانية لا يكرر شيئًا', (await admin('POST', '/api/admin/hifz/prepared', {})).data.added === 0);
        const hv = (await admin('GET', '/api/admin/hifz')).data;
        ok('صفحة مقاطع الحفظ: ثمانية مقررات بمرحلتين', hv.curricula.length === 8 && hv.curricula.every((c) => c.stages.length === 2 && c.stages.every((x) => x.models.length === 30)));
        const mv = (await chiefM('GET', '/api/admin/hifz/models/' + hv.curricula[0].stages[0].models[0].id)).data;
        ok('معاينة نموذج البراعم: ثلاث سور كاملة بمفرداتها', mv.parts.length === 3 && mv.parts.every((p) => p.word && p.meaning && p.blocks.length === 1));
        const allParts = db.prepare('SELECT parts FROM hifz_models').all().flatMap((m) => JSON.parse(m.parts));
        const marked = allParts.filter((p) => H.partText(p).some((b) => b.ayat.some((x) => x.mark.length))).length;
        ok('المفردة معلَّمة في نص الآية بالرسم العثماني في كل المقاطع تقريبًا', marked / allParts.length > 0.97, { marked, all: allParts.length });

        const yaf = db.prepare("SELECT id FROM categories WHERE comp_id=? AND name='اليافعون'").get(cmp.id).id;
        const pick = (track, cat) => db.prepare(`SELECT r.id rid, e.id eid FROM registrations r JOIN people p ON p.id=r.person_id JOIN entries e ON e.registration_id=r.id WHERE p.is_test=1 AND r.section='M' AND e.branch='hifz' AND e.track=? ${cat ? 'AND r.category_id=?' : ''} AND e.status='active' AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.entry_id=e.id) LIMIT 1`).get(...[track, ...(cat ? [cat] : [])]);
        const y = pick('cat', yaf);
        const cy = await admin('POST', '/api/checkin', { registrationId: y.rid, stage: 'prelim', items: [{ entryId: y.eid }] });
        const tid = cy.data.tickets[0].id;
        db.prepare("UPDATE tickets SET committee_id=?, status='waiting' WHERE id=?").run(hifzY.id, tid); // لجنة اليافعون في الاختبار فيها تداخل مقصود من اختبار سابق
        ok('لا يُختار المقطع قبل النداء', (await coordM('POST', `/api/tickets/${tid}/hifz-draw`)).status === 409);
        db.prepare("UPDATE tickets SET status='called', called_at=1 WHERE id=?").run(tid);
        r = await coordM('POST', `/api/tickets/${tid}/action`, { action: 'start' });
        ok('لا يبدأ اختبار الحفظ قبل اختيار المقطع', r.status === 409 && r.data.error.includes('اختر مقطع الحفظ'));
        let q = (await coordM('GET', '/api/queues')).data.committees.flatMap((k) => (k.current ? [k.current] : [])).find((x) => x.id === tid);
        ok('زر «اختيار المقطع» يظهر للمنسق بعد النداء', q && q.hifz && q.hifz.needed && !q.hifz.drawn);
        r = await coordM('POST', `/api/tickets/${tid}/hifz-draw`);
        const m1 = r.data.modelNo;
        ok('المنسق يختار نموذجًا عشوائيًا من نماذج مقرر المتسابق (3 مقاطع)', r.status === 200 && m1 >= 1 && m1 <= 30 && r.data.parts === 3 && !r.data.already);
        ok('الضغط مرة ثانية لا يغيّر النموذج', (await coordM('POST', `/api/tickets/${tid}/hifz-draw`)).data.modelNo === m1);
        q = (await coordM('GET', '/api/queues')).data.committees.flatMap((k) => (k.current ? [k.current] : [])).find((x) => x.id === tid);
        ok('المنسق يرى رقم النموذج فقط دون نص المقاطع', q.hifz.drawn && q.hifz.modelNo === m1 && !JSON.stringify(q).includes('blocks'));
        ok('بعد الاختيار يبدأ الاختبار', (await coordM('POST', `/api/tickets/${tid}/action`, { action: 'start' })).status === 200);
        r = await jq1('GET', '/api/judge/form/' + tid);
        ok('المقاطع والمفردات تظهر للمحكم في استمارة الرصد بالرسم العثماني', r.status === 200 && r.data.hifz.drawn && r.data.hifz.modelNo === m1 && r.data.hifz.parts.length === 3 && r.data.hifz.parts.every((p) => p.blocks[0].ayat[0].words.length && p.word && p.meaning) && /[۟-ٰۭ]/.test(JSON.stringify(r.data.hifz.parts)), r.data.hifz);
        ok('استمارة جودة الحفظ بعدد مقاطع النموذج', r.data.rubric.segments === 3);
        { const ans = (a3) => ({ segments: a3.map((v) => ({ vocab_ok: v })) });
          ok('المفردات بعد كل مقطع: صفر صحيح = 0، وواحد = 4، واثنان = 7، وثلاثة = 10', [[false, false, false], [true, false, false], [true, true, false], [true, true, true]].map((x) => RBx.compute('hifz_quality', ans(x), { segments: 3 }, true).extra).join() === '0,4,7,10');
          ok('أربعة مقاطع: 0 و3 و5 و8 و10', [0, 1, 2, 3, 4].map((n) => RBx.compute('hifz_quality', { segments: [0, 1, 2, 3].map((i) => ({ vocab_ok: i < n })) }, { segments: 4 }, true).extra).join() === '0,3,5,8,10');
          const mk1 = { s: 33, a: 12, w: 3, k: 'haraka_t' };
          ok('مواضع الخلل على الكلمات تُحفظ مع العدد، ولا تزيد على العدد المرصود', RBx.compute('hifz_quality', { segments: [{ haraka_t: 1, marks: [mk1] }, {}, {}] }, { segments: 3 }).errors.length === 0 && RBx.compute('hifz_quality', { segments: [{ haraka_t: 0, marks: [mk1] }, {}, {}] }, { segments: 3 }).errors.length === 1 && RBx.compute('hifz_quality', { segments: [{ haraka_t: 1, marks: [{ ...mk1, k: 'x' }] }, {}, {}] }, { segments: 3 }).errors.length === 1);
          const sv2 = await jq1('PUT', '/api/judge/form/' + tid, { data: { segments: [{ haraka_t: 1, marks: [mk1], vocab_ok: true }, { vocab_ok: false }, { vocab_ok: true }] } });
          ok('المحكم يحفظ مواضع الخلل مع الاستمارة', sv2.status === 200 && (await jq1('GET', '/api/judge/form/' + tid)).data.evaluation.data.segments[0].marks[0].k === 'haraka_t');
          ok('مع النموذج: جواب المفردات إلزامي ولا يُقبل الاختيار الإجمالي بدلًا منه', RBx.compute('hifz_quality', { segments: [{}, {}, {}], vocab: 10 }, { segments: 3, perSegment: true }, true).errors.some((e) => e.includes('جواب المفردة')) && RBx.compute('hifz_quality', { segments: [{}, {}, {}], vocab: 10 }, { segments: 3, perSegment: true }).extra === null);
          ok('الخادم يرفض إرسال استمارة الحفظ دون أجوبة المفردات', (await jq1('PUT', '/api/judge/form/' + tid, { data: { segments: [{}, {}, {}], vocab: 10 }, submit: true })).status === 400);
          ok('لا يُرسل التقييم قبل رصد جواب كل المفردات', RBx.compute('hifz_quality', { segments: [{ vocab_ok: true }, { vocab_ok: true }, {}] }, { segments: 3 }, true).errors.some((e) => e.includes('جواب المفردة')));
          const sv = await jq1('PUT', '/api/judge/form/' + tid, { data: { segments: [{ haraka_t: 1, vocab_ok: true }, { vocab_ok: false }, { kalima_t: 2, vocab_ok: true }] } });
          ok('المحكم يرصد تقييم كل مقطع وجواب مفردته، وتُحسب المفردات 7', sv.status === 200 && Math.abs(sv.data.evaluation.raw - 206 / 3) < 1e-5 && sv.data.evaluation.extra === 7, sv.data); }
        ok('المتسابق لا يرى نموذجه', !JSON.stringify((await ppl.c1.c('GET', '/api/my/queue')).data).includes('modelNo'));
        ok('إلغاء الاختيار لرئيس التحكيم بسبب مكتوب', (await coordM('POST', `/api/tickets/${tid}/hifz-reset`, { reason: 'خطأ' })).status === 403 && (await chiefM('POST', `/api/tickets/${tid}/hifz-reset`, { reason: 'خطأ في التشغيل' })).status === 200);
        r = await coordM('POST', `/api/tickets/${tid}/hifz-draw`);
        ok('بعد الإلغاء يُختار نموذج جديد من الأقل استعمالًا', r.status === 200 && r.data.modelNo !== m1 && db.prepare("SELECT COUNT(*) n FROM audit WHERE entity='hifz_draw'").get().n === 3);
        // مسار خمسة أجزاء: أربعة مقاطع، والاستمارة بأربعة صفوف
        const j = pick('j5');
        const cj = await admin('POST', '/api/checkin', { registrationId: j.rid, stage: 'prelim', items: [{ entryId: j.eid }] });
        const tj = cj.data.tickets[0].id;
        db.prepare("UPDATE tickets SET status='called', called_at=?, committee_id=(SELECT id FROM committees WHERE comp_id=? AND section='M' AND stage='prelim' AND name='الحفظ: 5 + 10 + القرآن الكريم') WHERE id=?").run(Date.now(), cmp.id, tj);
        ok('خمسة أجزاء: النموذج أربعة مقاطع', (await admin('POST', `/api/tickets/${tj}/hifz-draw`)).data.parts === 4);
        const trow = db.prepare('SELECT t.*, e.branch, e.track FROM tickets t JOIN entries e ON e.id=t.entry_id WHERE t.id=?').get(tj);
        ok('الاستمارة والحساب بأربعة مقاطع', H.segmentsFor(trow) === 4 && RBx.compute('hifz_quality', { segments: [{}, {}, {}, { haraka_t: 2 }] }, { segments: 4 }).raw === 69.5 && RBx.compute('hifz_quality', { segments: [{}, {}, {}, { haraka_t: 2 }] }, {}).raw === 70);
        // تنزيل النماذج ورفعها يعيدها كما هي، ويبقى النموذج المختار عند صاحبه
        const xl = await admin('GET', '/api/admin/hifz.xlsx');
        const xrows = require('../lib/xlsx').read(xl.data);
        ok('تنزيل النماذج Excel', xl.status === 200 && xrows.length === 1 + allParts.length);
        const b64 = Buffer.from(xl.data).toString('base64');
        r = await admin('POST', '/api/admin/hifz/import', { file: { name: 'h.xlsx', data: b64 } });
        ok('رفع النماذج من Excel يستبدلها', r.status === 200 && r.data.models === 480 && db.prepare('SELECT COUNT(*) n FROM hifz_models WHERE active=1').get().n === 480, r.data);
        ok('النموذج الذي اختير قبل الرفع يبقى عند صاحبه', H.liveDraw(trow.entry_id, 'prelim') && (await jq1('GET', '/api/judge/form/' + tid)).data.hifz.drawn);
        const bad = xrows.map((x) => x.slice()); bad[1][8] = 999;
        r = await admin('POST', '/api/admin/hifz/import', { file: { name: 'h.xlsx', data: Buffer.from(require('../lib/xlsx').write([{ name: 's', rows: bad }])).toString('base64') } });
        ok('ملف فيه آية خارج السورة يُرفض كله', r.status === 400 && db.prepare('SELECT COUNT(*) n FROM hifz_models WHERE active=1').get().n === 480);
        { const lv = H.liveDraw(trow.entry_id, 'prelim'), mid = db.prepare('SELECT id FROM hifz_models WHERE curriculum_id=(SELECT curriculum_id FROM hifz_models WHERE id=?) AND stage=? AND active=1 ORDER BY model_no LIMIT 1').get(lv.model_id, 'prelim').id;
          db.prepare('UPDATE hifz_draws SET model_id=? WHERE id=?').run(mid, lv.id); // متسابق اختير له نموذج فعّال
          const mv2 = (await admin('GET', '/api/admin/hifz/models/' + mid)).data;
          const raw2 = mv2.raw.map((p, i) => (i === 0 ? { ...p, meaning: p.meaning + ' (مصحَّح)' } : p));
          r = await admin('PUT', '/api/admin/hifz/models/' + mid, { parts: raw2 });
          const nw = db.prepare('SELECT * FROM hifz_models WHERE id=?').get(r.data.id);
          ok('تعديل نموذج سبق اختياره: نسخة جديدة بالرقم نفسه، ويبقى السابق عند من اختير له', r.status === 200 && r.data.id !== mid && nw.model_no === mv2.no && nw.active === 1 && db.prepare('SELECT active FROM hifz_models WHERE id=?').get(mid).active === 0 && H.liveDraw(trow.entry_id, 'prelim').model_id === mid);
          ok('رئيس التحكيم يطّلع ولا يعدّل النماذج', (await chiefM('PUT', '/api/admin/hifz/models/' + r.data.id, { parts: raw2 })).status === 403);
          ok('تعديل نموذج بمقطع خارج المصحف مرفوض', (await admin('PUT', '/api/admin/hifz/models/' + r.data.id, { parts: [{ ...raw2[0], toAyah: 999 }] })).status === 400); }
      }
      ok('الحذف يتطلب عبارة التأكيد', (await admin('POST', '/api/admin/trial/clear', { confirm: 'نعم' })).status === 400);
      const cl = await admin('POST', '/api/admin/trial/clear', { confirm: 'حذف بيانات التجربة' });
      ok('حذف بيانات التجربة وكل ما يخصها، وبقاء التسجيلات الحقيقية', cl.status === 200 && cl.data.people === r.data.people && !db.prepare('SELECT 1 FROM people WHERE is_test=1').get() && db.prepare('SELECT COUNT(*) n FROM registrations').get().n === realRegs && (await tcl('GET', '/api/me')).status === 401, cl.data);
      ok('إنشاء بيانات التجربة وحذفها في سجل التدقيق', db.prepare("SELECT COUNT(*) n FROM audit WHERE entity='trial'").get().n === 2);
    }

    console.log('إعداد الدورة');
    r = await admin('GET', '/api/admin/competition');
    const cats = r.data.categories.map((c) => ({ ...c }));
    cats[0].fromYear = 2019;
    let x = await admin('PUT', '/api/admin/categories', { categories: cats });
    ok('AGE03: رفض الحدود المتداخلة', x.status === 400 && /متداخلة/.test(x.data.error));
    x = await admin('PUT', '/api/admin/categories', { categories: r.data.categories.slice(1) });
    ok('منع حذف فئة عليها مقررات أو تسجيلات', x.status === 400);
    x = await admin('PUT', '/api/admin/competition', { ...r.data.competition, status: 'closed' });
    r = await sara('POST', '/api/my/registration', { birthYear: 2010, gender: 'F', entries: [{ branch: 'tilawa', track: 'tartil' }] });
    ok('إغلاق الدورة يمنع التسجيل والتعديل', x.status === 200 && r.status === 400);
  } catch (e) { fail++; console.error(e); }
  srv.close();
  console.log(`\n${pass} نجح، ${fail} أخفق`);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})();
