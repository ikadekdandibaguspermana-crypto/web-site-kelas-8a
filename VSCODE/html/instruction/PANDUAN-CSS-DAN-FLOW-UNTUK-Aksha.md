# Panduan CSS MySpensab untuk Aksha

Dokumen ini adalah peta kerja sebelum mengubah tampilan. File CSS situs belum diubah oleh catatan ini.

## Tujuan dan batas perubahan

- Fokuskan pekerjaan pada tampilan wallpaper/latar sesuai arahan Dandi.
- Jangan mengubah alur login, data, atau perilaku aplikasi. Bagian itu diatur oleh JavaScript dan Netlify Functions.
- Pertahankan `class` dan `id` yang sudah dipakai HTML dan JavaScript. Jangan mengganti atau menghapusnya tanpa koordinasi.
- Jangan menambah latar putih/abu terang atau efek glow di komponen lain. Ubah hanya area yang disepakati.
- Jangan menghapus tombol pemilih tampilan atau `wallpaper.js` hanya karena tugasnya menyentuh CSS. Keduanya mengatur pilihan tema dan penyimpanannya.

## Peta file CSS

Halaman utama `index.html` memuat stylesheet dalam urutan berikut:

1. `style.css` — dasar situs dan komponen bersama: variabel warna, reset, navbar, halaman absensi, jadwal, struktur kelas, formulir, pengelolaan murid, dan aturan responsif. Aturan khusus pengelolaan murid ada mendekati akhir file.
2. `myspensab-home.css` — beranda/gate, kartu menu, hero, pilihan akses, dan tampilan login. Bagian akhir berisi gaya kartu liquid glass dan tata letak kartu.
3. `myspensab-dashboard.css` — dashboard, sidebar, area utama, hero, kartu, pilihan kelas, login, tombol status absensi, panel pantau kelas, pilihan tampilan, dan banyak aturan mobile. File ini memiliki beberapa lapisan perbaikan yang menimpa aturan sebelumnya; periksa selector dan urutan sebelum menambah override.
4. `tema-polos.css` — override saat `body` memakai atribut `data-tema="polos"`. Isinya meliputi warna tema, beranda Polos, login, pemilihan kelas, dropdown, dan beberapa aturan responsif.

Halaman lain:

- `fakta.css` dipakai oleh `faq.html` dan `portofolio.html`. Isinya latar, navbar, hero, kartu, FAQ, footer, animasi, dan aturan mobile.
- `piket.css` berisi kontrol tanggal, grup tugas piket, baris nama, tombol selesai/hapus, dan catatan status. Saat diperiksa, file ini tidak ditemukan sebagai `<link rel="stylesheet">` di halaman HTML. Periksa cara pemakaiannya sebelum mengedit dan jangan menganggap perubahan di file ini pasti tampil.

## Hubungan tema dan wallpaper

- `wallpaper.js` mengatur klik tombol `#wpBtn`, membuka `#wpPanel`, menyimpan pilihan tema, dan menambahkan atau menghapus `data-tema="polos"` pada `body`.
- `#themeToggle` adalah tombol terang/gelap yang berbeda dari tombol pemilih tampilan.
- `tema-polos.css` dan selector `body[data-tema="polos"]` mengatur bagaimana tema Polos dirender. Selector ini bukan JavaScript.
- Beberapa stylesheet menggunakan elemen `.bg-photo` untuk gambar latar. CSS mengarah ke `../asset/BackgroundMySpensab.webp`, tetapi file tersebut belum ada di folder `asset` saat catatan dibuat. Jika temanmu membuat file wallpaper, letakkan aset di lokasi itu atau ubah URL CSS ke lokasi aset yang benar.
- Gambar yang memakai `background-size: cover` dapat terpotong di layar sempit. Pastikan subjek utama tetap terlihat di ponsel dan desktop.

## Cara membaca aturan CSS

- `:root` menyimpan variabel umum, misalnya warna, radius, dan font.
- Selector seperti `.absen-list`, `#studentAdminBox`, atau `body[data-tema="polos"] ...` memilih elemen yang akan ditata. Selector dengan `body[data-tema="polos"]` hanya berlaku pada tema Polos.
- `display`, `flex`, dan `grid` mengatur susunan elemen.
- `margin`, `padding`, `gap`, `width`, dan `max-width` mengatur jarak dan ukuran.
- `color`, `background`, `border`, dan `box-shadow` mengatur warna serta permukaan.
- `:hover`, `:focus-visible`, dan `.active` mengatur keadaan interaksi. Pertahankan penanda fokus agar tombol tetap mudah dipakai dengan keyboard.
- `@media (max-width:...)` menyesuaikan layout dengan lebar layar. Uji desktop dan ponsel setelah mengubahnya.
- `@keyframes` dan `animation` mengatur gerakan. Hormati `prefers-reduced-motion` yang sudah ada agar animasi bisa dikurangi bagi pengguna yang memintanya.
- CSS yang dimuat belakangan atau selector yang lebih spesifik dapat menimpa aturan sebelumnya. Jika perubahan tidak terlihat, cari aturan lain untuk selector yang sama sebelum menambah deklarasi baru.

## Alur kerja di VS Code

![Gambar flowchart kerja CSS MySpensab](./FLOW-CSS-MYSPENSAB.svg)

Gambar flowchart tersedia sebagai SVG terpisah dan bisa dilihat langsung melalui pratinjau Markdown di VS Code.

```mermaid
flowchart TD
    A[Mulai: buka panduan dan halaman yang diubah] --> B[Temukan class atau id di HTML]
    B --> C{Bagian mana yang ditata?}
    C -->|Beranda atau login| D[Periksa myspensab-home.css dan tema-polos.css]
    C -->|Absensi atau dashboard| E[Periksa style.css dan myspensab-dashboard.css]
    C -->|FAQ atau portofolio| F[Periksa fakta.css]
    C -->|Wallpaper| G[Periksa .bg-photo, data-tema, dan lokasi aset]
    D --> H[Ubah selector yang paling khusus]
    E --> H
    F --> H
    G --> H
    H --> I[Pratinjau di browser: desktop dan ponsel]
    I --> J{Teks terbaca dan latar sesuai arahan?}
    J -->|Belum| H
    J -->|Sudah| K[Periksa tema Polos, fokus keyboard, dan reduced motion]
    K --> L{Class/id dan fungsi halaman tetap utuh?}
    L -->|Belum| H
    L -->|Sudah| M[Simpan perubahan CSS dan beri tahu Dandi]
```

## Checklist sebelum mengirim perubahan

- Pastikan perubahan berada di file CSS yang benar-benar dimuat halaman terkait.
- Batasi selector ke komponen yang diminta. Hindari aturan global seperti `button { ... }` bila perubahan hanya untuk satu tombol.
- Jangan mengubah HTML `class`/`id`, JavaScript, autentikasi, atau aturan Firebase untuk pekerjaan desain CSS.
- Periksa warna teks, placeholder, status absensi aktif, tombol, menu dropdown, dan fokus keyboard.
- Periksa ukuran desktop dan ponsel serta tema yang dipakai halaman tersebut.
- Pastikan file gambar wallpaper benar-benar ada dan URL relatifnya benar.
- Kirim ringkasan file yang berubah dan screenshot sebelum Dandi menggabungkan atau men-deploy perubahan.
