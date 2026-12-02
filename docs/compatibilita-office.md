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
| Formattazione | Parziale: stili inline e paragrafi comuni | Parziale: grassetto, corsivo, font, dimensione, colori, riempimento, allineamento e formati numerici limitati; gli stili `TableStyleMedium2` e le scale colore sono materializzati come stili statici | Parziale: colore, dimensione, allineamento e alcune forme; l'import ignora vari attributi tipografici |
| Oggetti | Parziale: immagini e tabelle semplici | Assente: immagini, grafici, tabelle Excel interattive e oggetti incorporati; alcuni stili visivi tabella sono applicati alle celle | Parziale: immagini, forme elementari e grafici ad area con cache dati convertiti in immagini SVG statiche |
| Calcoli o collegamenti | Parziale: collegamenti esterni e interni semplici | Parziale: formule e funzioni supportate da Studio, tradotte tra nomi italiani e OOXML inglese | Parziale: collegamenti esterni associati a forme e immagini importati ed esportati; collegamenti interni o al passaggio del mouse restano limitati |
| Impaginazione e metadati | Parziale: importa A4, Letter, Legal, orientamento e preset uniformi dei margini; intestazione, piè di pagina e numero pagina sono ricostruiti | Assente: larghezze colonna, altezze riga, stampa e gran parte delle impostazioni foglio | Parziale: testo, immagini, sfondo; export fissato al formato 16:9 |
| Elementi avanzati | Parziale: note, revisioni, commenti, campi, caselle di testo e sezioni rilevate al caricamento; restano semplificate e non sono conservate integralmente | Parziale: scale colore importate come aspetto statico; pivot, filtri, regole dinamiche, convalida dati e macro non sono mantenuti ma vengono rilevati e segnalati | Parziale: grafici ad area con cache importati come SVG statici; dati grafico non modificabili. Note, master/layout, animazioni, gruppi, collegamenti non supportati e formati non panoramici restano segnalati e non conservati integralmente |
| Conservazione dei componenti Office sconosciuti | Assente: il DOCX viene convertito nel contenuto dell'editor e ricreato; prima dell'export una conferma elenca le perdite rilevate | Assente: il file viene letto e ricostruito dal modello Studio | Assente: il PPTX viene letto e ricostruito dal modello Studio; prima dell'export una conferma elenca le perdite rilevate |

### Limiti misurati negli adattatori attuali

- **DOCX:** l'anteprima primaria usa `docx-preview`; Mammoth fornisce la struttura semantica per intestazioni ed elenchi, mantenendo nel renderer il markup visuale dell'anteprima. Se l'anteprima non riesce, Mammoth apre il contenuto in modalità compatibile. L'import riconosce le dimensioni A4, Letter e Legal, l'orientamento e i preset uniformi di margine da 0,5, 1 o 1,5 pollici. Dimensioni o margini personalizzati vengono segnalati e normalizzati rispettivamente ad A4 e margini normali; i documenti multi-sezione avvisano che l'impaginazione può cambiare. Un controllo del pacchetto individua commenti, note, grafici/oggetti, macro, caselle di testo, campi, revisioni e documenti multi-sezione. L'avviso viene mantenuto nella bozza locale e la conferma prima dell'export consente di annullare la ricostruzione. L'export continua a partire dal DOM e non preserva il pacchetto Office originale; verifica la copia in Word o LibreOffice.
- **XLSX:** l'import legge i fogli e limita le celle a 1.000 righe e 120 colonne. Oltre agli stili di cella supportati, applica alle celle il colore intestazione/bande del modello `TableStyleMedium2` e il risultato visivo delle scale colore; questi due risultati diventano statici e non ricreano filtri, tabelle o regole condizionali. Rileva le principali funzioni non gestite e chiede conferma prima di esportare; l'export crea un pacchetto XLSX minimale e non copia le parti OOXML escluse.
- **PPTX:** l'import riconosce testo, alcune geometrie, immagini, collegamenti esterni cliccabili e grafici ad area con cache dati nei namespace OOXML Transitional e Strict. I grafici ad area vengono resi come immagini SVG statiche, non modificabili come grafici. L'export incorpora immagini SVG, ricrea i collegamenti consentiti e conserva larghezza e altezza della diapositiva in pollici insieme alle posizioni e dimensioni percentuali degli oggetti. L'area di modifica e la presentazione a schermo intero si adattano allo stesso rapporto. Grafici di altro tipo o privi di cache, note, animazioni, collegamenti interni o hover, master/layout e riempimenti avanzati sono rilevati quando possibile; l'avviso viene mantenuto nella bozza locale e la conferma prima dell'export permette di annullare la ricostruzione. Verifica la copia in PowerPoint o LibreOffice.

## Verifica di interoperabilità

Per ogni formato, preparare fixture sintetiche e file campione autorizzati con casi semplici e avanzati. Il set non deve contenere documenti riservati o dati personali reali.

