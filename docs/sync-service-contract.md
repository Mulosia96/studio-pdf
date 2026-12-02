# Sincronizzazione Studio: contratto e server di riferimento

## Stato

Questa è una prima fondazione tecnica per bozze multi-dispositivo. Il core espone `@studio/core/draft-sync` e `@studio/core/draft-sync-ui`; il server self-hosted è disponibile in `services/studio-sync-server`. L'interfaccia di sync è integrata in Studio PDF, Documenti, Fogli, Immagini, Presentazioni, Video, Social e Spazio. I prodotti sincronizzano bozze; Spazio sincronizza un singolo snapshot dell'intero archivio. In ogni app si può collegare un server self-hosted con URL e token, abilitare il contenuto corrente, sincronizzare i contenuti abilitati, elencare/scaricare copie online e risolvere conflitti. Il sorgente dell'app desktop Studio PDF è nella radice del repository; la demo web ospitata separatamente non è collegata. L’interfaccia non include login, registrazione, recupero password o inviti. Un amministratore self-hosted può invece emettere token per account con scadenza e permessi, e revocarli subito. Le app continuano a salvare in locale e i dati restano `local-only` finché l'utente non li abilita esplicitamente.

Studio PDF salva una bozza serializzabile che comprende i byte dei PDF sorgenti, l'ordine e la rotazione delle pagine, note, firme, modifiche al testo e immagini inserite. Il token del server resta in memoria; il caricamento del documento corrente è un'azione esplicita e può sostituire la bozza aperta solo dopo una conferma. La sync invia l'intero documento e può quindi trasferire informazioni riservate: la connessione resta disattivata finché l'utente non configura e abilita un server.

Le app desktop possono ricordare il token solo con l’opzione esplicita nell’interfaccia. Electron `safeStorage` asincrono cifra il token tramite il provider del sistema operativo e lo associa all’indirizzo del server; il browser web mantiene il token solo in memoria. Su Linux il salvataggio viene disabilitato se il provider selezionato è `basic_text` o non può essere verificato. Il token amministrativo, configurato separatamente, può creare o revocare credenziali: va conservato come segreto operativo e non inserito nelle app. I token utente emessi dal server scadono, si possono revocare subito e non vengono salvati in chiaro: il registro contiene solo SHA-256. La UI non gestisce identità o rinnovi, quindi l’amministratore deve fornire un nuovo token dopo la scadenza.

In Studio Spazio l'opt-in carica l'intero workspace: appunti, attività, progetti, sessioni di tempo, eventi, registrazioni audio, allegati e nome del profilo. Il workspace remoto può sostituire i dati del dispositivo solo dopo una conferma; prima viene tentato un salvataggio nella cronologia locale. La sincronizzazione usa un archivio snapshot separato, lasciando intatto il database principale di Spazio. Le snapshot precedenti prive di progetti e sessioni sono ancora accettate e vengono normalizzate con gli archivi nuovi vuoti.

## Modello di sincronizzazione

