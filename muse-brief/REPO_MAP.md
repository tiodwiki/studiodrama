# Peta kode lama yang dipakai sebagai referensi

Repo ini adalah fork LocalMiniDrama, web-only, Vue 3 + Vite di `frontweb/`, Express + SQLite di `backend-node/`. Tidak perlu menjalankan atau mem-porting seluruhnya ke space. Gunakan daftar ini untuk mengetahui fungsi apa yang harus ada.

## Yang perlu dipindahkan sebagai fungsi

| Fungsi | Kode lama | Catatan untuk space |
| --- | --- | --- |
| Naskah dan episode | `backend-node/src/services/storyGenerationService.js`, `frontweb/src/composables/useStoryGeneration.js` | Ambil konsep outputnya, bukan pemanggilan modelnya |
| Karakter | `services/characterGenerationService.js`, `composables/filmCreate/useCharacters.js` | Simpan `appearance` sebagai acuan gambar |
| Scene | `services/sceneService.js`, `composables/filmCreate/useScenes.js` | Dipakai sebagai latar shot |
| Props | `services/propExtractionService.js`, `propImageGenerationService.js` | Opsional, tapi berguna untuk konsistensi benda |
| Storyboard | `services/episodeStoryboardService.js`, `storyboardService.js`, `framePromptService.js`, `routes/storyboards.js` | Ini jantung pipeline. Porting urutan shot dan prompt per shot |
| Gambar | `services/imageService.js`, `services/imageClient.js` | Ganti seluruh pengirim API dengan kemampuan Muse di dalam space |
| Video | `services/videoService.js`, `videoClient.js` | Ganti dengan kemampuan video Muse atau perakit di space |
| Gabung video | `services/videoMergeService.js`, `mergedEpisodePostProcess.js`, `narrationVideoPostProcess.js` | Susun shot menjadi satu video, tambahkan subtitle |
| Tugas async | `services/taskService.js`, `routes/task.js`, `stores/generationTaskStore.js` | Dipakai sebagai model progres dan status |
| Pustaka aset | `services/characterLibraryService.js`, `sceneService.js`, `propService.js` | Simpan aset agar bisa dipakai ulang |
| Editor storyboard | `frontweb/src/views/FilmCreate.vue` bagian storyboard, `components/UniversalSegmentOmniAtEditor.vue`, `utils/exportStoryboardSheet.js` | Ambil pola sunting dialog dan prompt |

## Yang tidak perlu dipindahkan

- `frontweb/src/components/AIConfigContent.vue` dan `views/AiConfig.vue`: katalog provider AI lama. Space tidak memakai provider.
- `backend-node/src/services/aiClient.js`, `imageClient.js`, `videoClient.js`, `modelId.js`, `klingJwt.js`, `jimengMaterialHubService.js`, `modelArkAsset*`, `ttsService.js`: lapisan pengirim request ke penyedia luar. Semua digantikan Muse.
- `configs/config.yaml` bagian provider, `platform-relay-configs/`, `comfyui-templates/`, `openclaw-skill/`: konfigurasi dan integrasi eksternal.
- `backend-node/src/mastra/` dan `frontweb/src/components/AgentDrawer.vue`: asisten agen lama di aplikasi web. Di space, Muse sendiri yang menjadi asisten.
- Mode canvas Vue Flow (`views/DramaCanvas.vue`, `views/StudioCanvas.vue`, `components/dramaCanvas/`, layanan `freeCanvas/`) dan fitur pembayaran atau donasi: tidak termasuk ruang lingkup space ini.
- Seluruh test khusus provider, misalnya `test/agnes*`, `test/volcOmni*`, `test/xaiVideoSize.test.js`: tidak relevan.

## Perintah lama, hanya untuk referensi

```
backend-node: npm run dev   port 5679
frontweb:     npm run dev   port 3013
test:         node --test test/*.test.js
```

Ini tidak perlu dijalankan di dalam Muse. Dicantumkan supaya Muse memahami bahwa fungsionalitasnya sudah pernah diimplementasikan dan bisa dijadikan patokan perilaku.
