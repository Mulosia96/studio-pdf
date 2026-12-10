# Piano di prodotto Suite Studio

## Visione

Suite Studio è una raccolta di applicazioni web per uso personale e aziendale. Si accede da una dashboard privata e si lavora nel browser, senza installer Windows o macOS. Quando possibile, i file vengono elaborati sul dispositivo; le bozze restano nel profilo del browser. Un caricamento o una sincronizzazione remota devono essere espliciti.

La suite comprende dodici prodotti: PDF, Immagini, Video, Documenti, Fogli, Presentazioni, Social, Spazio, Quick Tools, Design Studio, Audio Studio e Meeting Studio. L’obiettivo è offrire flussi vicini ai prodotti Office e Adobe per i casi d’uso comuni, dichiarando con chiarezza le differenze di formato e le funzioni mancanti.

## Prodotti

| Prodotto | Valore iniziale | Complessità | Presente | Miglioramento prioritario |
|---|---:|---|---|---|
| Studio PDF | 9/10 | Alta | Lettura, organizzazione, OCR, ricerca, annotazioni, firma digitata, livelli di testo/immagini e bozze locali | Migliorare la modifica dei contenuti preesistenti e preservare oggetti e metadati PDF |
| Studio Immagini | 8/10 | Media-alta | Livelli, testo, forme, contagocce, scontorno, ritaglio ed export raster/SVG | Affidabilità su file grandi, gestione colore e controlli di modifica non distruttiva |
| Studio Video | 8/10 | Alta | Timeline con video, immagini, audio, titoli, forme, effetti, transizioni e export | Performance, codec e salvataggio di progetti grandi |
| Studio Documenti | 9/10 | Alta | Editor di testo, layout pagina, DOCX, PDF, note, forme, icone, guida e bozze | Aumentare la fedeltà DOCX e completare revisione e impaginazione |
| Studio Fogli | 9/10 | Alta | Formule italiane, celle, formattazione, ricerca, filtri, grafici, pivot, CSV/XLSX | Coprire progressivamente le formule usate più spesso e migliorare i round-trip XLSX |
| Studio Presentazioni | 8/10 | Alta | Slide, oggetti, temi, testo, forme, tabelle, transizioni, presentazione e PPTX | Migliorare import/export, animazioni, layout e registrazione |
| Studio Social | 8/10 | Media | Calendario editoriale, bozze, profili, campagne, media e risultati manuali | Aggiungere integrazioni ufficiali solo quando autorizzate dalle piattaforme |
| Spazio | 8/10 | Media | To-do, calendario, bacheca Kanban, note, promemoria, tempo, Gantt e progetti | Rendere più rapidi i flussi condivisi tra progetti e viste |
| Quick Tools | 8/10 | Bassa-media | QR/barcode, calcoli, IVA/sconti, giorni lavorativi, UTM, password, colori, cattura e diagrammi | Estendere i formati e rifinire accessibilità e strumenti più richiesti |
| Design Studio | 8/10 | Media | Post, flyer, banner, biglietti, infografiche, brand kit, firma HTML e template | Ampliare template, tipografia e riuso del brand kit |
| Audio Studio | 7/10 | Alta | Registrazione, import, taglio, unione, normalizzazione, WAV, voce e dettatura | Aggiungere codec e riduzione rumore di qualità maggiore |
| Meeting Studio | 8/10 | Alta | Registrazione, note, verbali, azioni, decisioni, follow-up ed export | Migliorare trascrizione, riepiloghi e flusso di consenso |

## Principi condivisi

- **Web-only:** il prodotto distribuito si usa nel browser e non richiede installer. La PWA può aggiungere un collegamento alla schermata iniziale quando il browser lo supporta.
- **Local-first:** aprire e modificare un file non deve caricarlo in rete. Il salvataggio locale va distinto dall’export e dalla sincronizzazione.
- **File sotto il controllo dell’utente:** usare selettori file del browser, drag-and-drop e download; mostrare limiti e permessi prima delle funzioni di acquisizione schermo o audio.
- **Portabilità:** offrire formati standard e backup di progetto riapribili, preservando l’originale quando una conversione può perdere dati.
- **Interfaccia coerente:** menu e strumenti chiari, guida breve in ogni prodotto, ricerca dove l’interfaccia ha molte funzioni, scorciatoie documentate.
- **Compatibilità misurata:** migliorare DOCX/XLSX/PPTX con campioni reali e report dei round-trip; non dichiarare equivalenza completa con Office.
- **Privacy:** la dashboard online resta privata. La sincronizzazione remota è opt-in e il server self-hosted incluso è un riferimento tecnico, non un servizio pubblico pronto per gli utenti.

