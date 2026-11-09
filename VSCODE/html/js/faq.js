(function () {
  'use strict';
  var FAQ = [
    { t: 'Bagaimana cara masuk ke MySpensab?',
      j: 'Di beranda, klik Masuk, pilih tingkat dan kelas, lalu isi nama dan PIN persis seperti pada daftar absensi. Guru dan admin memilih tab Guru, lalu memilih jenis akses.' },
    { t: 'Saya lupa PIN. Apa yang harus dilakukan?',
      j: 'Hubungi admin atau wali kelas. PIN diatur oleh admin sekolah dan tidak bisa dilihat atau diubah sendiri.' },
    { t: 'Kenapa nama saya tidak ditemukan saat masuk?',
      j: 'Pastikan kelas yang dipilih benar dan nama diketik persis seperti pada daftar absensi, termasuk ejaan dan spasi. Jika salah beberapa kali berturut-turut, login dikunci sementara beberapa menit. Tunggu sebentar lalu coba lagi.' },
    { t: 'Bagaimana cara mengisi absensi?',
      j: 'Murid menandai kehadirannya sendiri pada bagian Daftar Absensi di hari sekolah (Senin sampai Sabtu). Hari Minggu libur. Status tersimpan otomatis.' },
    { t: 'Bagaimana jika saya izin atau sakit?',
      j: 'Tekan tombol Izin atau Sakit, tulis keterangan, lampirkan foto bukti seperti surat izin atau surat dokter, lalu kirim. Guru dan admin dapat melihat keterangannya.' },
    { t: 'Saya salah menandai status. Bisa diubah?',
      j: 'Bisa. Tekan tombol status yang sama sekali lagi untuk membatalkannya, atau pilih status lain.' },
    { t: 'Apa itu Absen Otomatis (GPS)?',
      j: 'Fitur yang mencatat Hadir otomatis jika kamu berada di area sekolah selama waktu yang ditentukan. Aktifkan saat sampai di sekolah dan izinkan akses lokasi di browser. Lokasi hanya dikirim saat fitur ini aktif.' },
    { t: 'Siapa saja yang bisa melihat data saya?',
      j: 'Murid hanya dapat menandai kehadirannya sendiri. Guru dan admin dapat melihat data kelas yang menjadi tugas mereka.' },
    { t: 'Bagaimana cara mengganti tampilan?',
      j: 'Ada dua pilihan: Modern dan Polos. Setelah masuk, klik ikon palet di navbar. Sebelum masuk, klik ikon palet di pojok kanan atas. Pilihan tersimpan di perangkatmu.' },
    { t: 'Bisakah MySpensab dipasang seperti aplikasi?',
      j: 'Bisa. Di Chrome atau Edge pilih menu Instal atau Tambahkan ke layar utama. MySpensab akan muncul seperti aplikasi di perangkatmu.' },
    { t: 'Ke mana saya melapor jika ada masalah?',
      j: 'Gunakan menu Pengaduan di beranda, atau hubungi admin sekolah.' }
  ];
  /* ================== selesai bagian isian ================== */

  var list = document.getElementById('faqList');
  if (!list) return;
  var items = [];

  FAQ.forEach(function (q) {
    var d = document.createElement('details');
    d.className = 'rv';
    var s = document.createElement('summary');
    s.textContent = q.t;
    var a = document.createElement('p');
    a.textContent = q.j;
    d.append(s, a);
    list.appendChild(d);
    items.push({ el: d, text: (q.t + ' ' + q.j).toLowerCase() });
  });

  var search = document.getElementById('faqSearch');
  var empty = document.getElementById('faqEmpty');
  if (search) {
    search.addEventListener('input', function () {
      var key = search.value.trim().toLowerCase();
      var shown = 0;
      items.forEach(function (it) {
        var ok = !key || it.text.indexOf(key) > -1;
        it.el.style.display = ok ? '' : 'none';
        if (ok) shown++;
      });
      if (empty) empty.hidden = shown > 0;
    });
  }
})();