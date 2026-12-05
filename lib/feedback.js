'use strict';
// تقرير المتسابق: نص قصير مشجّع يُولَّد من استمارات التحكيم المرسلة، بلا درجات ولا أرقام.
// يذكر نقاط القوة، ثم ما يحسن تطويره مع طريقة عملية لذلك، ثم دعاء وتحفيز.
// لرئيس التحكيم تعديل النص قبل نشره، ويطّلع عليه المتسابق بعد نشر كشف المرحلة.
const db = require('./db');
const U = require('./util');
const RB = require('./rubrics');
const { STAGES, Bad, str, wrap, need, audit, inScope, comp, jparse } = U;

db.exec(`CREATE TABLE IF NOT EXISTS feedback_edits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES entries(id),
  stage TEXT NOT NULL,
  text TEXT NOT NULL,
  edited_by INTEGER REFERENCES users(id),
  edited_at INTEGER NOT NULL,
  UNIQUE (entry_id, stage)
)`);

const canReview = (u) => ['chief', 'top'].includes(u.role);
const sum = (a) => a.reduce((x, y) => x + y, 0);
const avg = (a) => (a.length ? sum(a) / a.length : null);

// مستويات: 0 ممتاز، 1 جيد جدًا، 2 جيد، 3 يحتاج عناية
const lvlDed = (r) => (r >= 0.95 ? 0 : r >= 0.88 ? 1 : r >= 0.78 ? 2 : 3);           // استمارات الخصم
const lvlCrit = (r) => (r >= 0.85 ? 0 : r >= 0.65 ? 1 : r >= 0.45 ? 2 : 3);          // معايير الصوت والنغم بعد إزالة الحد الأدنى
const critRatio = (data, crits) => {
  const got = crits.map((c) => [c, Number(data[c.k])]).filter(([, v]) => Number.isFinite(v));
  if (!got.length) return null;
  const lo = sum(got.map(([c]) => c.options[0])), hi = sum(got.map(([c]) => c.max));
  return hi > lo ? (sum(got.map(([, v]) => v)) - lo) / (hi - lo) : null;
};
// مجموع عدد موارد بند في المقاطع (أو صفوف الآيات)، مقسومًا على عدد المحكمين
function counts(evs, keys) {
  if (!evs.length) return 0;
  let n = 0;
  for (const e of evs) {
    const d = jparse(e.data, {});
    for (const sg of d.segments || []) for (const k of keys) n += Number((sg || {})[k]) || 0;
    for (const row of Object.values(d.rows || {})) for (const k of keys) n += Number((row || {})[k]) || 0;
    for (const k of keys) n += Number((d.deductions || {})[k]) || 0;
  }
  return n / evs.length;
}