- L'opt-in è per singola bozza. Una bozza locale non viene caricata senza attivazione esplicita; l'interfaccia consente anche di eliminare esplicitamente la copia online con conferma e versione ETag, mantenendo la bozza sul dispositivo.
- Dopo l'opt-in, un salvataggio locale porta una versione già sincronizzata allo stato `pending`.
- `syncDocument(id)` e `syncAll()` sono chiamate esplicite. Dopo un errore temporaneo, il core pianifica un retry con backoff esponenziale (da 1 secondo fino a 5 minuti), usando `Retry-After` quando presente e applicando un minimo di 250 ms.
- Il timer esiste solo durante la vita del processo; `resumePendingRetries()` ripianifica le bozze `pending` dopo un riavvio e `stopRetryScheduler()` cancella i timer in modo pulito. Nelle app collegate, la connessione riprende i contenuti pendenti e gli aggiornamenti locali abilitati partono con un breve debounce. Il comando per sincronizzare tutto scarica prima le modifiche locali in attesa.
- Errori di rete, HTTP 408/425/429 e HTTP 5xx restano `pending`; gli altri HTTP 4xx diventano `error` e non vengono ritentati. Una modifica locale o un nuovo `enableSync(id)` rimette in coda la bozza. I conflitti richiedono una scelta esplicita.
- Le scritture remote usano `If-None-Match: *` per la creazione e `If-Match` per gli aggiornamenti. La cancellazione online usa `If-Match` con la versione mostrata nell'elenco; una versione concorrente produce un conflitto e non elimina la bozza aggiornata. Dopo una cancellazione riuscita, l'eventuale copia locale resta `local-only` e non viene ricaricata automaticamente. Il server risponde `409 version_conflict` in caso di versione concorrente.
- Se cambiano sia la copia locale sia quella remota, il motore marca la bozza `conflict` e non sovrascrive i contenuti. `resolveConflict(id, 'keep-local')` e `resolveConflict(id, 'keep-remote')` consentono al chiamante di scegliere.
- Una bozza remota non viene importata automaticamente: `downloadRemote(id)` la scarica solo se non esiste una bozza locale; per sovrascrivere occorre passare `overwrite: true`.
- I payload supportano JSON e valori comuni come Blob/File, ArrayBuffer, typed array, Date, Map e Set.

## Server self-hosted

Requisiti: Node.js 22.12 o successivo. Il server usa solo moduli Node e salva i record JSON nella cartella dati configurata.

In PowerShell, genera un token casuale e avvia il server dalla radice del repository:

```powershell
$token = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
$env:STUDIO_SYNC_TOKENS = (@{ $token = 'account-demo' } | ConvertTo-Json -Compress)
$adminToken = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
$env:STUDIO_SYNC_ADMIN_TOKEN = $adminToken
$env:STUDIO_SYNC_DATA_DIR = 'C:\studio-sync-data'
$env:STUDIO_SYNC_ALLOWED_ORIGINS = 'https://studio.example.com'
node services/studio-sync-server/src/server.js
```

Su macOS/Linux, imposta le stesse variabili in ambiente prima di eseguire `node services/studio-sync-server/src/server.js`. `STUDIO_SYNC_TOKENS` resta compatibile con l'oggetto JSON che associa token a ID account. I valori possono essere stringhe legacy oppure oggetti con `accountId`, `permissions`, `products` ed `expiresAt`; la stringa legacy concede tutti i permessi e non scade. `STUDIO_SYNC_ADMIN_TOKEN` deve essere casuale e avere almeno 32 caratteri. Non salvare i token nel repository o nei log. Le variabili opzionali `STUDIO_SYNC_HOST` e `STUDIO_SYNC_PORT` impostano bind e porta; il default è `127.0.0.1:8787`.

Per il solo sviluppo locale, il client consente HTTP su `localhost`, `127.0.0.1` e `::1`. Fuori dal loopback il client richiede HTTPS. Il server non termina TLS: in un ambiente remoto va posto dietro un reverse proxy HTTPS e configurato con origini browser esplicite.

### Endpoint v1

Tutte le chiamate, tranne `GET /healthz`, richiedono `Authorization: Bearer <token>`.

