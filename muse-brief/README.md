# Brief Muse Space: Drama Studio

Paket ini **bukan aplikasi yang dijalankan sendiri**. Ini spesifikasi yang kamu tunjukkan atau tempel ke Muse, supaya Muse yang membangun Space di dalam aplikasinya. Kamu cukup menekan tombol aksi di tab yang sesuai, dan Muse yang mengurus tahap itu.

## Cara pakai

1. Buka Muse di `muse.ai` atau aplikasi Muse, lalu buat space baru.
2. Tempel seluruh isi [PROMPT.md](PROMPT.md) ke chat Muse. Itu versi ringkas dan lengkap yang bisa langsung dibaca.
3. Jika Muse bisa melihat file repo ini, arahkan juga ke [PIPELINE.md](PIPELINE.md), [DATA_MODEL.md](DATA_MODEL.md), dan [REPO_MAP.md](REPO_MAP.md) supaya detail pipeline lama tidak hilang.
4. Coba dengan ide contoh di [EXAMPLE.md](EXAMPLE.md), lalu minta Muse memperbaiki bagian yang belum sesuai.
5. Jika Space sudah jadi tapi Generate masih menjalankan semuanya sekaligus, atau karakter belum punya gambar, tempel [FIX_PROMPT.md](FIX_PROMPT.md). Isinya perbaikan tanpa membangun ulang space.
6. Simpan Space di sidebar atau main tab agar mudah dibuka lagi.

## Isi paket

| File | Fungsi |
| --- | --- |
| `PROMPT.md` | Teks siap tempel ke chat Muse. Mulai dari sini. |
| `FIX_PROMPT.md` | Perbaikan untuk space yang sudah ada: Generate per tahap dan gambar referensi karakter. |
| `PIPELINE.md` | Spesifikasi fungsional lengkap: tujuh tahap dari ide sampai pustaka, validasi, dan kriteria selesai. |
| `DATA_MODEL.md` | Entitas dan field yang dipakai pipeline lama. |
| `REPO_MAP.md` | Daftar bagian kode lama yang perlu dipindahkan ke Space dan yang tidak perlu. |
| `EXAMPLE.md` | Contoh ide, naskah, dan storyboard untuk uji coba. |
| `DECISIONS.md` | Fakta dari dokumentasi resmi Meta tentang Spaces dan model Muse. |

## Nama yang disarankan

Space: **Drama Studio**. Tab di dalam space: `Ide`, `Naskah`, `Karakter`, `Storyboard`, `Gambar`, `Video`, `Pustaka`.

## Catatan

Kode aplikasi lama di folder `backend-node/` dan `frontweb/` tetap utuh sebagai referensi fungsional. Brief ini tidak mengubah kode tersebut. Tujuan akhirnya bukan aplikasi web mandiri, melainkan Space yang dibangun Muse di dalam aplikasi Muse.