// يجمع مستوى كل جانب من الاستمارات المرسلة للمشاركة في المرحلة
function aspects(branch, evs) {
  const by = (rk) => evs.filter((e) => e.rubric === rk);
  const A = [];
  const add = (key, level, info = {}) => { if (level != null) A.push({ key, level, ...info }); };
  if (branch === 'hifz') {
    const q = by('hifz_quality');
    if (q.length) {
      add('hifz', lvlDed(avg(q.map((e) => e.raw / e.base))), {
        hes: counts(q, ['taraddud']), ayat: counts(q, ['ayat_t', 'ayat_s']), words: counts(q, ['kalima_t', 'kalima_s', 'ibara_t', 'ibara_s', 'haraka_t', 'haraka_s']) });
      const v = q.map((e) => e.extra).filter((x) => x != null);
      if (v.length) { const m = avg(v); add('vocab', m >= 9.5 ? 0 : m >= 7 ? 1 : m >= 4 ? 2 : 3); }
    }
    const t = by('hifz_tajweed');
    if (t.length) {
      const g = (k) => avg(t.map((e) => { const d = RB.compute('hifz_tajweed', jparse(e.data, {}), { segments: (jparse(e.data, {}).segments || []).length || 3 }).detail; return d.groups[k].net / d.groups[k].base; }));
      const sifat = counts(t, ['sifat_khalal', 'sifat_tark']), daq = counts(t, ['daqaiq']);
      add('tajweed', lvlDed(g('tajweed')), { sifat, daq });
      add('makharij', sifat <= 1 ? 0 : sifat <= 3 ? 1 : sifat <= 6 ? 2 : 3);
      add('waqf', lvlDed(g('waqf')), { breath: counts(t, ['sariqa']), bad: counts(t, ['qabih']) });
    }
    const v = by('hifz_voice');
    if (v.length) voiceAspects(v, 'hifz_voice', ['jamal', 'murunah', 'masaha'], ['adaa', 'maqamat', 'tawzi'], add);
  } else if (branch === 'tilawa') {
    const t = by('tilawa_tajweed');
    if (t.length) {
      const lazim = counts(t, ['lazim_tark', 'lazim_ikhlal']), arid = counts(t, ['arid_tark', 'arid_ikhlal']), jali = counts(t, ['jali_t', 'jali_f']);
      add('tajweed', lvlDed(avg(t.map((e) => e.raw / e.base))), { jali, sifat: lazim + arid, daq: counts(t, ['majhula']) });
      add('makharij', lazim + jali <= 1 ? 0 : lazim + jali <= 3 ? 1 : lazim + jali <= 6 ? 2 : 3);
    }
    const w = by('tilawa_waqf');
    if (w.length) add('waqf', lvlDed(avg(w.map((e) => e.raw / e.base))), { breath: counts(w, ['nafas']), bad: counts(w, ['aqbah', 'qabih', 'tajawuz']), makth: counts(w, ['makth_h', 'makth_1', 'tikrar']) });
    const v = by('tilawa_voice');
    if (v.length) voiceAspects(v, 'tilawa_voice', ['jamal', 'murunah', 'masaha', 'shidda'], ['adaa', 'itqan', 'tadarruj', 'tawzi', 'qaflat', 'taathir'], add);
  }
  return A;
}
function voiceAspects(v, rk, voiceKeys, naghamKeys, add) {
  const C = RB.RUBRICS[rk].criteria, pick = (ks) => C.filter((c) => ks.includes(c.k));
  const rv = avg(v.map((e) => critRatio(jparse(e.data, {}), pick(voiceKeys))).filter((x) => x != null));
  const rn = avg(v.map((e) => critRatio(jparse(e.data, {}), pick(naghamKeys))).filter((x) => x != null));
  const nashaz = counts(v, ['nashaz']), takalluf = counts(v, ['ashwaiya', 'takalluf']);
  if (rv != null) add('voice', lvlCrit(rv));
  if (rn != null) add('nagham', Math.max(lvlCrit(rn), nashaz >= 2 ? 2 : 0), { nashaz, takalluf });
}

// ---------- الصياغة ----------
const STRONG = {
  hifz: ['حفظ متقن', 'حفظ جيد جدًا', 'حفظ جيد'],
  tajweed: ['تجويد متقن', 'تجويد جيد جدًا', 'تجويد جيد'],
  makharij: ['مخارج حروف ممتازة', 'مخارج حروف سليمة', 'مخارج حروف جيدة'],
  waqf: ['وقف وابتداء موفّق', 'وقف وابتداء حسن', 'وقف وابتداء جيد'],
  voice: ['صوت جميل مؤثر', 'صوت جميل', 'صوت حسن'],
  nagham: ['أداء نغمي متميز', 'أداء نغمي جميل', 'أداء نغمي جيد'],
  vocab: ['فهم ممتاز لمعاني المفردات', 'فهم جيد جدًا لمعاني المفردات', 'فهم جيد لمعاني المفردات'],
};
// للمتقن في كل الجوانب: ما يواصل العناية به (أضعف جوانبه نسبيًا)
const KEEP = { hifz: 'المراجعة الدائمة لحفظه', tajweed: 'دقائق التجويد', makharij: 'مخارج الحروف وصفاتها', waqf: 'الوقف والابتداء بحسب المعنى',
  voice: 'الأداء الصوتي بتمارين التنفس', nagham: 'النغم بالاستماع إلى كبار القرّاء', vocab: 'معاني المفردات' };