| Metodo e percorso | Comportamento |
| --- | --- |
| `GET /healthz` | Stato del processo, senza autenticazione. |
| `GET /v1/drafts?product=<id>` | Elenco delle ultime 200 bozze dell'account e del prodotto; non restituisce i contenuti. |
| `GET /v1/drafts/<product>/<documentId>` | Legge una bozza e restituisce la versione nell'header `ETag`. |
| `PUT /v1/drafts/<product>/<documentId>` | Crea con `If-None-Match: *` o aggiorna con `If-Match: "<versione>"`. Il body JSON contiene `title` e `content`. |
| `DELETE /v1/drafts/<product>/<documentId>` | Cancella in modo permanente una bozza solo con `If-Match` uguale all'ETag corrente. |
| `GET /v1/session` | Restituisce account, permessi, prodotti consentiti e scadenza del token autenticato. |
| `GET /v1/admin/credentials` | Elenca metadati delle credenziali; richiede il token amministrativo. I token non sono restituiti. |
| `POST /v1/admin/credentials` | Emette una credenziale; richiede `accountId`, `permissions`, `expiresAt` e, facoltativamente, `products`. Il token in chiaro compare solo nella risposta di creazione. |
| `DELETE /v1/admin/credentials/<id>` | Revoca subito la credenziale e salva la revoca; richiede il token amministrativo. |

Le credenziali emesse hanno una durata futura obbligatoria, fino a 366 giorni. `permissions` accetta `drafts:read`, `drafts:write` e `drafts:delete`; `products`, se fornito, limita gli identificativi prodotto. Un permesso mancante o un prodotto fuori allowlist restituisce HTTP 403; token scaduti o revocati restituiscono HTTP 401. L’amministratore crea il token una sola volta e deve consegnarlo all’utente con un canale protetto. Il file `credentials.json` nel data directory contiene hash dei token e metadati, non i token in chiaro. Le credenziali persistono ai riavvii. Le revoche e le nuove credenziali sono applicate senza riavviare il processo. La chiave amministrativa resta statica nell'ambiente del processo: ruotarla richiede la modifica del secret e il riavvio.

Esempio PowerShell per creare un token con accesso di lettura e scrittura a Fogli e Documenti, valido 30 giorni. L’endpoint remoto deve essere servito dietro HTTPS; `http://127.0.0.1:8787` è utile solo nello sviluppo locale.

```powershell
$serviceUrl = 'http://127.0.0.1:8787'
$expiry = [DateTimeOffset]::UtcNow.AddDays(30).ToString('o')
$payload = @{
  accountId = 'utente-01'
  permissions = @('drafts:read', 'drafts:write')
  products = @('fogli', 'documenti')
  expiresAt = $expiry
} | ConvertTo-Json -Compress
$issued = Invoke-RestMethod -Uri "$serviceUrl/v1/admin/credentials" -Method Post `
  -Headers @{ Authorization = "Bearer $env:STUDIO_SYNC_ADMIN_TOKEN" } `
  -ContentType 'application/json' -Body $payload
$issued.credential
# Copia il valore una sola volta e consegnalo all’utente tramite un canale protetto.
$issued.token

# Per revocarlo immediatamente:
Invoke-RestMethod -Uri "$serviceUrl/v1/admin/credentials/$($issued.credential.id)" -Method Delete `
  -Headers @{ Authorization = "Bearer $env:STUDIO_SYNC_ADMIN_TOKEN" }
