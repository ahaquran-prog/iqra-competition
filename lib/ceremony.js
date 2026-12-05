'use strict';
// نتائج النهائي والتفسير تُعلن في الحفل الختامي: لا يُقبل نشرها قبل موعد حفل القسم (قرار الجمعية)
const db = require('./db');
const config = require('./config');
const { SECTIONS, Bad } = require('./util');

const when = (t) => new Intl.DateTimeFormat('ar-u-nu-latn-ca-gregory', { timeZone: config.timeZone, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(t));

// يرفض النشر إن لم يُحدَّد موعد حفل أحد الأقسام أو لم يحن بعد
function assertCeremonyReached(compId, sections, what) {
  const now = Date.now();
  for (const sec of [...new Set(sections)].filter((s) => SECTIONS[s])) {
    const c = db.prepare('SELECT starts_at FROM ceremonies WHERE comp_id=? AND section=?').get(compId, sec);
    if (!c) throw new Bad(`${what} تُعلن في الحفل الختامي، ولم يُحدَّد موعد الحفل الختامي ل${SECTIONS[sec]} بعد. حدّده من صفحة المواعيد.`, 409);
    if (now < c.starts_at) throw new Bad(`${what} لا تُنشر قبل موعد الحفل الختامي ل${SECTIONS[sec]}: ${when(c.starts_at)}.`, 409);
  }
}
module.exports = { assertCeremonyReached };
