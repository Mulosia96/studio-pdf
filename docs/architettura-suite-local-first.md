# Architettura della suite local-first

## Obiettivo

Studio deve usare lo stesso motore e la stessa interfaccia in tre contesti: app Windows, app macOS e browser. Una bozza aperta si salva sul dispositivo anche senza rete; per riaprire la web app senza connessione servirà aggiungere una cache offline dedicata. L’account online aggiungerà sincronizzazione, condivisione e collaborazione senza imporre un secondo editor.

## Base implementata

`packages/studio-core` contiene il primo livello condiviso di salvataggio bozze:

- archivio IndexedDB comune nel browser e nelle app Electron;
- migrazione delle bozze esistenti da localStorage;
- identificativo stabile, schema, numero di revisione, data di salvataggio e stato di sincronizzazione per documento;
- ripiego su localStorage quando IndexedDB non è disponibile;
- API per riaprire la bozza attiva e per elencare le bozze recenti.

La prima integrazione è in Studio Documenti, Fogli e Presentazioni. I file continuano a essere aperti e esportati tramite gli importatori e gli esportatori di ciascun prodotto. Il campo di sincronizzazione resta `local-only`: questa fase non carica documenti su Internet.

La libreria e lo schema sono condivisi dal codice; gli archivi del browser e delle app desktop restano separati per profilo e origine. Non c’è ancora un elenco unico di file tra i tre prodotti né un archivio comune tra installazioni desktop. Il numero di revisione conta i salvataggi automatici e non rappresenta ancora una cronologia ripristinabile.

## Strati previsti

1. **Editor condiviso per piattaforma:** stessi modelli e strumenti nei renderer Electron e nell’app web.
2. **Archivio locale:** bozze e metadati in IndexedDB; l’app desktop può aggiungere un archivio di file gestito con dialoghi nativi. La web app può aggiungere una cache installabile per aprirsi anche offline.
3. **Adattatori di formato:** DOCX, XLSX e PPTX traducono verso i modelli Studio e viceversa. Le funzioni supportate sono dichiarate per formato; i contenuti non gestiti vanno conservati quando possibile oppure segnalati prima del salvataggio.
4. **Sincronizzazione remota facoltativa:** servizio autenticato, coda delle modifiche offline, versioni remote e rilevamento dei conflitti. La modalità aziendale potrà usare un archivio privato o self-hosted.
5. **Collaborazione:** condivisione e modifica simultanea, dopo aver introdotto revisioni e un protocollo di merge affidabile.

## Criteri di interoperabilità

Non basta verificare che un file si apra. Per ogni formato servono esempi reali con tabelle, stili, font, immagini, formule, grafici, note, collegamenti e layout. Ogni esempio va importato, modificato, esportato e riaperto, controllando sia i dati sia il rendering nei prodotti Office e Studio. Le funzioni non ancora round-trip-safe devono essere indicate nell’interfaccia prima dell’esportazione.

## Passi successivi

1. Completare i salvataggi locali e la gestione delle bozze negli altri prodotti della suite.
2. Definire contratti e matrice di compatibilità per DOCX, XLSX e PPTX, poi consolidare import/export partendo da Documenti.
3. Aggiungere archivio online e sincronizzazione a un solo utente, con gestione delle revisioni e dei conflitti.
4. Aggiungere account aziendali, permessi, condivisione e modifica simultanea.
