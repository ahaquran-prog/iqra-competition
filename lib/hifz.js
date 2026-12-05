'use strict';
// نماذج اختبار الحفظ: بنك نماذج لكل مقرر ومرحلة (التصفيات والنهائي)، يختار منسق اللجنة نموذجًا عشوائيًا للمتسابق بعد ندائه،
// فتظهر مقاطعه بالرسم العثماني ومفرداتها بمعانيها للمحكمين في استمارة الرصد. لا يراها المتسابق.
const crypto = require('crypto');
const db = require('./db');
const X = require('./xlsx');
const quran = require('./quran.json');
const { SECTIONS, STAGES, Bad, wrap, need, audit, isTop, allSec, inScope, comp, jparse } = require('./util');

const HSTAGES = { prelim: STAGES.prelim, final: STAGES.final };
const stageOf = (v) => { if (!HSTAGES[v]) throw new Bad('اختر التصفيات الأولية أو النهائي'); return v; };
const FOUR = new Set(['j5', 'j10', 'full']); // أربعة مقاطع لمسارات الأجزاء والقرآن، وثلاثة لمقررات الفئات
const canView = (u) => ['top', 'chief'].includes(u.role); // محتوى البنك سري: الإدارة العليا ورئيس التحكيم فقط

// مطابقة الكلمات بلا تشكيل ولا همزات، للعثور على المفردة في نص الآية
const plain = (w) => String(w || '').replace(/[ؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿـ]/g, '')
  .replace(/[ٱأإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[ؤ]/g, 'و').replace(/[ئ]/g, 'ي').replace(/ء/g, '').replace(/[^ء-ي]/g, '');
const norm = (s) => plain(s) || String(s || '').trim();
const latin = (v) => String(v ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
const SURAH = new Map(quran.surahs.map((s) => [plain(s.name), s.n]));
const surahNo = (v) => { const n = parseInt(latin(v), 10); if (n >= 1 && n <= 114) return n; return SURAH.get(plain(String(v || '').replace(/^سورة\s*/, ''))) || null; };
const sName = (n) => quran.surahs[n - 1].name;

// ترتيب الآية في المصحف، للتحقق من أن المقطع متصل وفي اتجاه صحيح
const START = []; { let k = 0; for (const s of quran.surahs) { START[s.n] = k; k += s.ayat.length; } }
const abs = (s, a) => START[s] + a;
const validRef = (r) => Array.isArray(r) && r[0] >= 1 && r[0] <= 114 && r[1] >= 1 && r[1] <= quran.surahs[r[0] - 1].ayat.length;
const refLabel = (f, t) => (f[0] === t[0] ? `سورة ${sName(f[0])}، الآيات ${f[1]}–${t[1]}` : `من سورة ${sName(f[0])} ${f[1]} إلى سورة ${sName(t[0])} ${t[1]}`);

// نص المقطع بالرسم العثماني (مصدر تنزيل)، مع البسملة عند بداية السورة، وتعليم المفردة في آيتها
function partText(p) {
  const out = [];
  const wt = String(p.w || '').split(/\s+/).map(plain).filter((x) => x.length >= 2);
  for (let s = p.f[0]; s <= p.t[0]; s++) {
    const su = quran.surahs[s - 1], a0 = s === p.f[0] ? p.f[1] : 1, a1 = s === p.t[0] ? p.t[1] : su.ayat.length;
    const block = { surah: s, name: su.name, bismillah: su.bismillah && a0 === 1 ? quran.bismillah : '', ayat: [] };
    for (let a = a0; a <= a1; a++) {
      const words = su.ayat[a - 1].split(' ');
      let mark = [];
      if (p.wr && p.wr[0] === s && p.wr[1] === a && wt.length) {
        // أطول تتابع من كلمات الآية يطابق كلمات المفردة بالترتيب
        const pw = words.map(plain);
        for (let i = 0; i < pw.length && !mark.length; i++) {
          if (!(pw[i] === wt[0] || pw[i].endsWith(wt[0]) || wt[0].endsWith(pw[i]) && pw[i].length >= 3)) continue;
          const m = [i]; let j = 1;
          while (j < wt.length && i + j < pw.length && (pw[i + j] === wt[j] || pw[i + j].endsWith(wt[j]) || pw[i + j].startsWith(wt[j]))) { m.push(i + j); j++; }
          mark = m;
        }
        if (!mark.length) { // تقريب: أكثر كلمة تشاركها حروفًا
          let best = -1, bi = -1;
          pw.forEach((w, i) => { const sc = [...new Set(w)].filter((ch) => wt[0].includes(ch)).length / Math.max(w.length, wt[0].length); if (sc > best) { best = sc; bi = i; } });
          if (best >= 0.6) mark = [bi];
        }
      }
      block.ayat.push({ n: a, words, mark });
    }
    out.push(block);
  }
  return out;
}
const partJson = (p, i) => ({ n: i + 1, label: refLabel(p.f, p.t), from: p.f, to: p.t, blocks: partText(p), word: p.w, meaning: p.m, wordRef: p.wr ? `سورة ${sName(p.wr[0])}، الآية ${p.wr[1]}` : '', bookPage: p.bp || null });

// التحقق من نموذج قبل حفظه
function checkParts(parts, where) {
  if (!Array.isArray(parts) || !parts.length || parts.length > 6) throw new Bad(`${where}: عدد المقاطع غير صحيح`);
  for (const [i, p] of parts.entries()) {
    const at = `${where}، المقطع ${i + 1}`;
    if (!validRef(p.f) || !validRef(p.t)) throw new Bad(`${at}: بداية المقطع أو نهايته خارج المصحف`);
    if (abs(...p.t) < abs(...p.f)) throw new Bad(`${at}: نهاية المقطع قبل بدايته`);
    if (abs(...p.t) - abs(...p.f) > 400) throw new Bad(`${at}: المقطع أطول من المعقول`);
    if (!String(p.w || '').trim() || !String(p.m || '').trim()) throw new Bad(`${at}: المفردة ومعناها مطلوبان`);
    if (p.wr && (!validRef(p.wr) || abs(...p.wr) < abs(...p.f) || abs(...p.wr) > abs(...p.t))) throw new Bad(`${at}: آية المفردة خارج المقطع`);
    p.w = String(p.w).trim().slice(0, 80); p.m = String(p.m).trim().slice(0, 300); p.bp = p.bp ? parseInt(p.bp, 10) || null : null;
  }
  return parts;
}

const hifzCurricula = (compId) => db.prepare(`SELECT cu.id, cu.track, cu.track_name, cu.category_id, cu.content, k.name category FROM curricula cu LEFT JOIN categories k ON k.id=cu.category_id
  WHERE cu.comp_id=? AND cu.branch='hifz' ORDER BY cu.sort, cu.id`).all(compId);
const currName = (c) => `${c.track_name || ''}${c.category ? ' · ' + c.category : ''}`;
const modelsOf = (currId, stage) => db.prepare('SELECT * FROM hifz_models WHERE curriculum_id=? AND stage=? AND active=1 ORDER BY model_no').all(currId, stage);
const liveDraw = (entryId, stage) => db.prepare('SELECT d.*, m.model_no, m.parts FROM hifz_draws d JOIN hifz_models m ON m.id=d.model_id WHERE d.entry_id=? AND d.stage=? AND d.reset_at IS NULL').get(entryId, stage);

// هل تحتاج هذه التذكرة اختيار نموذج؟ (حفظ، في مرحلة لها نماذج، ولمقررها نماذج)
function needFor(t) {
  if (t.branch !== 'hifz' || !HSTAGES[t.stage]) return false;
  const e = db.prepare('SELECT curriculum_id FROM entries WHERE id=?').get(t.entry_id);
  return !!(e && e.curriculum_id && db.prepare('SELECT 1 FROM hifz_models WHERE curriculum_id=? AND stage=? AND active=1').get(e.curriculum_id, t.stage));
}
// حالة الاختيار للمنسق: الرقم فقط دون المحتوى
function stateFor(t) {
  if (t.branch !== 'hifz' || !HSTAGES[t.stage]) return null;
  const d = liveDraw(t.entry_id, t.stage);
  if (d) return { needed: true, drawn: true, modelNo: d.model_no, parts: jparse(d.parts, []).length };
  return needFor(t) ? { needed: true, drawn: false } : null;
}
// عدد مقاطع الاستمارة: بعدد مقاطع النموذج المختار، وإلا بحسب المسار
function segmentsFor(t) {
  const d = t.branch === 'hifz' && liveDraw(t.entry_id, t.stage);
  return d ? jparse(d.parts, []).length : FOUR.has(t.track) ? 4 : 3;
}
// للمحكم في استمارة الرصد
function formFor(t) {
  if (t.branch !== 'hifz' || !HSTAGES[t.stage]) return null;
  const d = liveDraw(t.entry_id, t.stage);
  if (!d) return { drawn: false, needed: needFor(t) };
  return { drawn: true, modelNo: d.model_no, drawnAt: d.drawn_at, parts: jparse(d.parts, []).map(partJson) };
}

// الاختيار العشوائي: من النماذج الأقل استعمالًا في القسم والمرحلة، ليتوزع الاختيار على النماذج كلها قبل أن يتكرر نموذج
function draw(t, u) {
  if (t.branch !== 'hifz') throw new Bad('اختيار المقطع لفرع الحفظ فقط');
  if (!HSTAGES[t.stage]) throw new Bad('لا توجد نماذج حفظ لهذه المرحلة');
  if (!['called', 'testing'].includes(t.status)) throw new Bad('يُختار المقطع بعد نداء المتسابق', 409);
  const e = db.prepare('SELECT curriculum_id FROM entries WHERE id=?').get(t.entry_id);
  return db.transaction(() => {
    const had = liveDraw(t.entry_id, t.stage);
    if (had) return { modelNo: had.model_no, parts: jparse(had.parts, []).length, already: true };
    const ms = e && e.curriculum_id ? modelsOf(e.curriculum_id, t.stage) : [];
    if (!ms.length) throw new Bad('لا توجد نماذج حفظ لهذا المقرر في هذه المرحلة. تضيفها الإدارة العليا من «مقاطع الحفظ».', 409);
    const used = new Map(db.prepare('SELECT model_id, COUNT(*) n FROM hifz_draws WHERE comp_id=? AND stage=? AND section=? AND reset_at IS NULL GROUP BY model_id').all(t.comp_id, t.stage, t.section).map((x) => [x.model_id, x.n]));
    const least = Math.min(...ms.map((m) => used.get(m.id) || 0));
    const pool = ms.filter((m) => (used.get(m.id) || 0) === least);
    const m = pool[crypto.randomInt(pool.length)];
    db.prepare('INSERT INTO hifz_draws(comp_id,entry_id,ticket_id,stage,section,model_id,drawn_by,drawn_at) VALUES (?,?,?,?,?,?,?,?)').run(t.comp_id, t.entry_id, t.id, t.stage, t.section, m.id, u.id, Date.now());
    audit(u, 'draw', 'hifz_draw', t.entry_id, { section: t.section, summary: `اختيار نموذج الحفظ رقم ${m.model_no} لـ${t.full_name} (${STAGES[t.stage]})` });
    return { modelNo: m.model_no, parts: jparse(m.parts, []).length, already: false };
  })();
}

// ---------- ملف Excel ----------
const HEAD = ['المسار', 'الفئة', 'المرحلة', 'النموذج', 'المقطع', 'من سورة', 'من آية', 'إلى سورة', 'إلى آية', 'المفردة', 'معناها', 'سورة المفردة', 'آية المفردة', 'صفحة الكتاب'];
function exportRows(compId, stages) {
  const rows = [HEAD];
  for (const cu of hifzCurricula(compId)) for (const st of stages) for (const m of modelsOf(cu.id, st)) jparse(m.parts, []).forEach((p, i) => rows.push([cu.track_name, cu.category || 'لكل الأعمار', HSTAGES[st], m.model_no, i + 1, sName(p.f[0]), p.f[1], sName(p.t[0]), p.t[1], p.w, p.m, p.wr ? sName(p.wr[0]) : '', p.wr ? p.wr[1] : '', p.bp || '']));
  return rows;
}
// استبدال نماذج مقرر ومرحلة: يُحذف ما لم يُختر، ويُوقف ما اختير لمتسابق (يبقى أثره)
function replaceModels(cuId, stage, models, u, compId) {
  for (const x of modelsOf(cuId, stage)) {
    if (db.prepare('SELECT 1 FROM hifz_draws WHERE model_id=?').get(x.id)) db.prepare('UPDATE hifz_models SET active=0 WHERE id=?').run(x.id);
    else db.prepare('DELETE FROM hifz_models WHERE id=?').run(x.id);
  }
  const now = Date.now();
  for (const m of models) db.prepare('INSERT INTO hifz_models(comp_id,curriculum_id,stage,model_no,parts,created_by,created_at) VALUES (?,?,?,?,?,?,?)').run(compId, cuId, stage, m.no, JSON.stringify(m.parts), u.id, now);
}

function routes(app) {
  // المنسق (ومن يشغّل اللجنة): اختيار النموذج بعد النداء
  app.post('/api/tickets/:id/hifz-draw', wrap((req) => {
    const u = req.user;
    const t = db.prepare(`SELECT t.*, e.branch, e.track, p.full_name FROM tickets t JOIN entries e ON e.id=t.entry_id JOIN people p ON p.id=t.person_id WHERE t.id=?`).get(+req.params.id);
    if (!t || !inScope(u, t.section)) throw new Bad('التذكرة غير موجودة', 404);
    const k = db.prepare('SELECT * FROM committees WHERE id=?').get(t.committee_id);
    const member = k && db.prepare("SELECT 1 FROM committee_members WHERE committee_id=? AND user_id=? AND kind='coordinator'").get(k.id, u.id);
    if (!k || !(['top', 'chief', 'exec'].includes(u.role) || member)) throw new Bad('لا تملك صلاحية تشغيل هذه اللجنة', 403);
    return draw(t, u);
  }));
  // إلغاء الاختيار (خطأ في التشغيل): الإدارة العليا ورئيس التحكيم، قبل أن يُرسل أي محكم استمارته
  app.post('/api/tickets/:id/hifz-reset', need(canView), wrap((req) => {
    const u = req.user, t = db.prepare('SELECT t.*, p.full_name FROM tickets t JOIN people p ON p.id=t.person_id WHERE t.id=?').get(+req.params.id);
    if (!t || !inScope(u, t.section)) throw new Bad('التذكرة غير موجودة', 404);
    const why = String((req.body || {}).reason || '').trim();
    if (why.length < 3) throw new Bad('اكتب سبب إلغاء الاختيار');
    const d = liveDraw(t.entry_id, t.stage); if (!d) throw new Bad('لم يُختر نموذج لهذا المتسابق');
    if (db.prepare("SELECT 1 FROM evaluations WHERE entry_id=? AND stage=? AND status='submitted'").get(t.entry_id, t.stage)) throw new Bad('أرسل محكم استمارته على هذا النموذج، فلا يُلغى الاختيار', 409);
    db.prepare('UPDATE hifz_draws SET reset_at=?, reset_by=? WHERE id=?').run(Date.now(), u.id, d.id);
    audit(u, 'reset', 'hifz_draw', t.entry_id, { section: t.section, summary: `إلغاء نموذج الحفظ رقم ${d.model_no} لـ${t.full_name}: ${why}` });
    return { ok: true };
  }));

  // ---------- البنك: الإدارة العليا (ورئيس التحكيم اطلاعًا) ----------
  app.get('/api/admin/hifz', need(canView), wrap((req) => {
    const c = comp();
    const rows = hifzCurricula(c.id).map((cu) => ({ id: cu.id, name: currName(cu), content: cu.content, track: cu.track,
      stages: Object.keys(HSTAGES).map((st) => {
        const ms = modelsOf(cu.id, st);
        const n = db.prepare('SELECT COUNT(*) n FROM hifz_draws d JOIN hifz_models m ON m.id=d.model_id WHERE m.curriculum_id=? AND d.stage=? AND d.reset_at IS NULL').get(cu.id, st).n;
        return { stage: st, stageName: HSTAGES[st], models: ms.map((m) => ({ id: m.id, no: m.model_no, parts: jparse(m.parts, []).map((p) => ({ label: refLabel(p.f, p.t), word: p.w })) })), drawn: n };
      }) }));
    const recent = db.prepare(`SELECT d.drawn_at, d.stage, d.section, m.model_no, p.full_name, e.track_name, r.category_name, u.name by_name FROM hifz_draws d JOIN hifz_models m ON m.id=d.model_id JOIN entries e ON e.id=d.entry_id
      JOIN registrations r ON r.id=e.registration_id JOIN people p ON p.id=r.person_id LEFT JOIN users u ON u.id=d.drawn_by WHERE d.comp_id=? AND d.reset_at IS NULL ${allSec(req.user) ? '' : 'AND d.section=?'} ORDER BY d.id DESC LIMIT 60`).all(...[c.id, ...(allSec(req.user) ? [] : [req.user.section])]);
    const prepared = require('./hifz-models-21.json');
    return { curricula: rows, canEdit: isTop(req.user), prepared: { competition: prepared.competition, models: prepared.models.length, source: prepared.source },
      recent: recent.map((x) => ({ at: x.drawn_at, stageName: STAGES[x.stage], sectionName: SECTIONS[x.section], modelNo: x.model_no, name: x.full_name, curriculum: `${x.track_name} · ${x.category_name}`, by: x.by_name })) };
  }));
  app.get('/api/admin/hifz/models/:id', need(canView), wrap((req) => {
    const m = db.prepare('SELECT m.*, cu.track_name, k.name category FROM hifz_models m JOIN curricula cu ON cu.id=m.curriculum_id LEFT JOIN categories k ON k.id=cu.category_id WHERE m.id=?').get(+req.params.id);
    if (!m) throw new Bad('النموذج غير موجود', 404);
    const ps = jparse(m.parts, []);
    return { id: m.id, no: m.model_no, stageName: STAGES[m.stage], curriculum: `${m.track_name}${m.category ? ' · ' + m.category : ''}`, parts: ps.map(partJson), canEdit: isTop(req.user), surahs: isTop(req.user) ? quran.surahs.map((x) => [x.n, `${x.n}. ${x.name}`]) : [],
      raw: ps.map((p) => ({ fromSurah: p.f[0], fromAyah: p.f[1], toSurah: p.t[0], toAyah: p.t[1], word: p.w, meaning: p.m, wordSurah: p.wr ? p.wr[0] : '', wordAyah: p.wr ? p.wr[1] : '', bookPage: p.bp || '' })) };
  }));
  // تعديل نموذج واحد: إن سبق اختياره لمتسابق يُحفظ تعديله نسخة جديدة بالرقم نفسه، ويبقى السابق عند من اختير له
  app.put('/api/admin/hifz/models/:id', need(isTop), wrap((req) => {
    const m = db.prepare('SELECT * FROM hifz_models WHERE id=? AND active=1').get(+req.params.id); if (!m) throw new Bad('النموذج غير موجود', 404);
    const raw = (req.body || {}).parts;
    const parts = checkParts((Array.isArray(raw) ? raw : []).map((p) => ({ f: [surahNo(p.fromSurah), parseInt(latin(p.fromAyah), 10)], t: [surahNo(p.toSurah || p.fromSurah), parseInt(latin(p.toAyah), 10)],
      w: p.word, m: p.meaning, wr: p.wordAyah ? [surahNo(p.wordSurah || p.fromSurah), parseInt(latin(p.wordAyah), 10)] : null, bp: p.bookPage })), `النموذج ${m.model_no}`);
    const used = db.prepare('SELECT 1 FROM hifz_draws WHERE model_id=?').get(m.id);
    let id = m.id;
    db.transaction(() => {
      if (used) { db.prepare('UPDATE hifz_models SET active=0 WHERE id=?').run(m.id); id = db.prepare('INSERT INTO hifz_models(comp_id,curriculum_id,stage,model_no,parts,created_by,created_at) VALUES (?,?,?,?,?,?,?)').run(m.comp_id, m.curriculum_id, m.stage, m.model_no, JSON.stringify(parts), req.user.id, Date.now()).lastInsertRowid; }
      else db.prepare('UPDATE hifz_models SET parts=? WHERE id=?').run(JSON.stringify(parts), m.id);
      audit(req.user, 'update', 'hifz_models', id, { before: jparse(m.parts, []), after: parts, summary: `تعديل نموذج الحفظ رقم ${m.model_no} (${STAGES[m.stage]})${used ? ' — سبق اختياره، فيبقى السابق عند من اختير له' : ''}` });
    })();
    return { ok: true, id };
  }));
  // تحميل النماذج المعدّة للدورة (من ملف المنصة) في المقررات المطابقة
  app.post('/api/admin/hifz/prepared', need(isTop), wrap((req) => {
    const c = comp(), P = require('./hifz-models-21.json'), mode = (req.body || {}).mode === 'replace' ? 'replace' : 'missing';
    const cus = hifzCurricula(c.id), groups = new Map();
    for (const m of P.models) {
      const cu = cus.find((x) => x.track === m.track && (m.category ? norm(x.category) === norm(m.category) : x.category_id == null));
      if (!cu) continue;
      const key = cu.id + '|' + m.stage;
      if (!groups.has(key)) groups.set(key, { cu, stage: m.stage, models: [] });
      groups.get(key).models.push({ no: m.model, parts: checkParts(JSON.parse(JSON.stringify(m.parts)), `النموذج ${m.model}`) });
    }
    let added = 0, kept = 0;
    db.transaction(() => {
      for (const g of groups.values()) {
        if (mode !== 'replace' && modelsOf(g.cu.id, g.stage).length) { kept++; continue; }
        replaceModels(g.cu.id, g.stage, g.models, req.user, c.id); added += g.models.length;
      }
      audit(req.user, 'import', 'hifz_models', null, { summary: `تحميل نماذج الحفظ المعدّة للدورة ${P.competition}: ${added} نموذجًا${kept ? `، وتُرك ${kept} مقرر/مرحلة لها نماذج` : ''}` });
    })();
    return { added, kept, matched: groups.size };
  }));
  app.post('/api/admin/hifz/import', need(isTop), wrap((req) => {
    const c = comp(), f = (req.body || {}).file || {};
    if (!/\.xlsx$/i.test(String(f.name || ''))) throw new Bad('اختر ملف Excel بصيغة xlsx');
    const b64 = String(f.data || '').replace(/^data:[^,]*,/, '');
    if (!b64 || b64.length > 4 * 1024 * 1024) throw new Bad('الملف فارغ أو أكبر من 3 ميغابايت');
    let rows; try { rows = X.read(typeof Buffer !== 'undefined' ? Buffer.from(b64, 'base64') : Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))); } catch (e) { throw new Bad(e.message || 'تعذّرت قراءة الملف'); }
    const head = (rows[0] || []).map(norm), col = (n) => head.indexOf(norm(n));
    const C = Object.fromEntries(HEAD.map((h) => [h, col(h)]));
    const req2 = ['المسار', 'المرحلة', 'النموذج', 'من سورة', 'من آية', 'إلى آية', 'المفردة', 'معناها'];
    if (req2.some((h) => C[h] < 0)) throw new Bad(`الصف الأول يجب أن يحوي العناوين: ${req2.join('، ')}. نزّل النماذج الحالية واستخدمها نموذجًا.`);
    const cus = hifzCurricula(c.id), errors = [], groups = new Map();
    rows.slice(1).forEach((r, i) => {
      const line = i + 2, v = (h) => (C[h] >= 0 ? String(r[C[h]] ?? '').trim() : '');
      if (!v('المسار') && !v('من سورة')) return;
      const st = Object.keys(HSTAGES).find((k) => norm(HSTAGES[k]) === norm(v('المرحلة')));
      if (!st) return errors.push(`الصف ${line}: المرحلة «${v('المرحلة')}» غير معروفة (التصفيات الأولية أو النهائي)`);
      const cat = v('الفئة'), cu = cus.find((x) => norm(x.track_name) === norm(v('المسار')) && (x.category ? norm(x.category) === norm(cat) : !cat || norm(cat) === norm('لكل الأعمار')));
      if (!cu) return errors.push(`الصف ${line}: لا يوجد مقرر حفظ بالمسار «${v('المسار')}» والفئة «${cat}»`);
      const no = parseInt(latin(v('النموذج')), 10);
      if (!(no >= 1 && no <= 999)) return errors.push(`الصف ${line}: رقم النموذج غير صحيح`);
      const fs = surahNo(v('من سورة')), ts = surahNo(v('إلى سورة') || v('من سورة')), ws = surahNo(v('سورة المفردة') || v('من سورة'));
      if (!fs || !ts) return errors.push(`الصف ${line}: السورة غير معروفة`);
      const p = { f: [fs, parseInt(latin(v('من آية')), 10)], t: [ts, parseInt(latin(v('إلى آية')), 10)], w: v('المفردة'), m: v('معناها'),
        wr: v('آية المفردة') ? [ws, parseInt(latin(v('آية المفردة')), 10)] : null, bp: latin(v('صفحة الكتاب')) };
      const key = cu.id + '|' + st;
      if (!groups.has(key)) groups.set(key, { cu, stage: st, models: new Map() });
      const g = groups.get(key); if (!g.models.has(no)) g.models.set(no, []);
      g.models.get(no).push({ line, p, part: parseInt(latin(v('المقطع')), 10) || g.models.get(no).length + 1 });
    });
    const plan = [];
    for (const g of groups.values()) {
      const models = [];
      for (const [no, ps] of g.models) {
        try { models.push({ no, parts: checkParts(ps.sort((a, b) => a.part - b.part).map((x) => x.p), `النموذج ${no} (${currName(g.cu)}، الصف ${ps[0].line})`) }); }
        catch (e) { errors.push(e.message); }
      }
      plan.push({ ...g, models });
    }
    if (errors.length) throw new Bad(`لم يُستورد شيء. صحّح الأخطاء ثم أعد الرفع:\n${errors.slice(0, 15).join('\n')}${errors.length > 15 ? `\n… و${errors.length - 15} أخطاء أخرى` : ''}`);
    if (!plan.length) throw new Bad('لا توجد نماذج في الملف');
    let n = 0;
    db.transaction(() => {
      for (const g of plan) { replaceModels(g.cu.id, g.stage, g.models, req.user, c.id); n += g.models.length; }
      audit(req.user, 'import', 'hifz_models', null, { summary: `استيراد نماذج الحفظ من Excel: ${n} نموذجًا في ${plan.length} مقرر/مرحلة (استبدال لما في الملف فقط)` });
    })();
    return { models: n, groups: plan.length };
  }));
  app.get('/api/admin/hifz.xlsx', need(canView), (req, res) => {
    try {
      const st = HSTAGES[req.query.stage] ? [req.query.stage] : Object.keys(HSTAGES);
      require('./draws').sendXlsx(res, 'iqra-hifz-models.xlsx', [{ name: 'نماذج الحفظ', rows: exportRows(comp().id, st) }]);
    } catch (e) { console.error(e); res.status(500).json({ error: 'حدث خطأ في الخادم' }); }
  });
}

module.exports = { routes, stateFor, needFor, segmentsFor, formFor, draw, partText, liveDraw };
