# Architettura della suite local-first

## Obiettivo

Studio deve offrire strumenti desktop per Windows e macOS e una modalità web per l'uso online, con elaborazione e salvataggio locale come impostazione iniziale. I dati restano sul dispositivo finché la persona non sceglie una funzione online. Le app web dispongono ora di un guscio PWA con cache locale di interfaccia e risorse statiche; la sincronizzazione, la condivisione e la collaborazione richiedono un servizio autenticato e non sono incluse nella base attuale.

## Base implementata

`packages/studio-core` contiene il servizio condiviso per le bozze locali e il guscio web offline:

- archivio IndexedDB per browser e renderer Electron;
- migrazione delle bozze esistenti da localStorage;
- identificativo stabile, schema, revisione, data di salvataggio e stato di sincronizzazione locale;
- ripiego su localStorage quando IndexedDB non è disponibile;
- API per riprendere la bozza attiva ed elencare quelle recenti.
- registrazione del service worker nel browser web e cache locale della shell, manifest e risorse statiche della singola app; l'helper evita Electron e contesti non sicuri.
- correzione ortografica per i campi di scrittura tramite il dizionario italiano del browser o del sistema operativo;
- nei renderer Electron abilita il correttore locale, configura i dizionari italiani disponibili su Windows/Linux e fornisce i suggerimenti dal menu contestuale;
- componente condiviso per tutorial accessibili, con passaggi inseriti come testo semplice.

Il servizio condiviso è integrato in Studio Documenti, Fogli, Immagini, Presentazioni, Social e Video. Studio Spazio mantiene un archivio IndexedDB proprio, con struttura specifica per note, attività e calendario. Studio PDF non è stato modificato in questa fase, come richiesto. I file sorgente continuano a essere aperti e esportati dagli adattatori dei singoli prodotti.

Il controllo ortografico condiviso copre Documenti, Fogli, Immagini, Presentazioni, Social, Video e Spazio; la barra delle formule di Fogli è esclusa. Le app hanno tutorial specifici e Spazio ha ora una guida rapida dedicata. Il dizionario e i suggerimenti dipendono dalle impostazioni locali del browser o del sistema operativo e non correggono il testo automaticamente. macOS usa il correttore nativo; su Windows/Linux Electron può scaricare un dizionario Hunspell dal CDN Chromium se non è già presente. I dati digitati restano locali.

Per file binari di grandi dimensioni, IndexedDB è la strada preferita. Il ripiego localStorage ha limiti di capacità: il prodotto deve mostrare un errore di salvataggio e mantenere disponibile l'esportazione manuale del progetto. Ogni prodotto conserva le proprie bozze: non c'è ancora un elenco unico di file tra le applicazioni o tra dispositivi.

Il servizio condiviso conserva fino a 20 versioni locali recuperabili per bozza entro limiti configurati; i pannelli sono presenti in Documenti, Fogli, Immagini, Presentazioni, Social e Video. Spazio usa un archivio IndexedDB separato e conserva snapshot recuperabili di note, attività, eventi, registrazioni e allegati, con limite di 20 versioni e 20 MB complessivi; una singola versione oltre 5 MB viene saltata. Il ripristino chiede conferma e salva prima lo stato corrente, se rientra nei limiti. I contenuti contrassegnati come `local-only` non vengono caricati in rete.

## Strati previsti

1. **Interfaccia per piattaforma:** renderer condivisi dove applicabile, finestre e dialoghi nativi per le app desktop, accesso via browser per i prodotti web.
2. **Archivio locale:** bozze e metadati in IndexedDB; l'app desktop può aggiungere un archivio di file con dialoghi nativi. La web app usa una cache installabile per riaprire interfaccia e risorse statiche già caricate; le funzioni che dipendono da servizi esterni richiedono ancora la rete.
3. **Adattatori di formato:** DOCX, XLSX e PPTX vengono tradotti nei modelli Studio e viceversa. Matrice e avvisi di conversione sono presenti; la copertura di compatibilità va estesa con fixture di file e verifiche round-trip.
4. **Sincronizzazione remota facoltativa:** servizio autenticato, coda delle modifiche offline, versioni remote e rilevamento dei conflitti. La modalità aziendale potrà usare un archivio privato o self-hosted.
5. **Collaborazione:** condivisione e modifica simultanea dopo aver introdotto revisioni recuperabili e un protocollo di merge affidabile.

## Criteri di interoperabilità

Per ogni formato servono file campione sintetici o autorizzati con tabelle, stili, font, immagini, formule, grafici, note, collegamenti e layout. Ogni campione va importato, modificato, esportato e riaperto; dati e rendering vanno confrontati nei prodotti Studio e, quando disponibile, in Office o LibreOffice. Un file che si apre non è prova sufficiente di compatibilità. Le funzioni non gestite devono essere comunicate prima dell'esportazione.

## Roadmap e stato

