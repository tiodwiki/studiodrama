# Spesifikasi fungsional pipeline drama

Dokumen ini menjelaskan apa yang harus dilakukan Space, bukan bagaimana kode lama ditulis. Muse bebas memilih implementasi di dalam space selama perilakunya sesuai di sini.

## Tahap 0, Ide

Input dari pengguna:

| Field | Wajib | Keterangan |
| --- | --- | --- |
| `idea` | ya | Kalimat atau paragraf cerita |
| `style` | tidak | Gaya visual, misalnya "sinematik hangat, 35mm" |
| `episode_count` | tidak | Default 1, maksimal 3 |
| `shots_per_episode` | tidak | Default 8, rentang 6 sampai 10 |
| `shot_duration` | tidak | Default 3 detik |

Validasi: ide tidak boleh kosong. Jika kosong, tampilkan pesan yang meminta ide diisi, jangan mulai Generate.

## Tahap 1, Naskah

Keluaran yang diharapkan:

```json
{
  "title": "string",
  "logline": "string, satu paragraf",
  "characters": [{ "name": "string", "appearance": "string" }],
  "scenes": [{ "name": "string", "description": "string" }],
  "episodes": [{ "number": 1, "title": "string", "summary": "string" }]
}
```

Aturan:

- 2 sampai 4 karakter. `appearance` cukup rinci untuk dipakai ulang sebagai acuan gambar.
- `logline` maksimal dua kalimat.
- Setiap episode punya ringkasan yang bisa dipecah menjadi shot.
- Teks bisa disunting pengguna. Perubahan tersimpan di space.

## Tahap 2, Storyboard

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

Aturan konsistensi:

- Setiap `image_prompt` mengulang deskripsi `appearance` karakter yang muncul, bukan hanya nama.
- Sertakan suasana, pencahayaan, dan komposisi agar shot menyambung.
- `dialogue` boleh kosong. Shot tanpa dialog tidak membuat subtitle kosong.
- Pengguna bisa menyunting `image_prompt` per shot dan menyimpan perubahan.

## Tahap 3, Gambar

- Satu gambar per shot, dihasilkan dari `image_prompt` + `style`.
- Gambar disimpan di dalam space dan ditampilkan menurut urutan shot.
- Sediakan aksi "Buat ulang shot ini" dan "Ubah prompt lalu buat ulang".
- Jika tersedia kemampuan edit gambar dengan acuan, pakai gambar karakter atau shot sebelumnya sebagai acuan agar konsisten.
- Jika satu gambar gagal, beri tahu nomor shot itu dan jangan hapus gambar lain.

## Tahap 4, Video

- Susun gambar menurut urutan shot.
- Beri gerak halus pada tiap gambar, misalnya zoom atau geser tipis.
- Sisipkan `dialogue` sebagai subtitle pada rentang waktu shot tersebut.
- Sambung menjadi satu video akhir. Tampilkan pemutar di dalam space.
- Sediakan unduhan video dan berkas subtitle.
- Jika space tidak dapat menghasilkan berkas video, tampilkan potongan yang sudah jadi dan katakan terbatasnya kemampuan. Jangan berpura-pura sudah jadi.

## Tahap 5, Pustaka

- Karakter, scene, dan shot tersimpan dan bisa dipakai ulang.
- Pengguna bisa menambah catatan pada aset.
- Aset yang dipakai episode lain tetap menjadi satu entitas, bukan duplikat.

## Perilaku tombol Generate

Satu klik menjalankan tahap 1 sampai 4 berurutan. Selama berjalan, tampilkan tahap aktif dan kemajuan. Jika tahap gagal:

1. Tampilkan nama tahap dan alasan singkat.
2. Tahan hasil tahap sebelumnya.
3. Tampilkan tombol "Lanjutkan dari tahap ini" dan "Coba tahap ini lagi".

Jangan mengulang seluruh pipeline secara otomatis setelah gagal, karena itu membuang pekerjaan yang sudah benar.

## Kriteria selesai

- Naskah, storyboard, gambar, dan video semuanya terlihat di space.
- Jumlah gambar sama dengan jumlah shot.
- Urutan video sesuai urutan shot.
- Subtitle berisi hanya dialog yang tidak kosong.
- Suntingan pengguna pada naskah atau prompt shot tercermin pada hasil akhir setelah Generate ulang.
- Space tetap tersimpan saat ditutup dan dibuka lagi.
