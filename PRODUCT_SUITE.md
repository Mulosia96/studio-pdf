# Piano della suite Studio

## Obiettivo

Costruire applicazioni desktop per Windows e macOS destinate a persone, professionisti e piccole imprese. Ogni prodotto deve aprire i formati di lavoro più diffusi, rendere evidenti le azioni frequenti e conservare i file sul dispositivo per impostazione predefinita.

La suite comprende prodotti distinti con un’identità condivisa: Studio Immagini, Studio Video, Studio Documenti, Studio Fogli, Studio Presentazioni e Studio PDF. La compatibilità con i formati esistenti è un requisito di interoperabilità; non è una promessa di replica completa di Photoshop, Premiere, Word, Excel, PowerPoint o Acrobat.

## Sequenza di sviluppo

| Ordine | Prodotto | Lavoro principale | Primo perimetro verificabile |
|---|---|---|---|
| 1 | Studio Immagini | Preparare e modificare immagini | Aprire, ritagliare, aggiungere livelli immagine, testo e forme, spostare e ridimensionare gli oggetti, regolare luce e colore, esportare PNG/JPEG/WebP |
| 2 | Studio Video | Tagliare e assemblare clip | Importare clip, riordinarle, tagliare inizio e fine, aggiungere titoli semplici, esportare un video |
| 3 | Studio Documenti | Scrivere e impaginare documenti | Modificare testo e stili, cercare e sostituire, intestazioni e piè di pagina, indice, aprire e salvare DOCX |
| 4 | Studio Fogli | Lavorare con dati e formule | Griglia modificabile, formule comuni, formattazione, filtri, grafici e interoperabilità XLSX |
| 5 | Studio Presentazioni | Creare e presentare slide | Modificare layout, testo, immagini e forme, presentare a schermo intero, aprire e salvare PPTX |
| 6 | Studio PDF | Leggere e preparare PDF | Prodotto già avviato; miglioramenti futuri solo dopo verifiche su documenti reali |

## Principi condivisi

- Le azioni comuni devono essere raggiungibili senza conoscere scorciatoie o terminologia specialistica.
- Gli oggetti inseriti devono essere selezionabili, spostabili e ridimensionabili.
- Salvataggio ed esportazione devono mostrare formato, destinazione e risultato.
- Nessuna funzione deve dichiararsi equivalente a un prodotto maturo senza verifiche su file di uso reale.
- Elaborazione locale come comportamento predefinito; eventuali funzioni online saranno dichiarate prima dell’uso.
- Ogni prodotto avanza per flussi utilizzabili e controllabili, non per schermate dimostrative prive di effetti reali.

## Criteri di uscita di ogni MVP

Ogni MVP deve poter aprire un file reale, eseguire il flusso principale, permettere di correggere o annullare un’azione e produrre un file esportato riapribile. Formati e limiti non supportati devono essere comunicati chiaramente. La build per Windows e quella per macOS vanno verificate separatamente sulle rispettive piattaforme prima della distribuzione.

## Stato

- Studio PDF: beta esistente, lasciata invariata su richiesta.
- Studio Immagini: MVP 0.1 realizzato; include trasformazioni, pennello, gomma, contagocce, selezione libera, forme, rimozione sfondo ed esportazione raster/vettoriale.
- Studio Video: MVP 0.2.0 realizzato; progetti portabili `.svproj`, export MP4/WebM, formati social e controlli audio. Build Windows e macOS riuscite; gli artefatti vanno installati e provati su dispositivi nativi.
- Studio Documenti: MVP 0.2.0; apertura DOCX con rendering di pagina, scrittura e formattazione, ricerca/sostituzione, interlinea, indice, intestazioni/piè di pagina, numero pagina, tabelle, immagini ed esportazione DOCX/PDF.
- Studio Fogli e Studio Presentazioni: definiti nell’ordine sopra; sviluppo dopo il primo rilascio verificabile di Studio Documenti.
