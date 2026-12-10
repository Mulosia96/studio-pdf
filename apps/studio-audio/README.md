# Audio Studio

Editor audio web per registrazioni e montaggi semplici. Importa clip audio, registra il microfono, taglia i punti iniziali/finali, riordina e unisce clip, normalizza il picco, applica un filtro passa-alto basilare, ed esporta WAV PCM 16 bit. Include dettatura in tempo reale con consenso esplicito e sintesi vocale usando le voci del browser.

## Limiti

- L’export produce WAV PCM 16 bit; MP3/AAC non sono codificati in questa build.
- Il filtro passa-alto attenua ronzio e rumble a bassa frequenza: non è un algoritmo di separazione o rimozione intelligente del rumore.
- Le clip sono elaborate in memoria e non persistono quando si chiude la finestra; riesporta il montaggio prima di uscire.
- Import limitato a 30 MB per file e 20 minuti per clip; montaggio massimo 20 minuti per contenere l’uso di memoria.
- La dettatura dipende dall’API SpeechRecognition del browser e dal microfono. Può elaborare audio con un provider del browser; l’utente deve accettarlo esplicitamente. Non è un trascrittore garantito offline.
- La sintesi usa le voci installate e viene riprodotta, ma non esportata in un file: i browser non offrono un’API standard per salvare tale flusso.

Per provare la web app in locale: `pnpm --filter studio-audio dev`. Per creare la suite web completa: `pnpm run build:web`; non sono previsti pacchetti o installer per sistema operativo.
