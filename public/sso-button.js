// زر «الدخول عبر البوابة الموحّدة»: يظهر في أي عنصر .sso-slot على شاشة الدخول، فقط إذا كان الدخول الموحّد مفعّلًا
(function () {
  var info = null;
  function fill() {
    if (!info || !info.enabled) return;
    var slots = document.querySelectorAll('.sso-slot:not([data-done])');
    for (var i = 0; i < slots.length; i++) {
      var s = slots[i]; s.setAttribute('data-done', '1');
      var or = document.createElement('div');
      or.textContent = 'أو';
      or.style.cssText = 'text-align:center;opacity:.6;margin:14px 0 10px;font-size:14px';
      var a = document.createElement('a');
      a.href = info.login; a.className = 'btn sso-btn';
      a.textContent = 'الدخول عبر البوابة الموحّدة';
      a.style.cssText = 'display:flex;justify-content:center;align-items:center;width:100%;box-sizing:border-box;text-decoration:none';
      s.appendChild(or); s.appendChild(a);
    }
  }
  fetch('/sso/info', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
    info = j; fill();
    if (j.enabled) new MutationObserver(fill).observe(document.body, { childList: true, subtree: true });
  }).catch(function () {});
})();
