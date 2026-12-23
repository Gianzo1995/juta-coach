# Juta Coach — istruzioni per Claude Code

App di analisi del movimento per **Juta Health & Fitness** (3 sedi in Trentino: Trento Centro, Ravina, Rovereto).
Una camera riprende chi si allena, il riconoscimento della posa (MediaPipe) trova i punti del corpo, un motore
di regole conta le ripetizioni, rileva gli errori di esecuzione e dà un feedback immediato (voce, colore, manichino).

## Chi è l'utente

Gianluca, titolare di Juta. **Non è uno sviluppatore.**
- Rispondi in italiano, con parole semplici; spiega le scelte tecniche in una o due frasi.
- Sii diretto e onesto sui limiti: se qualcosa non è affidabile (camera, angolazione, soglie), dillo chiaramente.
- Preferisce procedere a piccoli passi e provare subito.
- Le soglie degli errori vanno calibrate con i suoi istruttori: non presentarle mai come valori validati.

## Struttura

| Percorso | Cosa contiene |
|---|---|
| `esercizi/catalogo/*.json` | **Catalogo esercizi**: regole (`config_app`) + scheda tecnica (`scheda`). Fonte unica per PC e telefono. La vecchia `panca` è stata sostituita da PET-012, la vecchia `lat_machine` da DOR-020. Cataloghi: base, PETTORALI 001-080, DORSALI 001-064, SPALLE DEA/DEL/DEP (gruppo «Spalle»), GAMBE GLU/QUA/FEM/ADD/ABD/POL (gruppi Glutei, Quadricipiti, Femorali, Adduttori, Abduttori, Polpacci), BRACCIA BIC/TRI/AVA (Bicipiti, Tricipiti, Avambracci), ADDOMINALI ADM 001-053 (Addominali), TOTALBODY TOT 001-052 (Total body), OBLIQUI OBL 001-033 (Obliqui), LOMBARI LOM 001-014 (Lombari). Lo `squat` di `base.json` è solo un banco di prova del motore: sul telefono è nascosto (`NASCOSTI` in `costruisci.py`) e si usa QUA-016, con le stesse regole. |
| `motore/regole.py` | Motore delle regole (Python, versione PC). |
| `web/motore.js` | Lo stesso motore in JavaScript (telefono). **Deve restare identico a `regole.py`.** |
| `web/app.html` | Interfaccia telefono: live, manichino digitale, revisione, ricerca esercizi, "Come si fa". |
| `web/costruisci.py` | Genera `sito/` (versione online) e `sito_claude/` (artifact claude.ai). |
| `web/vendor/` | MediaPipe tasks-vision 0.10.21 (wasm, bundle) e modelli `pose_landmarker_full.task` (in uso) e `_lite` (ripiego). Non modificare. |
| `prova_motore.py` | Autotest del motore con movimenti simulati (squat, panca, lat DOR-020, piegamenti, alzate, ponte, calf raise) + prova che ogni esercizio analizzabile giri senza bloccarsi. |
| `prove/parita.py` | Verifica che Python e JavaScript diano gli stessi risultati (richiede Node). |
| `avvia.py`, `motore/posa.py`, `*.bat`, `config.yaml` | Versione PC con webcam (Windows, Python 3.12). |

## Regole di lavoro

1. **Ogni modifica al motore va fatta in entrambi** (`motore/regole.py` e `web/motore.js`), poi:
   ```
   python prova_motore.py
   python prove/parita.py
   python web/costruisci.py
   ```
   Tutti e tre devono passare prima di un commit. La GitHub Action li riesegue ad ogni push.
   Nei dati simulati evita valori che cadono esattamente su una soglia (es. angoli interi a 5° dal minimo):
   Python e JavaScript possono differire nell'ultima cifra di `acos` e contare un fotogramma diverso.
