# Studio Fogli

Editor locale per fogli di calcolo, realizzato con Electron e Vite.

## Disponibile nella beta

- Celle modificabili, più fogli, rinomina, inserimento di righe e colonne.
- Formule locali: SUM, AVERAGE, COUNT, COUNTA, MIN, MAX, ABS, ROUND, IF, CONCAT, riferimenti e intervalli.
- Formattazione di base: grassetto, colore di riempimento, numero, percentuale e valuta.
- Grafico rapido a colonne, annulla/ripeti e salvataggio automatico locale.
- Importazione ed esportazione di CSV e cartelle XLSX con celle, formule e formattazione essenziale.

## Avvio

Dalla radice del repository:

    pnpm install
    pnpm --filter studio-fogli dev

Per generare gli installer:

    pnpm --filter studio-fogli dist:win
    pnpm --filter studio-fogli dist:mac

## Compatibilità

La beta gestisce cartelle XLSX standard con dati, formule e stili semplici. Tabelle pivot, macro, grafici incorporati, query esterne, convalida, celle unite e alcune funzioni avanzate di Excel non vengono preservati. I file sono elaborati nel dispositivo; i dati di lavoro restano nel browser/app fino all’esportazione.

