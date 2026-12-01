Perbaiki space **Drama Studio** yang sudah kamu buat. Jangan bangun ulang dari nol, dan jangan mengubah ide, naskah, atau shot yang sudah saya sunting. Terapkan dua perubahan ini saja.

## 1. Generate harus bertahap

Hapus tombol Generate tunggal yang langsung menjalankan seluruh pipeline. Setiap tab harus punya tombolnya sendiri, dan tombol itu hanya menjalankan tahapnya sendiri lalu berhenti.

| Tab | Tombol | Yang dihasilkan |
| --- | --- | --- |
| `Ide` | Simpan ide | Menyimpan ide, gaya, jumlah episode, dan durasi shot |
| `Naskah` | Buat naskah | Judul, sinopsis, karakter, scene, episode |
| `Karakter` | Buat gambar karakter | Satu gambar referensi per karakter |
| `Storyboard` | Buat storyboard | Daftar shot beserta prompt gambar |
| `Gambar` | Buat gambar shot | Satu gambar per shot |
| `Video` | Rakit video | Video akhir dan subtitle |

Aturan:

- Menekan "Buat naskah" hanya menghasilkan naskah. Jangan lanjut ke karakter, storyboard, gambar, atau video dengan sendirinya.
- Setiap tahap selesai, tampilkan hasilnya. Saya yang memutuskan kapan membuka tab berikutnya.
- Jika prasyarat belum ada, tampilkan pesan singkat, misalnya "Naskah belum ada", plus tombol yang membuka tab Naskah. Tombol itu hanya membuka tab, bukan menjalankan tahapnya.
- Saya harus bisa mengulang satu tahap tanpa mengubah hasil tahap lain. Misalnya membuat ulang gambar shot kelima tidak boleh menyusun ulang naskah.
- Tampilkan progres hanya untuk tahap yang sedang berjalan.

## 2. Tambahkan gambar referensi karakter

Tambahkan tab `Karakter` setelah `Naskah`, dan tambahkan tahap pembuatan gambar karakter.

- Untuk setiap karakter di naskah, buat satu gambar referensi yang menunjukkan penampilannya sesuai field `appearance`: wajah, rambut, pakaian, dan warna yang sama di semua gambar.
- Simpan gambar itu di dalam entitas karakter, bukan hanya di grid terpisah. Tampilkan di tab `Karakter` dan di `Pustaka`.
- Sediakan tombol "Buat ulang" per karakter supaya saya bisa mengganti satu karakter saja.
- Saat membuat gambar shot, pakai gambar referensi karakter sebagai acuan jika kamu mendukung pengeditan gambar dengan acuan. Jika tidak, ulangi deskripsi `appearance` di prompt shot seperti sebelumnya.
- Karakter yang muncul di beberapa shot tetap memakai satu gambar referensi yang sama.

## Hasil yang saya harapkan

Alurnya menjadi: `Ide`, lalu `Naskah`, lalu `Karakter`, lalu `Storyboard`, lalu `Gambar`, lalu `Video`. Saya menekan satu tombol di satu tab, melihat hasilnya, lalu baru memutuskan langkah berikutnya. Setiap karakter punya gambar referensi yang dipakai ulang saat shot dibuat.