```

I default sono 25 MiB per richiesta, 200 bozze e 512 MiB complessivi per account, oltre a 600 richieste al minuto per account. I limiti sono configurabili con `STUDIO_SYNC_MAX_BODY_BYTES`, `STUDIO_SYNC_MAX_DRAFTS_PER_ACCOUNT`, `STUDIO_SYNC_MAX_ACCOUNT_BYTES` e `STUDIO_SYNC_MAX_REQUESTS_PER_MINUTE`; ogni valore deve essere intero e rispettare i minimi verificati all'avvio, altrimenti il server non parte. I limiti di richiesta o account restituiscono HTTP 413. Il rate limit restituisce HTTP 429 con `Retry-After` e header `X-RateLimit-*`; `/healthz` non consuma la quota. Il server applica CORS solo alle origini allowlist, limita gli identificativi e usa nomi file derivati da hash. I conflitti restituiscono HTTP 409; `PUT` e `DELETE` senza precondizione restituiscono HTTP 428. Quote, rate limit e lock sono per processo; non coordinano istanze multiple.

La cancellazione è immediata e non usa un cestino. Eventuali copie nei backup restano presenti fino alla scadenza della retention del backup.

### Backup verificabili e ripristino

Il server non pianifica backup automatici. Prima di creare o ripristinare una copia, arrestare il processo. Gli strumenti inclusi copiano solo il datastore JSON, producono un manifest con dimensioni e SHA-256 e verificano l'integrità prima del ripristino. Questi digest rilevano corruzioni accidentali, ma non autenticano un archivio contro chi può modificare anche il manifest. Le cartelle di origine e destinazione devono essere separate; il ripristino richiede una nuova destinazione e non sovrascrive i dati esistenti. I percorsi del manifest sono convalidati per impedire scritture fuori dalla cartella dati.

```powershell
node services/studio-sync-server/src/backup.js create C:\studio-sync-data D:\studio-sync-backups\studio-2026-12-02
node services/studio-sync-server/src/backup.js restore D:\studio-sync-backups\studio-2026-12-02 C:\studio-sync-restore-test
```

Su macOS/Linux si usa lo stesso comando Node con percorsi nativi. Archiviare i backup su un volume protetto e cifrato dal sistema operativo; il formato generato non cifra i dati. Conservare la configurazione dei token in un archivio separato e protetto, senza inserirla nel backup o nei log. Dopo un ripristino, avviare il server sulla nuova cartella e controllare `/healthz` e la lettura autenticata di alcune bozze. Pianificare e provare periodicamente creazione, retention e ripristino tramite gli strumenti operativi dell'host.

## Limiti e requisiti prima di un servizio pubblico

Il server è un riferimento self-hosted a singolo processo, non un servizio cloud pronto per produzione. Applica rate limit per processo, quote per account, cancellazione condizionale, emissione/revoca amministrativa delle credenziali e backup manuali verificabili, ma non offre provider di identità/login UI, revoca self-service dell’utente, rotazione automatica dei segreti, pianificazione o retention dei backup, replica multi-processo o database, cifratura applicativa end-to-end, audit log, recovery automatico o monitoraggio operativo. I file e i backup sono in chiaro; cifrare i volumi con strumenti del sistema ospite e terminare TLS sul proxy. Le quote sono controlli di base, non sostituiscono un servizio di identità né una revisione di sicurezza.

Prima di esporre il servizio a utenti reali occorrono revisione indipendente, un provider di identità e interfaccia di accesso, gestione sicura delle sessioni e dei segreti, protezione da abuso, storage transazionale scalabile, backup/ripristino provati, politiche di retention e test di carico. L’API self-hosted supporta credenziali con scadenza, revoca e permessi, ma non è un provider di identità: l’amministratore distribuisce i token manualmente e il segreto amministrativo non ha rotazione API. Non inserire dati riservati né esporre il server a Internet. Il threat model e i rischi residui sono descritti in [`sync-service-threat-model.md`](sync-service-threat-model.md). Restano hosting gestito e test desktop su dispositivi Windows/macOS distinti. La demo web Studio PDF è un sito separato e non condivide automaticamente le bozze dell'app desktop.

## Test

```powershell
node --test packages/studio-core/test/draft-sync.test.js packages/studio-core/test/local-draft-store.test.js services/studio-sync-server/test/*.test.js
```

I test includono round-trip HTTP reali in loopback tra motore, adapter e server temporaneo: due archivi locali indipendenti si scaricano la stessa bozza, generano un conflitto concorrente e ne scelgono la versione; un secondo flusso va offline, resta pendente e viene ripreso da un nuovo motore dopo la riconnessione. I test credenziali coprono emissione, permessi/prodotti, scadenza, revoca immediata e persistenza dopo il riavvio. Restano da verificare i flussi desktop nativi su dispositivi Windows e macOS distinti. La suite copre inoltre isolamento account, CORS, ETag, cancellazione, payload binari e comportamento locale-only.
