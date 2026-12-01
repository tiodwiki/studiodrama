# Contoh untuk uji coba space

Gunakan ini untuk memeriksa apakah space yang dibangun Muse sudah mengikuti spesifikasi.

## Input

```text
Ide: Dua bersaudara bertemu lagi di stasiun hujan setelah sepuluh tahun.
Gaya visual: sinematik hangat, 35mm
Episode: 1
Shot: 8
Durasi per shot: 3 detik
```

## Naskah yang diharapkan, bentuk ringkas

```json
{
  "title": "Peron Terakhir",
  "logline": "Dua bersaudara yang tidak saling bicara selama sepuluh tahun bertemu kembali di sebuah stasiun saat hujan.",
  "characters": [
    { "name": "Rani", "appearance": "perempuan 30-an, rambut hitam sebahu, jaket wol coklat, membawa tas kanvas" },
    { "name": "Dimas", "appearance": "laki-laki 30-an, rambut pendek, mantel biru tua, membawa payung hitam" }
  ],
  "scenes": [
    { "name": "Peron stasiun", "description": "peron sempit, lampu kuning, hujan deras, genangan air" }
  ],
  "episodes": [
    { "number": 1, "title": "Pertemuan", "summary": "Rani menunggu kereta yang sudah dibatalkan. Dimas datang membawa payung." }
  ]
}
```

## Storyboard yang diharapkan, dua shot pertama

```json
{
  "shots": [
    {
      "id": "shot-1",
      "episode": 1,
      "scene": "Peron stasiun",
      "description": "Rani berdiri sendirian di peron, menatap papan jadwal yang berkedip.",
      "dialogue": "",
      "image_prompt": "perempuan 30-an, rambut hitam sebahu, jaket wol coklat, membawa tas kanvas, berdiri sendirian di peron stasiun sempit, lampu kuning, hujan deras, genangan air, sinematik hangat, 35mm",
      "duration": 3
    },
    {
      "id": "shot-2",
      "episode": 1,
      "scene": "Peron stasiun",
      "description": "Dimas mendekat dengan payung hitam, ragu sebelum menyapa.",
      "dialogue": "Rani?",
      "image_prompt": "laki-laki 30-an, rambut pendek, mantel biru tua, membawa payung hitam, mendekati peron stasiun sempit, lampu kuning, hujan deras, ekspresi ragu, sinematik hangat, 35mm",
      "duration": 3
    }
  ]
}
```

## Hal yang harus terlihat pada hasil

- Tab `Karakter` menampilkan satu gambar referensi untuk Rani dan satu untuk Dimas, sesuai deskripsi penampilan masing-masing.
- Menekan "Buat naskah" tidak otomatis membuat karakter, storyboard, gambar, atau video. Setiap tahap saya jalankan sendiri dari tabnya.
- Kedua shot memakai deskripsi penampilan karakter yang sama dengan naskah.
- Shot 1 tidak membuat subtitle karena dialognya kosong.
- Shot 2 membuat subtitle berisi "Rani?" pada detik 3 sampai 6.
- Delapan gambar tampil sesuai urutan shot.
- Video akhir berdurasi sekitar 24 detik dan urutannya sesuai storyboard.
- Jika saya menyunting dialog shot 2 lalu menekan "Buat ulang shot ini", subtitle dan video ikut berubah tanpa mengulang seluruh naskah.
