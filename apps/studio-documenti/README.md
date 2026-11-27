# Studio Documenti 0.1.0

Editor di documenti desktop per Windows e macOS. I file e le bozze restano sul dispositivo.

## Funzioni disponibili

- Scrittura e modifica con titoli, grassetto, corsivo, sottolineato, barrato, colore, evidenziatore, allineamento ed elenchi.
- Inserimento di tabelle, immagini, collegamenti, date e interruzioni di pagina.
- Pagina A4, Letter o Legal con orientamento e margini regolabili.
- Apertura di DOCX, TXT e HTML; esportazione DOCX e stampa/salvataggio PDF.
- Salvataggio automatico locale della bozza e conteggio di parole e caratteri.
- Elaborazione nel renderer locale; l’app non invia documenti a un servizio cloud.

## Avvio e pacchetti

Richiede Node.js 22.12+ e pnpm 11.25+.

```powershell
pnpm install --filter studio-documenti --no-frozen-lockfile
pnpm --dir apps/studio-documenti dev
pnpm --dir apps/studio-documenti dist:win
pnpm --dir apps/studio-documenti dist:mac
```

La build macOS va eseguita su macOS. Per una distribuzione pubblica servono firma e notarizzazione Apple e un certificato di firma Windows.

## Interoperabilità DOCX

L’apertura converte il contenuto DOCX in HTML modificabile; l’esportazione crea un nuovo DOCX. Titoli, testo, elenchi, immagini e tabelle comuni sono supportati. Caratteristiche avanzate di Word, come layout a colonne, revisioni, campi, moduli, note complesse, grafici e impaginazioni articolate, possono non essere preservate. Il file originale non viene sovrascritto automaticamente.

## Dipendenze

- [Mammoth](https://github.com/mwilliamson/mammoth.js), licenza BSD-2-Clause, per importare DOCX in HTML.
- [docx](https://github.com/dolanmiu/docx), licenza MIT, per creare file DOCX.

Le librerie sono incluse nel pacchetto desktop e le versioni sono bloccate nel `package.json`.

