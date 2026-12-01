Buat space bernama **Drama Studio** di dalam aplikasi Muse. Space ini adalah ruang kerja satu proyek drama pendek. Saya hanya ingin mengetik ide lalu menekan tombol **Generate**. Kamu yang mengurus seluruh proses sampai video jadi, memakai kemampuanmu sendiri untuk teks, gambar, dan video. Jangan minta API key, jangan pakai layanan AI lain, dan jangan menyuruh saya menjalankan kode di luar Muse.

## Tampilan

- Sidebar berisi daftar space proyek drama. Setiap space bisa dibuka lagi kapan saja.
- Di dalam space ada tab: `Ide`, `Naskah`, `Storyboard`, `Gambar`, `Video`, `Pustaka`.
- Satu proyek drama berisi judul, ide, gaya visual, episode, karakter, scene, shot storyboard, gambar, dan video.
- Setiap hasil bisa disunting dan dibuat ulang per bagian, misalnya hanya shot ketiga yang digambar ulang.
- Tampilkan progres saat Generate berjalan, lalu tampilkan hasilnya. Jika satu tahap gagal, beri tahu tahap mana dan tombol coba lagi. Jangan menghilangkan pekerjaan yang sudah selesai.

## Alur saat saya menekan Generate

1. **Ide**. Saya isi ide cerita, gaya visual opsional, jumlah episode, dan perkiraan durasi per shot.
2. **Naskah**. Buat judul, sinopsis satu paragraf, 2 sampai 4 karakter dengan penampilan fisik yang konsisten, daftar scene, dan episode berisi ringkasan. Tampilkan sebagai teks yang bisa saya sunting.
3. **Storyboard**. Dari naskah, buat 6 sampai 10 shot per episode. Setiap shot berisi nomor, scene, deskripsi visual, dialog, prompt gambar, dan durasi. Prompt gambar harus mengulang deskripsi penampilan karakter yang muncul supaya wajah dan pakaian konsisten antar shot.
4. **Gambar**. Buat satu gambar per shot dari prompt gambar. Simpan gambar di dalam space dan tampilkan dalam grid. Saya bisa memilih satu shot lalu meminta kamu mengubah atau menggambar ulang hanya shot itu.
5. **Video**. Dari gambar shot, buat video pendek dengan gerak halus, susun sesuai urutan, dan tampilkan dialog sebagai subtitle. Jika kamu bisa menghasilkan video langsung di space, pakai itu. Jika belum bisa, susun potongan video dan berikan berkas atau tautan unduh, lalu jelaskan keterbatasannya dengan jujur.
6. **Pustaka**. Simpan karakter, scene, dan shot yang sudah dibuat supaya bisa dipakai ulang di episode berikutnya.

## Aturan penting

- Gunakan bahasa yang sama dengan ide saya.
- Jangan mengubah ide saya menjadi cerita yang berbeda tanpa bertanya.
- Jangan menambahkan fitur di luar alur ini, seperti pembayaran, multi-provider, atau pengaturan model.
- Jangan membuat akun, memasang API, atau bergantung pada layanan pihak ketiga.
- Simpan semua hasil di dalam space sehingga tetap ada saat saya kembali.
- Saat selesai, berikan satu tombol untuk melihat atau mengunduh video akhir beserta subtitle.

## Contoh keberhasilan

Saya mengetik: "Dua bersaudara bertemu lagi di stasiun hujan setelah sepuluh tahun." Saya menekan Generate. Space menampilkan naskah, delapan shot storyboard, delapan gambar dengan penampilan karakter yang konsisten, lalu video berurutan dengan subtitle dialog. Saya bisa menyunting dialog satu shot, menekan Generate ulang pada shot itu, dan video ikut diperbarui.

## Referensi

Repositori yang saya tunjukkan berisi pipeline drama lama. Pakai sebagai daftar fungsi yang perlu dipindahkan, bukan sebagai kode yang harus dijalankan. Ringkasannya ada di `PIPELINE.md`, entitasnya di `DATA_MODEL.md`, dan letak kode aslinya di `REPO_MAP.md`.
