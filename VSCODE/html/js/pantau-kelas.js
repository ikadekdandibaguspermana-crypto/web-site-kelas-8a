(function () {
  'use strict';
  var btn = document.getElementById('pantauBtn');
  var panel = document.getElementById('adminClassControls');
  if (!btn || !panel) return;

  function allowed() {
    var role = window.AventraAuth && window.AventraAuth.getRole
      ? window.AventraAuth.getRole() : null;
    return role === 'admin' || role === 'guru';
  }

  function place() {
    var r = btn.getBoundingClientRect();
    var w = Math.min(360, window.innerWidth - 24);
    var left = Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12));
    panel.style.width = w + 'px';
    panel.style.left = left + 'px';
    panel.style.top = (r.bottom + 10) + 'px';
    panel.style.transformOrigin = ((r.left + r.width / 2) - left) + 'px 0';
  }

  function open() {
    if (!allowed() || panel.hidden) return;
    place();
    panel.classList.add('is-open');
    btn.classList.add('active');
    btn.setAttribute('aria-expanded', 'true');
  }

  function close() {
    panel.classList.remove('is-open');
    btn.classList.remove('active');
    btn.setAttribute('aria-expanded', 'false');
  }

  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    panel.classList.contains('is-open') ? close() : open();
  });

  document.addEventListener('click', function (e) {
    if (!panel.classList.contains('is-open')) return;
    if (panel.contains(e.target) || btn.contains(e.target)) return;
    close();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') close();
  });
  window.addEventListener('resize', function () {
    if (panel.classList.contains('is-open')) place();
  });
  window.addEventListener('scroll', function () {
    if (panel.classList.contains('is-open')) place();
  }, { passive: true });

  // tutup otomatis saat logout atau saat auth.js menyembunyikan panel
  document.addEventListener('aventra:logout', close);
  new MutationObserver(function () { if (panel.hidden) close(); })
    .observe(panel, { attributes: true, attributeFilter: ['hidden'] });

  // tutup sebentar setelah kelas dipilih
  var sel = document.getElementById('adminClassSelect');
  if (sel) sel.addEventListener('change', function () { setTimeout(close, 250); });
})();
// tombol di menu mobile: meneruskan klik ke tombol aslinya
(function () {
  'use strict';
  function link(mmId, targetId) {
    var a = document.getElementById(mmId);
    var b = document.getElementById(targetId);
    if (!a || !b) return;
    a.addEventListener('click', function (e) {
      e.stopPropagation();
      var menu = document.getElementById('mobileMenu');
      var burger = document.getElementById('burgerBtn');
      if (menu) menu.classList.remove('open');
      if (burger) burger.classList.remove('active');
      setTimeout(function () { b.click(); }, 120);
    });
  }
  link('mmPantau', 'pantauBtn');
  link('mmWp', 'wpBtn');
  link('mmTheme', 'themeToggle');
  link('mmLogout', 'logoutBtn');

  // tombol Pantau kelas hanya untuk admin/guru
  var pantau = document.getElementById('mmPantau');
  var panel = document.getElementById('adminClassControls');
  function sync() { if (pantau && panel) pantau.style.display = panel.hidden ? 'none' : ''; }
  if (panel) {
    sync();
    new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  }
})();
// tombol tiga garis: buka/tutup menu mobile (berdiri sendiri)
(function () {
  'use strict';
  var burger = document.getElementById('burgerBtn');
  var menu = document.getElementById('mobileMenu');
  if (!burger || !menu) return;

  function setOpen(on) {
    menu.classList.toggle('open', on);
    burger.classList.toggle('active', on);
    burger.setAttribute('aria-expanded', on ? 'true' : 'false');
  }

  // capture + stopImmediatePropagation: mencegah handler lama membatalkan klik ini
  burger.addEventListener('click', function (e) {
    e.stopImmediatePropagation();
    e.stopPropagation();
    setOpen(!menu.classList.contains('open'));
  }, true);

  // tutup saat klik di luar menu atau memilih link
  document.addEventListener('click', function (e) {
    if (!menu.classList.contains('open')) return;
    if (menu.contains(e.target) || burger.contains(e.target)) return;
    setOpen(false);
  });
  menu.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('a')) setOpen(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') setOpen(false);
  });
})();