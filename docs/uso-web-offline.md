# Uso offline della suite web

## Attivazione

La dashboard e i dodici prodotti possono memorizzare nel browser la pagina e le risorse statiche usate di recente. Apri ogni prodotto mentre sei online almeno una volta. La cache serve per riaprire l’interfaccia; i file importati e le esportazioni restano sotto il controllo dell’utente e non vengono aggiunti alla cache.

Il service worker richiede HTTPS o un indirizzo locale come `localhost`. La PWA può essere aggiunta alla schermata iniziale dal browser se questa funzione è disponibile; non occorre scaricare installer per il sistema operativo.

## Dati e limiti

- Bozze e dati locali restano nel profilo browser che li ha creati e non si sincronizzano automaticamente tra dispositivi o browser.
- Microfono, schermo e clipboard richiedono permessi browser e possono dipendere dalla piattaforma.
- Il controllo ortografico usa il dizionario del browser o del dispositivo e non riscrive il testo automaticamente.
- Dopo un aggiornamento, apri il prodotto online una volta per scaricare le nuove risorse.
- La dashboard memorizzata può aprirsi offline; le funzioni che non sono già state caricate e le integrazioni esterne richiedono la rete.
- Accesso multiutente, sincronizzazione remota e collaborazione non fanno parte della cache locale.

La cache offline e le bozze sono separate per origine e prodotto. Cancellare i dati del sito dal browser rimuove sia la cache sia le bozze locali.
