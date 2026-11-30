# Studio Presentazioni

Editor visuale locale di presentazioni per Windows e macOS.

## Disponibile nella beta

- Creazione, duplicazione, eliminazione e riordino delle diapositive.
- Inserimento e riposizionamento di titoli, testi, forme e immagini.
- Modifica di colore, riempimento, dimensioni, allineamento e ordine degli oggetti.
- Temi e sfondi, note locali per chi presenta e modalità presentazione.
- Importazione/esportazione PPTX con testo, immagini e forme semplici.
- Salvataggio automatico della bozza nel dispositivo.

## Avvio

    pnpm install
    pnpm --filter studio-presentazioni dev

Per creare gli installer Windows o macOS:

    pnpm --filter studio-presentazioni dist:win
    pnpm --filter studio-presentazioni dist:mac

## Compatibilità

Il supporto PPTX è pensato per presentazioni standard. Durante l’importazione, temi complessi, transizioni, animazioni, grafici, video, layout avanzati e alcune formattazioni possono essere semplificati. Le note vengono salvate nella bozza locale; non sono incluse nel PPTX esportato in questa beta.

