(function () {
  'use strict';
  var KEY = 'ms_tema';
  var TEMAS = [
    { id: 'modern', name: 'Modern', desc: 'Kaca gelap biru', thumb: 'linear-gradient(160deg,#050b1f,#12307a)' },
    { id: 'polos',  name: 'Polos',  desc: 'Kartu solid, foto latar', thumb: 'linear-gradient(160deg,#0B1B2B,#1a2a44)' }
  ];

  var btn = document.getElementById('wpBtn');
  var panel = document.getElementById('wpPanel');
  var grid = document.getElementById('wpGrid');
  if (!btn || !panel || !grid) return;

  function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function store(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }

  function mark(id) {
    grid.querySelectorAll('.wp-item').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-id') === id);
    });
  }
  function apply(id) {
    if (id === 'polos') document.body.setAttribute('data-tema', 'polos');
    else document.body.removeAttribute('data-tema');
    store(id);
    mark(id);
  }

  TEMAS.forEach(function (t) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'wp-item';
    b.setAttribute('data-id', t.id);
    b.innerHTML =
      '<span class="wp-thumb" style="background:' + t.thumb + '"></span>' +
      '<span class="wp-name">' + t.name + '</span>' +
      '<span class="wp-desc">' + t.desc + '</span>';
    b.addEventListener('click', function () { apply(t.id); });
    grid.appendChild(b);
  });

  function place() {
    var r = btn.getBoundingClientRect();
    var w = Math.min(340, window.innerWidth - 24);
    var left, top, originX;
    if (r.width === 0) { // tombol disembunyikan (HP): taruh di tengah atas
      left = (window.innerWidth - w) / 2; top = 84; originX = w / 2;
    } else {
      left = Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12));
      top = r.bottom + 10;
      originX = (r.left + r.width / 2) - left;
    }
    panel.style.width = w + 'px';
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.style.transformOrigin = originX + 'px 0';
  }
  function open() { place(); panel.classList.add('is-open'); btn.classList.add('active'); btn.setAttribute('aria-expanded', 'true'); }
  function close() { panel.classList.remove('is-open'); btn.classList.remove('active'); btn.setAttribute('aria-expanded', 'false'); }

  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    panel.classList.contains('is-open') ? close() : open();
  });
  document.addEventListener('click', function (e) {
    if (!panel.classList.contains('is-open')) return;
    if (panel.contains(e.target) || btn.contains(e.target)) return;
    close();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', function () { if (panel.classList.contains('is-open')) place(); });
  window.addEventListener('scroll', function () { if (panel.classList.contains('is-open')) place(); }, { passive: true });
  document.addEventListener('aventra:logout', close);

  apply(read() === 'polos' ? 'polos' : 'modern');
})();
// tombol palet pojok (sebelum login) + keyboard untuk kartu beranda polos
(function () {
  'use strict';
  var fab = document.getElementById('temaFab');
  var btn = document.getElementById('wpBtn');
  if (fab && btn) {
    fab.addEventListener('click', function (e) {
      e.stopPropagation();
      btn.click();
    });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var c = e.target.closest ? e.target.closest('#gateLandingPolos [data-gate-target]') : null;
    if (!c || e.target !== c) return;
    e.preventDefault();
    c.click();
  });
})();