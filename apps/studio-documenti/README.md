# Studio Documenti 0.2.0

Editor desktop locale per Windows e macOS. I documenti e le bozze restano sul dispositivo.

## Strumenti

- Scrittura e formattazione di testo, titoli, elenchi, citazioni e tabelle.
- Ricerca e sostituzione singola o multipla, con opzione maiuscole/minuscole.
- Interlinea singola, 1,15, 1,5 o doppia applicabile ai paragrafi selezionati.
- Inserimento e modifica di immagini, collegamenti, date e interruzioni di pagina.
- Intestazione e piè di pagina ripetuti in esportazione, con numerazione automatica.
- Indice generato dai titoli del documento e aggiornabile dopo le modifiche.
- Apertura di DOCX, TXT e HTML; esportazione DOCX e stampa o salvataggio PDF.
- Formato A4, Letter o Legal, orientamento, margini, zoom, struttura, conteggio parole e caratteri.
- Caselle di testo, forme, icone, font comuni, evidenziazione, note a piè di pagina e interruzioni di pagina.
- Guida integrata e controllo ortografico del browser nell’area di scrittura.
- Bozza automatica locale in IndexedDB, riaperta al successivo avvio anche senza connessione.
- Salvataggio automatico locale e scorciatoie per aprire, salvare, formattare e cercare.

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

L’apertura mostra il DOCX come pagine modificabili e rende più fedelmente dimensioni, stili, tabelle, immagini, intestazioni, piè di pagina e note. Se il rendering principale non riesce, Studio Documenti prova una conversione compatibile. Salva sempre una copia: l’esportazione crea un nuovo DOCX a partire dal contenuto dell’editor e non modifica il pacchetto originale.

La compatibilità è migliorata, ma non equivale al round-trip completo di Word. Le note inserite sono note visive nel documento; non hanno ancora la relazione OOXML nativa delle note Word. Il controllo ortografico usa il dizionario del browser, non un correttore grammaticale dedicato. Durante l’esportazione possono essere semplificati revisioni, macro, moduli, campi automatici, grafici, SmartArt, equazioni e impaginazioni complesse. Le note importate possono diventare testo normale; la paginazione del DOCX importato non viene ricalcolata in tempo reale.

## Dipendenze principali

- [docx-preview](https://github.com/VolodymyrBaydalka/docxjs), Apache-2.0, per mostrare le pagine DOCX e relativi contenuti.
- [Mammoth](https://github.com/mwilliamson/mammoth.js), BSD-2-Clause, come conversione di ripiego.
- [docx](https://github.com/dolanmiu/docx), MIT, per creare file DOCX.

Le librerie sono incluse nei pacchetti desktop e le versioni sono bloccate nel `package.json` e nel lockfile. I contenuti vengono elaborati localmente; il renderer disattiva gli altChunk HTML e rimuove le URL CSS durante l’importazione.
