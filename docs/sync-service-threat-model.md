# Threat model del server Studio Sync di riferimento

## Stato e confine

Il server in `services/studio-sync-server` è un prototipo self-hosted per sviluppare il protocollo. Le app non lo chiamano e continuano a salvare i contenuti in locale. Non va esposto direttamente a Internet né usato per documenti reali senza un servizio di identità, una revisione indipendente e le misure operative elencate sotto.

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

- Token bearer di almeno 32 caratteri, confrontati in tempo costante; il server restituisce errori generici per token non valido.
- Identificativi validati e percorsi dei file derivati da hash di account, prodotto e documento.
- Allowlist CORS esplicita, limiti sul corpo, quote configurabili per account e risposte `no-store`.
- Scritture condizionali ETag, serializzazione per account nel processo, per ridurre conflitti e superamento concorrente delle quote.
- Cancellazione permanente solo con `If-Match` della versione corrente.
- Stato local-only nei client: nessun documento viene caricato senza opt-in esplicito, non ancora collegato a un'interfaccia.

## Rischi residui

| Scenario | Controllo attuale | Rischio che resta |
| --- | --- | --- |
| Token copiato o intercettato | HTTPS richiesto dal client fuori dal loopback; token non stampato dal server | Token statici senza scadenza, rotazione o revoca self-service. Chi lo possiede ha accesso completo all'account associato. |
| Origine browser non autorizzata | CORS allowlist | CORS non blocca `curl`, malware o altre app native. L'autorizzazione dipende solo dal token. |
| Lettura dei dati dal disco o da un backup | Nessuno sul contenuto JSON | I dati sono in chiaro. Servono cifratura del volume e backup protetti dall'ambiente ospite. |
| Saturazione con molte richieste | Body massimo, quote per account e limite di 600 richieste/minuto per account | Il contatore vale per una singola istanza e non limita richieste non autenticate; non protegge da attacchi distribuiti o più processi. Le quote dati scandiscono i file e richiedono un archivio condiviso per scalare. |
| Due processi scrivono lo stesso account | Lock e quote serializzate nel processo | Il lock è in memoria: più processi o istanze possono sovrascrivere o superare le quote. Usare un solo processo finché non viene adottato storage transazionale condiviso. |
| Cancellazione seguita da recupero da backup | Delete condizionale e permanente nell'archivio attivo | Le copie storiche restano nei backup fino alla loro retention. La cancellazione verificabile dai backup non è automatizzata. |
| XSS nel client | Nessuna UI di sync esiste ancora | Una futura UI non deve conservare token in `localStorage` o inserirli in log; va scelta prima una credenziale adatta a browser e desktop. |
| Perdita o corruzione del disco | CLI per snapshot con SHA-256 e verifica prima del ripristino | Il manifest non è firmato; non protegge da modifiche intenzionali di dati e digest. Non esistono pianificazione, cifratura propria, retention, replica, allarmi o ripristino automatico; i backup devono essere custoditi e provati manualmente. |

## Condizioni minime prima dell'uso reale

1. Definire identità, sessioni, scadenza/revoca credenziali e storage sicuro dei segreti nei client.
2. Terminare TLS davanti al server, redigere gli header `Authorization` dai log, limitare rete e origini e applicare rate limit.
3. Definire quote e limiti coerenti con i formati, con metriche e risposte chiare per gli utenti.
4. Sostituire i lock locali con un datastore transazionale prima di scalare oltre un singolo processo.
5. Pianificare backup cifrati con retention, test periodici di ripristino e policy di cancellazione che includa i backup; il server include solo i comandi locali per creare e verificare una copia.
6. Svolgere revisione di sicurezza e test d'abuso, poi integrare una UI di sync con consenso per documento, stato, retry controllato, download, cancellazione e conflitti.

Fino al completamento di questi punti, il server resta uno strumento di sviluppo locale/self-hosted e non un endpoint per clienti o documenti riservati.