2. **Push su `main` = pubblicazione automatica** su GitHub Pages (https://gianzo1995.github.io/juta-coach/).
   Il sito è pubblico: niente dati di clienti, chiavi o informazioni riservate nel repository.
3. **Privacy**: nessun video o immagine lascia il telefono. Non aggiungere invii di immagini a server o API.
   L'unica chiamata esterna ammessa è "Spiegamelo meglio" nella versione artifact, che invia solo numeri.
4. Le cartelle `sito/` e `sito_claude/` sono generate: non modificarle a mano e non salvarle nel repository.
5. Per provare l'app senza camera esiste un aggancio di test: se `window.__JUTA_PROVA = { posa(tv, w, h) }`
   è definito prima del caricamento, sostituisce il riconoscimento della posa (usato nei test con Playwright).

## Formato del catalogo

Ogni voce: `{ "id", "nome"?, "gruppo"?, "scheda", "config_app" }`.
- `nome` va sempre indicato (se manca si ricava dai riferimenti in `regressione_progressione` che iniziano con la
  maiuscola, altrimenti si usa l'id). `gruppo` è facoltativo: si ricava dal prefisso dell'id (PET → Petto).
- `config_app.eredita_da`: la variante parte dalla config del base e sovrascrive solo i campi indicati.
  `misure` e `testi_errori` si uniscono per nome (`null` toglie una singola misura/testo); **tutto il resto
  (`ripetizione`, `errori`, testi, liste…) se presente sostituisce** quello del base (regola del generatore del catalogo).
- **Integrazioni dell'app** (`esercizi/integrazioni.json`): il catalogo di Gianluca resta intatto; le aggiunte dell'app
  (conversione dei controlli di velocità a discesa/pausa/salita, impostazioni, avvisi di sicurezza, testi superati)
  stanno qui come `{"id", "imposta": {percorso: valore}, "motivo"}` e vengono applicate prima dell'ereditarietà
  da `leggi_catalogo()` in `motore/regole.py` (usata anche da `costruisci.py` e dalla prova di parità).
  Se un percorso non trova il campo o l'errore, il caricamento si ferma con un messaggio: va aggiornata l'integrazione.
  Quando arriva un nuovo catalogo: sostituire il file in `esercizi/catalogo/`, rilanciare i test, sistemare le integrazioni.
- Il motore richiede visibili solo i punti delle misure usate dalla ripetizione e dagli errori.
- Punti usabili: `naso`, `spalla`, `gomito`, `polso`, `anca`, `ginocchio`, `caviglia`, `tallone`, `punta` (alias `punta_piede`).
  Il naso è unico ma nella posa esiste anche come `naso_sx`/`naso_dx`. Un punto sconosciuto esclude l'esercizio dall'analisi (`valida`).
  Punti extra (meno stabili): `orecchio`, `indice`, `mignolo`, `pollice` (indici MediaPipe 7/8, 19/20, 17/18, 21/22):
  usarli solo in misure con `"facoltativa": true` (i punti non sono obbligatori: se non si vedono la misura salta in quel
  fotogramma, il conteggio continua). `distanza` con `"rispetto_inizio": true` = variazione rispetto all'inizio della serie
  (come `posizione`), in punti percentuali della scala. Pilota (14/11/2026): testa PET-001 (angolo_orientato anca-spalla-orecchio,
  `ancora` anca), spalle che salgono DOR-004/BIC-002/TRI-022 (orecchio-spalla), polso piegato PET-012/DEA-008 (gomito-polso-indice).
- `distanza` con `"asse": "x"` = solo distanza orizzontale (es. bilanciere lontano: polso-caviglia in % della coscia, stacchi
  GLU-011/016/022, FEM-003/004/007/010); `"asse": "y"` = verticale con segno, positivo se il primo punto sta sopra
  (mento sopra la sbarra: naso-polso, trazioni DOR-048/050/051/052/060/061).
- Misura automatica `partenza` (errori "fine"): valore più disteso della misura di ripetizione nella sosta prima della
  ripetizione (controllo in alto, punto C): PET-001 braccia non distese, PET-056/058/059 ritorno incompleto.
- `lato: "alternato"`: `crea_analizzatore()` / `creaAnalizzatore()` crea un `AnalizzatoreAlternato` (un analizzatore per lato,
  ripetizioni numerate in un'unica serie, eventi con `lato`; gli errori escono insieme alla ripetizione, quindi la voce arriva
  a fine ripetizione). Camera di tre quarti. BIC-014, BIC-017, DEA-023, DEA-026 (questi due con scelta "Alternate/Solo destro/Solo sinistro").
  Usare sempre la funzione crea_analizzatore (app, avvia.py, prove).
- Braccia troppo basse (misura `braccia` già presente) aggiunto a PET-045/054/062.
- `ruota_immagine` (90 = orario, -90 = antiorario, 180): l'app ruota il fotogramma prima di MediaPipe (la persona sdraiata
  appare in piedi) e riporta i punti all'immagine originale (`quadroRuotato` / `posaDaRuotata` in app.html); il motore non
  cambia. Impostazione "Guardando il telefono, dove hai la testa?". Resi analizzabili (14/11/2026, regole proposte dall'app,
  DA PROVARE IN SALA: non verificato con MediaPipe vero): ABD-001 (distanza caviglie), ABD-002/010 clamshell (distanza
  ginocchia + piedi uniti), DEL-010 (regole di DEL-005 senza busto, lato alternato).
- Vista frontale a scelta (impostazione "Dove hai messo la camera?": "Di lato" = regole di prima, "Di fronte (ginocchia)")
  su 22 squat a due gambe (QUA-001/016-022/027/030-032/039-041/050/053/054/057-059, GLU-012): conteggio con `discesa_anca`
  (distanza anca-caviglia in % della larghezza delle spalle), `ginocchia_dentro` (distanza ginocchia/caviglie sotto 80%),
  spalle storte (`inclinazione` spalla_sx→spalla_dx, 90 = dritte, oltre 12°). `"muovi": "punti"` in una misura distanza:
  il fantasma sposta solo i due punti. Regole proposte dall'app, da tarare.
- Camera a 60 fps (prova) per gli esercizi in modalità balistica o con `?fps=60` nell'indirizzo; il pannello "Angoli"
  mostra gli fps reali della camera. Da verificare su iPhone se Safari li concede e se il modello full regge.
- Stato 14/11/2026: 405 esercizi analizzabili (+4 sdraiati). Tutti i controlli aggiunti oggi sono regole proposte
  dall'app, provate solo con movimenti simulati: da provare con il telefono e tarare in sala.
- Tipi di misura: `angolo` (3 punti, 0-180), `angolo_orientato` (3 punti: 180 = in linea, meno di 180 = punto
  centrale SOTTO la retta tra gli estremi, più di 180 = SOPRA; per corpi orizzontali/inclinati, es. bacino nei
  piegamenti), `inclinazione` (2 punti [A, B]: 0 = B sopra A, 90 = orizzontale, 180 = B sotto A),
  `posizione` (spostamento verticale rispetto all'inizio, in unità di un segmento `scala`),
  `angolo_avanti` (3 punti [A, B, C], 0-360 misurato dal davanti della persona, capito dal naso rispetto al vertice:
  meno di 180 = C davanti, 180 = in linea, più di 180 = C dietro; es. anca nei kickback, gamba oltre la linea del busto;
  richiede il naso visibile; se il naso è quasi sopra il vertice resta il verso precedente),
  `distanza` (`punti` [A, B] e `scala` [C, D]: distanza A-B in **percentuale** di C-D, 100 = uguali; i punti possono avere
  il lato nel nome, es. `ginocchio_sx`/`ginocchio_dx`, per misurare tra i due lati; nell'app compare in %),
  `durata` (solo dichiarativa: la durata la calcola il motore a fine ripetizione).
- **Misure di tempo automatiche** (secondi, usabili negli errori con `momento: "fine"`):
  `durata` (ripetizione intera: dall'uscita dalla posizione iniziale al ritorno), `discesa` (dall'uscita dalla posizione
  iniziale all'arrivo in basso), `pausa` (tempo entro `ripetizione.tolleranza_pausa`, default 5, dal punto più basso),
  `salita` (dal basso al ritorno in posizione iniziale). Per velocità e fermi usare `discesa`/`pausa`, non `durata`.
- `impostazioni` (facoltativo): scelte del cliente prima della serie, es.
  `[{"id": "lato", "domanda": "Quale braccio lavora?", "opzioni": [{"etichetta": "Destro", "imposta": {"lato": "dx"}}, ...]}]`.
  `imposta` accetta percorsi: `"lato"`, `"ripetizione.<campo>"`, `"misure.<nome>"` (es. misura diversa per lato),
  `"errori.<id>"` (aggiunge/sostituisce un errore), `"errori.<id>.<campo>"`.
  Gamba in vista frontale: angolo `[anca_<altro lato>, anca_<lato>, caviglia_<lato>]` con `ancora` sull'anca opposta
  (90 = gamba sotto l'anca, più di 90 = aperta, meno = oltre il centro), impostato per lato con `misure.gamba`. Applicate da `applica_impostazioni` / `applicaImpostazioni` (identiche).
- `modalita: "isometrica"` (facoltativo): tenute al posto delle ripetizioni. `ripetizione` = `{misura, tenuta_minimo,
  tenuta_massimo}`: la tenuta parte dopo 0,5 s nell'intervallo e finisce dopo 1 s fuori; l'evento è una `ripetizione` con
  `tenuta: true` e `durata_s` = secondi tenuti. Errori "durante": ignorati nel primo secondo (assestamento) e contati solo se
  durano 1 s di fila; errori "fine" sulla `durata`. `ripetizione.tenuta_anche`: condizioni in più, tutte necessarie,
  `[{misura, minimo?, massimo?}]` (es. plank: corpo orizzontale E braccio sotto la spalla; front lever: braccia verso la
  sbarra), così stare in piedi o sdraiati a terra non fa partire il cronometro. `messaggio_tenuta` = testo durante la tenuta. Nell'app il contatore
  mostra i secondi (a voce ogni 10 s). Esempi: QUA-006 wall sit, DOR-064 front lever.
- `modalita: "balistica"` (facoltativo): salti e swing continui; la prima ripetizione parte senza i 0,5 s fermi e la
  finestra massima è 3 s (se `ripetizione.durata_massima` non dice altro). Esempi: QUA-002/010/063, GLU-019/021.
- `avviso_sicurezza` (facoltativo): testo mostrato in rosso nella scelta dell'esercizio e in cima a "Come si fa".
  Con `lato: "entrambi"` il motore crea anche `<misura>_asimmetria`.
- `ancora` (facoltativo, misure ad angolo): punto che resta fermo nel "fantasma" del manichino.
  Se manca: negli angoli di spalla (anca-spalla-braccio) resta fermo l'anca, altrimenti l'estremo più vicino al pavimento.
- `analizzabilita: "non_analizzabile"` → l'esercizio compare solo come scheda, senza analisi.
- `testi_errori[id]`: `cosa_succede`, `perche_conta`, `come_correggere`, `frase_da_ricordare`
  (detta a voce in diretta), `frase_alternativa` (facoltativa, se l'errore si ripete 3 volte).
  `{valore}` e `{soglia}` nei testi vengono sostituiti con i numeri misurati.


## App telefono: scelte tecniche

- Modello di posa **full** (più preciso del lite; ripiego automatico su lite se non si carica). Il pannello "Angoli"
  mostra fps, tempo di elaborazione, risoluzione camera e modello in uso.
- Camera richiesta a 1920×1080, registrazione per la revisione a 8 Mbit/s.
- Ogni fotogramma viene copiato su una canvas (`quadro`): lo stesso fotogramma viene analizzato e disegnato,
  così lo scheletro non resta indietro rispetto all'immagine.
- Vista di lato: i segmenti del lato lontano dalla camera (spesso stimati perché coperti) sono disegnati tenui.

## Comportamento del motore (da non rompere)

- Correzione anticipata: gli errori di ampiezza (stessa misura della ripetizione, statistica verso il fondo)
  vengono segnalati al punto di inversione (isteresi 5), non a fine ripetizione. A fine ripetizione si
  ricontrollano con i valori finali.
- Eventi: `ripetizione` (con `inizio_t`, `fondo_t`, `fine_t`, minimi/massimi), `errore` (con `t`, `t_origine`,
  `valore`, `soglia`, `anticipato`), `serie` (dopo 6 s senza persona o senza movimento, o con `termina()`),
  `annullata` (`ripetizione`, `inizio_t`, `motivo`: `non_chiusa` | `troppo_lunga`): la finestra non conta e l'app
  toglie dalla revisione gli errori di quella finestra.
- Regole della nota del catalogo (§4): gli errori "durante" si valutano solo a ripetizione in corso; `posizione`
  è misurata rispetto all'inizio della serie; la **prima** ripetizione di una serie si apre solo dopo 0,5 s fermi
  nella posizione di partenza (le successive no, così le ripetizioni continue contano); una finestra più lunga di
  `durata_massima` (3 × durata prevista da `scheda.tempo`, minimo 6 s) viene scartata; se dopo l'inversione si
  torna indietro di oltre 12° senza arrivare alla partenza → "ripetizione non chiusa".

## Revisione indipendente (11/11/2026) e correzioni (16/11/2026)

- Corretti: misura `posizione` (spostamento dalla partenza ÷ segmento misurato alla partenza: prima il tremolio della posa
  dava falsi "Talloni a terra"/"Glutei staccati"/"Petto staccato" in 55 esercizi); esitazione in discesa (risalita sotto
  1/3 del movimento e poi di nuovo giù = ripensamento, la ripetizione continua: `FRAZIONE_RIPENSAMENTO`); video con più
  serie (gli eventi in app portano `serie`); etichetta massimo/minimo in revisione; caratteri Barlow incorporati da
  `web/fonti/` (licenza OFL, nessuna richiesta a Google); voce "N secondi" a fine tenuta; finestra fissa 3 s nei balistici.
- Restano aperti (minori): "Scendi di più" detto a voce durante un'esitazione (la revisione poi lo toglie); appesi alla
  sbarra (AVA-001/002/003) che possono partire stando in piedi a braccia alzate (front lever DOR-064 sistemato con
  `tenuta_anche`);  smoothing condiviso tra i lati al cambio di lato automatico; `prove/parita.py` confronta solo
  una parte dei campi; versione PC: modello "latest" senza versione fissa e scelte prima della serie non applicate.

## Decisioni già prese

- Uso anonimo per ora (nessun riconoscimento del cliente). Notifiche all'istruttore rimandate.
- Gestionale della palestra: Angel1 (integrazione futura, API da verificare).
- Prima del pilota in sede servono informativa e valutazione d'impatto GDPR e l'accordo/autorizzazione
  per le riprese dello staff (art. 4 Statuto dei Lavoratori).

## Prossimi passi consigliati (richieste dal catalogo, non ancora fatte)

- ~~A. Angolo con segno~~ (fatto: `angolo_orientato`; i piegamenti hanno "bacino_cede" e "sedere_alto" via integrazioni).
  Verso avanti/indietro: fatto con `angolo_avanti` (kickback GLU-023/029, GLU-006, GLU-027). Da valutare: busto in PET-047, PET-054.
- ~~B. Fasi della ripetizione~~ (fatto: misure `discesa`, `pausa`, `salita`).
- ~~C. Controllo in alto~~ (fatto: misura automatica `partenza`).
- ~~D. Misura `distanza`~~ (fatto: ADD-007, ABD-006/007/011 analizzabili via integrazioni, distanza tra le ginocchia
  in % della larghezza delle anche; regole proposte dall'app, da tarare). Da usare anche per larghezza presa, ginocchia-mani.
- ~~E. Scelta del lato che lavora~~ (fatto con `impostazioni`, es. PET-006; anche numero di tavolette PET-020).
  Funziona anche in vista frontale: DEL-007 reso analizzabile via integrazioni con le regole di DEL-005.
  Da valutare con Gianluca: DEL-009, DEL-013, DEL-014/015, DEP-007 (servono regole scritte da lui).
- ~~Avviso di sicurezza per esercizi solo-scheda~~ (fatto: `avviso_sicurezza`, es. PET-018).
- ~~Scelta del lato in vista frontale~~ (fatto: affondi laterali QUA-013/038, cossack ADD-004/005, adduzioni ADD-006/008,
  abduzioni ABD-005/012, fire hydrant ABD-003/013 con camera dietro; regole proposte dall'app, da tarare).
- ~~Angolo con verso oltre 180°~~ (fatto: `angolo_avanti`).
- ~~Modalità balistica~~ (fatto: QUA-002, QUA-010, QUA-063, GLU-019, GLU-021 con scelta della mano).
- ~~Modalità isometrica~~ (fatto: QUA-006 wall sit, DOR-064 front lever, regole proposte dall'app).
- Dopo: inclinazione delle spalle / rotazione del tronco (vista frontale), ripetizioni alternate sx/dx (PET-008),
  allineamento misurato sulla gamba che resta a terra (PET-008), conteggio sull'altezza della spalla,
  velocità del movimento e confronto tra ripetizioni della serie (PET-011 esplosivi).
- Rimandati: soglie per cliente (serve identificazione, insieme ad Angel1), due camere / vista dall'alto.

## Stato attuale e come riprendere (aggiornato 11/11/2026)

- **Schede pronte e "Le mie schede" (27/11/2026)**: `esercizi/schede_pronte.json` (domande, avviso, schede; 30 schede:
  5 obiettivi × 3 livelli × 2/3 giorni, proposte dall'app e da far controllare agli istruttori; generate con uno script fuori dal repo).
  `costruisci.py` lo incorpora come `SCHEDE_PRONTE` e si ferma se un esercizio non è nel catalogo. In app: pulsanti in home,
  vista `schede` (3 domande → proposta con avviso rosso → "Usa questa scheda" = `JutaSchede.usaPronta`). Il catalogo non ha
  cardio né stretching/mobilità.
- **"Le mie schede" (`web/schede.js`, vista `mie-schede`)**: script normale inserito da `costruisci.py` al posto di
  `/*__MIE_SCHEDE__*/`, avviato da app.html con `JutaSchede.avvia(api)`. Schede → giorni (aggiungi, rinomina, duplica,
  sposta, elimina) → esercizi dal catalogo (ricerca + filtro per gruppo, frecce ▲▼, togli) → dettagli (serie, ripetizioni
  come testo "10"/"8-10"/"30 s", kg, recupero in secondi, tempo proposto dalla `scheda.tempo` del catalogo, note).
  Salvate solo sul telefono: localStorage `juta-schede` (`{versione: 1, schede: [...]}`, ripulite da `pulisci()` a ogni
  lettura). Le schede della prima versione (`juta-mie-schede`, giornate A/B) vengono copiate una sola volta
  (`juta-mie-schede-copiate`). Nessun `prompt/confirm`: fogli dal basso (`foglio()`). Codice senza funzioni recenti
  (iPhone non nuovi). Prove: Playwright su `sito/` con viewport 375×667 (non nel repo).
  **Esporta/Importa** (16/12/2026): file JSON `{app: "juta-coach", tipo: "schede", versione, schede, storico?}` con il foglio
  di condivisione (`navigator.share` con file) o scaricamento; importa = Aggiungi (nuovi id) o Sostituisci; lo storico si unisce
  per id. "Esporta questa scheda" = una sola scheda senza storico.
  **Inizia allenamento** (pagina `allena`): scelta "Con la camera" / "Senza camera" (ricordata in `juta-allenamento-modo`).
  Con camera: `api.avviaSerie` = `avviaLiveScheda()` in app.html (scegli + scelte dell'esercizio, `allena` globale, pulsante
  `#b-fine-serie`); la serie finisce con "Serie finita", Stop o 6 s fermi (evento `serie`) → `concludiSerieScheda()` chiude
  camera e registrazione e restituisce `{rip, corrette, tenuta, errore}`; "Rivedi la serie" apre la revisione e torna alla
  scheda (`ritornoRevisione`). Senza camera: ripetizioni/secondi e kg con −/+, "Serie fatta". Poi timer di recupero (fine
  calcolata sull'orologio, voce a 10 s e "Via", +30 s, Salta), ripetizioni e kg correggibili; Indietro/Salta tra esercizi,
  "Come si fa" (torna con `JutaSchede.torna`). Esercizi non analizzabili: solo serie a mano. Stato in
  `juta-allenamento-in-corso` (si riprende entro 4 ore). Schermo acceso con `navigator.wakeLock` dove c'è (iOS 16.4+).
  **Storico** (`juta-storico`, `{versione, sessioni: [{id, data, fine, scheda, giorno, modo, esercizi: [{uid, id, nome,
  serie: [{rip, kg, corrette?, tenuta?, camera?}]}]}]}`): ogni serie salvata subito; pagina "Storico allenamenti" (apri,
  elimina), "Ultima volta" durante l'allenamento, "Le ultime volte" nei dettagli dell'esercizio, kg proposti dall'ultima volta;
  il carico di ogni serie fatta (o corretto nel recupero) diventa il `kg` dell'esercizio nella scheda (`aggiornaKgScheda`).
  Prove Playwright (fuori dal repo): camera finta di Chrome + `__JUTA_PROVA` con uno squat simulato (3 ripetizioni contate).
  Da verificare su iPhone: permesso della camera a ogni serie (la camera si chiude durante il recupero), voce del timer
  con lo schermo bloccato, foglio di condivisione per l'esporta.
- **Lombari (27/11/2026)**: 14 esercizi LOM (gruppo «Lombari»), 10 analizzabili (7 del catalogo + tenute LOM-002 superman
  isometrico, LOM-006 plank inverso, LOM-011 Sorensen hold, regole proposte dall'app). Iperestensioni LOM-007/008/009/010 e
  back extension su fitball LOM-013: anca con `angolo_orientato` [spalla, anca, ginocchio] (180 = in linea, >180 = piegati,
  <180 = oltre la linea), soglie del catalogo convertite (x → 360-x); "oltre la linea" (`iperestensione`, sotto 165): nelle
  iperestensioni sulla misura `partenza` (sosta in alto prima della ripetizione: si sente alla ripetizione dopo, l'ultima non
  è controllata), in LOM-013 al punto di inversione. LOM-012 alla macchina: oltre la verticale ancora non segnalabile
  (busto seduto, nessuna misura con verso adatta). LOM-001 tenuta in alto su `pausa` (tolleranza 3°). Avviso rosso LOM-014.
  Restano solo scheda LOM-003/004/005 (arti alternati sovrapposti di lato). Totale: 626 esercizi sul telefono, 483 analizzabili,
  545 integrazioni. Note: `NOTE_PER_IL_MOTORE` versione 8.
- **Obliqui (25/11/2026)**: 33 esercizi OBL (gruppo «Obliqui»), 11 analizzabili (9 del catalogo + plank laterale OBL-008/009
  e Pallof isometrico OBL-019 in modalità isometrica, regole proposte dall'app). Flessioni laterali OBL-014/024: misura
  `flessione` = inclinazione della linea delle spalle (spalla opposta → spalla del lato del carico, 90 = dritte), con scelta
  "Da che lato tieni il carico?": conta solo quel lato (nota §6: prima l'altro lato contava una ripetizione in più).
  OBL-010 con `angolo_orientato` e senza la modalità tenuta ereditata da OBL-008. 9 controlli di velocità convertiti,
  avviso rosso OBL-016 windmill. Solo scheda: rotazioni del busto (servono due camere o camera dall'alto), esercizi su un fianco.
  Totale: 612 esercizi sul telefono, 473 analizzabili, 534 integrazioni. Note: `NOTE_PER_IL_MOTORE` versione 7.
- **Total body (17/11/2026)**: 52 esercizi TOT (gruppo «Total body»), 15 analizzabili come da catalogo; integrazioni:
  4 controlli di velocità convertiti, modalità balistica su burpee (TOT-001 e varianti), girata con kettlebell TOT-035
  (con scelta della mano) e wall ball TOT-045, scelta del braccio su renegade row TOT-031 (non alternato: di lato si vede
  solo il braccio verso la camera), avvisi rossi su olimpici TOT-011→020, TOT-005/025/027/028/029/036/037/048/049.
  Non fatto: "statistica estesa oltre la chiusura" (braccia distese sopra la testa nei thruster TOT-022/026/038/042 e
  altezza del kettlebell GLU-019): i thruster contano e controllano solo lo squat. Back lever TOT-044 resta solo scheda.
  Totale: 579 esercizi sul telefono, 461 analizzabili, 519 integrazioni. Note: `NOTE_PER_IL_MOTORE` versione 6.
- **Addominali (16/11/2026)**: 53 esercizi ADM, 42 analizzabili (34 del catalogo + 8 tenute rese analizzabili con regole
  proposte dall'app: plank ADM-016/017/018/021/044, hollow hold ADM-022, L-sit ADM-052/053); 27 controlli di velocità
  convertiti; ADM-020/038 con bacino che cede / sedere alto, ADM-020 con scelta del braccio e senza la modalità tenuta
  ereditata dal plank; rollout ADM-028/029/039/043 con "bacino che cede" (indizio della zona lombare, nessun "allunga di
  più" come chiede la nota §5); avvisi rossi ADM-027/030/040. Totale: 527 esercizi sul telefono, 446 analizzabili,
  493 integrazioni. Restano solo scheda: gambe alternate (ADM-014/015/024/025/026), ADM-019/023/045.
- **Versione app**: Beta 0.9. Catalogo (prima degli addominali): 474 esercizi sul telefono (PET 001-080 + DOR 001-064 + SPALLE DEA/DEL/DEP +
  GAMBE: GLU 32, QUA 65, FEM 26, ADD 10, ABD 13, POL 14 + BRACCIA: BIC 35, TRI 39, AVA 18), 400 analizzabili,
  388 integrazioni in `esercizi/integrazioni.json`. Esercizio iniziale: QUA-016.
  Braccia (11/11/2026): 60 controlli di velocità convertiti, scelta del braccio su 10 esercizi a un braccio, TRI-001 con
  bacino che cede / sedere alto (come PET-001); resi analizzabili con regole proposte dall'app AVA-001/002/003 (appesi,
  modalità isometrica) e TRI-031 (vista frontale con scelta del braccio).
  Funzioni aggiunte l'11/11/2026: misura `distanza`, modalità isometrica e balistica, gamba in vista frontale, `angolo_avanti`
  (18 esercizi resi analizzabili con regole proposte dall'app: da far rivedere a Gianluca e tarare in sala).
  Gambe (11/11/2026): 86 controlli di velocità convertiti in discesa/salita/pausa, scelta della gamba su 30 esercizi a una gamba,
  avvisi rossi su GLU-020 e QUA-015. Il prefisso ADD ora è Adduttori: il futuro catalogo addome deve usare un altro prefisso. Ultimi file ricevuti da Gianluca: `NOTE_PER_IL_MOTORE.md`
  (versione 5, con gli addominali, regole §1-§7) e i sei cataloghi.
- **Dove la usa**: dal telefono in Safari (sito GitHub Pages, ha la modalità live) e dentro l'app Claude
  (artifact privato "Juta Coach" tra gli artifact di Gianluca (link non scritto qui: il repository è pubblico), solo video caricato; i video scelti su iPhone
  vengono compressi da iOS, per questo per la qualità migliore va usata la versione Safari).
- **Pubblicare l'artifact**: dopo `python web/costruisci.py`, ripubblicare `sito_claude/artifact.html` sullo stesso URL
  (capacità `sample` per "Spiegamelo meglio"; il modello è in `sito_claude/modello.js`, già caricato: ripassarlo solo se cambia).
- **Pubblicazione GitHub**: se il deploy di Pages resta in "deployment_queued" e va in timeout, rilanciare
  `gh run rerun <id> --failed`.
- **Prove nel browser** (non nel repo): server locale su `sito/` e Playwright con `window.__JUTA_PROVA` per simulare la
  posa; controllare ricerca esercizi, scelta del braccio, avvisi rossi e uno squat in live con revisione.
- **Richieste del catalogo gambe non ancora fatte** (esercizi lasciati solo-scheda o con analisi ridotta): modalità isometrica
  per Copenhagen plank (ADD-001/002: da sdraiati di fianco la posa è poco affidabile) e ADD-009 (nessun movimento visibile), statistica estesa al picco dopo la ripetizione (altezza del
  kettlebell, GLU-019), camera che segue la persona (ABD-008), QUA-060 step-up laterale (di fronte la piega
  del ginocchio va verso la camera), GLU-026 kickback alla macchina (la leva copre la gamba).
- **Richieste del catalogo braccia non ancora fatte**: punti della mano (curl ed estensioni dei polsi, rotazioni, presa:
  AVA-004/005/006/010/011/013/015/017/018), conteggio alternato sx+dx (fatto 14/11: `lato: "alternato"`), durata della sola fase eccentrica (BIC-005, TRI-007, TRI-014), gomito che va avanti nel Bayesian curl BIC-029
  (`angolo_avanti` non adatto: il valore salta tra 0 e 360 con il braccio lungo il busto), BIC-007 curl 21 (ripetizioni
  parziali a blocchi), TRI-019 tate press. AVA-008 e AVA-014 (tenute con bilanciere e dischi) restano solo scheda:
  la camera non distingue la tenuta dallo stare in piedi.
- **In attesa da Gianluca**: regole per DEL-009, DEL-013, DEL-014/015, DEP-007 (a un braccio, vista frontale);
  taratura delle soglie in sala con gli istruttori; prossimi cataloghi.
- **Quando arriva un nuovo catalogo**: copiarlo in `esercizi/catalogo/` senza modificarlo, lanciare build e test,
  convertire i controlli di velocità su `durata` in `discesa`/`salita` (40% della fase prevista da `scheda.tempo`),
  aggiungere scelta del braccio agli esercizi a un braccio/alternati e `avviso_sicurezza` ai non analizzabili per
  sicurezza, tutto in `integrazioni.json`; se il prefisso dell'id è nuovo, aggiungerlo a `GRUPPI` in `web/motore.js`.