## Roadmap incrementale

| Ordine | Fase | Complessità | Valore | Risultato |
|---:|---|---|---|---|
| 1 | Unificare build e distribuzione web | Media | Molto alto | Completata: build statica con dashboard e dodici app, percorsi sotto la stessa origine e nessun flusso di installer |
| 2 | Convalidare i flussi browser | Media | Molto alto | Apertura, salvataggio, download, bozze locali, PWA e permessi verificati sui browser desktop supportati |
| 3 | Chiudere i flussi MVP dei prodotti | Alta | Alto | File reali attraversano i passaggi principali; annullamento, recupero, export e limiti sono chiari |
| 4 | Alzare l’interoperabilità Office | Alta | Molto alto | Campioni DOCX/XLSX/PPTX importati ed esportati con differenze registrate e progressivamente ridotte |
| 5 | Consolidare media e grafica | Alta | Alto | Formati immagine/audio/video, prestazioni, accessibilità ed export verificati su contenuti realistici |
| 6 | Migliorare collaborazione e account | Molto alta | Alto per aziende | Definire autenticazione, cifratura, backup e gestione multiutente prima di offrire sync gestita |

### Fase 1 — transizione web-only (completata)

- Compilare i dodici renderer in una cartella web statica e servire ogni prodotto dalla dashboard privata.
- Rimuovere comandi, workflow e documentazione che generano o promettono pacchetti Windows/macOS.
- Mantenere un solo flusso di sviluppo web e una build GitHub Actions che controlli la compilazione.
- Pubblicare l’aggiornamento della dashboard mantenendo l’accesso ristretto all’account autorizzato; il deploy viene verificato sul sito privato.

### Fase 2 — verifica dei flussi nel browser

- Controllare i selettori file e il drag-and-drop per i formati dichiarati; controllare export e nomi dei file scaricati.
- Verificare che bozze, cronologia e preferiti siano salvati nella stessa origine e sopravvivano al ricaricamento.
- Convalidare PWA/offline, permessi media, dimensioni massime e comportamento nei browser supportati.
- Provare le interfacce con tastiera, zoom, schermi piccoli e messaggi d’errore comprensibili.

### Fase 3 — completamento funzionale

- **PDF:** migliorare modifica e redazione, mantenendo separata la sovrapposizione visuale dalla modifica dei contenuti originali; preservare moduli, link, annotazioni e metadati quando possibile.
- **Immagini e Design:** importare formati comuni in modo affidabile, mantenere livelli modificabili e stabilire limiti realistici per immagini e progetti.
- **Video e Audio:** continuare le tracce audio/video, export e conversioni browser, con limiti espliciti di memoria, durata e codec.
- **Documenti, Fogli e Presentazioni:** concentrarsi sulle azioni più usate, sul recupero delle bozze e sulla fedeltà dei formati di scambio.
- **Spazio, Social, Quick Tools e Meeting:** affinare i flussi quotidiani e aggiungere collegamenti esterni solo tramite API ufficiali e consenso dell’utente.

### Fase 4 — compatibilità e servizi online

- Ampliare i campioni autorizzati di Office e registrare gli elementi che cambiano nell’import/export.
- Coprire gradualmente le formule italiane di uso comune; le formule non implementate devono produrre un errore riconoscibile.
- Non esporre il server sync self-hosted a utenti pubblici finché non sono definiti hosting, autenticazione, cifratura applicativa, backup, monitoraggio e procedure di revoca.
- Progettare collaborazione e account solo dopo aver stabilito separazione dei dati aziendali, recupero accesso e conservazione.

## Stato delle fondamenta

La build statica è stata prodotta per tutte le dodici app e include selezione file o drag-and-drop e download browser nei flussi principali. IndexedDB è usato per le bozze di diversi prodotti, mentre Spazio mantiene un archivio locale distinto. Le funzioni microfono/schermo dipendono da permessi e supporto browser.

Le app Office scambiano DOCX, XLSX e PPTX, ma macro, contenuti complessi, animazioni, grafici e alcuni metadati possono essere semplificati o persi. In Studio PDF OCR e overlay non trasformano il testo originario in testo PDF nativo modificabile; non va presentata come redazione sicura. La sincronizzazione implementata richiede un server esterno configurato, non dispone di login self-service e non è pronta per un servizio cloud pubblico.

La dashboard ospitata è privata: [Studio Suite](https://studio-suite-dashboard.smokyaloes9.chatgpt.site/). La build locale dei prodotti è `pnpm run build:web`; `pnpm dev` la serve su `http://127.0.0.1:4173`. La pipeline GitHub compila il web package e non crea installer.
