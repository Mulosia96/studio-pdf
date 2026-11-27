# Studio Video 0.1.0

Editor video desktop locale per Windows e macOS. L’MVP copre il montaggio essenziale in una timeline: importazione di clip, riordino, taglio, divisione, titoli e riproduzione del montaggio.

Demo browser privata: [apri Studio Video](https://studio-video-demo.smokyaloes9.chatgpt.site/).

## Funzioni

- Importazione di file video dal dispositivo e anteprima immediata.
- Timeline a una traccia video e una traccia titoli.
- Riordino delle clip con trascinamento e inserimento dal pannello Media.
- Taglio dei punti di entrata e uscita dal pannello Proprietà o dai bordi della clip.
- Divisione della clip nel punto del cursore.
- Titoli sovrapposti, con testo, colore, dimensione, durata e posizione modificabili; il titolo si può spostare direttamente sul monitor.
- Esportazione locale in WebM con registrazione dell’audio tramite le API del browser.
- Nessun caricamento automatico dei file.

## Formati e limiti della prima versione

La lettura dei codec dipende dal motore Chromium integrato nell’app e dai codec presenti sul sistema. L’MVP esporta WebM (VP9/Opus quando disponibile, altrimenti VP8/Opus) e registra la riproduzione in tempo reale. Non include ancora salvataggio del progetto, dissolvenze, correzione colore, sottotitoli, esportazione MP4 o accelerazione GPU configurabile. I file originali restano sul dispositivo.

## Avvio e pacchetti

Prerequisiti: Node.js 22.12 o superiore e pnpm.

```powershell
pnpm install
pnpm dev
pnpm dist:win
```

Per il pacchetto macOS, eseguire `pnpm dist:mac` su un Mac. La distribuzione pubblica richiede firma del codice e notarizzazione per ciascuna piattaforma.
