'use strict';
// الدخول الموحّد عبر البوابة.
// البوابة ترسل المستخدم إلى /sso?t=<تذكرة موقّعة>، فيتحقق التطبيق من التوقيع والجمهور والمدة،
// ثم يفتح له جلسة بحسابه المحلي الذي يحمل اسم المستخدم نفسه. الصلاحيات تبقى كما هي في التطبيق.
// يتوقف تمامًا (ولا يضيف أي مسار) حتى تُضبط SSO_PORTAL_URL و SSO_SECRET.
const crypto = require('crypto');

module.exports = function mountSso(app, { db, auth, appId, loginCol = 'login', deny = [] }) {
  const PORTAL = (process.env.SSO_PORTAL_URL || '').trim().replace(/\/+$/, '');
  const SECRET = (process.env.SSO_SECRET || '').trim();
  const AUD = (process.env.SSO_APP_ID || appId).trim();
  const enabled = /^https?:\/\/[^/]+$/.test(PORTAL) && SECRET.length >= 32;
  if (PORTAL && !enabled) console.warn('الدخول الموحّد متوقف: SSO_SECRET يجب ألا يقل عن 32 حرفًا، و SSO_PORTAL_URL عنوان كامل مثل https://portal.onrender.com');

  app.get('/sso/info', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(enabled ? { enabled: true, login: `${PORTAL}/go/${encodeURIComponent(AUD)}`, portal: PORTAL } : { enabled: false }); });
  if (!enabled) return { enabled };

  // كل تذكرة تُستخدم مرة واحدة فقط
  const used = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, exp] of used) if (exp < now) used.delete(k); }, 60e3).unref();

  function verify(t, typ) {
    if (typeof t !== 'string' || t.length > 4000) return null;
    const [p, s] = t.split('.');
    if (!p || !s) return null;
    const want = crypto.createHmac('sha256', SECRET).update(p).digest();
    const got = Buffer.from(s, 'base64url');
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    let d; try { d = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')); } catch { return null; }
    const now = Date.now();
    if (!d || d.v !== 1 || d.typ !== typ || d.aud !== AUD || typeof d.sub !== 'string' || typeof d.jti !== 'string') return null;
    if (typeof d.exp !== 'number' || d.exp < now || d.exp > now + 5 * 60e3) return null;
    if (used.has(d.jti)) return null;
    used.set(d.jti, d.exp);
    return d;
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function page(res, code, title, msg) {
    res.status(code);
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    res.type('html').send(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f6f6;font-family:system-ui,"Segoe UI",Tahoma,sans-serif;color:#1d2b2c}
.c{background:#fff;max-width:420px;margin:16px;padding:28px 24px;border-radius:16px;box-shadow:0 6px 24px #0001;text-align:center}h1{font-size:20px;margin:0 0 10px}p{line-height:1.8;margin:0 0 18px;color:#475758}
a{display:inline-block;margin:4px;padding:10px 18px;border-radius:10px;text-decoration:none;background:#00666f;color:#fff}a.s{background:#e6eeee;color:#1d2b2c}</style></head>
<body><div class="c"><h1>${esc(title)}</h1><p>${msg}</p><a href="${esc(PORTAL)}/">العودة إلى البوابة</a><a class="s" href="/">الدخول المباشر</a></div></body></html>`);
  }
  const noStore = (res) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer'); };

  app.get('/sso', (req, res) => {
    noStore(res);
    const d = verify(req.query.t, 'login');
    if (!d) return page(res, 400, 'رابط الدخول غير صالح', 'انتهت صلاحية الرابط أو استُخدم من قبل. ارجع إلى البوابة واضغط على التطبيق مرة أخرى.');
    const u = db.prepare(`SELECT * FROM users WHERE ${loginCol}=?`).get(d.sub);
    if (!u || deny.includes(u.role)) return page(res, 403, 'لا يوجد لك حساب هنا', `لا يوجد في هذا التطبيق حساب باسم المستخدم «<b dir="ltr">${esc(d.sub)}</b>». اطلب من مسؤول التطبيق إنشاء حساب بالاسم نفسه.`);
    if (!u.active) return page(res, 403, 'الحساب موقوف', 'حسابك في هذا التطبيق موقوف. راجع مسؤول التطبيق.');
    // كلمة المرور المؤقتة لم تعد لازمة بعد ربط الحساب بالبوابة: تُعطَّل بدل مطالبته بتغييرها
    if (u.must_change) db.prepare('UPDATE users SET pass_hash=?, must_change=0 WHERE id=?').run(auth.hashPassword(crypto.randomBytes(24).toString('base64url')), u.id);
    db.prepare('UPDATE users SET last_login=? WHERE id=?').run(Date.now(), u.id);
    auth.clearSession(req, res);
    auth.createSession(res, u.id);
    res.redirect(303, '/');
  });

  // الخروج الموحّد: البوابة تمرّ على كل تطبيق ثم تعود
  app.get('/sso/logout', (req, res) => {
    noStore(res);
    const d = verify(req.query.t, 'logout');
    if (!d) return res.redirect(303, PORTAL + '/');
    auth.clearSession(req, res);
    const next = typeof d.next === 'string' && d.next.startsWith(PORTAL + '/') ? d.next : PORTAL + '/';
    res.redirect(303, next);
  });

  console.log(`الدخول الموحّد مفعّل عبر ${PORTAL} (رمز التطبيق: ${AUD})`);
  return { enabled };
};