const ORDER = ['hifz', 'tajweed', 'makharij', 'waqf', 'voice', 'nagham', 'vocab'];
function tip(a) {
  switch (a.key) {
    case 'hifz': return 'تثبيت الحفظ بالمراجعة اليومية المنتظمة' + (a.hes >= 2 ? '، حتى تزول مواضع التردد والتوقف' : '')
      + (a.ayat >= 1 ? '، مع العناية بالربط بين أواخر الآيات وأوائل ما بعدها' : a.words >= 2 ? '، مع التركيز على ضبط الكلمات وتمييز المتشابهات' : '');
    case 'tajweed': return 'إتقان أحكام التجويد بالقراءة على شيخ متقن' + (a.jali >= 1 ? '، والحرص على سلامة الحروف والحركات من الخطأ الجلي'
      : a.sifat >= a.daq && a.sifat >= 1 ? '، ولا سيما صفات الحروف اللازمة والعارضة' : a.daq >= 1 ? '، ولا سيما دقائق الأداء كضبط الغنن ومقادير الحركات' : '');
    case 'makharij': return 'ضبط مخارج الحروف وصفاتها بالتدرّب على الحروف المتقاربة في المخرج';
    case 'waqf': return 'تحسين الوقف والابتداء بالتدرّب على مواضعه بحسب المعنى' + (a.breath >= 1 ? '، وضبط النَّفَس قبل المقاطع الطويلة' : a.makth >= 1 ? '، وتجنّب الإطالة والتكرار عند الوقف' : '');
    case 'voice': return 'تطوير الأداء الصوتي من خلال تمارين التنفس والتحكم في طبقات الصوت';
    case 'nagham': return 'تطوير النغم من خلال الاستماع إلى كبار القرّاء ومحاكاة أدائهم' + (a.nashaz >= 1 ? '، والحرص على ثبات الطبقة الصوتية' : a.takalluf >= 1 ? '، مع الأداء بانسيابية دون تكلّف' : '');
    case 'vocab': return 'تعميق معرفة معاني المفردات بمراجعة مذكرة معاني المفردات وربط كل مفردة بسياق آيتها';
    default: return '';
  }
}
const joinAnd = (xs) => xs.join(' و');
const pickOf = (seed, xs) => xs[seed % xs.length];

