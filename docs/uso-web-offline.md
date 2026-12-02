# Uso offline della suite web

## Attivazione

Le versioni web di Studio PDF, Documenti, Fogli, Immagini, Social, Presentazioni e Video includono un guscio installabile con cache offline. Anche la dashboard può restare disponibile senza rete. Spazio mantiene il proprio service worker e il proprio flusso offline.

Apri ogni prodotto almeno una volta mentre sei online. Il browser memorizza la pagina iniziale, il manifest e le risorse statiche; le visite successive possono riaprire l’interfaccia anche senza connessione. Per installare un’app sul desktop, usa il comando Installa o Crea collegamento dal menu del browser quando viene offerto.

Il browser permette il service worker solo su HTTPS o su un indirizzo locale di sviluppo come `localhost`. L’app desktop Electron continua a usare il proprio archivio locale e non registra il service worker web.

## Dati e limiti

- Nei campi di scrittura il controllo ortografico viene richiesto al browser o al sistema operativo con lingua italiana. Le parole segnalate e i suggerimenti dipendono dal dizionario installato e dalle impostazioni del dispositivo; il controllo non riscrive automaticamente il testo.
- Nelle app desktop Electron, macOS usa il correttore nativo; Windows e Linux selezionano i dizionari italiani disponibili e mostrano i suggerimenti nel menu contestuale. Se manca il dizionario Hunspell locale, Electron può scaricarlo dal CDN Chromium: il testo digitato non viene inviato, ma il download iniziale richiede la rete. Se il dispositivo resta offline prima che il dizionario sia disponibile, i suggerimenti possono non comparire.
- Documenti e bozze restano nel profilo del browser che li ha creati. Non vengono sincronizzati tra dispositivi o browser.
- La cache contiene la pagina e le risorse statiche della stessa app. I file dell’utente e le esportazioni restano sotto il controllo dell’app e non vengono aggiunti alla cache web.
- Dopo un aggiornamento, apri il prodotto online una volta per scaricare le nuove risorse. Se la rete manca, il browser userà la versione già memorizzata.
- La dashboard può aprirsi offline, ma i collegamenti ai prodotti e i servizi social richiedono rete se il relativo prodotto non è già stato installato e caricato.
- Accessi, sincronizzazione remota, pubblicazione sui social e collaborazione non fanno parte di questa cache locale.

La cache offline e i dati salvati sono separati per prodotto e per ambito del sito. Cancellare i dati del sito dal browser rimuove sia la cache sia le bozze locali.

