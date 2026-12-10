# Suite Studio

Suite Studio è una raccolta di dodici strumenti web local-first. Si apre dal browser, senza installer Windows o macOS; i file importati vengono elaborati nel browser e le esportazioni vengono scaricate sul dispositivo. I dati di lavoro restano nel profilo del browser, salvo quando si attiva esplicitamente la sincronizzazione.

## Dashboard

Apri la [dashboard privata Studio Suite](https://studio-suite-dashboard.smokyaloes9.chatgpt.site/). I dodici prodotti sono pubblicati sotto la stessa origine e si aprono nelle rispettive pagine. L’accesso del sito è riservato all’account autorizzato.

## Prodotti

- **Studio PDF**: lettura, organizzazione, ricerca, OCR, annotazioni e livelli per testo e immagini. Il testo preesistente non diventa un oggetto PDF nativo modificabile.
- **Studio Immagini**: livelli, testo, forme, ritocco, scontorno e export in più formati.
- **Studio Video**: montaggio con video, immagini e audio in timeline, titoli, transizioni e export MP4/WebM.
- **Studio Documenti**: scrittura, impaginazione, DOCX, stampa PDF e bozze locali.
- **Studio Fogli**: formule italiane, formattazione, filtri, grafici, pivot, CSV e XLSX.
- **Studio Presentazioni**: slide, oggetti, temi, transizioni, presentazione e import/export PPTX di base.
- **Studio Social**: calendario editoriale, bozze, profili, campagne, media e risultati manuali.
- **Spazio**: note, attività, calendario, promemoria, progetti, Kanban, tempo e Gantt semplificato.
- **Quick Tools**: codici QR e barcode, calcoli, UTM, password, colori, cattura schermo e diagrammi.
- **Design Studio**: template per social, flyer, copertine, biglietti e infografiche, brand kit ed export PNG/SVG.
- **Audio Studio**: registrazione, taglio, unione, normalizzazione, WAV, dettatura e sintesi vocale.
- **Meeting Studio**: registrazioni, note, verbali, azioni, decisioni, follow-up ed export.

## Sviluppo web

Prerequisiti: Node.js 22.12 o superiore e pnpm 11.25.

```powershell
pnpm install
pnpm dev
```

`pnpm dev` crea una build statica dei dodici prodotti e della dashboard, poi la serve su `http://127.0.0.1:4173`. Per produrre solo la build web usa `pnpm run build:web`; i file finali sono in `dist/`. Ogni app si può avviare singolarmente, per esempio `pnpm --filter studio-fogli dev`.

La suite Node si esegue con `pnpm test:suite`. La pipeline GitHub Actions compila la suite web; non crea installer né pubblica il sito.

## Dati e limiti

La maggior parte delle funzioni lavora localmente. Microfono, schermo, clipboard e installazione PWA dipendono dai permessi e dalle API offerte dal browser; per alcune funzioni serve HTTPS. Le bozze salvate nel browser non sono automaticamente condivise tra dispositivi. Il servizio di sincronizzazione incluso è un riferimento self-hosted opt-in e non è pronto per l’hosting pubblico. Formati Office complessi possono perdere elementi nell’import/export e non viene dichiarata compatibilità completa con Microsoft Office.

Per la roadmap e lo stato dei prodotti consulta [`PRODUCT_SUITE.md`](PRODUCT_SUITE.md); per l’architettura local-first consulta [`docs/architettura-suite-local-first.md`](docs/architettura-suite-local-first.md).
