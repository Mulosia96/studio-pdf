# Compatibilità con i formati Microsoft Office

## Scopo e contratto

Studio apre e genera DOCX, XLSX e PPTX attraverso modelli interni semplificati. L'apertura di un file non implica che ogni caratteristica Office venga conservata durante la modifica e il salvataggio. Questa matrice descrive il comportamento verificato nel codice attuale e indica dove serve un avviso di conversione.

I prodotti devono conservare una copia sorgente finché l'utente non conferma l'esportazione. Prima di un'esportazione con perdita di contenuti, l'interfaccia deve nominare le categorie che non verranno mantenute e consentire di tornare all'originale.

Legenda: **Presente** = gestito nel modello e nell'export; **Parziale** = importato o esportato solo in una rappresentazione ridotta; **Assente** = il flusso corrente non lo conserva.

## Matrice attuale

| Area | Studio Documenti · DOCX | Studio Fogli · XLSX | Studio Presentazioni · PPTX |
|---|---|---|---|
| Aprire il pacchetto OOXML | Presente | Presente | Presente |
| Testo e struttura di base | Parziale: anteprima DOCX e conversione HTML; paragrafi e titoli ricostruiti | Presente: testo e valori nelle celle | Parziale: testo semplice delle forme |
| Formattazione | Parziale: stili inline e paragrafi comuni | Parziale: grassetto, corsivo, font, dimensione, colori, riempimento, allineamento e formati numerici limitati | Parziale: colore, dimensione, allineamento e alcune forme; l'import ignora vari attributi tipografici |
| Oggetti | Parziale: immagini e tabelle semplici | Assente: immagini, grafici, tabelle Excel e oggetti incorporati | Parziale: immagini e forme elementari |
| Calcoli o collegamenti | Parziale: collegamenti esterni e interni semplici | Parziale: formule e funzioni supportate da Studio, tradotte tra nomi italiani e OOXML inglese | Parziale: link gestiti dall'editor, ma non inclusi nell'export PPTX corrente |
| Impaginazione e metadati | Parziale: dimensione foglio, orientamento, margini, intestazione, piè di pagina e numero pagina | Assente: larghezze colonna, altezze riga, stampa e gran parte delle impostazioni foglio | Parziale: testo, immagini, sfondo; export fissato al formato 16:9 |
| Elementi avanzati | Parziale: note, revisioni, commenti, campi, caselle di testo e sezioni rilevate al caricamento; restano semplificate e non sono conservate integralmente | Assente: pivot, filtri, convalida dati, formattazione condizionale e macro; ora rilevati e segnalati in apertura | Parziale: note, master/layout, animazioni, gruppi e oggetti avanzati, collegamenti e formati non panoramici rilevati e segnalati prima dell'export; non conservati integralmente |
| Conservazione dei componenti Office sconosciuti | Assente: il DOCX viene convertito nel contenuto dell'editor e ricreato; prima dell'export una conferma elenca le perdite rilevate | Assente: il file viene letto e ricostruito dal modello Studio | Assente: il PPTX viene letto e ricostruito dal modello Studio; prima dell'export una conferma elenca le perdite rilevate |

### Limiti misurati negli adattatori attuali

- **DOCX:** l'anteprima primaria usa `docx-preview`; se non riesce, viene usata una conversione di compatibilità con Mammoth. Un controllo del pacchetto individua commenti, note, grafici/oggetti, macro, caselle di testo, campi, revisioni e documenti multi-sezione. L'avviso viene mantenuto nella bozza locale e la conferma prima dell'export consente di annullare la ricostruzione. L'export continua a partire dal DOM e non preserva il pacchetto Office originale; verifica la copia in Word o LibreOffice.
- **XLSX:** l'import legge i fogli e limita le celle a 1.000 righe e 120 colonne. Rileva le principali funzioni non gestite e chiede conferma prima di esportare; l'export crea un pacchetto XLSX minimale e non copia le parti OOXML escluse.
- **PPTX:** l'import riconosce testo, alcune geometrie e immagini e controlla le parti del pacchetto per rilevare note, grafici/oggetti, animazioni, collegamenti, master/layout, riempimenti avanzati e formato slide. L'avviso viene mantenuto nella bozza locale e la conferma prima dell'export permette di annullare la ricostruzione. Il nuovo PPTX resta limitato a elementi semplici e 16:9; verifica la copia in PowerPoint o LibreOffice.

