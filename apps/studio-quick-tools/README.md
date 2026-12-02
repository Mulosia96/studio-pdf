# Quick Tools

Quick Tools raccoglie utility quotidiane in una piccola app Electron per Windows/macOS e in una web app statica installabile come PWA. Calcoli, codici, diagrammi e conversione colore vengono elaborati localmente; i campi UTM e gli ultimi contenuti di QR/diagrammi restano nel localStorage del browser usato.

## Funzioni MVP

- Generazione QR in byte mode, correzione L e versioni 1–4 (circa 78 byte UTF-8), ed export SVG.
- Barcode Code 39 (A–Z, 0–9, spazio e `-.$/+%`) con export SVG.
- Calcolo percentuale, IVA e sconto.
- Conteggio inclusivo dei giorni lunedì–venerdì tra due date, con festività immesse dall’utente.
- Costruzione link UTM standard con copia negli appunti.
- Password casuali con `crypto.getRandomValues`, lunghezza 8–128 e scelte di caratteri.
- Selettore/conversione HEX, RGB e HSL.
- Screenshot PNG e registrazione schermo WebM via `getDisplayMedia` e `MediaRecorder` quando supportati.
- Diagramma gerarchico da testo indentato, con anteprima e export SVG.
- Guida rapida; interfaccia utilizzabile senza account.

## Limiti da conoscere

Il generatore QR supporta il livello di correzione L e le prime quattro versioni; contenuti lunghi o codici più robusti richiedono un’implementazione successiva. Il Code 39 non supporta l’intero set esteso Full ASCII. I giorni festivi non vengono caricati automaticamente e vanno inseriti. Registrazione schermo, audio acquisito e clipboard dipendono da permessi e supporto della piattaforma. Non è stato dichiarato supporto per cattura nativa dal processo Electron: la cattura è esposta dal browser quando il runtime la consente.

## Sviluppo e build

```sh
pnpm --filter studio-quick-tools dev
pnpm --filter studio-quick-tools build
pnpm --filter studio-quick-tools dist:win
pnpm --filter studio-quick-tools dist:mac
```

La build macOS e la notarizzazione vanno eseguite e verificate su un Mac. La PWA usa la shell offline condivisa; la distribuzione web richiede una origine HTTPS.
