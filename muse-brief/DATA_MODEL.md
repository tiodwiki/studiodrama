# Entitas pipeline drama

Diadaptasi dari skema SQLite repo lama. Muse boleh memakai nama dan struktur lain di dalam space, selama informasi yang sama tidak hilang.

## Project drama

| Field | Arti |
| --- | --- |
| `id` | Pengenal unik |
| `title` | Judul drama |
| `idea` | Ide asli pengguna, jangan ditimpa tanpa izin |
| `style` | Gaya visual |
| `created_at` | Waktu dibuat |
| `updated_at` | Waktu terakhir disunting |

## Episode

| Field | Arti |
| --- | --- |
| `id` | Pengenal unik |
| `project_id` | Drama induk |
| `number` | Nomor episode |
| `title` | Judul episode |
| `summary` | Ringkasan episode |

## Karakter

| Field | Arti |
| --- | --- |
| `id` | Pengenal unik |
| `project_id` | Drama induk |
| `name` | Nama karakter |
| `appearance` | Deskripsi penampilan, dipakai ulang pada prompt gambar |
| `reference_image` | Gambar referensi karakter, dibuat di tahap Gambar karakter dan dipakai ulang pada shot |

## Scene

| Field | Arti |
| --- | --- |
| `id` | Pengenal unik |
| `project_id` | Drama induk |
| `name` | Nama scene |
| `description` | Suasana dan latar |

## Storyboard shot

| Field | Arti |
| --- | --- |
| `id` | Pengenal unik, misalnya `shot-1` |
| `episode_id` | Episode induk |
| `scene_id` | Scene terkait |
| `order` | Urutan shot |
| `description` | Deskripsi visual |
| `dialogue` | Dialog, boleh kosong |
| `image_prompt` | Prompt gambar, bisa disunting |
| `duration` | Durasi detik |
| `image_asset_id` | Gambar yang dihasilkan |
| `character_refs` | Daftar `reference_image` karakter yang muncul di shot ini |

## Aset gambar dan video

| Field | Arti |
| --- | --- |
| `id` | Pengenal unik |
| `shot_id` | Shot yang terkait, untuk gambar |
| `kind` | `image` atau `video` |
| `content` | Data gambar atau video di dalam space |
| `subtitle` | Teks subtitle untuk video |

## Status pekerjaan

| Field | Arti |
| --- | --- |
| `stage` | `script`, `characters`, `storyboard`, `images`, atau `video` |
| `state` | `idle`, `running`, `done`, `error` |
| `progress` | Pesan kemajuan yang ditampilkan ke pengguna |
| `error` | Alasan gagal, kosong jika tidak ada |

## Tabel lama yang perlu dipindahkan fungsinya

Dari `backend-node/migrations/01_init.sql` dan migrasi berikutnya: `dramas`, `episodes`, `storyboards`, `characters`, `episode_characters`, `scenes`, `props`, `storyboard_props`, `frame_prompts`, `async_tasks`, `image_generations`, `video_generations`, `video_merges`, serta tabel pustaka `character_library`, `scene_library`, `prop_library`, dan `assets`.

Tidak perlu memindahkan `ai_service_configs`, `ai_model_map`, atau konfigurasi vendor. Itu bagian dari arsitektur multi-provider lama dan tidak dipakai di space.