## Verifica di interoperabilità

Per ogni formato, preparare fixture sintetiche e file campione autorizzati con casi semplici e avanzati. Il set non deve contenere documenti riservati o dati personali reali.

| Prova | DOCX | XLSX | PPTX |
|---|---|---|---|
| Import | Testo, stili, elenchi, tabelle, immagini, link, intestazioni e margini | Più fogli, formule italiane/inglesi, date, valute, stili, righe e colonne fuori limite | Testo, forme, immagini, sfondi, layout non 16:9, note e animazioni |
| Modifica | Cambiare testo e stile in più punti | Cambiare valore, formula e formato, aggiungere un foglio | Cambiare testo, posizione, immagine e forma |
| Export e riapertura | Riaprire in Studio e Word/LibreOffice e confrontare testo e impaginazione | Riaprire in Studio e Excel/LibreOffice e confrontare valori, formule e formati | Riaprire in Studio e PowerPoint/LibreOffice e confrontare contenuto e layout |
| Verifica della perdita | Controllare note, revisioni e proprietà non gestite | Controllare grafici, pivot, filtri, definizioni e parti OOXML sconosciute | Controllare master, note, animazioni, transizioni e link |

Per ogni fixture salvare il file originale, l'export, il report di conversione e il risultato del confronto. Un caso è **round-trip sicuro** solo se i contenuti del contratto per quel caso sopravvivono a importazione, modifica, esportazione e nuova apertura; il semplice fatto che il file si apra non basta.

## Verifica disponibile e gap

I test automatizzati includono fixture sintetiche per riaprire XLSX con valori, formule e formattazione e PPTX con testo, forme e PNG; per DOCX verificano la conversione Mammoth/docx e un flusso UI limitato. Lo smoke Electron di Studio Documenti importa un DOCX, permette di modificare il testo nell'editor e salva il risultato; Mammoth riapre l'export e verifica che la modifica sia presente e il testo originale rimosso. Lo smoke Electron di Studio Fogli carica un XLSX attraverso l'input file, modifica una cella dalla barra della formula ed esporta una cartella di lavoro; il controllo legge il pacchetto OOXML e verifica il valore modificato, la formula SOMMA e il risultato memorizzato. Il workflow `Studio Office interoperability checks` esegue i test, le build dei tre editor e gli smoke UI DOCX/XLSX sulle pull request e sugli aggiornamenti di `main`, senza caricare artifact. Questi round-trip riguardano fixture sintetiche e contenuti semplici: non verificano rendering in Office, casi XLSX avanzati, UI PPTX o documenti reali. Di conseguenza nessun formato è dichiarato pienamente round-trip sicuro.

## Ordine di lavoro

1. **DOCX — primo smoke UI completato:** importazione di un fixture sintetico, modifica del testo nell'editor, export e riapertura di controllo. Estendere i casi a stili, tabelle, immagini, intestazioni e margini.
2. **XLSX — smoke UI completato:** importazione di un fixture, modifica di una cella dalla barra formula, export e controllo OOXML di valore, formula e risultato calcolato. Estendere i casi a stili, date, valute, più fogli e limiti di importazione.
3. **PPTX — prossimo incremento:** aggiungere un flusso UI per importare, modificare testo/posizione/immagini e forme, esportare e confrontare il pacchetto riaperto.
3. **PPTX:** aggiungere un flusso UI equivalente per testo, posizione, immagini e forme.
4. Aggiungere campioni non riservati autorizzati e verificare il rendering con Word/LibreOffice, Excel/LibreOffice e PowerPoint/LibreOffice; salvare input, output e differenze.
5. Allargare i modelli interni solo quando le prove dimostrano valore e limiti; aggiornare la matrice a ogni area supportata e distinguere Windows, macOS e browser.