1. **Salvataggio locale:** integrato in Documenti, Fogli, Immagini, Presentazioni, Social e Video; Spazio usa il proprio archivio locale. PDF resta fuori da questo intervento su richiesta.
2. **Contratti per DOCX/XLSX/PPTX:** matrice, rilevamento delle funzioni non conservate e conferme di esportazione presenti. La suite combina fixture sintetiche e un piccolo corpus pubblico MIT bloccato per hash. Gli smoke UI verificano importazione e avvisi per i campioni DOCX, XLSX e PPTX Strict; i round-trip UI locali passano. Gli export dei tre campioni si aprono in Word, Excel e PowerPoint. Nel DOCX la misura delle immagini segue la dimensione di impaginazione e i blocchi inline del renderer sono ricomposti in paragrafi semantici: foto, titolo e testo ancorato sopravvivono e il campione resta su due pagine Letter, pur con una composizione diversa. XLSX conserva le tinte della tabella e della scala colore; PPTX mostra i tre grafici ad area come SVG statici e conserva il formato 4:3. Gli export e il report sono conservati nei fixture. La compatibilità completa non è dichiarata; restano LibreOffice, altri campioni autorizzati e l'estensione dei modelli interni in base alle perdite osservate.
3. **Installer desktop:** i workflow di rilascio Windows e macOS sono configurati per PDF, Documenti, Fogli, Immagini, Presentazioni, Social, Spazio e Video. Sono stati generati localmente pacchetti Windows x64/NSIS per PDF 0.2.2, Documenti 0.2.0, Fogli 0.1.0, Immagini 0.1.0, Presentazioni 0.1.0, Social 0.1.0, Spazio 0.1.0 e Video 0.2.0. La verifica riguarda la generazione del pacchetto: i file non sono firmati e usano l’icona predefinita di Electron; non sono stati installati o provati su un altro dispositivo. La build macOS e il flusso di pubblicazione GitHub Release restano da eseguire.
4. **Qualità condivisa:** i test del draft store coprono fallback localStorage, migrazione legacy, IndexedDB simulato, revisioni, salvataggi ravvicinati e catalogo delle bozze. Uno smoke manuale nel browser Chromium dell’ambiente desktop ha verificato IndexedDB reale con scrittura, cronologia, ripristino e riapertura. Sono presenti anche smoke automatici per IndexedDB e per la PWA offline in Chromium tramite Electron; `studio-office-tests.yml` li esegue in Linux con Xvfb insieme a flussi UI limitati per importazione, modifica, esportazione e riapertura di DOCX, XLSX e PPTX e ai controlli degli errori di salvataggio. Nel workspace Windows corrente `pnpm` non riesce a creare il collegamento richiesto nella cache AppContainer; le build vengono eseguite direttamente con Electron-Vite. Dopo aver installato Electron 45.5.0 nel workspace, gli smoke UI DOCX, XLSX e PPTX sono stati eseguiti fuori dal sandbox e passano. Sul commit `d36604a` del 2 dicembre 2026 i cinque check GitHub Actions della PR #56 sono falliti prima dell’avvio dei job; l’annotazione esplicita pagamenti recenti non riusciti o un limite di spesa da aumentare. Non sono stati eseguiti step né test CI, quindi il run non valuta il codice. La CI va rilanciata dopo aver ripristinato la fatturazione o il limite di spesa. La suite Node completa eseguita localmente il 2 dicembre 2026 passa 82/82 test; lo smoke browser IndexedDB reale in Electron passa scrittura, riapertura, cronologia e ripristino. Lo smoke PWA reale di Fogli in Electron nel sandbox Windows ha riprodotto `UnknownError` aprendo CacheStorage, quindi il service worker non diventa attivo; la verifica resta da ripetere su un browser CI operativo. La cronologia locale è implementata nel servizio condiviso e il pannello di ripristino è disponibile in Documenti, Fogli, Immagini, Presentazioni, Social e Video; Spazio usa il proprio archivio IndexedDB e dispone di un pannello di cronologia dedicato. Il controllo ortografico e il componente tutorial hanno copertura condivisa; test nativi verificano campi dinamici e contenuti sicuri. Un test nativo di Spazio copre stima delle dimensioni, limite per versione, retention e deduplicazione degli snapshot. Restano da verificare la suite browser su installazioni CI operative, altri browser e sistemi macOS/Windows, oltre ai flussi accessibili e a test d’uso più ampi.
5. **Servizi online:** definire account, archiviazione e sincronizzazione solo dopo aver verificato il flusso locale e la gestione dei conflitti.
6. **Aziende e collaborazione:** permessi, condivisione e modifica simultanea dopo una sincronizzazione affidabile per un solo utente.

## Stato PWA e verifica

Il generatore `scripts/prepare-offline-shell.mjs` prepara manifest, icona e worker per PDF, Documenti, Fogli, Immagini, Social, Presentazioni, Video e dashboard. Il worker usa cache separate per ambito, così gli aggiornamenti di un prodotto non cancellano i dati offline di un altro. Spazio mantiene il proprio worker e cancella solo le cache con il suo prefisso. I test automatizzati simulano installazione, aggiornamento, cache delle risorse e navigazione senza rete; uno smoke in Electron controlla anche la PWA reale di Fogli offline e una modifica salvata. Nel browser Chromium dell’ambiente desktop è stato verificato manualmente il flusso IndexedDB reale. Gli smoke UI DOCX, XLSX e PPTX sono stati eseguiti localmente con Electron; la prova PWA service worker/CacheStorage resta non confermata perché nel sandbox Windows CacheStorage restituisce un errore interno. `pnpm` continua a essere bloccato dall’errore di creazione del collegamento nella cache AppContainer. Il run Actions sul commit `d36604a` della PR #56 non ha avviato i cinque job: l’annotazione segnala pagamenti recenti non riusciti o un limite di spesa da aumentare. La prova della PWA in CI resta da completare dopo il ripristino di Actions. Restano da aggiungere verifiche in browser standard e su macOS/Windows.

PDF resta deliberatamente invariato durante questa sequenza. Non dichiarare una compatibilità completa con Office o Adobe: i limiti sono specifici per formato e sono descritti in `docs/compatibilita-office.md`.


