'use strict';
// المنصة القرآنية الموحّدة: الأدوار المتعددة لكل حساب، وعلاقة ولي الأمر بأبنائه في السجل الموحّد.
// أدوار المسابقة تبقى في users.role كما هي (فلا يتغير شيء في المسابقة)، وأدوار الوحدات الأخرى في user_roles.
const db = require('./db');
const R = require('./rules');
const { ROLES, SECTIONS, Bad, str, wrap, need, audit, isTop } = require('./util');

const MODULES = { competition: 'المسابقة', education: 'التعليم القرآني', risali: 'برنامج الرسالي', events: 'البرامج والفعاليات' };
const MODULE_ROLES = {
  education: { supervisor: 'مشرف التعليم', teacher: 'معلم', student: 'طالب' },
  risali: { supervisor: 'مشرف الرسالي', trainee: 'متدرب' },
  events: { supervisor: 'مشرف الفعاليات' },
};
const RELATIONS = { father: 'الأب', mother: 'الأم', guardian: 'ولي الأمر' };
const MAX_CHILDREN = 15;
// تحويل الأرقام العربية والفارسية إلى أرقام لاتينية
const digits = (v) => String(v ?? '').trim().replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 1776);

const roleJson = (r) => ({ id: r.id, module: r.module, moduleName: MODULES[r.module], role: r.role, roleName: MODULE_ROLES[r.module][r.role], section: r.section, sectionName: SECTIONS[r.section] || 'القسمان' });

// كل أدوار الحساب: دوره في المسابقة (إن وُجد) ثم أدواره في الوحدات الأخرى
function rolesOf(u) {
  const out = [];
  if (u.role !== 'member') out.push({ module: 'competition', moduleName: MODULES.competition, role: u.role, roleName: ROLES[u.role], section: u.section, sectionName: SECTIONS[u.section] || (u.role === 'top' ? 'القسمان' : '') });
  for (const r of db.prepare('SELECT * FROM user_roles WHERE user_id=? ORDER BY module, role, section').all(u.id)) if (MODULE_ROLES[r.module] && MODULE_ROLES[r.module][r.role]) out.push(roleJson(r));
  return out;
}
// هل يحمل الحساب الدور في الوحدة؟ دور القسمين يشمل كل قسم، ودور القسم يشمل قسمه فقط
function hasRole(u, module, role, section) {
  if (!u) return false;
  const rows = db.prepare('SELECT section FROM user_roles WHERE user_id=? AND module=? AND role=?').all(u.id, module, role);
  return rows.some((r) => !section || r.section === '' || r.section === section);
}

const personOfUser = (userId) => db.prepare('SELECT * FROM people WHERE user_id=?').get(userId);
const personJson = (p) => ({ id: p.id, fullName: p.full_name, birthYear: p.birth_year, gender: p.gender, hasAccount: !!p.user_id });
const childrenOf = (personId) => db.prepare(`SELECT p.*, g.relation FROM guardians g JOIN people p ON p.id=g.child_id
  WHERE g.guardian_id=? ORDER BY p.birth_year DESC, p.full_name`).all(personId).map((p) => ({ ...personJson(p), relation: p.relation, relationName: RELATIONS[p.relation] }));
const guardiansOf = (personId) => db.prepare(`SELECT p.*, g.relation FROM guardians g JOIN people p ON p.id=g.guardian_id
  WHERE g.child_id=? ORDER BY p.full_name`).all(personId).map((p) => ({ ...personJson(p), relation: p.relation, relationName: RELATIONS[p.relation] }));

function summary(u) {
  const p = personOfUser(u.id);
  return { roles: rolesOf(u), personId: p ? p.id : null, children: p ? childrenOf(p.id) : [] };
}

// بيانات ابن يضيفه ولي أمره (أو تصحيحها): الهوية والاسم الرباعي وسنة الميلاد والجنس
function childFields(b, partial) {
  const f = {};
  if (!partial || b.fullName !== undefined) {
    f.full_name = R.cleanName(b.fullName);
    if (f.full_name.split(' ').length < 3 || f.full_name.length > 120) throw new Bad('اكتب الاسم الرباعي كاملًا كما في الهوية');
  }
  if (!partial || b.birthYear !== undefined) {
    const y = parseInt(digits(b.birthYear), 10), now = R.thisYear();
    if (!Number.isInteger(y) || y < now - 100 || y > now) throw new Bad('سنة الميلاد غير صحيحة');
    f.birth_year = y;
  }
  if (!partial || b.gender !== undefined) { if (!SECTIONS[b.gender]) throw new Bad('حدد الجنس'); f.gender = b.gender; }
  return f;
}
const relationOf = (v) => { if (!RELATIONS[v]) throw new Bad('حدد صلة القرابة (الأب أو الأم أو ولي الأمر)'); return v; };

