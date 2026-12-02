# Piano della suite Studio

## Obiettivo

Costruire applicazioni desktop per Windows e macOS e prodotti accessibili online, destinati a persone, professionisti e piccole imprese. I file sono salvati sul dispositivo per impostazione predefinita. Le funzioni online saranno indicate chiaramente prima che un documento lasci il dispositivo.

La suite comprende Studio Dashboard e dodici prodotti: PDF, Immagini, Video, Documenti, Fogli, Presentazioni, Social, Spazio, Quick Tools, Meeting Studio, Design Studio e Audio Studio. I quattro prodotti aggiunti alla roadmap hanno ora prototipi desktop/PWA compilabili in locale; restano da verificare nei flussi reali e da distribuire online o come installer. Il progetto desktop Studio PDF è nella radice di questo repository; la demo web ospitata è distribuita separatamente. La compatibilità con i formati esistenti è un requisito di interoperabilità, non una promessa di replica completa di Photoshop, Premiere, Word, Excel, PowerPoint o Acrobat.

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
| Studio Spazio | Organizzare lavoro e informazioni personali o di piccoli team | To-do, calendario, bacheca Kanban, note e promemoria, tempo tracciato, Gantt semplificato e gestione di piccoli progetti |
| Studio PDF | Leggere, annotare e organizzare PDF | App desktop locale con OCR, note, firma e livelli sovrapposti per testo/immagini; il testo preesistente non è ancora modificabile come oggetto PDF nativo |
| **Quick Tools** · priorità 8/10 · prototipo locale | Risolvere operazioni quotidiane veloci | QR 1–4-L e Code 39, percentuali/IVA/sconti, giorni lavorativi, link UTM, password, colori HEX/RGB/HSL, screenshot/registrazione via browser e diagrammi SVG |
| **Meeting Studio** · priorità 8/10 · prototipo locale | Trasformare riunioni in risultati condivisibili | Registrazione microfono, dettatura browser con consenso, verbali modificabili, suggerimenti deterministici di azioni/decisioni, email di follow-up ed export Markdown |
| **Design Studio** · priorità 8/10 · prototipo locale | Creare materiali grafici pronti per la comunicazione | Template post, flyer, banner/copertine, biglietti da visita e infografiche; testo/forme/immagini, brand kit, firma HTML, export SVG/PNG |
| **Audio Studio** · priorità 7/10 · prototipo locale | Registrare e rifinire audio | Registrazione, import, taglio e unione di clip, filtro passa-alto basilare, normalizzazione, export WAV, dettatura browser e sintesi con voci installate |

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

- **Studio Dashboard:** hub privato con accesso web a tutti i dodici prodotti. I percorsi di Quick Tools, Design Studio, Audio Studio e Meeting Studio sono stati pubblicati e collegati; la copia HTML nel repository è allineata alla dashboard ospitata, che viene distribuita separatamente con Sites. Il core offre `listSuiteRecent()` con soli metadati per le app che condividono la stessa origine browser; il catalogo non attraversa origini o profili desktop separati.
- **Studio Immagini:** editor raster con livelli, pennello, gomma, contagocce, selezione, forme, rimozione dello sfondo ed esportazione PNG/JPEG/WebP/SVG. I test unitari coprono le dieci forme, riempimento/contorno e mappatura del contagocce con zoom e DPR; lo smoke Electron verifica tela nuova, forma, colore campionato ed export SVG. Restano da verificare altri flussi visivi su immagini reali e dispositivi ad alta densità.
- **Studio Video:** editor locale con progetti portabili, tracce video/immagine/audio, titoli, transizioni ed esportazione MP4/WebM. Uno smoke UI Electron verifica import audio, creazione della traccia e controllo del volume; assemblaggio, prestazioni e export vanno provati su macchine Windows e macOS. L’ampiezza degli effetti resta inferiore a un editor maturo.
- **Studio Documenti:** editor DOCX/PDF con scrittura, formattazione, ricerca/sostituzione, interlinea, indice, intestazioni/piè di pagina, tabelle e immagini. Il campione DOCX pubblico è stato importato ed esportato in un flusso UI; Word riapre l’export su due pagine Letter con titolo, testo, foto e tabelle leggibili. Le sezioni avanzate e l’impaginazione non sono conservate integralmente e vengono segnalate.
- **Studio Fogli:** griglia XLSX con selezione mouse/tastiera, formule italiane/inglesi e suggerimenti; CERCA supporta la ricerca vettoriale approssimata, CERCA.VERT/CERCA.ORIZZ rispettano l’ordine standard degli argomenti e le modalità esatta/approssimata. CERCA.X/CONFRONTA.X e CONFRONTA supportano modalità di ricerca, caratteri jolly e intervalli approssimati; INDICE valida gli indici e gestisce riferimenti a una o due dimensioni. SOMMA/CONTA/MAX/MIN.PIÙ.SE rifiutano intervalli di dimensioni diverse; MEDIA.PIÙ.SE calcola la media dopo più criteri. MATR.SOMMA.PRODOTTO valida forma e dimensione degli intervalli e considera zero le voci non numeriche. CONTA.NUMERI ignora gli errori, CONTA.VALORI li conta come contenuti e CONTA.VUOTE include celle vuote e formule che restituiscono testo vuoto. Il motore include funzioni statistiche e finanziarie, `VAL.PARI`/`VAL.DISPARI` e funzioni testuali con celle vuote e Unicode convertite nei nomi OOXML. Filtri, formattazione, grafici e tabelle pivot Studio con filtri e conteggio distinto sono presenti. La forma matriciale legacy di CERCA e gli array dinamici di INDICE non sono supportati. Il campione Microsoft XLSX è stato verificato in Excel: stili tabella e scala colore si mantengono come formattazione statica; pivot, filtri dinamici e altre parti Office non sono round-trip sicuro.
- **Studio Presentazioni:** editor PPTX con oggetti semplici, temi, transizioni, presentazione e supporto OOXML Transitional/Strict. Importa i grafici ad area del campione come SVG statici e conserva il formato 4:3 o le dimensioni originali della slide. PowerPoint apre l’export di confronto; grafici, animazioni, master e parti avanzate restano limitati.
- **Studio Social:** pianificazione locale con calendario editoriale, bozze, profili, campagne, media, risultati, tutorial e controllo ortografico. Uno smoke UI Electron verifica il nome del workspace, la creazione e il salvataggio locale di un post pianificato e la sua presenza nel calendario. Pubblicazione diretta e integrazioni con le piattaforme social sono ancora da sviluppare.
- **Studio Spazio:** app desktop della suite con archivio locale specifico, note, attività, calendario, allegati, progetti, bacheca Kanban, timer e Gantt semplificato, oltre al tutorial. La migrazione aggiunge i nuovi archivi senza sostituire i dati precedenti; backup e snapshot legacy vengono accettati.
- **Studio PDF:** app desktop con OCR locale, note, firma e livelli sovrapposti per testo e immagini; il testo già presente nel PDF non è ancora modificabile come oggetto nativo e gli overlay possono coprire lo sfondo. Usa bozze locali recuperabili e cronologia condivisa. La sincronizzazione remota è facoltativa e condivide il PDF completo solo dopo opt-in. La demo web esterna non viene aggiornata da questo repository.

