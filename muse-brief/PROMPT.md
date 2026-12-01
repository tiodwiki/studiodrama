Buat space bernama **Drama Studio** di dalam aplikasi Muse. Space ini adalah ruang kerja satu proyek drama pendek. Saya mengisi ide lalu menekan tombol aksi yang ada di tab yang sedang saya buka. Kamu yang mengurus proses di tahap itu, memakai kemampuanmu sendiri untuk teks, gambar, dan video. Jangan minta API key, jangan pakai layanan AI lain, dan jangan menyuruh saya menjalankan kode di luar Muse.

## Aturan paling penting

Jangan ada satu tombol yang menjalankan seluruh pipeline sekaligus. Setiap tab punya tombol aksinya sendiri. Tombol itu hanya menjalankan tahapnya sendiri, lalu berhenti. Saya yang memutuskan kapan melanjutkan ke tab berikutnya.

## Tampilan

- Sidebar berisi daftar space proyek drama. Setiap space bisa dibuka lagi kapan saja.
- Tab di dalam space: `Ide`, `Naskah`, `Karakter`, `Storyboard`, `Gambar`, `Video`, `Pustaka`.
- Setiap hasil bisa disunting dan dibuat ulang per bagian, misalnya hanya shot ketiga atau hanya satu karakter yang digambar ulang.
- Tampilkan progres saat sebuah aksi berjalan, lalu tampilkan hasilnya. Jika tahap gagal, beri tahu tahap mana dan tombol coba lagi. Jangan menghilangkan pekerjaan yang sudah selesai.

## Tahap dan tombolnya

1. **Ide**. Saya isi ide cerita, gaya visual opsional, jumlah episode, dan durasi per shot. Tombolnya hanya menyimpan ide.
2. **Naskah**. Tombol "Buat naskah". Buat judul, sinopsis satu paragraf, 2 sampai 4 karakter dengan penampilan fisik yang rinci, daftar scene, dan episode berisi ringkasan.
3. **Karakter**. Tombol "Buat gambar karakter". Untuk setiap karakter, buat satu gambar referensi yang memperlihatkan wajah, rambut, pakaian, dan warna sesuai deskripsi penampilan. Simpan gambar itu di entitas karakter. Sediakan "Buat ulang" per karakter.
4. **Storyboard**. Tombol "Buat storyboard". Dari naskah, buat 6 sampai 10 shot per episode. Setiap shot berisi nomor, scene, deskripsi visual, dialog, prompt gambar, dan durasi. Prompt gambar mengulang deskripsi penampilan karakter yang muncul.
5. **Gambar**. Tombol "Buat gambar shot". Buat satu gambar per shot. Jika kamu bisa memakai gambar referensi karakter sebagai acuan, pakai itu. Jika tidak, tetap ulangi deskripsi penampilan di prompt.
6. **Video**. Tombol "Rakit video". Susun gambar sesuai urutan shot dengan gerak halus, tampilkan dialog sebagai subtitle, lalu berikan video akhir dan berkas subtitle. Jika space belum bisa menghasilkan berkas video, katakan jujur dan berikan potongan yang sudah ada.
7. **Pustaka**. Simpan karakter beserta gambar referensinya, scene, dan shot supaya bisa dipakai ulang.

## Aturan dependensi

- Jika prasyarat belum ada, tampilkan pesan singkat, misalnya "Naskah belum ada", dan tombol yang hanya membuka tab Naskah. Jangan otomatis menjalankan naskah.
- Setelah tahap selesai, jangan lanjut ke tahap berikutnya dengan sendirinya.
- Mengulang satu tahap tidak boleh mengubah hasil tahap lain.

## Aturan umum

- Gunakan bahasa yang sama dengan ide saya.
- Jangan mengubah ide saya menjadi cerita yang berbeda tanpa bertanya.
- Jangan menambahkan fitur di luar alur ini, seperti pembayaran, multi-provider, atau pengaturan model.
- Jangan membuat akun, memasang API, atau bergantung pada layanan pihak ketiga.
- Simpan semua hasil di dalam space sehingga tetap ada saat saya kembali.

## Contoh keberhasilan

Saya mengetik: "Dua bersaudara bertemu lagi di stasiun hujan setelah sepuluh tahun." Saya menyimpan ide, lalu di tab Naskah menekan "Buat naskah". Hanya naskah yang muncul. Di tab Karakter saya menekan "Buat gambar karakter", dan muncul gambar referensi Rani serta Dimas. Baru setelah itu saya membuka Storyboard dan menekan "Buat storyboard", lalu delapan gambar shot dibuat memakai referensi karakter yang sama. Terakhir saya membuka Video dan menekan "Rakit video".

## Referensi

Repositori yang saya tunjukkan berisi pipeline drama lama. Pakai sebagai daftar fungsi yang perlu dipindahkan, bukan sebagai kode yang harus dijalankan. Ringkasannya ada di `PIPELINE.md`, entitasnya di `DATA_MODEL.md`, dan letak kode aslinya di `REPO_MAP.md`.
