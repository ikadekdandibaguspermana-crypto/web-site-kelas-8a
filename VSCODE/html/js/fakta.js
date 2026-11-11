(function () {
  'use strict';
  var FAKTA = [
    { judul: 'Fakta unik pertama', isi: 'Tulis penjelasan fakta unik sekolah di sini.', img: '' },
    { judul: 'Fakta unik kedua',   isi: 'Tulis penjelasan fakta unik sekolah di sini.', img: '' },
    { judul: 'Fakta unik ketiga',  isi: 'Tulis penjelasan fakta unik sekolah di sini.', img: '' },
    { judul: 'Fakta unik pertama', isi: 'Tulis penjelasan fakta unik sekolah di sini.', img: '' },
    { judul: 'Fakta unik kedua',   isi: 'Tulis penjelasan fakta unik sekolah di sini.', img: '' },
    { judul: 'Fakta unik pertama', isi: 'Tulis penjelasan fakta unik sekolah di sini.', img: '' },
    { judul: 'Fakta unik kedua',   isi: 'Tulis penjelasan fakta unik sekolah di sini.', img: '' },
    { judul: 'Fakta unik pertama', isi: 'Tulis penjelasan fakta unik sekolah di sini.', img: '' },
    { judul: 'Fakta unik kedua',   isi: 'Tulis penjelasan fakta unik sekolah di sini.', img: '' }
  ];
  var grid = document.getElementById('faktaGrid');
  if (!grid) return;

  if (!FAKTA.length) {
    var kosong = document.createElement('p');
    kosong.className = 'empty';
    kosong.textContent = 'Fakta unik akan segera ditambahkan.';
    grid.appendChild(kosong);
    return;
  }

  FAKTA.forEach(function (f, i) {
    var card = document.createElement('article');
    card.className = 'card rv';
    if (f.img) {
      var img = document.createElement('img');
      img.src = f.img;
      img.alt = f.judul || '';
      img.loading = 'lazy';
      img.onerror = function () { img.remove(); };
      card.appendChild(img);
    }
    var body = document.createElement('div');
    body.className = 'card-body';
    var no = document.createElement('div');
    no.className = 'no';
    no.textContent = String(i + 1);
    var h = document.createElement('h3');
    h.textContent = f.judul || '';
    var p = document.createElement('p');
    p.textContent = f.isi || '';
    body.append(no, h, p);
    card.appendChild(body);
    grid.appendChild(card);
  });
})();