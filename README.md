# Scacchi Studio

Mini piattaforma locale per progettare i contenuti Instagram della pagina di scacchi: post, caroselli, storie e reel, con una scacchiera personalizzata.

## Avvio

```bash
npm install
npm run dev
```

Poi apri http://127.0.0.1:5180 (meglio Chrome, Edge o Safari: servono per esportare i video MP4).

## Pagine

Lo studio gestisce più pagine Instagram, ognuna con i suoi dati (stile, rubriche, post) salvati a parte nel browser:

- **http://127.0.0.1:5180/Home**: scegli la pagina (anche `/` porta qui).
- **http://127.0.0.1:5180/ChesSpace**: pagina di scacchi, con tutto quello descritto sotto (i post esistenti sono rimasti qui).
- **http://127.0.0.1:5180/AItaliaNews** (prima NewsWord: il vecchio indirizzo funziona ancora): le notizie del giorno a confronto, vedi «AItalia News» sotto.

Le pagine sono configurate in `src/workspace.ts`. Sul bot Telegram i post compaiono come «pagina · rubrica».

## Come è organizzata

- **Rubriche** (barra a sinistra): ogni rubrica ha nome, emoji, colore, hashtag e formato predefinito. Il colore della rubrica si vede nell'etichetta in alto e nelle parole tra `*asterischi*`.
- **Post**: formato (4:5, 1:1, storia, reel), stato (idea → bozza → pronto → pubblicato), data prevista, slide, caption.
- **Slide**: layout pronti (copertina, scacchiera + testo, solo scacchiera, quiz, solo testo, chiusura/CTA), sfondo con immagine opzionale.
- **Scacchiera** (scheda nell'editor):
  - *Muovi*: gioca mosse legali (clic o trascinamento), naviga con ◀ ▶ o con le frecce della tastiera.
  - *Posiziona*: costruisci una posizione pezzo per pezzo (per tattiche e finali).
  - *Annota*: frecce (trascina) e case evidenziate (clic), in 4 colori; anche con il tasto destro in ogni modalità.
  - Import PGN (anche con commenti `{...}`) e FEN. La slide mostra la posizione su cui ti trovi.
  - Ogni posizione può avere un commento, mostrato come testo nei video.
- **Video (reel/storie)**: spunta "Anima le mosse" su una slide, scegli da quale posizione partire; l'animazione arriva fino alla posizione selezionata nella scheda Scacchiera. Anteprima con ▶ (con musica), esportazione in MP4 1080×1920 con la musica incorporata.
- **Esportazione**: PNG della slide corrente, ZIP di tutto il carosello, MP4 per reel/storie. Poi carichi tutto a mano su Instagram.
- **Stile e scacchiera**: colori, font, handle, logo, tema della scacchiera, set di pezzi, coordinate, notazione italiana/inglese, backup.

## Rubrica chesSolve

Ogni nuovo post della rubrica chesSolve parte da 5 slide pronte:

1. **Quiz**: posizione + testo (es. "Mossa al *nero* e matto in 2"). Scheda Scacchiera → *Posiziona* per mettere i pezzi (imposta il tratto), *Annota* per la freccia dell'ultima mossa. ⇅ gira la scacchiera.
2. **Temi tattici**: elenco modificabile, con suggerimenti a un clic (rimozione del difensore, matto delle spalline…).
3. **Spoiler**: avviso fisso con invito a pensarci (testo modificabile).
4. **Soluzione video**: "Copia scacchiera da un'altra slide… → Slide 1", poi gioca la soluzione in *Muovi*. Per ogni mossa scegli il simbolo (!! geniale, □ forzata, # matto, ?…; il # è automatico) e un commento. Questa slide viene esportata come MP4 dentro lo ZIP (Instagram accetta video nei caroselli).
5. **Saluti**: like, condividi, segui (pulsanti modificabili).

Il modello si può assegnare anche ad altre rubriche da "Modifica rubrica".

## Rubrica chesStrategy

Post da 4 pagine: **Sfidanti** (copertina con i due giocatori, titolo/Elo, torneo · anno · risultato), **la partita animata** (con varianti, simboli e musica in loop), **Lo sapevi?** (curiosità da scrivere) e **pagina conclusiva** (like, condividi, segui).

Il modo più veloce: nella rubrica chesStrategy premi **⚡ Video da partita** e incolla il PGN. Nomi, Elo, torneo, anno e risultato vengono presi dalle intestazioni del PGN.

## Import rapido tattiche (Lichess)

In libreria, nella rubrica chesSolve (o in "Tutti i post"): **🧩 Importa tattiche**.

- **Cerca su Lichess**: scegli tema (matto in 2/3, forchetta, sacrificio…), difficoltà, quante (massimo 7) e quante volte devono essere state giocate almeno.
- **Incolla link / CSV**: link `lichess.org/training/…`, ID dei puzzle o righe del CSV del [database puzzle](https://database.lichess.org/#puzzles) (massimo 7 per volta).
- Prima di importare vedi l'anteprima della slide quiz, rating, temi e soluzione, e scegli quali tenere.
- Le tattiche già importate (anche se poi hai cancellato il post) vengono segnalate e non si possono reimportare. L'elenco è incluso nel backup.
- Ogni tattica diventa un post chesSolve completo: titolo "Mossa al bianco/nero e matto in N", ultima mossa dell'avversario con freccia, temi in italiano, soluzione animata, caption con il credito a Lichess (CC0).

## Video: partite, varianti e musica

- **⚡ Video da partita** (in libreria): incolla un PGN (o carica un file .pgn) e ottieni subito un post con copertina, partita animata, chiusura e musica. "Inizia dalla mossa n°" salta l'apertura.
- Nell'editor, sulla slide con la scacchiera: **⚡ Importa partita (PGN) e anima**. Nei post chesSolve può aggiornare anche la posizione della slide quiz.
- **Varianti**: quelle del PGN tra `( )` vengono importate. Nel video ogni variante viene mostrata **prima** della mossa principale, poi compare "↩ Torniamo alla linea principale". In Scacchiera, giocando una mossa diversa da quella registrata puoi scegliere "Crea variante" o "Sostituisci linea". Le varianti si vedono tra parentesi nell'elenco mosse e sono cliccabili.
- Simboli e commenti del PGN (`!!`, `?`, `$3`, `{commento}`) diventano i simboli e i testi del video.
- **🧠 Analizza con Stockfish** (casella nell'import, serve `npm run studio` e `brew install stockfish`): il motore valuta ogni posizione (~1–1,5 min per 40 mosse) e aggiunge i simboli solo sulle mosse notevoli: **Geniale** (pezzo lasciato in presa senza peggiorare la posizione), **Ottima** (unica mossa buona, max 4 a partita), **Dubbia / Errore / Errore grave** (con la **freccia verde** della mossa migliore sulla posizione prima dell'errore), **Forzata**. Le **frecce rosse** sono le minacce tattiche (catture o scacchi) di chi ha appena mosso. Errori e sacrifici vengono ricontrollati con 4× il tempo. Simboli e frecce già presenti nel PGN restano; tutto è modificabile nella scheda Scacchiera. Impostazioni: `STOCKFISH_PATH`, `STOCKFISH_MS` (ms per posizione, default 400).
- **Musica**: la traccia scelta (default per chesSolve: ChesSpace Enigma) viene mixata **dentro l'MP4**, ripetuta in loop per tutta la durata, con dissolvenza finale. Puoi cambiare traccia, caricarne una tua o regolare il volume.

## Server locale: bot Telegram e CURIOSITY

Tutte le impostazioni stanno in un unico file, **`.env`** (modello: `.env.example`). Non va condiviso.

```bash
npm run studio   # sito + server (bot Telegram e CURIOSITY) insieme
```

(`npm run server` avvia solo il server, se il sito è già acceso.)

### Bot Telegram per i soci
1. Crea il bot con [@BotFather](https://t.me/BotFather) (`/newbot`) e metti il token in `TELEGRAM_BOT_TOKEN`.
2. Ogni socio scrive `/start` al bot: il bot risponde con il suo ID. Metti gli ID in `TELEGRAM_ALLOWED_USERS` (separati da virgola) e riavvia.
3. Quando un post passa a **Pronto**, l'app crea lo ZIP (PNG + MP4 in ordine) e lo manda al server; i soci ricevono un avviso. Comandi: `/pronti` (elenco con pulsanti) e `/tutti`.
4. Se il post viene modificato dopo, il badge diventa **⟳ Aggiorna bot** (clic per reinviare). Se torna a bozza/pubblicato o viene eliminato, sparisce dal bot.

Il server deve restare acceso perché il bot risponda. Limite Telegram: 50 MB per ZIP.

**Gestire i soci senza riavviare.** L'amministratore (`TELEGRAM_ADMINS`, vuoto = il primo ID di `TELEGRAM_ALLOWED_USERS`):
- riceve un messaggio con **✅ Autorizza / ✕ Ignora** quando uno sconosciuto scrive al bot: «Autorizza» aggiunge l'ID al `.env` e avvisa il nuovo socio;
- `/utenti` elenca i soci con il pulsante per rimuoverli; `/aggiungi ID`, `/rimuovi ID`;
- `/ricarica` rilegge il `.env`. Le modifiche fatte a mano al `.env` vengono comunque applicate da sole entro 2 secondi (tranne `API_PORT`).

### CURIOSITY: curiosità per la slide 3 di chesStrategy
Le scrive **CURIOSITY**, un agente Claude Code (`.claude/agents/curiosity.md`, modello Haiku, strumenti WebSearch + WebFetch) che il server lancia in background con `claude -p`.
- Requisito: Claude Code installato e **loggato** sul Mac che esegue lo studio (`claude`, poi `/login`). Nessuna chiave API.
- Si avvia da solo quando crei un post chesStrategy da PGN, oppure con **✨ Genera curiosità con CURIOSITY** nella slide *Curiosità*.
- Si inviano solo i dati della partita e le prime 10 mosse. Il server scarica ogni fonte proposta e tiene la curiosità solo se la pagina esiste e cita uno dei giocatori (max 3, ≤140 caratteri); le fonti vanno anche nella caption.
- 1 nuovo tentativo, poi la slide mostra i dati della partita con il motivo. Tempo tipico 20–60 s (timeout `CURIOSITY_TIMEOUT_S`, default 120).
- I risultati vengono salvati in `server/data/cache`: rigenerare la stessa partita è istantaneo ("Nuova ricerca" la rifà).
- Impostazioni nel `.env`: `CURIOSITY_MODEL` (default `haiku`), `CURIOSITY_TIMEOUT_S`, `CLAUDE_BIN`. L'agente si può usare anche a mano da Claude Code.

### Giocatori (slide «Sfidanti»)

«♟ Giocatori» nella barra laterale di ChesSpace è il censimento degli scacchisti: nome, titolo/Elo e i due medaglioni fatti a mano
(cornice bianca per quando il giocatore ha il Bianco, cornice nera per il Nero). Sono salvati in `giocatori/` dal server locale.
Nella slide Sfidanti si scelgono Bianco e Nero dal censimento: nome, titolo e medaglione vengono copiati nel post.

## AItalia News: la redazione «giornalisti»

Nella pagina AItalia News, «🗞️ Prepara edizione di oggi» crea un carosello di tre slide:
**verde** (la notizia più ripresa dalla stampa di sinistra, con il commento degli esponenti di destra), **bianca** (una notizia neutra, senza strumentalizzazione politica), **rossa** (la notizia più ripresa dalla stampa di destra, con il commento degli esponenti di sinistra).
Le tre notizie sono sempre distinte: se due slide hanno lo stesso tema il server scarta l'edizione e la rifà una volta. Il post finisce nella rubrica «Edizione del giorno», in stato Bozza, con la didascalia e le fonti.

Chi scrive è la redazione nella cartella `giornalisti/`, un progetto Claude Code a sé:

- `giornalisti/CLAUDE.md`: istruzioni del caporedattore e regole di scrittura (parole proprie, letture attribuite alle testate, temi delicati);
- `giornalisti/.claude/agents/desk-sinistra.md`, `desk-centro.md`, `desk-destra.md`: un giornalista per area (Sonnet 5.5, ragionamento medio);
- `giornalisti/testate.json`: le testate ammesse per area. Il server consente la lettura **solo** di questi siti e scarta le fonti fuori elenco o inesistenti;
- `giornalisti/edizioni/`: un file per giorno. Premendo di nuovo il bottone lo stesso giorno si riapre quello salvato; «Rifai da capo» rifà la ricerca.

```
bottone → server → claude -p (caporedattore) in giornalisti/
            → giro 1: desk sinistra ‖ desk centro ‖ desk destra (notizie del giorno, WebSearch + WebFetch sulle testate ammesse)
            → scelta di 3 notizie distinte
            → giro 2: desk destra (reazioni sulla notizia verde) ‖ desk sinistra (reazioni sulla notizia rossa)
            → JSON → controllo fonti → post a tre slide
```

Un'edizione richiede circa 1–3 minuti e costa circa 0,40–0,50 $ (prove del 22/11/2026); il timeout è `NEWS_TIMEOUT_S` (15 min).
Per cambiare istruzioni, desk o testate apri una sessione Claude Code nella cartella `giornalisti/` (la sessione «giornalisti»): le modifiche valgono dall'edizione successiva.
Alcune testate (es. Repubblica, Corriere) bloccano spesso la lettura automatica: in quel caso i desk usano le altre testate della stessa area.

### Bot Telegram di AItalia News

È un bot **separato** da quello di ChesSpace, con le sue impostazioni in `telegram.env` (modello: `telegram.env.example`, escluso da git):

1. Su Telegram apri @BotFather, `/newbot`, e copia il token in `TELEGRAM_BOT_TOKEN` di `telegram.env`. Il bot si accende da solo entro pochi secondi, senza riavviare.
2. `TELEGRAM_ALLOWED_USERS` e `TELEGRAM_ADMINS` funzionano come per ChesSpace: chi non è autorizzato riceve il proprio ID, e l'amministratore riceve il pulsante «Autorizza».

Comandi:

- **/day_news**: l'edizione di oggi. Se c'è già, arriva subito lo ZIP. Altrimenti la redazione «giornalisti» la prepara (1–3 minuti) e il server disegna da sé le slide, quindi funziona anche con lo studio chiuso. L'edizione compare poi anche nello studio, in Bozza.
- **/post**: tutti i post della pagina, dal più recente, con lo stato (Idea, Bozza, Pronto, Pubblicato) e il pulsante per scaricare lo ZIP (slide PNG + didascalia).

Lo studio manda al bot **tutti** i post di AItalia News, in qualunque stato, e li aggiorna quando li modifichi. Quando un post diventa «Pronto», gli utenti ricevono un avviso (`TELEGRAM_NOTIFY`).
Le slide disegnate sul server usano lo stesso codice dello studio (`src/render/news.ts`) e gli stessi font (`server/fonts`, licenza OFL).

## Condividere il sito con persone fidate (Cloudflare Tunnel)

In due terminali:

```bash
npm run share    # build + server su http://localhost:5181
npm run tunnel   # cloudflared: stampa un indirizzo https://….trycloudflare.com
```

Manda l'indirizzo `trycloudflare.com` alle persone fidate. Cambia a ogni avvio del tunnel e chiunque lo conosca può aprire il sito: per un accesso solo a persone autorizzate usa un tunnel con nome sul tuo dominio + Cloudflare Access, e avvia con `SHARE_HOSTS=studio.tuodominio.it npm run share`.

Nota: i dati (post, rubriche, stile) restano nel browser di chi usa il sito. Ogni persona vede i propri dati; per passare il lavoro usa *Stile e scacchiera → Esporta/Importa backup*.

## Dati

Tutto è salvato nel browser (IndexedDB). Usa **Stile e scacchiera → Esporta backup** per avere una copia JSON o spostare i dati su un altro computer.

## Crediti

I set di pezzi provengono da [lichess](https://github.com/lichess-org/lila/tree/master/public/piece), ognuno con la propria licenza (es. cburnett CC BY-SA 3.0). Logica degli scacchi: [chess.js](https://github.com/jhlywa/chess.js).

I sei simboli ChesSpace sono selezionabili sulla mossa nell’editor Scacchiera e compaiono anche nelle esportazioni; i vecchi simboli salvati restano compatibili. La musica è incorporata negli MP4.
