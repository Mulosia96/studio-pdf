# Confronto di rendering Office dei campioni

## Metodo

I tre file campione pubblici indicati in `test/fixtures/office-samples/README.md` sono stati aperti in Studio e riesportati dall'interfaccia. Le copie Studio sono state aperte in sola lettura con Microsoft 365 per Windows ed esportate in PDF; anche gli originali erano stati resi in PDF nelle stesse applicazioni. Il confronto è stato fatto sui PDF e sulle pagine renderizzate. Non sono stati modificati gli originali.

Per rigenerare gli export con gli smoke UI, impostare `STUDIO_OFFICE_ROUNDTRIP_DIR` a una cartella temporanea e `ELECTRON_BINARY` al runtime Electron del workspace, quindi eseguire gli script `docx-ui-roundtrip-smoke.mjs`, `xlsx-ui-roundtrip-smoke.mjs` e `pptx-ui-roundtrip-smoke.mjs`. La cartella permanente con i file confrontati è `test/fixtures/office-samples/studio-roundtrip/`. L'export XLSX è stato rigenerato con lo stile `TableStyleMedium2` e le scale colore materializzati come riempimenti; il PPTX include i grafici cache convertiti in SVG statici e conserva le dimensioni originali della slide. Gli hash aggiornati sono nel README delle fixture.

## Risultati

| Formato | Originale in Office | Export Studio in Office | Differenze osservate |
|---|---|---|---|
| DOCX | 2 pagine Letter | 3 pagine Letter | Il testo, la fotografia e le due tabelle sono visibili. WordArt diventa testo semplice; la grafica SmartArt e il grafico non vengono ricostruiti integralmente. La paginazione cambia e la fotografia si sposta su una pagina dedicata. |
| XLSX | 2 pagine A4 | 2 pagine A4 | L'export contiene i tre fogli `Template`, `Output` e `Sheet1` e i relativi valori. La tabella mantiene intestazione e righe alternate; la scala colore mantiene i colori osservati nei dati. Questi risultati sono statici: filtri, aggiornamento dinamico delle regole, bordi e icona del grafico non sono mantenuti. |
| PPTX Strict | 3 diapositive 4:3 con grafici ad area | 3 diapositive 4:3 con grafici visibili | I grafici con cache dati ad area sono renderizzati in SVG e PowerPoint li mostra. Restano immagini statiche: serie e dati non sono modificabili nel foglio dati del grafico. Il round-trip conserva il formato 4:3; altri tipi di grafico senza renderer supportato possono essere omessi. |

I risultati sono coerenti con gli avvisi di conversione e mostrano che i tre formati non sono ancora round-trip sicuri. Gli export di confronto sono affiancati ai campioni originali e descritti con i rispettivi hash in `test/fixtures/office-samples/README.md`. La verifica riguarda solo le versioni Microsoft 365 installate su Windows; LibreOffice, macOS, altri browser e ulteriori campioni restano da verificare.

## Correzione PPTX verificata

La prima apertura dell'export PPTX in PowerPoint falliva perché la radice della diapositiva usava `p:cNvSpPr` al posto di `p:cNvGrpSpPr` per il gruppo principale. È stato corretto anche l'identificativo OOXML del layout. Test e smoke UI verificano entrambi gli elementi e il pacchetto esportato.

## Miglioramento XLSX verificato

Il campione vendite usa una tabella con stile `TableStyleMedium2` e una regola di scala colore OOXML, proprietà non scritte direttamente sulle celle. Studio Fogli ora applica alla griglia l'accento del tema della tabella, le bande alternate e i colori min/mediana/max della scala, quindi li conserva come stili statici nel file esportato. Test XLSX e smoke Electron controllano i colori nella griglia e nel pacchetto esportato. La struttura della tabella, i filtri e la regola dinamica non vengono ricreati: l'avviso di conversione lo dichiara prima dell'export. Bordi, grafico e altre parti Office rimangono fuori da questo incremento.

## Miglioramento PPTX verificato

Il campione Strict contiene tre oggetti `graphicFrame` per grafici ad area con cache di categorie, serie e valori. Studio Presentazioni renderizza questi dati in SVG incorporati e li mostra nelle slide. Il round-trip ora conserva larghezza e altezza originali, adatta l'area di modifica e la presentazione a schermo intero e riscrive le geometrie degli oggetti sulle stesse dimensioni; test unitario, smoke UI e PDF prodotto da PowerPoint confermano tre slide 4:3 da 720 × 540 pt con grafici visibili. I grafici restano immagini: dati, serie e impostazioni native non sono modificabili. Formati diversi dall'area e grafici senza dati cache non rientrano ancora nel renderer.
