# Architettura della suite local-first

## Obiettivo

Studio deve offrire strumenti desktop per Windows e macOS e una modalità web per l'uso online, con elaborazione e salvataggio locale come impostazione iniziale. I dati restano sul dispositivo finché la persona non sceglie una funzione online. L'accesso web offline richiede una cache installabile dedicata, ancora da realizzare. Sincronizzazione, condivisione e collaborazione richiedono un servizio autenticato e non sono incluse nella base attuale.

## Base implementata

`packages/studio-core` contiene il servizio condiviso per le bozze locali:

- archivio IndexedDB per browser e renderer Electron;
- migrazione delle bozze esistenti da localStorage;
- identificativo stabile, schema, revisione, data di salvataggio e stato di sincronizzazione locale;
- ripiego su localStorage quando IndexedDB non è disponibile;
- API per riprendere la bozza attiva ed elencare quelle recenti.

Il servizio condiviso è integrato in Studio Documenti, Fogli, Immagini, Presentazioni, Social e Video. Studio Spazio mantiene un archivio IndexedDB proprio, con struttura specifica per note, attività e calendario. Studio PDF non è stato modificato in questa fase, come richiesto. I file sorgente continuano a essere aperti e esportati dagli adattatori dei singoli prodotti.

Per file binari di grandi dimensioni, IndexedDB è la strada preferita. Il ripiego localStorage ha limiti di capacità: il prodotto deve mostrare un errore di salvataggio e mantenere disponibile l'esportazione manuale del progetto. Ogni prodotto conserva le proprie bozze: non c'è ancora un elenco unico di file tra le applicazioni o tra dispositivi.

Il servizio condiviso conserva fino a 20 versioni locali recuperabili per bozza entro limiti configurati; i pannelli sono presenti in Documenti, Fogli, Immagini, Presentazioni, Social e Video. Spazio usa un archivio IndexedDB separato e conserva snapshot recuperabili di note, attività, eventi, registrazioni e allegati, con limite di 20 versioni e 20 MB complessivi; una singola versione oltre 5 MB viene saltata. Il ripristino chiede conferma e salva prima lo stato corrente, se rientra nei limiti. I contenuti contrassegnati come `local-only` non vengono caricati in rete.

## Strati previsti

1. **Interfaccia per piattaforma:** renderer condivisi dove applicabile, finestre e dialoghi nativi per le app desktop, accesso via browser per i prodotti web.
2. **Archivio locale:** bozze e metadati in IndexedDB; l'app desktop può aggiungere un archivio di file con dialoghi nativi. La web app può aggiungere una cache installabile per aprirsi offline.
3. **Adattatori di formato:** DOCX, XLSX e PPTX vengono tradotti nei modelli Studio e viceversa. Matrice e avvisi di conversione sono presenti; la copertura di compatibilità va estesa con fixture di file e verifiche round-trip.
4. **Sincronizzazione remota facoltativa:** servizio autenticato, coda delle modifiche offline, versioni remote e rilevamento dei conflitti. La modalità aziendale potrà usare un archivio privato o self-hosted.
5. **Collaborazione:** condivisione e modifica simultanea dopo aver introdotto revisioni recuperabili e un protocollo di merge affidabile.

## Criteri di interoperabilità

Per ogni formato servono file campione sintetici o autorizzati con tabelle, stili, font, immagini, formule, grafici, note, collegamenti e layout. Ogni campione va importato, modificato, esportato e riaperto; dati e rendering vanno confrontati nei prodotti Studio e, quando disponibile, in Office o LibreOffice. Un file che si apre non è prova sufficiente di compatibilità. Le funzioni non gestite devono essere comunicate prima dell'esportazione.

## Roadmap e stato

1. **Salvataggio locale:** integrato in Documenti, Fogli, Immagini, Presentazioni, Social e Video; Spazio usa il proprio archivio locale. PDF resta fuori da questo intervento su richiesta.
2. **Contratti per DOCX/XLSX/PPTX:** matrice, rilevamento delle funzioni non conservate e conferme di esportazione presenti. Fixture sintetiche e smoke Electron coprono l'importazione, la modifica, l'export e la riapertura nello stesso editor: DOCX con tabella, XLSX con due fogli/grassetto/formula, PPTX con testo/forma/PNG. I controlli OOXML verificano contenuti DOCX, fogli/stile/formula XLSX e oggetti PPTX. Restano campioni Office autorizzati, casi avanzati, confronti di rendering e verifiche con Word, Excel, PowerPoint o LibreOffice.
3. **Installer desktop:** workflow Windows e macOS configurati per PDF, Documenti, Fogli, Immagini, Presentazioni, Social, Spazio e Video. Le build Windows/macOS generano i pacchetti, ma lo storage degli artifact Actions è esaurito. Il workflow manuale crea una release bozza se manca e carica lì gli installer senza passare dagli artifact e senza cancellare o sovrascrivere asset; il tag deve esistere prima del dispatch. Il workflow non è ancora stato eseguito. La verifica dei file su dispositivi Windows/macOS resta aperta.
4. **Qualità condivisa:** i test del draft store coprono fallback localStorage, migrazione legacy, revisioni, salvataggi ravvicinati e catalogo delle bozze. Uno smoke Chromium/Electron verifica IndexedDB reale attraverso un ricaricamento, il catalogo, due revisioni e il ripristino della prima; il workflow esegue anche i test unitari del core. Gli smoke Office coprono importazione, modifica, export e riapertura nello stesso editor per fixture sintetiche con tabelle, più fogli, formule, forme e immagini. Un test unitario e smoke UI per Documenti, Fogli e Presentazioni verificano il messaggio di recupero se falliscono entrambi gli archivi locali e confermano che l'utente può esportare una copia DOCX, XLSX o PPTX contenente le modifiche correnti. La cronologia locale è disponibile nei sei editor e Spazio mantiene il proprio archivio IndexedDB con un pannello dedicato; un test nativo copre stima, retention e deduplicazione degli snapshot. Restano i controlli del messaggio UI nei prodotti non Office, browser nativi/macOS, accessibilità e round-trip Office avanzati.
5. **Servizi online:** definire account, archiviazione e sincronizzazione solo dopo aver verificato il flusso locale e la gestione dei conflitti.
6. **Aziende e collaborazione:** permessi, condivisione e modifica simultanea dopo una sincronizzazione affidabile per un solo utente.

PDF resta deliberatamente invariato durante questa sequenza. Non dichiarare una compatibilità completa con Office o Adobe: i limiti sono specifici per formato e sono descritti in `docs/compatibilita-office.md`.
