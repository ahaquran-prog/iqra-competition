'use strict';
// بديل better-sqlite3 داخل المتصفح باستخدام sql.js. يحفظ القاعدة في ذاكرة المتصفح (localStorage).
const KEY = 'iqra-demo-db-v1';
const b64e = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const norm = (a) => (a.length === 1 && Array.isArray(a[0]) ? a[0] : a).map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const tag = (e) => { if (/UNIQUE constraint failed/.test(e.message)) e.code = 'SQLITE_CONSTRAINT_UNIQUE'; return e; };
// تزامن التبويبات: كل حفظ يرفع رقم النسخة، وقبل كل طلب يُعاد التحميل إن غيّر تبويب آخر البيانات
const VER = KEY + '-ver';
const ver = () => { try { return localStorage.getItem(VER) || '0'; } catch (e) { return '0'; } };
class Database {
  constructor() {
    this.load();
    globalThis.__iqraDb = this;
  }
  load() {
    let bytes = null;
    try { const s = localStorage.getItem(KEY); if (s) bytes = b64d(s); } catch (e) {}
    if (this.db) this.db.close();
    this.db = new globalThis.__SQL.Database(bytes || globalThis.__SEED);
    this.db.exec('PRAGMA foreign_keys=ON');
    this.v = ver();
  }
  sync() { if (ver() !== this.v) this.load(); }
  // تشغيل/إيقاف فحص المراجع يُمرَّر (تحتاجه ترقية جدول الحسابات)، وبقية الأوامر لا أثر لها في العرض
  pragma(s) { if (/^\s*foreign_keys\s*=/i.test(String(s))) this.db.exec('PRAGMA ' + s); return []; }
  exec(sql) { try { this.db.exec(sql); } catch (e) { throw tag(e); } return this; }
  prepare(sql) {
    const self = this;
    const each = (a, fn) => { const st = self.db.prepare(sql); try { st.bind(norm(a)); return fn(st); } catch (e) { throw tag(e); } finally { st.free(); } };
    return {
      run(...a) { each(a, (st) => { st.step(); }); return { changes: self.db.getRowsModified(), lastInsertRowid: self.db.exec('SELECT last_insert_rowid()')[0].values[0][0] }; },
      get(...a) { return each(a, (st) => (st.step() ? st.getAsObject() : undefined)); },
      all(...a) { return each(a, (st) => { const out = []; while (st.step()) out.push(st.getAsObject()); return out; }); },
    };
  }
  transaction(fn) {
    return (...a) => {
      this.db.exec('SAVEPOINT tx');
      try { const r = fn(...a); this.db.exec('RELEASE tx'); return r; }
      catch (e) { this.db.exec('ROLLBACK TO tx'); this.db.exec('RELEASE tx'); throw e; }
    };
  }
  backup() { return Promise.resolve(); }
  save() { try { localStorage.setItem(KEY, b64e(this.db.export())); this.v = String(Date.now()) + Math.random().toString(36).slice(2, 6); localStorage.setItem(VER, this.v); this.db.exec('PRAGMA foreign_keys=ON'); globalThis.__iqraSaveFail = false; } catch (e) { globalThis.__iqraSaveFail = true; } }
}
Database.KEY = KEY;
module.exports = Database;
