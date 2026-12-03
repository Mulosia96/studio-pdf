# Suite Studio

Il repository contiene Studio PDF e gli altri prodotti desktop della suite Studio.

## Suite Studio

- Studio Suite: dashboard privata con accesso a tutti i dodici prodotti; apri [Studio Suite](https://studio-suite-dashboard.smokyaloes9.chatgpt.site/) e usa il tuo account autorizzato. La sorgente della dashboard è in `apps/studio-dashboard`; i quattro prototipi aggiunti sono collegati anche online.
- Studio Spazio: appunti, calendario, attività, registrazioni, trascrizioni, progetti, Kanban, tracciamento del tempo e Gantt semplificato; sorgenti desktop in [`apps/studio-spazio`](apps/studio-spazio/).
- Studio PDF: editor PDF desktop locale, progetto principale nella radice del repository.
- Studio Immagini: editor raster in [`apps/studio-immagini`](apps/studio-immagini/) e demo browser privata su [studio-immagini-demo](https://studio-immagini-demo.smokyaloes9.chatgpt.site/).
- Studio Video 0.2: progetti portabili, MP4/WebM, formati social e controlli audio; sorgenti desktop in [`apps/studio-video`](apps/studio-video/) e demo browser privata su [studio-video-demo](https://studio-video-demo.smokyaloes9.chatgpt.site/).
- Studio Documenti 0.2: apertura DOCX con rendering di pagina, ricerca/sostituzione, interlinea, indice, intestazioni/piè di pagina, numeri di pagina, tabelle, immagini, stampa PDF e salvataggio DOCX; sorgenti desktop in [`apps/studio-documenti`](apps/studio-documenti/).
- Studio Fogli: editor locale con formule, stili, filtri, ricerca, formattazione condizionale, grafici e import/export CSV/XLSX; sorgenti desktop in [`apps/studio-fogli`](apps/studio-fogli/) e demo nella dashboard.
- Studio Presentazioni: editor locale per slide con oggetti, temi, transizioni, presentazione e import/export PPTX di base; sorgenti desktop in [`apps/studio-presentazioni`](apps/studio-presentazioni/) e demo nella dashboard.
- Studio Social: pianificazione locale per contenuti, calendari editoriali, campagne, profili, media e risultati; sorgenti desktop in [`apps/studio-social`](apps/studio-social/) e demo browser privata su [Studio Suite](https://studio-suite-dashboard.smokyaloes9.chatgpt.site/social/).
- Quick Tools: QR 1–4-L, Code 39, percentuali/IVA/sconti, giorni lavorativi, UTM, password, selettore colore, screenshot/registrazione browser e diagrammi SVG; sorgenti in [`apps/studio-quick-tools`](apps/studio-quick-tools/).
- Design Studio: template grafici SVG per post, flyer, copertine, biglietti e infografiche, oggetti trascinabili, brand kit ed export PNG/SVG; sorgenti in [`apps/studio-design`](apps/studio-design/).
- Audio Studio: registrazione/import, taglio, sequenza, normalizzazione, filtro passa-alto semplice, WAV, dettatura browser opt-in e sintesi vocale; sorgenti in [`apps/studio-audio`](apps/studio-audio/).
- Meeting Studio: registrazione, appunti, verbali, archivio locale, suggerimenti trasparenti per azioni/decisioni, email follow-up e export Markdown; sorgenti in [`apps/studio-meeting`](apps/studio-meeting/).
- Proposte di nomi per i prodotti della suite: [`docs/idee-naming-suite.md`](docs/idee-naming-suite.md).
- Perimetro e roadmap incrementale, comprese le quattro nuove proposte: [`PRODUCT_SUITE.md`](PRODUCT_SUITE.md).
- Architettura local-first e fasi della sincronizzazione: [`docs/architettura-suite-local-first.md`](docs/architettura-suite-local-first.md).

Le app della suite sono sviluppate come prodotti separati. I quattro nuovi prototipi sono collegati alla dashboard web privata e hanno installer Windows x64/NSIS non firmati generati in locale. Non sono ancora stati installati su dispositivi puliti; i pacchetti macOS non sono stati generati. Un workflow manuale per Windows e macOS è in `.github/workflows/studio-new-products-release.yml`. Le funzioni non disponibili e i limiti sono indicati nel README di ciascun progetto.

Prototipo desktop locale, in italiano, per Windows e macOS. La prima release valida il nucleo del prodotto PDF: lettura, organizzazione e revisione di documenti senza account e senza invio dei file a un servizio cloud.

## Funzioni incluse

- Apertura di uno o più PDF e aggiunta di altri documenti alla sessione.
- Visualizzazione pagina, zoom, navigazione e miniature.
- Riordino con trascinamento, rotazione e rimozione di pagine nella copia esportata.
- Ricerca testuale nelle pagine che contengono testo selezionabile.
- Note e firma digitata: scegli un punto della pagina, inserisci il testo e salva; puoi cliccare l’annotazione per correggerla.
- Note, firme, righe di testo e immagini inserite sono riposizionabili; le immagini si possono anche ridimensionare o rimuovere.
- Scansione automatica all’apertura: il testo del PDF viene indicizzato e le pagine immagine vengono riconosciute con OCR locale in italiano e inglese.
- Limite attuale: l'OCR riconosce il testo nelle pagine scansionate, ma il testo già presente non diventa un oggetto PDF nativo modificabile. Gli interventi di testo sono livelli sovrapposti e possono coprire parte dello sfondo originale.
- Inserimento di PNG, JPEG, GIF, WebP, BMP, SVG, AVIF, TIFF e HEIC/HEIF, convertiti localmente in un formato compatibile con PDF.
- Esportazione con finestra di dialogo del sistema operativo e nome di copia proposto.
- Salvataggio automatico locale della bozza, riapertura dell'ultimo PDF e cronologia delle versioni sul dispositivo.
- Sincronizzazione remota facoltativa tramite un server Studio Sync configurato dall’utente; il PDF completo viene caricato solo dopo opt-in esplicito.
- Elaborazione dei documenti in locale; OCR e modelli italiano/inglese sono inclusi nell’app e non richiedono un servizio cloud.

## Avvio in sviluppo

Prerequisiti: Node.js 22.12 o superiore e pnpm.

```powershell
pnpm install
pnpm dev
```

## Verifica della suite

Per eseguire i test Node di PDF, Documenti, Fogli, Presentazioni, Immagini, Video, Social, Spazio, del core condiviso e del server sync:

```powershell
pnpm test:suite
```

## Creazione dei pacchetti

```powershell
pnpm build
pnpm dist:win
```

Per distribuire la versione macOS, eseguire `pnpm dist:mac` su un Mac. La distribuzione pubblica richiederà inoltre firma del codice e notarizzazione Apple; su Windows servirà un certificato di firma del codice per distribuire un installer attendibile.

La specifica di prodotto iniziale è disponibile in [`docs/Specifiche_prodotto_Editor_PDF.docx`](docs/Specifiche_prodotto_Editor_PDF.docx).

## Limiti noti della beta

- Il testo vettoriale viene sostituito nei comandi del PDF quando la struttura lo consente. Negli altri casi, OCR locale ricostruisce solo la riga selezionata usando il colore rilevato attorno al testo; fotografie, sfumature e sfondi complessi possono richiedere una rifinitura. Il testo sostitutivo non riformatta il paragrafo né incorpora il font originale e la funzione non sostituisce una redazione sicura.
- Le immagini aggiunte sono livelli sovrapposti modificabili; non vengono estratti né modificati automaticamente gli oggetti immagine già incorporati nel PDF. Per TIFF multipagina viene inserita la prima immagine.
- La scansione OCR si limita a italiano e inglese e può richiedere alcuni secondi per pagina. La qualità varia con risoluzione, inclinazione e contrasto della scansione.
- La firma è un’annotazione grafica digitata, non una firma elettronica o digitale.
- PDF protetti da password, PDF malformati e alcuni documenti molto grandi possono non aprirsi.
- L’esportazione ricostruisce le pagine. Moduli compilabili, firme digitali, segnalibri, link e annotazioni preesistenti potrebbero non essere preservati; l’app mostra una conferma prima di esportare.
- Se si sceglie manualmente il percorso di un file esistente, il sistema operativo può chiedere conferma prima di sostituirlo; i PDF aperti dal selettore file vengono inoltre bloccati come destinazione di esportazione.
- Il motore di annotazione usa i font PDF standard: caratteri fuori dal set Latin occidentale possono non essere esportabili.
- I pacchetti per Windows e macOS devono ancora essere provati su macchine native e firmati prima di una distribuzione agli utenti.
- La sincronizzazione remota è una base self-hosted opt-in. L’amministratore può emettere credenziali con scadenza, revoca immediata e permessi per prodotto/operazione; le app non includono ancora login o recupero account e il servizio non è pronto per hosting pubblico. I dati non hanno cifratura applicativa. Non collegare server non fidati né sincronizzare documenti riservati.

## Prossime tappe raccomandate

1. Verificare apertura, rendering, riordino, rotazione, annotazioni, testo, immagini ed esportazione con una raccolta di PDF reali, inclusi moduli e PDF con pagine ruotate.
2. Aggiungere test automatici per trasformazioni pagina e round-trip PDF, oltre a una pipeline di build Windows/macOS.
3. Aggiungere una redazione verificabile prima di presentarla come funzione di produzione.
4. Definire aggiornamenti, crash reporting opt-in, licenze delle dipendenze, firma/notarizzazione e modello di licenza commerciale.

## Struttura

- `src/main`: dialoghi file, scrittura della copia e finestra Electron.
- `src/preload`: API IPC ristretta esposta al renderer.
- `src/renderer`: interfaccia e motore PDF.js/pdf-lib.
