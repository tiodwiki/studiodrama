# Fakta dari dokumentasi resmi Meta

Ringkasan ini dipakai supaya brief tidak bertumpu pada dugaan. Semua tautan dicek pada 1 Desember 2026.

## Tentang Spaces

Sumber: [Design the Muse App, Just for You](https://about.fb.com/news/2026/11/introducing-spaces-customize-muse-app), pengumuman Meta 6 November 2026.

- Space adalah pengalaman kustom yang dibuat **di dalam aplikasi Muse** dengan cara mendeskripsikan ide di chat.
- Space menjadi bagian dari Muse, bisa diletakkan di sidebar atau main tab, disembunyikan, atau dijadwalkan kemunculannya.
- Space personal dan terus bisa disunting lewat percakapan dengan Muse.
- Jika aplikasi yang terhubung diizinkan, space dapat memperbarui dirinya sendiri di latar belakang.
- Berbagi space masih dalam pengkajian, belum tersedia saat pengumuman.

Konsekuensi untuk repo ini: satu space cocok untuk satu proyek drama. Pengguna cukup mendeskripsikan pipeline sekali, lalu menyuntingnya lewat chat Muse. Tidak perlu aplikasi web mandiri.

## Tentang kemampuan generasi Muse

Sumber: [Introducing Muse Image and Muse Video](https://ai.meta.com/blog/introducing-muse-image-muse-video-msl), [Muse Image di Meta AI](https://about.fb.com/news/2026/07/introducing-muse-image), dan [Meta Model API models](https://dev.meta.ai/docs/models).

- Muse Image adalah model generasi gambar Meta dan tersedia di aplikasi Meta AI. Di sisi developer, modelnya bernama `muse-image-1.0` dan dapat menghasilkan serta mengedit gambar.
- Muse Video diumumkan sebagai preview dengan dukungan audio native. Statusnya "coming soon to creators and Meta AI".
- Meta Model API sampai 1 Desember 2026 **tidak mencantumkan model video**. Model yang dijual hanya menghasilkan teks, gambar, transkrip, dan geometri segmentasi. Tidak ada `POST /v1/videos` resmi dari Meta.
- Layanan pihak ketiga yang menjanjikan "Muse Video API" mengotomasi akun `muse.ai`, bukan produk resmi Meta.

Konsekuensi untuk repo ini: brief meminta Muse memakai kemampuan generasinya **di dalam aplikasi Muse**, bukan API developer dan bukan jembatan pihak ketiga. Untuk video, brief meminta Muse menghasilkan langsung jika memang bisa di space. Jika tidak, space harus jujur dan menyediakan potongan video atau unduhan, bukan mengklaim video sudah jadi.

## Kenapa repo tidak diubah menjadi aplikasi mandiri

Karena tujuan pemilik repo adalah menunjukkan pipeline lama kepada Muse agar Muse membangun space. Menurut dokumentasi Spaces, space dibangun oleh Muse dari deskripsi, bukan dengan menyebarkan aplikasi web pihak ketiga ke dalam aplikasi Muse. Maka yang dibutuhkan adalah brief yang jelas, bukan server baru.

## Yang sengaja tidak diklaim

- Tidak ada klaim bahwa Muse Video sudah punya API publik.
- Tidak ada klaim bahwa space dapat dijalankan di luar aplikasi Muse.
- Tidak ada klaim bahwa Muse akan menerima seluruh spesifikasi tanpa penyesuaian. Space dibangun lewat percakapan, jadi hasil akhir bergantung pada apa yang bisa dilakukan Muse di aplikasinya.
