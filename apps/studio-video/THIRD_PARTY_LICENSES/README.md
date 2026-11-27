# Dipendenze di terze parti incluse da Studio Video

| Pacchetto | Versione | Licenza dichiarata | Ruolo |
|---|---:|---|---|
| `@ffmpeg/ffmpeg` | 0.12.15 | MIT | API JavaScript e worker |
| `@ffmpeg/util` | 0.12.2 | MIT | Utility per caricamento e URL Blob |
| `@ffmpeg/core` | 0.12.10 | GPL-2.0-or-later | FFmpeg compilato in WebAssembly |

Il testo GPL-2.0 è in `GPL-2.0.txt`; l’avviso MIT del progetto wrapper è in `FFmpeg-wasm-MIT.txt`. Il core è codice FFmpeg compilato: per la licenza completa, il sorgente corrispondente e le dipendenze codec si veda il [repository FFmpeg WebAssembly](https://github.com/ffmpegwasm/ffmpeg.wasm) e il relativo [sorgente di build](https://github.com/ffmpegwasm/ffmpeg.wasm-core). La licenza del core può imporre condizioni all’applicazione distribuita con esso; valutare tali condizioni prima di distribuire binari.