### Nuovi prodotti e stato

I quattro prodotti ampliano la suite e dispongono di prototipi locali compilabili, collegati alla dashboard web privata. Non hanno ancora installer distribuiti o flussi convalidati su dispositivi reali. La priorità indica il valore iniziale stimato su una scala da 1 a 10.

| Prodotto | Priorità | Complessità | Valore iniziale | Flusso presente | Prossimo passo |
|---|---:|---|---|---|---|
| Quick Tools | 8/10 | Bassa-media | Alto e trasversale | Otto utility, PWA e desktop | Convalidare i QR/barcode e i flussi di cattura; valutare QR standard più ampi |
| Design Studio | 8/10 | Media | Alto per utenti e aziende | Template SVG, oggetti trascinabili, immagini, brand kit, firma HTML | Verificare export PNG/SVG, accessibilità e progetti con immagini grandi |
| Meeting Studio | 8/10 | Alta | Alto per team | Registrazione, note, verbali, archivio, follow-up, dettatura opt-in | Convalidare registrazione browser, gestione consenso e dettatura su dispositivi supportati |
| Audio Studio | 7/10 | Alta | Medio-alto | Record/import, taglio, sequenza, normalizzazione, WAV, dettatura e TTS | Convalidare qualità audio e memoria; valutare codec e denoise più evoluti |

Ordine raccomandato: convalidare Quick Tools, poi Design Studio come estensione visiva riutilizzabile, Audio Studio per consolidare la pipeline media e Meeting Studio dopo la convalida di trascrizione, privacy e flussi di consenso. Il lavoro su Spazio procede in parallelo e riutilizza le funzioni già presenti.

### Fondazioni condivise

