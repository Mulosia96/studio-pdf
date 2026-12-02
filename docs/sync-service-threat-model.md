# Threat model del server Studio Sync di riferimento

## Stato e confine

Il server in `services/studio-sync-server` è un prototipo self-hosted per sviluppare il protocollo. Le app desktop e web dispongono di un’interfaccia sync opt-in e continuano a salvare i contenuti in locale per impostazione predefinita. Non va esposto direttamente a Internet né usato per documenti reali senza un servizio di identità, una revisione indipendente e le misure operative elencate sotto.

Il confine previsto è: app web o desktop → HTTPS terminato da un reverse proxy → processo Node singolo → file JSON nella cartella dati. Il token bearer mappa ogni richiesta a un account. Il CORS limita le origini browser configurate, ma non autentica un client: gli strumenti non-browser non sono vincolati dal CORS. Il server e l'amministratore del sistema ospite possono leggere i contenuti in chiaro.

## Dati e operazioni da proteggere

- Contenuti e titoli delle bozze, inclusi eventuali file binari serializzati.
- Token di accesso e associazione token/account.
- Isolamento dei record tra account.
- Disponibilità e integrità del catalogo, delle scritture e delle cancellazioni.
- Copie conservate nei backup dopo la cancellazione di un record attivo.

## Attori considerati

- Persona proprietaria di un token valido.
- Chiunque entri in possesso di quel token, per errore, malware, log o codice client compromesso.
- Client non autenticato che raggiunge il proxy o il server.
- Amministratore o processo compromesso sul sistema che ospita i file.
- Processo concorrente o deploy multi-instance che non condivide i lock in memoria.

## Controlli presenti

- Token bearer di almeno 32 caratteri; i token utente emessi dal servizio sono casuali, memorizzati come hash SHA-256 e confrontati tramite lookup dell'hash. Le credenziali emesse hanno scadenza obbligatoria e sono revocabili dall’amministratore senza riavvio.
- Permessi distinti di lettura/scrittura/cancellazione e allowlist facoltativa dei prodotti; il server verifica entrambi a ogni richiesta.
- API di amministrazione separata protetta da un segreto dedicato, con creazione una tantum dei token, elenco di soli metadati e revoca persistita in `credentials.json`.
- Identificativi validati e percorsi dei file derivati da hash di account, prodotto e documento.
- Allowlist CORS esplicita, limiti sul corpo, quote configurabili per account e risposte `no-store`.
- Scritture condizionali ETag, serializzazione per account nel processo, per ridurre conflitti e superamento concorrente delle quote.
- Cancellazione permanente solo con `If-Match` della versione corrente.
- Stato local-only nei client: nessun documento viene caricato senza opt-in esplicito.
- I client Electron possono ricordare il token solo dopo aver selezionato l’opzione. Lo cifrano con `safeStorage` asincrono nel portachiavi supportato dal sistema; su Linux rifiutano il backend `basic_text`. Il browser web mantiene il token solo in memoria.

## Rischi residui

| Scenario | Controllo attuale | Rischio che resta |
| --- | --- | --- |
| Token utente copiato o intercettato | HTTPS richiesto dal client fuori dal loopback; token utente casuali, hash a riposo, scadenza massima di 366 giorni, revoca immediata e permessi limitabili | Chi ruba un token valido può usarlo fino alla revoca o alla scadenza. La UI non avvisa automaticamente l’utente né rinnova i token. I token statici legacy possono non avere scadenza. |
| Segreto amministrativo esposto | API amministrativa distinta; confronto in tempo costante; segreto non restituito dal server | Il segreto può emettere e revocare ogni credenziale. Non esiste rotazione tramite API o rate limit dedicato; ruotarlo richiede aggiornare l’ambiente e riavviare il processo. Chi controlla il data directory può alterare l’archivio hash. |
| Origine browser non autorizzata | CORS allowlist | CORS non blocca `curl`, malware o altre app native. L'autorizzazione dipende solo dal token. |
| Lettura dei dati dal disco o da un backup | Nessuno sul contenuto JSON | I dati sono in chiaro. Servono cifratura del volume e backup protetti dall'ambiente ospite. |
| Saturazione con molte richieste | Body massimo, quote per account e limite di 600 richieste/minuto per account | Il contatore vale per una singola istanza e non limita richieste non autenticate; non protegge da attacchi distribuiti o più processi. Le quote dati scandiscono i file e richiedono un archivio condiviso per scalare. |
| Due processi scrivono lo stesso account | Lock e quote serializzate nel processo | Il lock è in memoria: più processi o istanze possono sovrascrivere o superare le quote. Usare un solo processo finché non viene adottato storage transazionale condiviso. |
| Cancellazione seguita da recupero da backup | Delete condizionale e permanente nell'archivio attivo | Le copie storiche restano nei backup fino alla loro retention. La cancellazione verificabile dai backup non è automatizzata. |
| XSS nel client o codice eseguito nello stesso account | Il token non viene scritto in `localStorage` o nei log. La desktop app lo ricorda soltanto su scelta esplicita, cifrato dal provider OS; il browser lo mantiene in memoria. | Un renderer compromesso può leggere il token mentre l’app è connessa. Windows protegge dagli altri account ma non da altri processi dello stesso utente; macOS e Linux dipendono da Keychain/Secret Service e dalla firma e configurazione del sistema. Non esiste login UI o revoca self-service dell’utente. |
| Perdita o corruzione del disco | CLI per snapshot con SHA-256 e verifica prima del ripristino | Il manifest non è firmato; non protegge da modifiche intenzionali di dati e digest. Non esistono pianificazione, cifratura propria, retention, replica, allarmi o ripristino automatico; i backup devono essere custoditi e provati manualmente. |

## Condizioni minime prima dell'uso reale

1. Integrare un provider di identità e sessioni per login/recupero account; le credenziali self-hosted emesse dall’amministratore hanno già scadenza, revoca e autorizzazioni per prodotto/operazione. Verificare il provider sicuro del sistema nelle distribuzioni Windows, macOS e Linux.
2. Terminare TLS davanti al server, redigere gli header `Authorization` dai log, limitare rete e origini e applicare rate limit.
3. Definire quote e limiti coerenti con i formati, con metriche e risposte chiare per gli utenti.
4. Sostituire i lock locali con un datastore transazionale prima di scalare oltre un singolo processo.
5. Pianificare backup cifrati con retention, test periodici di ripristino e policy di cancellazione che includa i backup; il server include solo i comandi locali per creare e verificare una copia.
6. Svolgere revisione di sicurezza e test d'abuso, poi provare consenso per documento, retry, download, cancellazione e conflitti in sessioni reali.

Fino al completamento di questi punti, il server resta uno strumento di sviluppo locale/self-hosted e non un endpoint per clienti o documenti riservati.
