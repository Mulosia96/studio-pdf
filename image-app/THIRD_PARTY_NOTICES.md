# Avvisi sulle componenti di terze parti

## Rimozione automatica dello sfondo

Quando l’utente avvia lo scontorno, Studio Immagini carica `@huggingface/transformers` versione `4.3.2` dal CDN jsDelivr e il modello `Xenova/modnet` da Hugging Face. Il runtime e il modello sono distribuiti secondo le rispettive condizioni Apache-2.0. Consultare le pagine ufficiali per gli avvisi e i testi di licenza aggiornati:

- [Transformers.js](https://github.com/huggingface/transformers.js)
- [Xenova/modnet](https://huggingface.co/Xenova/modnet)

MODNet è orientato soprattutto allo scontorno di ritratti. Il runtime e il modello vengono scaricati al primo utilizzo; l’immagine selezionata viene elaborata localmente e non viene inviata al modello remoto.