- Salvataggio locale IndexedDB con fallback localStorage, migrazione legacy e cronologia recuperabile fino a 20 versioni è integrato in PDF, Documenti, Fogli, Immagini, Presentazioni, Social e Video. Spazio usa un archivio separato. `listSuiteRecent()` prepara un catalogo di metadati multi-prodotto entro la stessa origine browser, senza leggere contenuti o collegare origini distinte. Lo smoke IndexedDB reale configurato nella CI verifica due bozze di prodotti diversi anche dopo il ricaricamento del renderer; il check GitHub resta bloccato dall’account e non è ancora stato eseguito.
- Le app web preparano una shell PWA installabile e cache offline delle risorse statiche. I test unitari del service worker passano, ma il caricamento offline reale non è ancora convalidato in questo workspace: Windows AppContainer impedisce al processo Electron di leggere il binario sotto `node_modules/electron/dist` prima che il browser inizi. La prova va eseguita in un runner Windows/browser non isolato.
- Controllo ortografico locale e tutorial accessibili condivisi sono presenti nei prodotti supportati; il controllo usa dizionari browser/sistema e non riscrive automaticamente il contenuto.
- La base di sincronizzazione remota opt-in e il server HTTP self-hosted di riferimento sono presenti nel branch di lavoro: il core copre versioni ETag, conflitti, download esplicito, cancellazione condizionale, payload binari e retry con backoff. Gli otto prodotti offrono l’interfaccia per collegarsi e risolvere conflitti. Le app desktop ricordano il token solo su scelta esplicita tramite `safeStorage`; nei browser resta in memoria. Le credenziali emesse dall’amministratore scadono entro 366 giorni, si possono revocare subito e limitare per operazione e prodotto; il server salva soltanto il loro hash. I token statici precedenti restano compatibili. Non ci sono ancora login, recupero password o autogestione dell’account. La sync conserva l’opt-in e i dati locali; i dettagli sono in [`docs/sync-service-contract.md`](docs/sync-service-contract.md) e [`docs/sync-service-threat-model.md`](docs/sync-service-threat-model.md). Il server resta un riferimento self-hosted e non va esposto a utenti pubblici; hosting gestito, cifratura applicativa e storage transazionale condiviso mancano.
- La suite Node completa contiene **145 test**: in questo workspace ne passano 136; nove test d'integrazione HTTP/loopback sono bloccati da Windows AppContainer (connect EACCES) e vanno rilanciati in un runner con accesso a localhost. Le prove HTTP includono due archivi locali indipendenti, conflitto, eliminazione condizionale, ripresa offline dopo riavvio e scadenza/revoca persistente delle credenziali con permessi. I test Spazio verificano compatibilità di backup legacy, stati Kanban, timer e posizionamento Gantt; la build desktop passa. Lo smoke UI Electron aggiornato copre progetto, bacheca, sessione di tempo e calendario ma resta da eseguire in CI. I test Fogli coprono CERCA vettoriale, MEDIA.PIÙ.SE, intervalli coerenti per formule multi-criterio, MATR.SOMMA.PRODOTTO, conteggi con valori di errore, CONFRONTA, INDICE, VAL.PARI/VAL.DISPARI e conversione italiana/OOXML. Studio Immagini copre il riconoscimento e la normalizzazione dei formati, la sanitizzazione SVG, il ritaglio, le dieci forme e le coordinate del contagocce. I round-trip UI e le verifiche in Microsoft 365 locali sono riusciti per i tre campioni DOCX/XLSX/PPTX; i limiti sono annotati in [`docs/compatibilita-office.md`](docs/compatibilita-office.md) e [`docs/confronto-roundtrip-office.md`](docs/confronto-roundtrip-office.md). Non viene dichiarata compatibilità completa con Office.

### Distribuzione e prossime tappe

Installer Windows x64/NSIS sono stati generati localmente per gli otto prodotti esistenti, ma non firmati né provati su dispositivi puliti. Quick Tools, Design Studio, Audio Studio e Meeting Studio hanno build del renderer/main desktop riuscite in locale e demo private collegate alla dashboard; i loro installer non sono ancora generati o convalidati e i flussi UI non sono stati verificati. Il packaging macOS resta da eseguire su Mac e deve essere seguito da test nativi e notarizzazione per distribuire pubblicamente. Per la PR #56 la CI è stata bloccata prima degli step per limiti di billing dell’account, quindi non ha verificato il codice e potrà ripartire dopo la correzione in Billing & plans. I controlli individuali restano disponibili tramite avvio manuale; il workflow di rilascio non va considerato pubblicazione finché gli artifact non sono disponibili e convalidati.

1. Rilanciare e rendere affidabili i workflow GitHub dopo aver risolto il blocco di fatturazione o budget; mantenere i controlli locali come gate nel frattempo.
2. Eseguire i pacchetti Windows su installazioni pulite e build/test nativi macOS; aggiungere firma, notarizzazione e aggiornamento solo dopo test di installazione/rollback.
3. Ampliare i campioni autorizzati Office e confrontare anche con LibreOffice; estendere i modelli in base alle perdite misurate.
4. Convalidare i flussi di accesso, offline e multi-dispositivo tra installazioni Windows e macOS distinte; completare login e gestione self-service solo se richiesti dal modello di distribuzione. L’API self-hosted ora emette credenziali per account con scadenza, revoca persistente e permessi per prodotto/operazione. Il server resta escluso dalla distribuzione pubblica finché non sono completate revisione indipendente, hosting e misure operative.
5. Chiudere i flussi MVP più incompleti nei singoli prodotti, includendo progetti/Kanban/tempo/Gantt in Spazio, e ampliare accessibilità/usabilità con prove su file e sessioni reali.
6. Convalidare i quattro nuovi prototipi su browser e dispositivi reali, preparare gli installer Windows/macOS e verificare i percorsi già collegati alla dashboard privata.

