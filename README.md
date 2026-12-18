# Project LC

Horror co-op 2D per telefono, ispirato a Lethal Company. Grafica pixel a 1 bit, buio, torcia e audio sintetizzato.

## Come si gioca
- La nave atterra sulla superficie della luna: raggiungi l'**ingresso principale** della struttura (c'è anche un'uscita di emergenza). Fuori la luce cala con l'ora.
- Esplora la struttura, raccogli rottami e riportali alla **nave** prima di mezzanotte. 3 giorni per la **quota**: se la manchi, la Company vi licenzia (fuori dalla camera stagna).
- **Inventario a 4 slot.** La torcia è un oggetto: in mano fa il fascio, in tasca solo un alone. Gli oggetti pesanti (lingotto, corpi) si portano a due mani: niente cambio slot, niente corsa.
- **Terminale della nave:** negozio della Company (torcia, torcia pro, walkie, pala) e decollo. I rottami depositati danno crediti.
- **Salute senza barra:** la capisci dalla tuta insanguinata, dalla zoppia, dal sangue sullo schermo, dal battito e dal respiro. In nave guarisci.
- **Corpi:** chi muore lascia il corpo. Riportalo alla nave o la Company vi multa.
- **Mostri:**
  - *Strisciante*: vede e sente, carica e si aggrappa (tocca ripetutamente per liberarti, un compagno può aiutarti con la torcia).
  - *Statua*: si muove solo quando nessuno la guarda.
  - *Cieco*: sente solo i rumori, anche la voce.
  - *Pulce*: sta sul soffitto e ti cade in faccia.
  - *Ombra*: ti segue alle spalle; se la guardi scappa, se la fissi troppo si arrabbia.
  - *Raccattatore*: porta i rottami nel suo nido; non toccare il suo tesoro.
  - *Giullare*: innocuo finché gira la manovella. Quando la musica finisce, scappate fuori.
  - *Timido*: non illuminargli la faccia.
  - *Mimo* (online): ha la tuta di un compagno e ripete frasi dette davvero dai giocatori. Si può disattivare dal menu ("Il mimo può usare la mia voce").
  - I tipi di mostro cambiano ogni giorno e se ne sbloccano di nuovi salendo di livello.
- **Trappole:** mine (scattano quando ci scendi sopra) e torrette con laser.
- **Porte:** a spinta (anche i mostri) e blindate a pulsante (i mostri non le aprono).

Comandi touch: levetta sinistra muovi (in fondo = corri), levetta destra punta la torcia. Tocca uno slot per selezionarlo, toccalo di nuovo per usarlo, tienilo premuto per lasciarlo. Tocca gli oggetti vicini per raccoglierli.

Comandi PC: WASD muovi, mouse mira, Shift corri, E azione, 1-4 slot, R usa, G lascia, F torcia, Q scanner.

## Online
Chi tocca **CREA STANZA** fa da host e ottiene un codice di 4 lettere. Gli altri lo inseriscono in **ENTRA**.
I dati di gioco passano da broker MQTT pubblici (3 in parallelo, per ridondanza): funziona anche in 4G/5G, dove il collegamento diretto tra telefoni spesso è bloccato. Anche la chat vocale passa dallo stesso relay (audio compresso, ~6 KB/s solo mentre parli). Meglio usare le cuffie per evitare l'eco.
**Chat vocale di prossimità**: le voci si sentono in base alla distanza, ovattate dietro muri e porte; i vivi non sentono i morti. Col walkie acceso vi sentite ovunque, come una radio. Il pulsante MIC in alto silenzia il microfono.

## Download
- **Android**: APK nella pagina [Releases](../../releases/latest).
- **iPhone**: apri la versione web da Safari → Condividi → *Aggiungi alla schermata Home*.

## Sviluppo
- Il gioco è tutto in `www/` (HTML/JS, senza build).
- `npm run serve` lo avvia in locale. Con `?net=local` il multiplayer si prova su più schede dello stesso browser.
- Push su `main` → la PWA viene pubblicata su GitHub Pages.
- Tag `v*` → GitHub Actions compila l'APK firmato e crea la release.