function compose({ name, gender, branch }, A, seed) {
  if (!A.length) return null;
  const F = gender === 'F';
  const g = (m, f) => (F ? f : m);
  // الصوت والنغم معًا إن ضعفا معًا (كما في المثال: «الأداء الصوتي والنغم»)
  const strong = ORDER.map((k) => A.find((a) => a.key === k)).filter((a) => a && a.level <= 2);
  let weak = A.filter((a) => a.level >= 2).sort((a, b) => b.level - a.level || ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  const best = Math.min(...A.map((a) => a.level)), worst = Math.max(...A.map((a) => a.level));
  const devList = weak.slice(0, weak.some((a) => a.key === 'voice') && weak.some((a) => a.key === 'nagham') ? 3 : 2);
  const parts = [];
  if (strong.length) {
    const open = best === 0 && worst <= 1 ? pickOf(seed, [g('قدّم أداءً متميزًا اتّسم ب', 'قدّمت أداءً متميزًا اتّسم ب'), g('تميّز أداؤه ب', 'تميّز أداؤها ب')])
      : pickOf(seed, [g('قدّم أداءً طيبًا ظهر فيه ', 'قدّمت أداءً طيبًا ظهر فيه '), g('جاء أداؤه طيبًا، ففيه ', 'جاء أداؤها طيبًا، ففيه ')]);
    // نقاط القوة: أعلاها مستوى أولًا، أربع على الأكثر، دون ما يُوصى بتطويره
    const devKeys = new Set(devList.map((a) => a.key));
    const list = strong.filter((a) => !devKeys.has(a.key)).sort((a, b) => a.level - b.level || ORDER.indexOf(a.key) - ORDER.indexOf(b.key)).slice(0, 4)
      .sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
    parts.push(open + joinAnd((list.length ? list : strong.slice(0, 3)).map((a) => STRONG[a.key][a.level])) + '.');
  } else {
    parts.push(g('بذل جهدًا مشكورًا في هذه المشاركة، وفي أدائه بوادر طيبة يُبنى عليها.', 'بذلت جهدًا مشكورًا في هذه المشاركة، وفي أدائها بوادر طيبة يُبنى عليها.'));
  }
  const vi = weak.findIndex((a) => a.key === 'voice'), ni = weak.findIndex((a) => a.key === 'nagham');
  let dev;
  if (vi >= 0 && ni >= 0) {
    const n = weak[ni];
    dev = ['تطوير الأداء الصوتي والنغم من خلال الاستماع إلى كبار القرّاء ومحاكاة أدائهم، مع تمارين التنفس' + (n.nashaz >= 1 ? ' وثبات الطبقة الصوتية' : '')];
    weak = weak.filter((a) => !['voice', 'nagham'].includes(a.key));
    dev = [...weak.slice(0, 1).map(tip), ...dev];
  } else dev = weak.slice(0, 2).map(tip);
  if (dev.length) parts.push(pickOf(seed >> 1, ['ومن الجيد الاهتمام ب', g('ونوصيه بالاهتمام ب', 'ونوصيها بالاهتمام ب')]) + dev.join('، وكذلك ب') + '.');
  else {
    const low = A.slice().sort((a, b) => b.level - a.level || ORDER.indexOf(b.key) - ORDER.indexOf(a.key))[0];
    parts.push(g('ونوصيه بالمحافظة على هذا المستوى، ومواصلة العناية ب', 'ونوصيها بالمحافظة على هذا المستوى، ومواصلة العناية ب') + KEEP[low.key] + '.');
  }
  parts.push(pickOf(seed >> 2, [
    g('بارك الله فيه وفي جهوده، وجعله من أهل القرآن وخاصّته.', 'بارك الله فيها وفي جهودها، وجعلها من أهل القرآن وخاصّته.'),
    g('نسأل الله له التوفيق، ونتطلّع إلى رؤيته في مستويات أعلى.', 'نسأل الله لها التوفيق، ونتطلّع إلى رؤيتها في مستويات أعلى.'),
    g('واصل تقدّمك فأنت على الطريق الصحيح، وفّقك الله ونفع بك.', 'واصلي تقدّمك فأنتِ على الطريق الصحيح، وفّقكِ الله ونفع بكِ.'),
  ]));
  return parts.join(' ');
}

const entrySel = `SELECT e.id, e.branch, e.branch_name, e.track_name, r.section, r.category_name, p.full_name, p.gender
  FROM entries e JOIN registrations r ON r.id=e.registration_id JOIN people p ON p.id=r.person_id WHERE e.id=?`;

function generate(entryId, stage) {
  const e = db.prepare(entrySel).get(entryId);
  if (!e) return null;
  const evs = db.prepare("SELECT * FROM evaluations WHERE entry_id=? AND stage=? AND status='submitted'").all(entryId, stage);
  const text = compose({ name: e.full_name, gender: e.gender, branch: e.branch }, aspects(e.branch, evs), entryId * 7 + stage.length);
  return { entry: e, text, evaluations: evs.length };
}
function reportFor(entryId, stage) {
  const g = generate(entryId, stage);
  if (!g) return null;
  const ed = db.prepare('SELECT f.*, u.name AS editor FROM feedback_edits f LEFT JOIN users u ON u.id=f.edited_by WHERE f.entry_id=? AND f.stage=?').get(entryId, stage);
  return { entryId, stage, stageName: STAGES[stage], name: g.entry.full_name, gender: g.entry.gender, section: g.entry.section, category: g.entry.category_name,
    branchName: g.entry.branch_name, trackName: g.entry.track_name, generated: g.text, text: ed ? ed.text : g.text, edited: !!ed,
    editedBy: ed ? ed.editor : null, editedAt: ed ? ed.edited_at : null, evaluations: g.evaluations };
}
const stageOf = (v) => (STAGES[v] ? v : 'prelim');
// هل نُشر للمتسابق كشف المرحلة الذي فيه مشاركته؟
const publishedFor = (entryId, stage) => db.prepare("SELECT rows FROM result_sheets WHERE stage=? AND status='published' ORDER BY id DESC").all(stage)
  .some((sh) => jparse(sh.rows, []).some((r) => r.entryId === entryId));

module.exports = function feedback(app) {
  app.get('/api/feedback/entry/:entryId', need(canReview), wrap((req) => {
    const r = reportFor(+req.params.entryId, stageOf(req.query.stage));
    if (!r || !inScope(req.user, r.section)) throw new Bad('غير موجود', 404);
    return { report: r };
  }));
  // تقارير مجموعة مشاركات (للطباعة)
  app.get('/api/feedback', need(canReview), wrap((req) => {
    const stage = stageOf(req.query.stage);
    const ids = String(req.query.ids || '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 500);
    return { stageName: STAGES[stage], reports: ids.map((id) => reportFor(id, stage)).filter((r) => r && inScope(req.user, r.section) && r.text) };
  }));
  // تعديل رئيس التحكيم للنص؛ النص الفارغ يعيد النص المولَّد
  app.put('/api/feedback/entry/:entryId', need(canReview), wrap((req) => {
    const b = req.body || {}, stage = stageOf(b.stage), id = +req.params.entryId;
    const r = reportFor(id, stage);
    if (!r || !inScope(req.user, r.section)) throw new Bad('غير موجود', 404);
    const text = str(b.text, 1500, 'نص التقرير', false);
    if (/\d|[٠-٩]/.test(text || '')) throw new Bad('التقرير بلا درجات: احذف الأرقام من النص');
    if (!text || text === r.generated) db.prepare('DELETE FROM feedback_edits WHERE entry_id=? AND stage=?').run(id, stage);
    else db.prepare('INSERT INTO feedback_edits(entry_id,stage,text,edited_by,edited_at) VALUES (?,?,?,?,?) ON CONFLICT(entry_id,stage) DO UPDATE SET text=excluded.text, edited_by=excluded.edited_by, edited_at=excluded.edited_at')
      .run(id, stage, text, req.user.id, Date.now());
    audit(req.user, 'update', 'feedback', id, { section: r.section, summary: `تعديل تقرير المتسابق ${r.name} (${STAGES[stage]})`, before: { text: r.text }, after: { text: text || r.generated } });
    return { report: reportFor(id, stage) };
  }));
  // المتسابق: تقاريره بعد نشر كشف المرحلة
  app.get('/api/my/feedback', need((u) => u.role === 'contestant'), wrap((req) => {
    const c = comp(), p = db.prepare('SELECT id FROM people WHERE user_id=?').get(req.user.id);
    if (!c || !p) return { reports: [] };
    const entries = db.prepare("SELECT e.id FROM entries e JOIN registrations r ON r.id=e.registration_id WHERE r.person_id=? AND r.comp_id=? AND e.status='active'").all(p.id, c.id);
    const out = [];
    for (const e of entries) for (const st of Object.keys(STAGES)) {
      if (!publishedFor(e.id, st)) continue;
      const r = reportFor(e.id, st);
      if (r && r.text) out.push({ entryId: e.id, stage: st, stageName: r.stageName, branchName: r.branchName, trackName: r.trackName, text: r.text });
    }
    return { reports: out };
  }));
};
module.exports.reportFor = reportFor;
module.exports.compose = compose;
module.exports.aspects = aspects;
