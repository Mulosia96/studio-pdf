# Studio Fogli

Editor web local-first per fogli di calcolo. I file vengono letti nel browser e le esportazioni vengono scaricate sul dispositivo.

## Disponibile nella beta

- Celle modificabili, più fogli, rinomina, inserimento di righe e colonne.
- Formule locali con nomi italiani: funzioni matematiche, statistiche, logiche, testo, date, ricerca e rendite finanziarie. CERCA.VERT e CERCA.ORIZZ usano l'ordine degli argomenti Excel, supportano la ricerca esatta o approssimata e si traducono nei nomi standard durante import/export XLSX; sono disponibili anche CERCA.X, CONFRONTA.X, INDICE, CONFRONTA, SOMMA.PIÙ.SE, CONTA.PIÙ.SE, SOMMA.Q, DEV.ST.C/P, VAR.C/P, RANGO.UG, INC.PERCENTILE/QUARTILE, MODA.SNGL, RATA, VA, VAL.FUT e NUM.RATE. Le funzioni di testo testate includono anche la gestione delle celle vuote, dei caratteri Unicode e dei limiti massimi del contenuto di una cella.
- ARROTONDA, ARROTONDA.PER.ECC, ARROTONDA.PER.DIF e TRONCA supportano le cifre negative e il comportamento sui numeri negativi previsto da Excel.
- Formattazione: font, dimensioni, grassetto/corsivo, colori, allineamento, formato numero e copia formato.
- Filtri per colonna, ricerca, note, collegamenti, rimozione duplicati, regole condizionali e oggetti visuali locali.
- Grafici a colonne, barre, linee, torta e anello, oltre a tabelle pivot Studio con campi riga/colonna, filtri per valore, conteggio distinto e aggiornamento dai dati sorgente.
- Importazione/esportazione CSV e XLSX con formule, stili di cella, allineamento e colore del testo.
- Bozza automatica locale in IndexedDB, riaperta al successivo avvio anche senza connessione.
- Guida integrata e controllo ortografico del browser nei campi di testo.

## Avvio

Dalla radice del repository:

    pnpm install
    pnpm --filter studio-fogli dev

Per provare la web app in locale:

    pnpm --filter studio-fogli dev

## Compatibilità

La beta non implementa ancora il motore completo di Excel: le formule non incluse restituiscono `#NAME?`. I test controllano le funzioni coperte, ma non garantiscono equivalenza per tutte le formule o per gli edge case di Excel. Il riepilogo per categoria è statico e non una tabella pivot interattiva; grafici e oggetti visuali, note e collegamenti non sono ancora esportati tutti in XLSX. Macro, query esterne, convalida e celle unite non sono preservate. Le bozze vengono salvate sul dispositivo; la sincronizzazione cloud non è ancora attiva nelle app.
