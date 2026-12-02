# Sincronizzazione Studio: contratto e server di riferimento

## Stato

Questa è una prima fondazione tecnica per bozze multi-dispositivo. Il core espone `@studio/core/draft-sync` e il server self-hosted è disponibile in `services/studio-sync-server`. Non è ancora una funzione collegata all'interfaccia dei prodotti: al momento non ci sono login, registrazione, impostazioni sync, recupero password, inviti o sincronizzazione automatica in background. Le app continuano a salvare in locale e una bozza resta `local-only` finché il chiamante non invoca `enableSync(documentId)`.

## Modello di sincronizzazione

- L'opt-in è per singola bozza. Una bozza locale non viene caricata senza attivazione esplicita.
- Dopo l'opt-in, un salvataggio locale porta una versione già sincronizzata allo stato `pending`.
- `syncDocument(id)` e `syncAll()` sono chiamate esplicite; non è ancora presente una coda persistente con retry automatico.
- Le scritture remote usano `If-None-Match: *` per la creazione e `If-Match` per gli aggiornamenti. Il server risponde `409 version_conflict` in caso di versione concorrente.
- Se cambiano sia la copia locale sia quella remota, il motore marca la bozza `conflict` e non sovrascrive i contenuti. `resolveConflict(id, 'keep-local')` e `resolveConflict(id, 'keep-remote')` consentono al chiamante di scegliere.
- Una bozza remota non viene importata automaticamente: `downloadRemote(id)` la scarica solo se non esiste una bozza locale; per sovrascrivere occorre passare `overwrite: true`.
- I payload supportano JSON e valori comuni come Blob/File, ArrayBuffer, typed array, Date, Map e Set.

## Server self-hosted

Requisiti: Node.js 22.12 o successivo. Il server usa solo moduli Node e salva i record JSON nella cartella dati configurata.

In PowerShell, genera un token casuale e avvia il server dalla radice del repository:

```powershell
$token = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
$env:STUDIO_SYNC_TOKENS = (@{ $token = 'account-demo' } | ConvertTo-Json -Compress)
$env:STUDIO_SYNC_DATA_DIR = 'C:\studio-sync-data'
$env:STUDIO_SYNC_ALLOWED_ORIGINS = 'https://studio.example.com'
node services/studio-sync-server/src/server.js
```

Su macOS/Linux, imposta le stesse variabili in ambiente prima di eseguire `node services/studio-sync-server/src/server.js`. `STUDIO_SYNC_TOKENS` è un oggetto JSON che associa token di almeno 32 caratteri ad account ID, ad esempio `{"<token-random-di-almeno-32-caratteri>":"account-demo"}`. Non salvare i token nel repository o nei log. Le variabili opzionali `STUDIO_SYNC_HOST` e `STUDIO_SYNC_PORT` impostano bind e porta; il default è `127.0.0.1:8787`.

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

I default sono 25 MiB per richiesta, 200 bozze per account e 512 MiB complessivi per account. Il processo consente di cambiarli con `STUDIO_SYNC_MAX_BODY_BYTES`, `STUDIO_SYNC_MAX_DRAFTS_PER_ACCOUNT` e `STUDIO_SYNC_MAX_ACCOUNT_BYTES`; ogni valore deve essere intero e rispettare i minimi verificati all'avvio, altrimenti il server non parte. I limiti di richiesta o account restituiscono HTTP 413. Il server applica CORS solo alle origini allowlist, limita gli identificativi e usa nomi file derivati da hash. I conflitti restituiscono HTTP 409; `PUT` e `DELETE` senza precondizione restituiscono HTTP 428. Le scritture e cancellazioni dello stesso account sono serializzate nel processo.

La cancellazione è immediata e non usa un cestino. Eventuali copie nei backup restano presenti fino alla scadenza della retention del backup.

### Backup e ripristino manuali

Il server non crea backup automatici. Prima di copiare o ripristinare dati, arrestare il processo. Copiare l'intera cartella `STUDIO_SYNC_DATA_DIR` su un volume protetto e cifrato dal sistema di backup; conservare la configurazione dei token in un archivio separato e protetto, senza includerla nei log. Per il ripristino, preservare la cartella attuale, copiare il backup in una nuova cartella dati, verificare permessi e spazio, riavviare il server e controllare `/healthz` e la lettura autenticata di alcune bozze. Provare periodicamente il ripristino in una cartella separata; una copia mai ripristinata non è un backup verificato.

## Limiti e requisiti prima di un servizio pubblico

Il server è un riferimento self-hosted a singolo processo, non un servizio cloud pronto per produzione. Applica quote per account e supporta la cancellazione condizionale, ma non offre provisioning/rotazione automatici, revoca self-service, rate limit, backup automatici, retention dei backup, replica multi-processo o database, cifratura applicativa end-to-end, audit log, recovery automatico o monitoraggio operativo. I file sono JSON in chiaro su disco; cifrare il volume e i backup con strumenti del sistema ospite e terminare TLS sul proxy. Le quote e la cancellazione sono controlli di base, non sostituiscono un servizio di identità né una revisione di sicurezza.

Prima di esporre il servizio a utenti reali occorrono revisione indipendente, gestione sicura di identità/sessioni e segreti, protezione da abuso, storage transazionale scalabile, backup/ripristino provati, politiche di retention e test di carico. Il threat model e i rischi residui sono descritti in [`sync-service-threat-model.md`](sync-service-threat-model.md). Prima di attivare la funzione nei prodotti bisogna inoltre costruire UI esplicita per opt-in, stato di rete, download remoto, cancellazione e scelta nei conflitti, quindi verificare i flussi offline e multi-dispositivo.

## Test

```powershell
node --test packages/studio-core/test/draft-sync.test.js packages/studio-core/test/local-draft-store.test.js services/studio-sync-server/test/server.test.js
```

I test includono un round-trip HTTP reale in loopback tra motore, adapter e server temporaneo, oltre a isolamento account, CORS, ETag, conflitti, payload binari e comportamento locale-only.
