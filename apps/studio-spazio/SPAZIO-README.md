# Spazio

App personale, in italiano, per appunti, calendario, attività, progetti, Kanban e tempo tracciato, oltre a registrazioni e trascrizioni.

## Indirizzo pubblicato

https://lively-disk-35c4.simone-mulonia.workers.dev/

La pagina è pubblicata su Cloudflare Workers. I dati vengono salvati localmente nel browser di ogni dispositivo. Per trasferirli, puoi esportare/importare un backup oppure collegare Studio Sync dal pulsante in alto. La sync è facoltativa e carica l'intero spazio, comprese registrazioni e allegati; usa solo un server che controlli e non sincronizzare dati riservati con il prototipo attuale.

Per aggiornare il Worker usa `pacchetto-spazio-worker.zip`; contiene `wrangler.jsonc` con il nome del Worker esistente e una cartella `public` con l'app aggiornata.

## Aggiornare Cloudflare Worker

Estrai `pacchetto-spazio-worker.zip`, apri PowerShell nella cartella che contiene `wrangler.jsonc` ed esegui:

```powershell
npx wrangler login
npx wrangler deploy
```

Completa l’accesso Cloudflare nella finestra che si apre. La configurazione del pacchetto usa il nome Worker `lively-disk-35c4`, quindi aggiorna la stessa app all’indirizzo esistente. I dettagli sono in `PUBBLICA.txt` dentro il pacchetto.

## Funzioni disponibili

- Appunti modificabili e ricerca negli appunti.
- Editor per appunti e dettagli delle attività con grassetto, corsivo, evidenziatore in sei colori ed elenchi puntati.
- Calendario mensile con appuntamenti.
- Attività con scadenze, stato di completamento e colori di classificazione.
- Progetti leggeri con attività collegate, avanzamento e scadenze.
- Bacheca Kanban con colonne Da fare, In corso e Completate; le schede si spostano trascinandole o tramite il selettore accessibile.
- Timer attività con registrazione delle sessioni, salvataggio locale e arresto automatico del timer precedente quando se ne avvia un altro.
- Gantt semplificato per visualizzare sulla stessa linea le attività datate di ciascun progetto.
- Eventi del calendario con colori di classificazione.
- Condivisione del link dell'app; gli amici usano ciascuno il proprio spazio privato.
- Saluto personalizzato: ogni persona inserisce il proprio nome al primo accesso e lo può cambiare dal pulsante profilo; il nome resta solo nel browser di quel dispositivo.
- Eventi con data iniziale e finale, e promemoria locali per eventi e attività (richiedono l'autorizzazione notifiche e che l'app sia attiva o venga riaperta).
- Allegati in appunti e attività: PDF, Word, Excel, PowerPoint, file audio o registrazioni già salvate nell'app.
- Registrazione di note vocali dal microfono.
- Importazione di audio/video e trascrizioni `.vtt`, `.txt` o `.srt`.
- Archiviazione e ricerca nelle trascrizioni, anche lunghe.
- Backup e ripristino dei dati testuali in JSON.

Le funzioni di progetto usano lo stesso archivio locale e gli stessi backup. L’aggiornamento aggiunge nuovi archivi IndexedDB senza cancellare note, attività, eventi, audio o allegati già salvati. Import e sync accettano anche snapshot precedenti che non contengono ancora i nuovi archivi.

## Limiti attuali

Per Teams, importa i file di registrazione o trascrizione scaricati da Teams; la registrazione dal microfono non acquisisce l'audio di Teams automaticamente. La trascrizione automatica a pagamento su Google Cloud è stata lasciata disattivata. Condividere il link non condivide i dati: ogni amico crea il proprio spazio locale. L'eventuale copia già esistente dei dati su Google Drive non viene eliminata dall'app.

## Memoria del progetto

Per consultare decisioni, modifiche, verifiche e problemi nel tempo, leggi [MEMORIA_PROGETTO.md](MEMORIA_PROGETTO.md).
