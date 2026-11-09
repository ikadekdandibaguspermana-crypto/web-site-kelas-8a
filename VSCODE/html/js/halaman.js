(function () {
  'use strict';
  var TEMA_KEY = 'ms_tema';

  var swBtns = document.querySelectorAll('.sw-btn');
  function markTema() {
    var polos = document.body.getAttribute('data-tema') === 'polos';
    swBtns.forEach(function (b) {
      b.setAttribute('aria-pressed', String((b.getAttribute('data-set') === 'polos') === polos));
    });
  }
  function setTema(id) {
    if (id === 'polos') document.body.setAttribute('data-tema', 'polos');
    else document.body.removeAttribute('data-tema');
    try { localStorage.setItem(TEMA_KEY, id); } catch (e) {}
    markTema();
  }
  swBtns.forEach(function (b) {
    b.addEventListener('click', function () { setTema(b.getAttribute('data-set')); });
  });
  window.addEventListener('storage', function (e) {
    if (e.key === TEMA_KEY) setTema(e.newValue === 'polos' ? 'polos' : 'modern');
  });
  markTema();

  var rv = document.querySelectorAll('.rv');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.12 });
    rv.forEach(function (el) { io.observe(el); });
  } else {
    rv.forEach(function (el) { el.classList.add('in'); });
  }
})();