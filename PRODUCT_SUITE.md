# Piano della suite Studio

## Obiettivo

Costruire applicazioni desktop per Windows e macOS e prodotti accessibili online, destinati a persone, professionisti e piccole imprese. I file sono salvati sul dispositivo per impostazione predefinita. Le funzioni online saranno indicate chiaramente prima che un documento lasci il dispositivo.

La suite comprende Studio Dashboard, PDF, Immagini, Video, Documenti, Fogli, Presentazioni, Social e Spazio. Il progetto desktop Studio PDF è nella radice di questo repository; la demo web ospitata è distribuita separatamente. La compatibilità con i formati esistenti è un requisito di interoperabilità, non una promessa di replica completa di Photoshop, Premiere, Word, Excel, PowerPoint o Acrobat.

## Prodotti e primo perimetro

| Prodotto | Lavoro principale | Primo perimetro verificabile |
|---|---|---|
| Studio Dashboard | Accedere ai prodotti e ai progetti recenti | Hub chiaro che apre ogni strumento disponibile |
| Studio Immagini | Preparare e modificare immagini | Aprire, ritagliare, aggiungere livelli, testo e forme, trasformare oggetti, regolare luce e colore, rimuovere lo sfondo ed esportare PNG/JPEG/WebP |
| Studio Video | Tagliare e assemblare clip | Importare video, immagini e audio, organizzare tracce, tagliare clip, aggiungere titoli e audio, esportare un video |
| Studio Documenti | Scrivere e impaginare documenti | Modificare testo e stili, cercare e sostituire, intestazioni e piè di pagina, tabelle, aprire e salvare DOCX |
| Studio Fogli | Lavorare con dati e formule | Griglia modificabile, formule supportate, selezione celle, formattazione, filtri, grafici e interoperabilità XLSX |
| Studio Presentazioni | Creare e presentare slide | Modificare testo, layout, immagini e forme, presentare a schermo intero, aprire e salvare PPTX |
| Studio Social | Pianificare contenuti social | Calendario editoriale, bozze e organizzazione locale dei contenuti |
| Studio Spazio | Organizzare appunti, attività e calendario | Creare, organizzare e ritrovare elementi in uno spazio personale |
| Studio PDF | Leggere, annotare e organizzare PDF | App desktop locale con OCR, modifiche e immagini; demo web ospitata separatamente |

## Principi condivisi

- Le azioni comuni si devono trovare senza conoscere scorciatoie o termini specialistici.
- Gli oggetti inseriti devono poter essere selezionati, spostati, ridimensionati e rimossi.
- Salvataggio ed esportazione devono mostrare formato, destinazione e risultato.
- Nessuna funzione deve dichiararsi equivalente a un prodotto maturo senza verifiche su file d'uso reale.
- L'elaborazione locale è il comportamento predefinito; le funzioni online dichiarano cosa viene inviato.
- Ogni prodotto avanza per flussi utilizzabili e verificabili, non per schermate dimostrative prive di effetti reali.

## Criteri di uscita di ogni MVP

Ogni MVP deve aprire un file reale, eseguire il flusso principale, permettere di correggere o annullare un'azione e produrre un file esportato riapribile. Formati e limiti non supportati devono essere comunicati chiaramente. Build e installer per Windows e macOS devono essere verificati separatamente sulle rispettive piattaforme prima della distribuzione.

## Stato attuale

- **Studio Dashboard:** hub di accesso agli otto prodotti; restano da ampliare i progetti recenti e la navigazione unificata.
- **Studio Immagini:** editor raster con livelli, pennello, gomma, contagocce, selezione, forme, rimozione dello sfondo ed esportazione PNG/JPEG/WebP/SVG. Il rilevamento dei confini e alcuni strumenti vanno ancora verificati su immagini reali e schermi ad alta densità.
- **Studio Video:** editor locale con progetti portabili, tracce video/immagine/audio, titoli, transizioni ed esportazione MP4/WebM. Assemblaggio, prestazioni e export vanno provati su macchine Windows e macOS; l’ampiezza degli effetti resta inferiore a un editor maturo.
- **Studio Documenti:** editor DOCX/PDF con scrittura, formattazione, ricerca/sostituzione, interlinea, indice, intestazioni/piè di pagina, tabelle e immagini. Il campione DOCX pubblico è stato importato ed esportato in un flusso UI; Word riapre l’export su due pagine Letter con titolo, testo, foto e tabelle leggibili. Le sezioni avanzate e l’impaginazione non sono conservate integralmente e vengono segnalate.
- **Studio Fogli:** griglia XLSX con selezione mouse/tastiera, formule italiane/inglesi e suggerimenti; CERCA.VERT/CERCA.ORIZZ rispettano l’ordine standard degli argomenti e le modalità esatta/approssimata; il motore include inoltre CERCA.X/CONFRONTA.X, funzioni statistiche e finanziarie, oltre a funzioni testuali con celle vuote e Unicode verificate e convertite correttamente nei nomi OOXML. Filtri, formattazione, grafici e tabelle pivot Studio con filtri e conteggio distinto sono presenti. Il campione Microsoft XLSX è stato verificato in Excel: stili tabella e scala colore si mantengono come formattazione statica; pivot, filtri dinamici e altre parti Office non sono round-trip sicuro.
- **Studio Presentazioni:** editor PPTX con oggetti semplici, temi, transizioni, presentazione e supporto OOXML Transitional/Strict. Importa i grafici ad area del campione come SVG statici e conserva il formato 4:3 o le dimensioni originali della slide. PowerPoint apre l’export di confronto; grafici, animazioni, master e parti avanzate restano limitati.
- **Studio Social:** pianificazione locale con calendario editoriale, bozze, profili, campagne, media, risultati, tutorial e controllo ortografico. Pubblicazione diretta e integrazioni con le piattaforme social sono ancora da sviluppare.
- **Studio Spazio:** app desktop della suite con archivio locale specifico, note, attività, calendario, allegati e tutorial.
- **Studio PDF:** app desktop con OCR locale, note, firma, modifica testo e immagini; ora usa bozze locali recuperabili e la cronologia condivisa. La sincronizzazione remota è facoltativa e condivide il PDF completo solo dopo opt-in. La demo web esterna non viene aggiornata da questo repository.

