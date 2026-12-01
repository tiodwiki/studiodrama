# Spesifikasi fungsional pipeline drama

Dokumen ini menjelaskan apa yang harus dilakukan Space, bukan bagaimana kode lama ditulis. Muse bebas memilih implementasi di dalam space selama perilakunya sesuai di sini.

## Prinsip eksekusi

- Setiap tahap punya tombol aksinya sendiri di tabnya masing-masing.
- Tombol itu menjalankan **hanya** tahapnya, lalu berhenti. Tidak ada rantai otomatis ke tahap berikutnya.
- Jika prasyarat belum ada, tampilkan pesan singkat dan tombol yang membuka tab prasyarat. Tombol itu tidak menjalankan tahap tersebut.
- Hasil tahap sebelumnya tidak boleh diubah oleh tahap berikutnya, kecuali pengguna menyuntingnya sendiri.
- Pengguna bisa mengulang satu tahap tanpa mengulang tahap lain.

## Tahap 0, Ide

Input:

| Field | Wajib | Keterangan |
| --- | --- | --- |
| `idea` | ya | Kalimat atau paragraf cerita |
| `style` | tidak | Gaya visual, misalnya "sinematik hangat, 35mm" |
| `episode_count` | tidak | Default 1, maksimal 3 |
| `shots_per_episode` | tidak | Default 8, rentang 6 sampai 10 |
| `shot_duration` | tidak | Default 3 detik |

Tombol: **Simpan ide**. Tidak menghasilkan konten. Validasi: ide tidak boleh kosong.

## Tahap 1, Naskah

Tombol: **Buat naskah**.

Keluaran:

```json
{
  "title": "string",
  "logline": "string, satu paragraf",
  "characters": [{ "name": "string", "appearance": "string" }],
  "scenes": [{ "name": "string", "description": "string" }],
  "episodes": [{ "number": 1, "title": "string", "summary": "string" }]
}
```

Aturan: 2 sampai 4 karakter, `appearance` cukup rinci untuk dijadikan acuan gambar, `logline` maksimal dua kalimat, setiap episode punya ringkasan. Teks bisa disunting dan perubahan tersimpan.

## Tahap 2, Gambar karakter

Tombol: **Buat gambar karakter**. Prasyarat: naskah sudah ada.

Keluaran: satu `reference_image` untuk setiap karakter.

```json
{
  "character_id": "string",
  "name": "string",
  "reference_image": "gambar di dalam space",
  "status": "done"
}
```

Aturan:

- Gambar menampilkan wajah, rambut, pakaian, dan warna sesuai `appearance`.
- Satu karakter memakai satu gambar referensi, berapapun jumlah shot yang menampilkannya.
- Tampilkan tombol **Buat ulang** di setiap kartu karakter. Mengulang satu karakter tidak mengubah karakter lain.
- Gambar tersimpan di entitas karakter dan muncul juga di `Pustaka`.
- Jika satu karakter gagal dibuat, tampilkan nama karakter itu dan tombol coba lagi. Karakter lain tetap tersimpan.

## Tahap 3, Storyboard

Tombol: **Buat storyboard**. Prasyarat: naskah sudah ada. Gambar karakter sebaiknya sudah ada, tetapi tidak wajib jika Muse tidak mendukung acuan gambar.

Keluaran:

```json
{
  "shots": [{
    "id": "shot-1",
    "episode": 1,
    "scene": "string",
    "description": "string",
    "dialogue": "string",
    "image_prompt": "string",
    "duration": 3
  }]
}
```

Aturan:

- 6 sampai 10 shot per episode.
- Setiap `image_prompt` mengulang deskripsi `appearance` karakter yang muncul, bukan hanya nama.
- Sertakan suasana, pencahayaan, dan komposisi agar shot menyambung.
- `dialogue` boleh kosong. Shot tanpa dialog tidak membuat subtitle kosong.
- Pengguna bisa menyunting `image_prompt` per shot dan menyimpan perubahan.

## Tahap 4, Gambar shot

Tombol: **Buat gambar shot**. Prasyarat: storyboard sudah ada.

- Satu gambar per shot dari `image_prompt` + `style`.
- Jika Muse mendukung pengeditan gambar dengan acuan, pakai `reference_image` karakter yang muncul di shot itu.
- Jika tidak mendukung, tetap pakai deskripsi `appearance` di prompt.
- Sediakan aksi **Buat ulang shot ini** dan **Ubah prompt lalu buat ulang**.
- Jika satu gambar gagal, beri tahu nomor shot itu dan jangan hapus gambar lain.

## Tahap 5, Video

Tombol: **Rakit video**. Prasyarat: gambar shot sudah ada.

- Susun gambar menurut urutan shot.
- Beri gerak halus pada tiap gambar.
- Sisipkan `dialogue` sebagai subtitle pada rentang waktu shot tersebut.
- Sambung menjadi satu video akhir dan tampilkan pemutar di dalam space.
- Sediakan unduhan video dan berkas subtitle.
- Jika space tidak dapat menghasilkan berkas video, tampilkan potongan yang sudah jadi dan katakan keterbatasannya. Jangan berpura-pura sudah jadi.

## Tahap 6, Pustaka

- Karakter beserta `reference_image`, scene, dan shot tersimpan dan bisa dipakai ulang.
- Pengguna bisa menambah catatan pada aset.
- Aset yang dipakai episode lain tetap satu entitas, bukan duplikat.

## Perilaku saat tahap gagal

1. Tampilkan nama tahap dan alasan singkat.
2. Tahan hasil tahap sebelumnya.
3. Tampilkan tombol **Coba tahap ini lagi**.
4. Jangan mengulang tahap lain.

## Kriteria selesai

- Setiap tab punya tombol aksinya sendiri dan tidak ada tombol yang menjalankan semua tahap.
- Menekan satu tombol hanya mengubah hasil tahapnya.
- Setiap karakter punya gambar referensi yang dipakai ulang pada shot yang menampilkannya.
- Jumlah gambar sama dengan jumlah shot.
- Urutan video sesuai urutan shot, dan subtitle hanya berisi dialog yang tidak kosong.
- Suntingan pengguna tercermin pada hasil setelah tahap terkait dijalankan ulang.
- Space tetap tersimpan saat ditutup dan dibuka lagi.
