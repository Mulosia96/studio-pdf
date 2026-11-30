# Studio Presentazioni

Editor visuale locale di presentazioni per Windows e macOS.

## Disponibile nella beta

- Creazione, duplicazione, eliminazione e riordino delle diapositive.
- Inserimento e riposizionamento di titoli, testi, forme e immagini.
- Modifica di font, stile, colore, riempimento, allineamento, rotazione e ordine degli oggetti.
- Forme, icone, caselle di testo, tabelle semplici, collegamenti, intestazioni e piè di pagina.
- Temi, transizioni, animazioni di anteprima, note locali e modalità presentazione a schermo intero.
- Registrazione della presentazione in WebM tramite acquisizione dello schermo.
- Importazione/esportazione PPTX con testo, immagini e forme semplici.
- Guida integrata e controllo ortografico nei campi di testo.
- Bozza automatica locale in IndexedDB, riaperta al successivo avvio anche senza connessione.
- Salvataggio automatico della bozza nel dispositivo.

## Avvio

    pnpm install
    pnpm --filter studio-presentazioni dev

Per creare gli installer Windows o macOS:

    pnpm --filter studio-presentazioni dist:win
    pnpm --filter studio-presentazioni dist:mac

## Compatibilità

Il supporto PPTX è pensato per presentazioni standard. Tabelle e animazioni sono prototipi visivi; la registrazione crea WebM dallo schermo e dall’audio catturato, quando disponibile. Durante importazione/esportazione, temi complessi, grafici, video, layout avanzati, transizioni e formattazioni possono essere semplificati. Le note restano nella bozza locale.
