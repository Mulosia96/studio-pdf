# Meeting Studio

Workspace locale per registrare riunioni, preparare verbali, tenere trascrizioni modificabili e raccogliere decisioni, azioni e scadenze. Include un archivio locale fino a 100 verbali, esportazione Markdown ed email di follow-up.

## Flusso incluso

- Registrazione microfono con download separato della traccia WebM.
- Import e anteprima di file audio leggibili dal browser.
- Trascrizione live con SpeechRecognition quando disponibile, solo dopo un consenso dedicato. Il riconoscimento può inviare l’audio a un provider del browser; non è garantito offline.
- Verbale modificabile: titolo, data, partecipanti, agenda, note, decisioni e attività.
- Suggerimenti deterministici di azioni/decisioni basati su parole chiave; l’utente li controlla e corregge, non sono un riepilogo AI.
- Email di follow-up copiabile e verbale esportabile in Markdown.

Le registrazioni non vengono salvate dentro l’archivio: vengono scaricate come file separato. Le note restano su questo dispositivo. Informare i partecipanti e ottenere i consensi richiesti prima di registrare è responsabilità di chi organizza la riunione.

```sh
pnpm --filter studio-meeting dev
pnpm --filter studio-meeting build
pnpm --filter studio-meeting dist:win
pnpm --filter studio-meeting dist:mac
```