function routes(app) {
  // ---------- ولي الأمر: أبناؤه فقط ----------
  const myPersonOrFail = (u) => { const p = personOfUser(u.id); if (!p) throw new Bad('ليس لحسابك ملف في السجل. تواصل مع الإدارة.', 409); return p; };
  const myChild = (u, childId) => {
    const p = myPersonOrFail(u);
    const c = db.prepare('SELECT p.* FROM guardians g JOIN people p ON p.id=g.child_id WHERE g.guardian_id=? AND g.child_id=?').get(p.id, childId);
    if (!c) throw new Bad('الملف غير موجود', 404); // لا يكشف وجود ملفات غير أبنائه
    return { me: p, child: c };
  };

  app.get('/api/family', wrap((req) => { const p = myPersonOrFail(req.user); return { children: childrenOf(p.id) }; }));

  app.post('/api/family/children', wrap((req) => {
    const me = myPersonOrFail(req.user), b = req.body || {};
    const nid = R.normId(b.nationalId); if (!nid) throw new Bad('رقم الهوية يجب أن يكون من 6 إلى 20 رقمًا');
    const f = childFields(b, false), relation = relationOf(b.relation);
    if (nid === me.national_id) throw new Bad('لا يمكن إضافة ملفك ابنًا لك');
    if (db.prepare('SELECT COUNT(*) n FROM guardians WHERE guardian_id=?').get(me.id).n >= MAX_CHILDREN) throw new Bad(`الحد الأقصى ${MAX_CHILDREN} ابنًا لكل ولي أمر`);
    // ملف موجود لا يُربط من هنا، حتى لا يربط أحدٌ نفسه بملف غيره: الربط بالتحقق عند الإدارة
    if (db.prepare('SELECT 1 FROM people WHERE national_id=?').get(nid)) throw new Bad('هذا الرقم مسجّل في المنصة من قبل. تواصل مع الإدارة لربطه بحسابك بعد التحقق.', 409);
    const now = Date.now();
    const id = db.transaction(() => {
      const cid = db.prepare('INSERT INTO people(user_id,national_id,full_name,phone,birth_year,gender,created_at,updated_at) VALUES (NULL,?,?,?,?,?,?,?)')
        .run(nid, f.full_name, me.phone, f.birth_year, f.gender, now, now).lastInsertRowid;
      db.prepare('INSERT INTO guardians(guardian_id,child_id,relation,created_at,created_by) VALUES (?,?,?,?,?)').run(me.id, cid, relation, now, req.user.id);
      audit(req.user, 'create', 'person', cid, { summary: `إضافة ابن «${f.full_name}» إلى ملف ولي الأمر`, after: { ...f, relation } });
      return cid;
    })();
    return { child: childrenOf(me.id).find((c) => c.id === id) };
  }));

  app.patch('/api/family/children/:id', wrap((req) => {
    const { me, child } = myChild(req.user, +req.params.id);
    // من له حساب خاص يدير ملفه بنفسه، وتصحيح ملفه عند الإدارة
    if (child.user_id) throw new Bad('لهذا الابن حساب خاص، فيُصحَّح ملفه من حسابه أو عند الإدارة', 409);
    const f = childFields(req.body || {}, true), keys = Object.keys(f);
    if (!keys.length) throw new Bad('لا يوجد ما يُعدَّل');
    db.prepare(`UPDATE people SET ${keys.map((k) => k + '=?').join(',')}, updated_at=? WHERE id=?`).run(...keys.map((k) => f[k]), Date.now(), child.id);
    audit(req.user, 'update', 'person', child.id, { summary: `تعديل بيانات الابن «${child.full_name}»`, before: { full_name: child.full_name, birth_year: child.birth_year, gender: child.gender }, after: f });
    return { child: childrenOf(me.id).find((c) => c.id === child.id) };
  }));

  // ---------- الإدارة العليا: أدوار الحسابات في الوحدات ----------
  const loadUser = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); if (!u) throw new Bad('الحساب غير موجود', 404); return u; };
  app.get('/api/platform/meta', wrap(() => ({ modules: MODULES, moduleRoles: MODULE_ROLES, relations: RELATIONS })));

  app.get('/api/admin/users/:id/roles', need(isTop), wrap((req) => ({ roles: rolesOf(loadUser(+req.params.id)) })));

  app.post('/api/admin/users/:id/roles', need(isTop), wrap((req) => {
    const u = loadUser(+req.params.id), b = req.body || {};
    if (!MODULE_ROLES[b.module]) throw new Bad('اختر الوحدة');
    if (!MODULE_ROLES[b.module][b.role]) throw new Bad('اختر الدور');
    const section = SECTIONS[b.section] ? b.section : '';
    if (u.role === 'screen') throw new Bad('حساب شاشة الانتظار لا يحمل أدوارًا أخرى');
    if (db.prepare('SELECT 1 FROM user_roles WHERE user_id=? AND module=? AND role=? AND section=?').get(u.id, b.module, b.role, section)) throw new Bad('الحساب يحمل هذا الدور من قبل', 409);
    const id = db.prepare('INSERT INTO user_roles(user_id,module,role,section,created_at,created_by) VALUES (?,?,?,?,?,?)').run(u.id, b.module, b.role, section, Date.now(), req.user.id).lastInsertRowid;
    audit(req.user, 'grant', 'user', u.id, { section, summary: `منح «${u.login}» دور ${MODULE_ROLES[b.module][b.role]} في ${MODULES[b.module]}`, after: { module: b.module, role: b.role, section } });
    return { role: roleJson(db.prepare('SELECT * FROM user_roles WHERE id=?').get(id)), roles: rolesOf(u) };
  }));

  app.delete('/api/admin/users/:id/roles/:roleId', need(isTop), wrap((req) => {
    const u = loadUser(+req.params.id), r = db.prepare('SELECT * FROM user_roles WHERE id=? AND user_id=?').get(+req.params.roleId, u.id);
    if (!r) throw new Bad('الدور غير موجود', 404);
    db.prepare('DELETE FROM user_roles WHERE id=?').run(r.id);
    audit(req.user, 'revoke', 'user', u.id, { section: r.section, summary: `سحب دور ${MODULE_ROLES[r.module][r.role]} في ${MODULES[r.module]} من «${u.login}»`, before: { module: r.module, role: r.role, section: r.section } });
    return { roles: rolesOf(u) };
  }));

  // ---------- الإدارة العليا: ربط ولي أمر بابن بعد التحقق ----------
  const personByNid = (v, label) => {
    const nid = R.normId(v); if (!nid) throw new Bad(`رقم هوية ${label} غير صحيح`);
    const p = db.prepare('SELECT * FROM people WHERE national_id=?').get(nid); if (!p) throw new Bad(`لا يوجد ملف برقم هوية ${label}`, 404);
    return p;
  };
  app.get('/api/admin/people/:id/family', need(isTop), wrap((req) => {
    const p = db.prepare('SELECT * FROM people WHERE id=?').get(+req.params.id); if (!p) throw new Bad('الملف غير موجود', 404);
    return { person: personJson(p), children: childrenOf(p.id), guardians: guardiansOf(p.id) };
  }));
  app.post('/api/admin/guardians', need(isTop), wrap((req) => {
    const b = req.body || {}, g = personByNid(b.guardianNationalId, 'ولي الأمر'), c = personByNid(b.childNationalId, 'الابن'), relation = relationOf(b.relation);
    if (g.id === c.id) throw new Bad('لا يكون الشخص ولي أمر نفسه');
    if (db.prepare('SELECT 1 FROM guardians WHERE guardian_id=? AND child_id=?').get(g.id, c.id)) throw new Bad('الربط موجود من قبل', 409);
    if (db.prepare('SELECT 1 FROM guardians WHERE guardian_id=? AND child_id=?').get(c.id, g.id)) throw new Bad('الابن مسجّل وليَّ أمرٍ لهذا الشخص؛ راجع الرقمين', 409);
    db.prepare('INSERT INTO guardians(guardian_id,child_id,relation,created_at,created_by) VALUES (?,?,?,?,?)').run(g.id, c.id, relation, Date.now(), req.user.id);
    audit(req.user, 'link', 'person', c.id, { summary: `ربط «${c.full_name}» بولي أمره «${g.full_name}» (${RELATIONS[relation]})`, reason: str(b.reason, 300, 'سبب الربط', false), after: { guardianId: g.id, relation } });
    return { children: childrenOf(g.id) };
  }));
  app.delete('/api/admin/guardians/:guardianId/:childId', need(isTop), wrap((req) => {
    const gid = +req.params.guardianId, cid = +req.params.childId;
    const row = db.prepare('SELECT * FROM guardians WHERE guardian_id=? AND child_id=?').get(gid, cid);
    if (!row) throw new Bad('الربط غير موجود', 404);
    const reason = str((req.body || {}).reason, 300, 'سبب فك الربط');
    db.prepare('DELETE FROM guardians WHERE guardian_id=? AND child_id=?').run(gid, cid);
    audit(req.user, 'unlink', 'person', cid, { summary: 'فك ربط ابن بولي أمره', reason, before: { guardianId: gid, relation: row.relation } });
    return { ok: true };
  }));
}

module.exports = { MODULES, MODULE_ROLES, RELATIONS, rolesOf, hasRole, summary, childrenOf, guardiansOf, routes };