| Prova | DOCX | XLSX | PPTX |
|---|---|---|---|
| Import | Testo, stili, elenchi, tabelle, immagini, link, intestazioni e margini | Più fogli, formule italiane/inglesi, date, valute, stili, righe e colonne fuori limite | Testo, forme, immagini, collegamenti esterni su forme/immagini, sfondi, formati 4:3 e personalizzati, note e animazioni |
| Modifica | Cambiare testo e stile in più punti | Cambiare valore, formula e formato, aggiungere un foglio | Cambiare testo, posizione, immagine e forma |
| Export e riapertura | Riaprire in Studio e Word/LibreOffice e confrontare testo e impaginazione | Riaprire in Studio e Excel/LibreOffice e confrontare valori, formule e formati | Riaprire in Studio e PowerPoint/LibreOffice e confrontare contenuto e layout |
| Verifica della perdita | Controllare note, revisioni e proprietà non gestite | Controllare grafici, pivot, filtri, definizioni e parti OOXML sconosciute | Controllare master, note, animazioni, transizioni e collegamenti non supportati |

Per ogni fixture salvare il file originale, l'export, il report di conversione e il risultato del confronto. Un caso è **round-trip sicuro** solo se i contenuti del contratto per quel caso sopravvivono a importazione, modifica, esportazione e nuova apertura; il semplice fatto che il file si apra non basta.

## Verifica disponibile e gap

Il corpus di test include campioni pubblici MIT, non riservati e bloccati a commit e SHA-256 nel README delle fixture. Il test unitario e lo smoke UI Fogli importano il modello vendite Microsoft con tre fogli; la griglia mostra intestazione e righe alternate della tabella e il risultato della scala colore, mentre gli avvisi spiegano quali regole restano statiche prima dell'export. Test unitari e smoke UI Presentazioni importano le tre slide Strict e verificano i grafici ad area come SVG statici; una fixture Strict sintetica controlla testo, forme, immagini, hyperlink e la resa 4:3. PowerPoint apre l'export Studio e mostra i tre grafici su pagine PDF da 720 × 540 pt, mantenendo il rapporto 4:3. Lo smoke UI DOCX importa il campione ricco Microsoft, controlla intestazioni, immagini e tabelle, verifica l'avviso prima dell'export e confronta dimensioni immagine e testo in OOXML. La fixture sintetica attraversa inoltre modifica, export e riapertura con titolo, elenchi, immagine, tabella e impostazioni di pagina. Gli smoke Electron DOCX, XLSX e PPTX attraversano flussi UI ristretti di importazione, modifica, esportazione e riapertura e passano localmente. I campioni sorgente e gli export generati da Studio sono stati aperti e renderizzati con Microsoft 365 locale. DOCX resta su due pagine Letter come il sorgente; titolo, paragrafo ancorato, foto e tabelle sono leggibili. Il ritaglio circolare e l'avvolgimento del testo attorno alle forme non sono preservati; SmartArt e grafico non vengono ricostruiti integralmente. XLSX resta su due pagine A4 e conserva i colori della tabella e della scala cromatica come stili statici; filtri, bordi e grafico restano persi. PPTX mantiene i tre grafici visibili come immagini SVG e conserva il formato 4:3, ma perde i dati modificabili dei grafici. Le differenze dettagliate e gli hash degli export sono in [confronto dei round-trip](confronto-roundtrip-office.md) e in `test/fixtures/office-samples/studio-roundtrip/`. Il confronto non copre LibreOffice né l'intera interfaccia; nessun formato è dichiarato round-trip sicuro. Il workflow `Studio Office interoperability checks` esegue test e build dei tre editor sulle pull request e sugli aggiornamenti di `main`, senza caricare artifact. Sul commit di codice `d36604a` del 2 dicembre 2026 i cinque check GitHub Actions (Documenti, Fogli, Video, Presentazioni e Office interop) sono falliti prima dell’avvio dei job. L’annotazione indica pagamenti recenti non riusciti o un limite di spesa da aumentare; non sono partiti step né test CI e non ci sono log, quindi il run non valuta il codice. La suite Node completa eseguita localmente passa 82/82 test; gli smoke UI e i round-trip Office descritti sopra passano. La CI remota va rilanciata dopo aver ripristinato la fatturazione o il limite.

## Ordine di lavoro

1. Ampliare il corpus con altri campioni Office non riservati e autorizzati e con casi aggiuntivi di formule, oggetti, note e impaginazione.
2. **Confronto Office completato per i tre campioni inclusi:** originali ed export Studio sono stati aperti in Word, Excel e PowerPoint e le differenze sono annotate in [confronto dei round-trip](confronto-roundtrip-office.md). Il rendering in LibreOffice e altri campioni restano da verificare.
3. Originali, export Studio, hash, avvisi e differenze sono conservati per questi tre casi; ripetere il flusso per ogni nuovo campione.
4. Allargare i modelli interni solo quando le fixture dimostrano il valore e i limiti del supporto.
5. Aggiornare questa matrice a ogni nuova area supportata e registrare separatamente i risultati Windows, macOS, browser e CI.



