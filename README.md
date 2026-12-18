# Project LC

Horror co-op 2D per telefono, ispirato a Lethal Company. Grafica pixel a 1 bit, buio, torcia e audio sintetizzato.

## Come si gioca
- Esplora la struttura, raccogli rottami e riportali alla **nave**. Hai tempo fino a mezzanotte.
- Hai 3 giorni per raggiungere la **quota**. Se ce la fai, la quota sale; se non ce la fai, sei licenziato.
- La **torcia** si scarica e si ricarica in nave. Attenzione: i mostri notano la luce puntata addosso.
- **Correre fa rumore**, gli oggetti pesanti rallentano, lasciare cadere un oggetto fa rumore.
- Hai 100 di salute (la tuta nella barra si colora di rosso). I mostri caricano, balzano e possono aggrapparsi: tocca ripetutamente per liberarti. Un compagno può aiutarti puntando la torcia sul mostro. In nave la salute si ricarica.
- Porte a spinta (si aprono andandoci addosso, anche i mostri) e porte blindate a pulsante (i mostri non le aprono: chiudile alle tue spalle).
- Alcune stanze sono illuminate: si vede meglio, ma anche i mostri ti vedono meglio.
- La nave ha il pavimento blu, le strisce gialle e nere sulle uscite e le insegne EXIT verdi.

Comandi touch:
- Levetta sinistra per muoverti (tirata fino in fondo = corri), levetta destra per puntare la torcia.
- Tocca la torcia, l'oggetto in mano o lo scanner nella barra in basso per usarli.
- Tocca un oggetto vicino per raccoglierlo. Tocca la console della nave due volte per decollare.

Comandi PC: WASD muovi, mouse mira, Shift corri, E o clic azione, F torcia, Q scanner, G lascia/deposita.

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
