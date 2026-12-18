# Project LC

Horror co-op 2D per telefono, ispirato a Lethal Company. Grafica pixel a 1 bit, buio, torcia e audio sintetizzato.

## Come si gioca
- Esplora la struttura, raccogli rottami e riportali alla **nave**. Hai tempo fino a mezzanotte.
- Hai 3 giorni per raggiungere la **quota**. Se ce la fai, la quota sale; se non ce la fai, sei licenziato.
- La **torcia** si scarica e si ricarica in nave. Attenzione: i mostri notano la luce puntata addosso.
- **Correre fa rumore**, gli oggetti pesanti rallentano, lasciare cadere un oggetto fa rumore.
- **SCAN** mostra il valore degli oggetti vicini.
- Per partire: tocca la console in alto nella nave, poi tocca di nuovo per confermare.

Comandi PC: WASD muovi, Shift corri, E azione, F torcia, Q scanner.

## Online
Chi tocca **CREA STANZA** fa da host e ottiene un codice di 4 lettere. Gli altri lo inseriscono in **ENTRA**.
La connessione è P2P (WebRTC tramite PeerJS): non c'è un server del gioco.

## Download
- **Android**: APK nella pagina [Releases](../../releases/latest).
- **iPhone**: apri la versione web da Safari → Condividi → *Aggiungi alla schermata Home*.

## Sviluppo
- Il gioco è tutto in `www/` (HTML/JS, senza build).
- `npm run serve` lo avvia in locale. Con `?net=local` il multiplayer si prova su più schede dello stesso browser.
- Push su `main` → la PWA viene pubblicata su GitHub Pages.
- Tag `v*` → GitHub Actions compila l'APK firmato e crea la release.