### Fondazioni condivise

- Salvataggio locale IndexedDB con fallback localStorage, migrazione legacy e cronologia recuperabile fino a 20 versioni è integrato in PDF, Documenti, Fogli, Immagini, Presentazioni, Social e Video. Spazio usa un archivio separato.
- Le app web preparano una shell PWA installabile e cache offline delle risorse statiche. I test unitari del service worker passano, ma il caricamento offline reale non è ancora convalidato in questo workspace: Windows AppContainer impedisce al processo Electron di leggere il binario sotto `node_modules/electron/dist` prima che il browser inizi. La prova va eseguita in un runner Windows/browser non isolato.
- Controllo ortografico locale e tutorial accessibili condivisi sono presenti nei prodotti supportati; il controllo usa dizionari browser/sistema e non riscrive automaticamente il contenuto.
- La base di sincronizzazione remota opt-in e il server HTTP self-hosted di riferimento sono presenti nel branch di lavoro: il core copre versioni ETag, conflitti, opt-in, download esplicito, cancellazione remota condizionale con conferma, dati binari e retry pianificati con backoff/Retry-After. PDF, Documenti, Fogli, Immagini, Presentazioni, Video, Social e Spazio hanno un’interfaccia per consultare contenuti online e risolvere conflitti. Le app desktop possono ricordare il token solo dopo una scelta esplicita, cifrandolo con il provider OS tramite Electron `safeStorage`; su Linux il salvataggio si disattiva se il provider non è protetto. Nei browser il token resta in memoria. La cancellazione rimuove solo la copia online se la versione coincide con quella elencata, e lascia la copia locale `local-only` senza ricaricarla. Per Spazio viene sincronizzato un unico snapshot esplicito che include note, attività, eventi, registrazioni e allegati; il suo database locale resta separato. Studio PDF sincronizza il pacchetto completo della bozza, inclusi PDF sorgenti e immagini aggiunte. La demo web ospitata separatamente non è collegata al servizio. Il server applica isolamento per account, rate limit, quote configurabili, scritture e cancellazioni condizionali. La CLI crea e verifica backup locali con manifest SHA-256, ma non li pianifica né cifra. Mancano account gestiti con credenziali per utente e revoca self-service, hosting gestito, cifratura applicativa e storage transazionale condiviso. Il server di riferimento non va esposto direttamente a utenti pubblici; dettagli e rischi residui in [`docs/sync-service-contract.md`](docs/sync-service-contract.md) e [`docs/sync-service-threat-model.md`](docs/sync-service-threat-model.md).
- La suite Node completa passa **125/125 test**. Le prove HTTP includono due archivi locali indipendenti, conflitto con scelta della versione, cancellazione e recupero dopo una disconnessione seguita dalla riapertura del motore. Round-trip UI e verifiche in Microsoft 365 locali sono riusciti per i tre campioni pubblici DOCX/XLSX/PPTX; i limiti sono annotati in [`docs/compatibilita-office.md`](docs/compatibilita-office.md) e [`docs/confronto-roundtrip-office.md`](docs/confronto-roundtrip-office.md). Non viene dichiarata compatibilità completa con Office.

### Distribuzione e prossime tappe

Installer Windows x64/NSIS sono stati generati localmente per gli otto prodotti, ma non firmati né provati su dispositivi puliti. Il packaging macOS resta da eseguire su Mac e deve essere seguito da test nativi e notarizzazione per distribuire pubblicamente. Per la PR #56 la CI è passata da otto workflow duplicati a due: Office (core, Documenti, Fogli, Immagini, Presentazioni, Video e Social) e Spazio. Entrambi i job sono stati bloccati prima degli step; l’annotazione GitHub indica pagamenti dell’account non riusciti o un limite di spesa da aumentare. La CI non ha quindi verificato il codice e potrà ripartire dopo la correzione in Billing & plans. I controlli individuali restano disponibili tramite avvio manuale; il workflow di rilascio non va considerato pubblicazione finché gli artifact non sono disponibili e convalidati.

1. Rilanciare e rendere affidabili i workflow GitHub dopo aver risolto il blocco di fatturazione o budget; mantenere i controlli locali come gate nel frattempo.
2. Eseguire i pacchetti Windows su installazioni pulite e build/test nativi macOS; aggiungere firma, notarizzazione e aggiornamento solo dopo test di installazione/rollback.
3. Ampliare i campioni autorizzati Office e confrontare anche con LibreOffice; estendere i modelli in base alle perdite misurate.
4. Aggiungere account gestiti con credenziali per utente, scadenza/revoca e permessi; convalidare i flussi offline/multi-dispositivo nei client desktop su Windows e macOS e negli altri prodotti. I contratti core ora provano conflitto tra due archivi e ripresa offline contro il server HTTP reale. Il server self-hosted resta escluso dalla distribuzione pubblica finché non è revisionato.
5. Chiudere i flussi MVP più incompleti nei singoli prodotti e ampliare l’accessibilità/usabilità con prove su file e sessioni reali.

