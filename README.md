# Studio PDF 0.2.1

Prototipo desktop locale, in italiano, per Windows e macOS. La prima release valida il nucleo del prodotto PDF: lettura, organizzazione e revisione di documenti senza account e senza invio dei file a un servizio cloud.

## Funzioni incluse

- Apertura di uno o più PDF e aggiunta di altri documenti alla sessione.
- Visualizzazione pagina, zoom, navigazione e miniature.
- Riordino con trascinamento, rotazione e rimozione di pagine nella copia esportata.
- Ricerca testuale nelle pagine che contengono testo selezionabile.
- Note e firma digitata: scegli un punto della pagina, inserisci il testo e salva; puoi cliccare l’annotazione per correggerla.
- Modifica del testo selezionato e inserimento di nuove righe di testo direttamente sulla pagina.
- Inserimento di immagini PNG/JPG, con spostamento, ridimensionamento e rimozione prima dell’esportazione.
- Esportazione con finestra di dialogo del sistema operativo e nome di copia proposto.
- Elaborazione locale; la beta non richiede un account o una connessione Internet.

## Avvio in sviluppo

Prerequisiti: Node.js 22.12 o superiore e pnpm.

```powershell
pnpm install
pnpm dev
```

## Creazione dei pacchetti

```powershell
pnpm build
pnpm dist:win
```

Per distribuire la versione macOS, eseguire `pnpm dist:mac` su un Mac. La distribuzione pubblica richiederà inoltre firma del codice e notarizzazione Apple; su Windows servirà un certificato di firma del codice per distribuire un installer attendibile.

La specifica di prodotto iniziale è disponibile in [`docs/Specifiche_prodotto_Editor_PDF.docx`](docs/Specifiche_prodotto_Editor_PDF.docx).

## Limiti noti della beta

- Le righe riconosciute come singoli comandi di testo vengono sostituite nel contenuto della pagina. Il nuovo testo usa un carattere Helvetica simile e non riformatta il paragrafo; righe distribuite su più comandi o dentro oggetti grafici non sono modificabili direttamente. La funzione non sostituisce una redazione sicura.
- Le immagini aggiunte sono livelli sovrapposti modificabili; non vengono estratti né modificati automaticamente gli oggetti immagine già incorporati nel PDF.
- Non esegue OCR, non converte PDF in Office e non applica oscuramenti sicuri.
- La firma è un’annotazione grafica digitata, non una firma elettronica o digitale.
- PDF protetti da password, PDF malformati e alcuni documenti molto grandi possono non aprirsi.
- L’esportazione ricostruisce le pagine. Moduli compilabili, firme digitali, segnalibri, link e annotazioni preesistenti potrebbero non essere preservati; l’app mostra una conferma prima di esportare.
- Se si sceglie manualmente il percorso di un file esistente, il sistema operativo può chiedere conferma prima di sostituirlo; i PDF aperti dal selettore file vengono inoltre bloccati come destinazione di esportazione.
- Il motore di annotazione usa i font PDF standard: caratteri fuori dal set Latin occidentale possono non essere esportabili.
- I pacchetti per Windows e macOS devono ancora essere provati su macchine native e firmati prima di una distribuzione agli utenti.

## Prossime tappe raccomandate

1. Verificare apertura, rendering, riordino, rotazione, annotazioni, testo, immagini ed esportazione con una raccolta di PDF reali, inclusi moduli e PDF con pagine ruotate.
2. Aggiungere test automatici per trasformazioni pagina e round-trip PDF, oltre a una pipeline di build Windows/macOS.
3. Implementare OCR locale opzionale e redazione verificabile prima di presentarle come funzioni di produzione.
4. Definire aggiornamenti, crash reporting opt-in, licenze delle dipendenze, firma/notarizzazione e modello di licenza commerciale.

## Struttura

- `src/main`: dialoghi file, scrittura della copia e finestra Electron.
- `src/preload`: API IPC ristretta esposta al renderer.
- `src/renderer`: interfaccia e motore PDF.js/pdf-lib.
