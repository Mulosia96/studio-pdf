# Studio Video 0.2.0

Editor video web local-first. Questa versione aggiunge progetti portabili, export MP4, formati social e controlli audio per clip.

Apri Studio Video dalla [dashboard privata Studio Suite](https://studio-suite-dashboard.smokyaloes9.chatgpt.site/).

## Funzioni

- Importa video dal dispositivo, visualizzali in anteprima, riordinali, tagliali e dividili nella timeline.
- Importa immagini come clip fisse e audio su una traccia dedicata; trascina i clip per riposizionarli.
- Aggiungi titoli e forme, filtri immagine e transizioni di base tra clip.
- Aggiungi titoli modificabili e spostabili direttamente sul monitor.
- Salva e riapri un file `.svproj`: contiene i file video originali, i tagli, i titoli, il volume e le impostazioni del progetto. Non servono più i video nel percorso originale.
- Esporta in MP4 o WebM. Il formato MP4 viene generato localmente dal montaggio WebM con FFmpeg WebAssembly.
- Scegli il formato 16:9, 9:16 o 1:1, per video orizzontali, verticali e quadrati.
- Imposta il volume di ogni clip (0–200%) e aggiungi dissolvenze audio in entrata e in uscita.
- Usa `Spazio` per riprodurre o mettere in pausa, `Canc` per eliminare e `Ctrl/Cmd+S` per salvare.
- I file restano sul dispositivo; non vengono caricati su un servizio online.
- Guida integrata e controllo ortografico per titoli e campi di testo.

## Formati e limiti

La lettura dei codec dipende dal browser e dai codec disponibili sul dispositivo. L’esportazione MP4 scarica il core FFmpeg WebAssembly dalla [CDN jsDelivr](https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.js) al primo export; la richiesta riguarda solo il convertitore, i video non vengono caricati e restano nel browser. La conversione richiede memoria proporzionale alla durata e può essere più lenta dell’accelerazione hardware. L’export registra le clip in tempo reale prima di convertire il risultato.

Il progetto `.svproj` include tutti i video e usa codifica Base64, quindi può essere circa un terzo più grande dei file sorgenti e richiedere memoria aggiuntiva durante salvataggio o apertura. Non è ancora un formato compresso.

## Licenze FFmpeg

`@ffmpeg/ffmpeg` e `@ffmpeg/util` sono distribuiti con licenza MIT; il core WebAssembly `@ffmpeg/core` 0.12.10 dichiara GPL-2.0-or-later. Chi distribuisce un’app compilata con il core deve rispettare gli obblighi applicabili della GPL e rendere disponibile il corrispondente sorgente del core. Il testo GPL e l’avviso MIT sono in [`THIRD_PARTY_LICENSES`](THIRD_PARTY_LICENSES/). Il sorgente di build FFmpeg è disponibile presso il progetto [ffmpeg.wasm-core](https://github.com/ffmpegwasm/ffmpeg.wasm-core); il wrapper è documentato nel [repository ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm).

Questa scelta di dipendenza va tenuta presente prima di una distribuzione proprietaria. La disponibilità dei codec e gli obblighi sulle licenze dei codec e dei brevetti dipendono dalla build e dal territorio.

## Sviluppo web

Prerequisiti: Node.js 22.12 o superiore e pnpm.

```powershell
pnpm install
pnpm --filter studio-video dev
```

La suite completa si crea con `pnpm run build:web`; non sono previsti installer per sistemi operativi.
