# Piano della suite Studio

## Obiettivo

Costruire applicazioni desktop per Windows e macOS e prodotti accessibili online, destinati a persone, professionisti e piccole imprese. I file sono salvati sul dispositivo per impostazione predefinita. Le funzioni online saranno indicate chiaramente prima che un documento lasci il dispositivo.

La suite comprende Studio Dashboard come punto di accesso; Studio Immagini, Video, Documenti, Fogli, Presentazioni, PDF, Social e Spazio come prodotti dedicati. La compatibilità con i formati esistenti è un requisito di interoperabilità, non una promessa di replica completa di Photoshop, Premiere, Word, Excel, PowerPoint o Acrobat.

## Prodotti e primo perimetro

| Prodotto | Lavoro principale | Primo perimetro verificabile |
|---|---|---|
| Studio Dashboard | Accedere ai prodotti e ai progetti recenti | Hub chiaro che apre ogni strumento disponibile |
| Studio Immagini | Preparare e modificare immagini | Aprire, ritagliare, aggiungere livelli, testo e forme, trasformare oggetti, regolare luce e colore, rimuovere lo sfondo ed esportare PNG/JPEG/WebP |
| Studio Video | Tagliare e assemblare clip | Importare video, immagini e audio, organizzare tracce, tagliare clip, aggiungere titoli e audio, esportare un video |
| Studio Documenti | Scrivere e impaginare documenti | Modificare testo e stili, cercare e sostituire, intestazioni e piè di pagina, tabelle, aprire e salvare DOCX |
| Studio Fogli | Lavorare con dati e formule | Griglia modificabile, formule supportate, selezione celle, formattazione, filtri, grafici e interoperabilità XLSX |
| Studio Presentazioni | Creare e presentare slide | Modificare testo, layout, immagini e forme, presentare a schermo intero, aprire e salvare PPTX |
| Studio Social | Pianificare contenuti social | Calendario editoriale, bozze e organizzazione locale dei contenuti |
| Studio Spazio | Organizzare appunti, attività e calendario | Creare, organizzare e ritrovare elementi in uno spazio personale |
| Studio PDF | Leggere e preparare PDF | Prodotto beta già avviato; modifiche future solo dopo verifiche su file reali |

## Principi condivisi

- Le azioni comuni si devono trovare senza conoscere scorciatoie o termini specialistici.
- Gli oggetti inseriti devono poter essere selezionati, spostati, ridimensionati e rimossi.
- Salvataggio ed esportazione devono mostrare formato, destinazione e risultato.
- Nessuna funzione deve dichiararsi equivalente a un prodotto maturo senza verifiche su file d'uso reale.
- L'elaborazione locale è il comportamento predefinito; le funzioni online dichiarano cosa viene inviato.
- Ogni prodotto avanza per flussi utilizzabili e verificabili, non per schermate dimostrative prive di effetti reali.

## Criteri di uscita di ogni MVP

Ogni MVP deve aprire un file reale, eseguire il flusso principale, permettere di correggere o annullare un'azione e produrre un file esportato riapribile. Formati e limiti non supportati devono essere comunicati chiaramente. Build e installer per Windows e macOS devono essere verificati separatamente sulle rispettive piattaforme prima della distribuzione.

## Stato attuale

- **Studio Dashboard:** hub di accesso alla suite presente; restano da consolidare chiarezza della navigazione e copertura dei flussi.
- **Studio Immagini:** MVP 0.1 realizzato; trasformazioni, pennello, gomma, contagocce, selezione libera, forme, rimozione sfondo ed esportazione raster/vettoriale.
- **Studio Video:** MVP 0.2.0; progetti portabili, montaggio locale ed esportazione MP4/WebM. L'assemblaggio e l'export vanno verificati su dispositivi Windows e macOS.
- **Studio Documenti:** MVP 0.2.0; apertura DOCX, scrittura e formattazione, controllo ortografico locale su web e desktop, ricerca/sostituzione, interlinea, indice, intestazioni/piè di pagina, tabelle, immagini ed esportazione DOCX/PDF. La ricostruzione DOCX può perdere funzioni non supportate e avvisa prima dell'export.
- **Studio Fogli:** editor XLSX presente con motore formule italiano/inglese in espansione, incluse CERCA.X/CONFRONTA.X e funzioni VAL; le formule si traducono per OOXML e le parti non conservate generano avvisi. Il ripristino locale fino a 20 versioni è disponibile anche in Documenti, Immagini, Presentazioni, Social e Video, entro il budget di spazio. I riepiloghi pivot Studio si aggiornano dai dati sorgente; l’export XLSX resta statico e gli altri strumenti avanzati restano parziali.
- **Studio Presentazioni:** editor PPTX presente con avvisi prima di ricostruzioni che perdono parti non supportate; export attuale limitato a elementi semplici e slide 16:9.
- **Studio Social:** prodotto locale presente con tutorial specifico e controllo ortografico dei testi; integrazioni di pubblicazione e pianificazione avanzata sono ancora da sviluppare.
- **Studio Spazio:** app desktop integrata nella suite, con archivio locale specifico e tutorial dedicato.
- **Studio PDF:** beta esistente; lasciata invariata in questa sequenza.

I comandi di packaging Windows/macOS sono riusciti per tutti i prodotti desktop. Lo storage Actions è esaurito e i run non offrono artifact scaricabili; un workflow manuale consente ora di caricare gli installer in una release GitHub già esistente, senza eliminare o sovrascrivere asset. I tutorial dei prodotti condividono ora un componente sicuro; i collegamenti PPTX esterni su forme e immagini hanno una fixture sintetica di esportazione e riapertura.

