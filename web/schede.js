// ---------------------------------------------------------------------------
// "Le mie schede": il cliente costruisce le sue schede di allenamento (schede > giorni > esercizi).
// Tutto resta sul telefono (localStorage), nessun server e nessun account.
// Script normale (non modulo), inserito da costruisci.py; l'app lo avvia con JutaSchede.avvia(api).
// Scritto senza funzioni troppo recenti, per funzionare anche su iPhone non nuovi.
// ---------------------------------------------------------------------------
var JutaSchede = (function () {
  "use strict";

  var CHIAVE = "juta-schede";                 // dati delle schede
  var CHIAVE_VECCHIA = "juta-mie-schede";     // "Le mie schede" della prima versione (27/11/2026): copiate qui una volta
  var CHIAVE_COPIATE = "juta-mie-schede-copiate";
  var PARTENZA = { serie: 3, rip: "10", recupero: 90 };   // valori di partenza (il catalogo ha solo il tempo)
  var MAX_NOME = 60, MAX_LISTA = 80;

  var api = null, dati = null, rotta = { pagina: "elenco" }, salvataggioOk = true;
  var ricerca = { testo: "", gruppo: "" };

  // ------------------------------------------------------------------ dati
  function nuovoId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function vuoto() { return { versione: 1, schede: [] }; }
  function testo(v, ripiego, max) {
    v = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max || MAX_NOME) : "";
    return v || ripiego;
  }
  function numero(v, min, max, ripiego) {
    if (v === "" || v === null || v === undefined) return ripiego;
    var n = Number(String(v).replace(",", "."));
    if (!isFinite(n)) return ripiego;
    return Math.min(max, Math.max(min, n));
  }
  // recupero scritto come 90, "60\"", "1'30\"", "—" -> secondi
  function secondi(v) {
    if (typeof v === "number") return v;
    var t = String(v || ""), m = t.match(/(\d+)\s*'\s*(\d+)?/);
    if (m) return Number(m[1]) * 60 + Number(m[2] || 0);
    m = t.match(/\d+/);
    return m ? Number(m[0]) : 0;
  }
  // tempo di esecuzione dalla scheda del catalogo: "3-0-1-0 (discesa ...)" -> "3-0-1-0"; "Esplosivo" resta com'e'
  function tempoCatalogo(id) {
    var v = api.catalogo[id], t = v && v.scheda && v.scheda.tempo ? String(v.scheda.tempo) : "";
    var m = t.match(/^\s*([0-9X]+(?:\s*-\s*[0-9X]+){2,3})/i);
    if (m) return m[1].replace(/\s+/g, "");
    return t.split(/[(,]/)[0].trim().slice(0, 20);
  }
  // rende sicuri i dati (letti dal telefono o da un file importato): campi mancanti o strani vengono sistemati
  function pulisciEsercizio(e) {
    e = e || {};
    var rip = e.rip !== undefined ? e.rip : e.ripetizioni;
    return {
      uid: typeof e.uid === "string" && e.uid ? e.uid : nuovoId(),
      id: typeof e.id === "string" ? e.id : "",
      serie: Math.round(numero(e.serie, 1, 20, PARTENZA.serie)),
      rip: testo(rip === undefined || rip === null ? "" : String(rip), PARTENZA.rip, 20),
      kg: numero(e.kg, 0, 999, null),
      recupero: Math.round(numero(secondi(e.recupero === undefined ? PARTENZA.recupero : e.recupero), 0, 900, PARTENZA.recupero)),
      tempo: typeof e.tempo === "string" ? e.tempo.slice(0, 20) : "",
      note: typeof e.note === "string" ? e.note.slice(0, 500) : typeof e.nota === "string" ? e.nota.slice(0, 500) : "",
      scelte: e.scelte && typeof e.scelte === "object" && !Array.isArray(e.scelte) ? e.scelte : {}
    };
  }
  function pulisciGiorno(g, i) {
    g = g || {};
    return { id: typeof g.id === "string" && g.id ? g.id : nuovoId(), nome: testo(g.nome, "Giorno " + (i + 1)),
      esercizi: (Array.isArray(g.esercizi) ? g.esercizi : []).filter(function (e) { return e && typeof e === "object"; }).map(pulisciEsercizio) };
  }
  function pulisciScheda(s) {
    s = s || {};
    var r = { id: typeof s.id === "string" && s.id ? s.id : nuovoId(), nome: testo(s.nome, "La mia scheda"),
      giorni: (Array.isArray(s.giorni) ? s.giorni : []).map(pulisciGiorno) };
    // schede copiate dalle "Schede pronte": origine e note dell'istruttore
    if (typeof s.da === "string" && s.da) r.da = s.da.slice(0, 40);
    if (typeof s.note === "string" && s.note) r.note = s.note.slice(0, 500);
    if (typeof s.nota_cardio === "string" && s.nota_cardio) r.nota_cardio = s.nota_cardio.slice(0, 500);
    return r;
  }
  function pulisci(d) {
    var r = vuoto();
    r.schede = (d && Array.isArray(d.schede) ? d.schede : []).filter(function (s) { return s && typeof s === "object"; }).map(pulisciScheda);
    return r;
  }
  // scheda nel formato delle "Schede pronte" (giornate A, B...) o della prima versione di "Le mie schede"
  function daPronta(s, nome) {
    return pulisciScheda({ nome: nome || s.titolo || s.nome, da: s.da || s.id, note: s.note, nota_cardio: s.nota_cardio,
      giorni: (s.giornate || []).map(function (g) {
        return { nome: /^giorn/i.test(g.nome) ? g.nome : "Giornata " + g.nome,
          esercizi: (g.esercizi || []).map(function (e) {
            var c = pulisciEsercizio(e); c.tempo = c.tempo || tempoCatalogo(c.id); return c;
          }) };
      }) });
  }
  function carica() {
    var d;
    try { var t = localStorage.getItem(CHIAVE); d = t ? pulisci(JSON.parse(t)) : vuoto(); }
    catch (e) { d = vuoto(); }
    // una sola volta: porta qui le schede salvate con la prima versione di "Le mie schede"
    try {
      if (!localStorage.getItem(CHIAVE_COPIATE)) {
        var vecchie = JSON.parse(localStorage.getItem(CHIAVE_VECCHIA) || "[]");
        if (Array.isArray(vecchie)) vecchie.forEach(function (m) { if (m && m.giornate) d.schede.push(daPronta(m, m.nome)); });
        dati = d; salva();
        if (salvataggioOk) localStorage.setItem(CHIAVE_COPIATE, "1");
      }
    } catch (e) {}
    return d;
  }
  function salva() {
    try { localStorage.setItem(CHIAVE, JSON.stringify(dati)); salvataggioOk = true; }
    catch (e) { salvataggioOk = false; }
    // chiede a Safari di non cancellare i dati (dove e' possibile)
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  }
  function copia(o) { return JSON.parse(JSON.stringify(o)); }
  function trova(lista, campo, id) { for (var i = 0; i < lista.length; i++) if (lista[i][campo] === id) return lista[i]; return null; }
  function contaGiorni(n) { return n === 1 ? "1 giorno" : n + " giorni"; }
  function contaEsercizi(n) { return n === 0 ? "nessun esercizio" : n === 1 ? "1 esercizio" : n + " esercizi"; }
  function nomeEs(e) { var v = api.catalogo[e.id]; return v ? v.nome : (e.id || "Esercizio") + " (non più nel catalogo)"; }
  function virgola(n) { return String(Math.round(n * 100) / 100).replace(".", ","); }
  function mmss(s) { return s < 60 ? s + " s" : Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2) + " min"; }
  function riassunto(e) {
    var p = [e.serie + " × " + e.rip];
    if (e.kg !== null) p.push(virgola(e.kg) + " kg");
    p.push("rec. " + mmss(e.recupero));
    return p.join(" · ");
  }

  // ------------------------------------------------------------------ interfaccia di base
  function el(tag, props) {
    var e = document.createElement(tag);
    if (props) for (var k in props) {
      if (k === "aria") { for (var a in props.aria) e.setAttribute("aria-" + a, props.aria[a]); }
      else if (k === "attr") { for (var b in props.attr) e.setAttribute(b, props.attr[b]); }
      else e[k] = props[k];
    }
    for (var i = 2; i < arguments.length; i++) { var f = arguments[i]; if (f !== null && f !== undefined && f !== false && f !== "") e.append(f); }
    return e;
  }
  function bottone(testo, classe, fn, aria) {
    var b = el("button", { type: "button", className: classe || "", textContent: testo });
    if (aria) b.setAttribute("aria-label", aria);
    b.onclick = fn;
    return b;
  }
  function aggiungi(contenitore, figli) { figli.forEach(function (f) { if (f) contenitore.append(f); }); return contenitore; }

  // foglio dal basso (al posto di prompt/confirm): titolo, campo di testo facoltativo, pulsanti
  // opzioni.pulsanti = [{ testo, valore, tipo: "primario" | "pericolo" | "" }]; ritorna una Promise con { valore, testo }
  function foglio(opzioni) {
    return new Promise(function (risolvi) {
      var campo = null;
      var velo = el("div", { className: "sc-velo" });
      var chiudi = function (valore) {
        velo.remove(); document.removeEventListener("keydown", tasti);
        risolvi({ valore: valore, testo: campo ? campo.value : "" });
      };
      var tasti = function (ev) { if (ev.key === "Escape") chiudi(null); };
      var box = el("div", { className: "sc-foglio", aria: { modal: "true" }, attr: { role: "dialog" } });
      box.append(el("h2", { textContent: opzioni.titolo }));
      if (opzioni.messaggio) box.append(el("p", { textContent: opzioni.messaggio }));
      if (opzioni.campo !== undefined) {
        campo = el("input", { type: "text", value: opzioni.campo, maxLength: MAX_NOME, autocomplete: "off", aria: { label: opzioni.titolo } });
        campo.onkeydown = function (ev) { if (ev.key === "Enter") { ev.preventDefault(); chiudi(opzioni.pulsanti[0].valore); } };
        box.append(campo);
      }
      var fila = el("div", { className: "sc-foglio-pulsanti" });
      opzioni.pulsanti.forEach(function (p) {
        fila.append(bottone(p.testo, "btn sc-grande " + (p.tipo || ""), function () { chiudi(p.valore); }));
      });
      fila.append(bottone(opzioni.annulla || "Annulla", "btn sc-grande sc-annulla", function () { chiudi(null); }));
      box.append(fila);
      velo.append(box);
      velo.onclick = function (ev) { if (ev.target === velo) chiudi(null); };
      document.addEventListener("keydown", tasti);
      document.body.append(velo);
      if (campo) { campo.focus(); campo.select(); }
    });
  }
  function chiediNome(titolo, attuale, conferma) {
    return foglio({ titolo: titolo, campo: attuale, pulsanti: [{ testo: conferma || "Salva", valore: "ok", tipo: "primario" }] })
      .then(function (r) { return r.valore === "ok" ? testo(r.testo, "") : ""; });
  }
  function conferma(titolo, messaggio, testoPulsante) {
    return foglio({ titolo: titolo, messaggio: messaggio, pulsanti: [{ testo: testoPulsante, valore: "si", tipo: "pericolo" }] })
      .then(function (r) { return r.valore === "si"; });
  }
  var timerAvviso = 0;
  function avviso(t) {
    var a = document.getElementById("sc-avviso");
    if (!a) { a = el("div", { id: "sc-avviso", className: "sc-avviso", attr: { role: "status" } }); document.body.append(a); }
    a.textContent = t; a.hidden = false;
    clearTimeout(timerAvviso); timerAvviso = setTimeout(function () { a.hidden = true; }, 1800);
  }

  // ------------------------------------------------------------------ esporta / importa (backup su file)
  var CHIAVE_STORICO = "juta-storico";
  function oggi() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function nomeFile(t) { return t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "scheda"; }
  function leggiStorico() {
    try { var s = JSON.parse(localStorage.getItem(CHIAVE_STORICO) || "null"); return s && Array.isArray(s.sessioni) ? s : { versione: 1, sessioni: [] }; }
    catch (e) { return { versione: 1, sessioni: [] }; }
  }
  // file JSON: con il foglio di condivisione di iPhone (Salva su File, WhatsApp, Mail…) se c'e', altrimenti scaricamento
  function esporta(schede, nome, conStorico) {
    var contenuto = { app: "juta-coach", tipo: "schede", versione: 1, data: new Date().toISOString(), schede: schede };
    if (conStorico) contenuto.storico = leggiStorico();
    var testoFile = JSON.stringify(contenuto, null, 1), file = nome + ".json";
    var blob = new Blob([testoFile], { type: "application/json" });
    try {
      var f = new File([blob], file, { type: "application/json" });
      if (navigator.canShare && navigator.share && navigator.canShare({ files: [f] })) {
        navigator.share({ files: [f], title: file }).then(function () { avviso("Backup pronto"); }, function (e) {
          if (!e || e.name !== "AbortError") scarica(blob, file);
        });
        return;
      }
    } catch (e) {}
    scarica(blob, file);
  }
  function scarica(blob, file) {
    var url = URL.createObjectURL(blob), a = el("a", { href: url, download: file });
    document.body.append(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    avviso("File salvato: " + file);
  }
  function scegliFile() {
    var input = el("input", { type: "file", accept: "application/json,.json,text/plain,.txt" });
    input.style.display = "none";
    input.onchange = function () {
      var f = input.files && input.files[0]; input.remove();
      if (!f) return;
      var r = new FileReader();
      r.onload = function () { importa(String(r.result || "")); };
      r.onerror = function () { foglio({ titolo: "Non riesco a leggere il file", pulsanti: [], annulla: "Chiudi" }); };
      r.readAsText(f);
    };
    document.body.append(input); input.click();
  }
  function importa(testoFile) {
    var d = null;
    try { d = JSON.parse(testoFile); } catch (e) {}
    if (!d || d.app !== "juta-coach" || !Array.isArray(d.schede)) {
      foglio({ titolo: "File non valido", messaggio: "Scegli un file esportato da Juta Coach con «Esporta» (finisce con .json).", pulsanti: [], annulla: "Chiudi" });
      return;
    }
    var nuove = pulisci(d).schede;
    nuove.forEach(function (s) { s.id = nuovoId(); s.giorni.forEach(function (g) { g.id = nuovoId(); g.esercizi.forEach(function (e) { e.uid = nuovoId(); }); }); });
    var sto = d.storico && Array.isArray(d.storico.sessioni) ? d.storico.sessioni : [];
    var msg = (nuove.length === 1 ? "1 scheda" : nuove.length + " schede") + (sto.length ? " e " + sto.length + " allenamenti nello storico" : "") + ".";
    var pulsanti = [{ testo: "Aggiungi alle mie schede", valore: "aggiungi", tipo: "primario" }];
    if (dati.schede.length) pulsanti.push({ testo: "Sostituisci tutte le mie schede", valore: "sostituisci", tipo: "pericolo" });
    foglio({ titolo: "Nel file: " + msg, messaggio: dati.schede.length ? "Le tue schede attuali sono " + dati.schede.length + ". «Sostituisci» le cancella." : "", pulsanti: pulsanti }).then(function (r) {
      if (!r.valore) return;
      dati.schede = r.valore === "sostituisci" ? nuove : nuove.concat(dati.schede);
      if (sto.length) {
        var mio = leggiStorico(), visti = {};
        mio.sessioni.forEach(function (x) { visti[x.id] = 1; });
        sto.forEach(function (x) { if (x && x.id && !visti[x.id]) mio.sessioni.push(x); });
        mio.sessioni.sort(function (a, b) { return String(a.data) < String(b.data) ? -1 : 1; });
        try { localStorage.setItem(CHIAVE_STORICO, JSON.stringify(mio)); } catch (e) {}
      }
      salva(); vai({ pagina: "elenco" }); avviso("Importate: " + msg.replace(/\.$/, ""));
    });
  }


  // ------------------------------------------------------------------ allenamento guidato
  // modo "camera": ogni serie si fa con l'analisi live (finita la serie la camera si chiude e parte il recupero);
  // modo "libero": niente camera, solo scheda, serie fatte e timer di recupero (per chi e' gia' esperto).
  // Ogni serie fatta viene salvata subito nello storico (localStorage "juta-storico").
  var CHIAVE_IN_CORSO = "juta-allenamento-in-corso", CHIAVE_MODO = "juta-allenamento-modo";
  var al = null, timer = 0, blocco = null;

  function salvaStorico(sto) { try { localStorage.setItem(CHIAVE_STORICO, JSON.stringify(sto)); } catch (e) { salvataggioOk = false; } }
  function sessioneStorico(id) { var sto = leggiStorico(); return { sto: sto, s: trova(sto.sessioni, "id", id) }; }
  function registra(serie) {          // serie: { rip, kg, corrette?, tenuta? } dell'esercizio corrente
    var r = sessioneStorico(al.sessione), e = esercizioCorrente();
    if (!r.s) { r.s = { id: al.sessione, data: new Date().toISOString(), scheda: { id: al.scheda, nome: schedaCorrente().nome },
      giorno: { id: al.giorno, nome: giornoCorrente().nome }, modo: al.modo, esercizi: [] }; r.sto.sessioni.push(r.s); }
    var x = trova(r.s.esercizi, "uid", e.uid);
    if (!x) { x = { uid: e.uid, id: e.id, nome: nomeEs(e), serie: [] }; r.s.esercizi.push(x); }
    x.serie.push(serie); r.s.fine = new Date().toISOString();
    salvaStorico(r.sto);
    return x.serie.length - 1;
  }
  function correggi(indice, campo, valore) {
    var r = sessioneStorico(al.sessione), x = r.s && trova(r.s.esercizi, "uid", esercizioCorrente().uid);
    if (x && x.serie[indice]) { x.serie[indice][campo] = valore; salvaStorico(r.sto); }
  }
  function fatteDi(uid) {
    var r = sessioneStorico(al.sessione), x = r.s && trova(r.s.esercizi, "uid", uid);
    return x ? x.serie : [];
  }
  // l'ultima volta che e' stato fatto questo esercizio di questa scheda (sessioni precedenti)
  function ultimaVolta(uid, idEs, esclusa) {
    var sto = leggiStorico().sessioni;
    for (var i = sto.length - 1; i >= 0; i--) {
      if (sto[i].id === esclusa) continue;
      var x = trova(sto[i].esercizi || [], "uid", uid) || trova(sto[i].esercizi || [], "id", idEs);
      if (x && x.serie && x.serie.length) return { data: sto[i].data, serie: x.serie };
    }
    return null;
  }
  function testoSerie(lista) {
    return lista.map(function (x) {
      var t = x.tenuta !== null && x.tenuta !== undefined ? x.tenuta + " s" : (x.rip === null || x.rip === undefined ? "?" : x.rip);
      return t + (x.kg !== null && x.kg !== undefined ? " × " + virgola(x.kg) + " kg" : (x.tenuta !== null && x.tenuta !== undefined ? "" : " rip"));
    }).join(" · ");
  }
  function dataBreve(iso) {
    var d = new Date(iso); if (isNaN(d)) return "";
    var mesi = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
    return d.getDate() + " " + mesi[d.getMonth()];
  }

  function schedaCorrente() { return trova(dati.schede, "id", al.scheda); }
  function giornoCorrente() { var s = schedaCorrente(); return s && trova(s.giorni, "id", al.giorno); }
  function esercizioCorrente() { var g = giornoCorrente(); return g && g.esercizi[al.i]; }
  function salvaInCorso() { try { localStorage.setItem(CHIAVE_IN_CORSO, JSON.stringify(al)); } catch (e) {} }
  function leggiInCorso() {
    try {
      var a = JSON.parse(localStorage.getItem(CHIAVE_IN_CORSO) || "null");
      if (!a || Date.now() - a.avvio > 4 * 3600 * 1000) return null;          // dopo 4 ore non si riprende
      dati = dati || carica();
      var s = trova(dati.schede, "id", a.scheda), g = s && trova(s.giorni, "id", a.giorno);
      return g && g.esercizi.length ? a : null;
    } catch (e) { return null; }
  }
  function bloccaSchermo() { try { if (navigator.wakeLock) navigator.wakeLock.request("screen").then(function (b) { blocco = b; }, function () {}); } catch (e) {} }
  function sbloccaSchermo() { try { if (blocco) blocco.release(); } catch (e) {} blocco = null; }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && al && !blocco) bloccaSchermo(); });

  function iniziaAllenamento(s, g) {
    var ricordo = ""; try { ricordo = localStorage.getItem(CHIAVE_MODO) || ""; } catch (e) {}
    var camera = { testo: "Con la camera: l'app conta e ti corregge", valore: "camera", tipo: ricordo !== "libero" ? "primario" : "" };
    var libero = { testo: "Senza camera: solo scheda e timer", valore: "libero", tipo: ricordo === "libero" ? "primario" : "" };
    var pulsanti = api.live ? (ricordo === "libero" ? [libero, camera] : [camera, libero]) : [libero];
    foglio({ titolo: "Come ti alleni oggi?", messaggio: api.live ? "Senza camera è più veloce: segni tu le serie fatte. Puoi cambiare a ogni esercizio." : "In questa versione la camera live non c'è: usa la versione Safari per l'analisi.", pulsanti: pulsanti })
      .then(function (r) {
        if (!r.valore) return;
        try { localStorage.setItem(CHIAVE_MODO, r.valore); } catch (e) {}
        if (api.attivaVoce) api.attivaVoce();
        al = { scheda: s.id, giorno: g.id, modo: r.valore, i: 0, sessione: nuovoId(), avvio: Date.now(), recupero: null };
        salvaInCorso(); bloccaSchermo();
        vai({ pagina: "allena" });
      });
  }
  function chiudiAllenamento() {
    clearInterval(timer); timer = 0; sbloccaSchermo();
    try { localStorage.removeItem(CHIAVE_IN_CORSO); } catch (e) {}
    var g = al && { pagina: "giorno", scheda: al.scheda, giorno: al.giorno }; al = null;
    vai(g || { pagina: "elenco" });
  }
  function vaiEsercizio(i) {
    var g = giornoCorrente();
    clearInterval(timer); timer = 0; al.recupero = null;
    if (i >= g.esercizi.length) { al.finito = true; salvaInCorso(); vai({ pagina: "allena" }); return; }
    al.i = Math.max(0, i); al.finito = false; salvaInCorso(); vai({ pagina: "allena" });
  }
  // serie fatta (dalla camera o a mano): si salva e parte il recupero
  // il carico usato diventa il carico della scheda: la prossima volta si riparte da li'
  function aggiornaKgScheda(e, kg) {
    if (kg === null || kg === undefined || e.kg === kg) return;
    e.kg = kg; salva();
  }
  function serieFatta(serie) {
    var e = esercizioCorrente();
    var indice = registra(serie);
    aggiornaKgScheda(e, serie.kg);
    var fatte = fatteDi(e.uid).length;
    if (fatte >= e.serie && al.i === giornoCorrente().esercizi.length - 1) {     // ultima serie dell'ultimo esercizio
      al.finito = true; al.ultima = indice; salvaInCorso(); vai({ pagina: "allena" }); return;
    }
    al.recupero = { fine: Date.now() + e.recupero * 1000, indice: indice, detto: {} };
    salvaInCorso(); vai({ pagina: "allena" });
  }
  function dopoRecupero() {
    clearInterval(timer); timer = 0;
    var e = esercizioCorrente();
    al.recupero = null;
    if (fatteDi(e.uid).length >= e.serie) { vaiEsercizio(al.i + 1); return; }
    salvaInCorso(); vai({ pagina: "allena" });
  }
  function avviaSerieCamera(e) {
    api.avviaSerie(e.id, e.scelte, function (sintesi, errore) {
      api.mostraVista("mie-schede");
      if (errore) { disegna(); foglio({ titolo: "La camera non è partita", messaggio: (errore && errore.message) || "Controlla il permesso della fotocamera, oppure segna la serie senza camera.", pulsanti: [], annulla: "Chiudi" }); return; }
      if (!sintesi) {
        disegna();
        foglio({ titolo: "Nessuna ripetizione contata", messaggio: "La camera non ha visto ripetizioni. Puoi riprovare o segnare la serie a mano.", pulsanti: [], annulla: "Chiudi" });
        return;
      }
      serieFatta({ rip: sintesi.tenuta !== null ? null : sintesi.rip, tenuta: sintesi.tenuta, corrette: sintesi.tenuta !== null ? null : sintesi.corrette,
        kg: al.kgUid === e.uid ? al.kg : e.kg, camera: true, errore: sintesi.errore || null });
    });
  }

  function numeroRip(e) { var n = parseInt(e.rip, 10); return isFinite(n) ? n : 10; }
  function aTempo(e) { return (api.isometrico && api.isometrico(e.id)) || /(\d\s*s\b|")/.test(e.rip); }
  function passo(etichetta, valore, delta, min, max, cambia, formato, aria) {
    var v = el("output", { className: "sc-passo-valore", textContent: valore === null ? "—" : formato(valore) });
    var imposta = function (n) { n = n === null ? null : Math.min(max, Math.max(min, Math.round(n * 100) / 100)); cambia(n); v.textContent = n === null ? "—" : formato(n); };
    return el("div", { className: "sc-campo" }, el("span", { textContent: etichetta }),
      el("div", { className: "sc-contatore" },
        bottone("−", "sc-passo", function () { imposta((valore = (valore === null ? 0 : valore) - delta)); }, "Meno " + aria),
        v,
        bottone("+", "sc-passo", function () { imposta((valore = (valore === null ? 0 : valore) + delta)); }, "Più " + aria)));
  }
  function puntini(fatte, totale) {
    var p = el("div", { className: "sc-puntini", aria: { label: fatte + " serie fatte su " + totale } });
    for (var k = 0; k < Math.max(totale, fatte); k++) p.append(el("span", { className: k < fatte ? "fatta" : k === fatte ? "ora" : "" }));
    return p;
  }

  function paginaAllena() {
    if (!al) return paginaElenco();
    var s = schedaCorrente(), g = giornoCorrente();
    if (!g || !g.esercizi.length) { chiudiAllenamento(); return paginaElenco(); }
    var esci = function () {
      conferma("Terminare l'allenamento?", "Le serie già fatte restano salvate nello storico.", "Termina").then(function (si) { if (si) chiudiAllenamento(); });
    };
    var corpo = el("div", { className: "sc-corpo sc-allena" });
    var t = testata(g.nome, s.nome + (al.modo === "camera" ? " · con camera" : " · senza camera"), esci);
    t.querySelector("button").textContent = "Esci";

    // --- fine allenamento
    if (al.finito) {
      clearInterval(timer); timer = 0;
      var r = sessioneStorico(al.sessione), tot = 0, righe = el("div", { className: "sc-lista" });
      (r.s ? r.s.esercizi : []).forEach(function (x) {
        tot += x.serie.length;
        righe.append(el("div", { className: "sc-riepilogo-es" }, el("b", { textContent: x.nome }), el("small", { textContent: testoSerie(x.serie) })));
      });
      var minuti = Math.max(1, Math.round((Date.now() - al.avvio) / 60000));
      corpo.append(el("div", { className: "sc-finito" }, el("b", { textContent: "Allenamento finito!" }),
        el("span", { textContent: tot + (tot === 1 ? " serie" : " serie") + " in " + minuti + " min" })));
      corpo.append(righe);
      aggiungi(corpo, [
        bottone("Chiudi", "btn primario sc-grande", chiudiAllenamento),
        bottone("◀ Torna all'ultimo esercizio", "btn sc-grande", function () { al.finito = false; al.i = g.esercizi.length - 1; salvaInCorso(); vai({ pagina: "allena" }); }),
        el("p", { className: "nota", textContent: "Tutto è già salvato nello storico su questo telefono." })
      ]);
      if (api.parla) api.parla("Allenamento finito. Bravo!");
      return [t, corpo];
    }

    var e = g.esercizi[al.i], v = api.catalogo[e.id];
    var fatte = fatteDi(e.uid), n = fatte.length, tempo = aTempo(e);
    var conCamera = al.modo === "camera" && v && v.analizzabile && api.live;
    corpo.append(el("div", { className: "sc-allena-testa" },
      el("small", { textContent: "Esercizio " + (al.i + 1) + " di " + g.esercizi.length }),
      el("h2", { textContent: nomeEs(e) }),
      puntini(n, e.serie),
      el("p", { className: "sc-obiettivo", textContent: "Serie " + Math.min(n + 1, e.serie) + " di " + e.serie + " · " + e.rip + (e.kg !== null ? " · " + virgola(e.kg) + " kg" : "") + (e.tempo ? " · tempo " + e.tempo : "") }),
      e.note ? el("p", { className: "sc-intro", textContent: e.note }) : null));
    if (v && v.cfg && v.cfg.avviso_sicurezza) corpo.append(el("p", { className: "avviso-rosso", textContent: v.cfg.avviso_sicurezza }));
    var prima = ultimaVolta(e.uid, e.id, al.sessione);
    if (prima) corpo.append(el("p", { className: "nota", textContent: "Ultima volta (" + dataBreve(prima.data) + "): " + testoSerie(prima.serie) }));
    if (n) corpo.append(el("p", { className: "nota", textContent: "Oggi: " + testoSerie(fatte) }));

    // --- recupero
    if (al.recupero) {
      var fatta = fatte[al.recupero.indice] || {};
      var cifra = el("div", { className: "sc-timer", attr: { role: "timer", "aria-live": "off" } });
      var prossima = n >= e.serie ? (g.esercizi[al.i + 1] ? "Prossimo: " + nomeEs(g.esercizi[al.i + 1]) : "") : "Prossima: serie " + (n + 1) + " di " + e.serie;
      var aggiorna = function () {
        if (!al || !al.recupero) { clearInterval(timer); return; }
        var resto = Math.max(0, Math.ceil((al.recupero.fine - Date.now()) / 1000));
        cifra.textContent = Math.floor(resto / 60) + ":" + ("0" + (resto % 60)).slice(-2);
        cifra.classList.toggle("sc-timer-fine", resto <= 10);
        if (resto === 10 && !al.recupero.detto[10] && api.parla) { al.recupero.detto[10] = 1; api.parla("Dieci secondi"); }
        if (resto === 0) {
          if (api.parla) api.parla("Via! " + (n >= e.serie && g.esercizi[al.i + 1] ? nomeEs(g.esercizi[al.i + 1]) : "Serie " + (n + 1)));
          try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (x) {}
          dopoRecupero();
        }
      };
      clearInterval(timer); timer = setInterval(aggiorna, 250);
      var risultato = fatta.camera
        ? (fatta.tenuta !== null && fatta.tenuta !== undefined ? "Tenuta di " + fatta.tenuta + " s" : "La camera ha contato " + fatta.rip + " ripetizioni, " + fatta.corrette + " corrette") + (fatta.errore ? ". Da curare: " + fatta.errore : "")
        : "Serie " + (al.recupero.indice + 1) + " segnata";
      aggiungi(corpo, [
        el("div", { className: "sc-recupero" }, el("small", { textContent: "Recupero" }), cifra, prossima ? el("span", { textContent: prossima }) : null),
        el("div", { className: "sc-due" },
          bottone("+30 s", "btn sc-grande", function () { al.recupero.fine += 30000; salvaInCorso(); aggiorna(); }),
          bottone("Salta ▶", "btn sc-grande", dopoRecupero)),
        el("p", { className: "sc-intro", textContent: risultato }),
        el("div", { className: "sc-griglia" },
          tempo && fatta.tenuta !== undefined && fatta.tenuta !== null
            ? passo("Secondi tenuti", fatta.tenuta, 5, 0, 900, function (x) { correggi(al.recupero.indice, "tenuta", x); }, String, "secondi")
            : passo(tempo ? "Secondi fatti" : "Ripetizioni fatte", fatta.rip === undefined ? null : fatta.rip, 1, 0, 300, function (x) { correggi(al.recupero.indice, "rip", x); }, String, "ripetizioni fatte"),
          passo("Carico (kg)", fatta.kg === undefined ? null : fatta.kg, 2.5, 0, 999, function (x) { correggi(al.recupero.indice, "kg", x); al.kg = x; al.kgUid = e.uid; salvaInCorso(); aggiornaKgScheda(e, x); }, virgola, "carico")),
        fatta.camera && api.rivediUltima ? bottone("Rivedi la serie", "btn sc-grande", function () { api.rivediUltima(); }) : null
      ]);
      setTimeout(aggiorna, 0);
      return [t, corpo];
    }

    // --- serie da fare
    clearInterval(timer); timer = 0;
    var finitoEs = n >= e.serie;
    var kgPrima = prima && prima.serie.length ? prima.serie[prima.serie.length - 1].kg : null;
    var kg = al.kg !== undefined && al.kgUid === e.uid ? al.kg : (n ? fatte[n - 1].kg : e.kg !== null ? e.kg : (kgPrima === undefined ? null : kgPrima));
    var rip = n && fatte[n - 1].rip !== null && fatte[n - 1].rip !== undefined ? fatte[n - 1].rip : numeroRip(e);
    var memorizzaKg = function (x) { kg = x; al.kg = x; al.kgUid = e.uid; salvaInCorso(); };
    var imps = conCamera && api.impostazioni ? api.impostazioni(e.id) : [];
    imps.forEach(function (imp) {
      var gr = el("div", { className: "sc-chips", attr: { role: "group", "aria-label": imp.domanda } });
      imp.opzioni.forEach(function (o, k) {
        var b = bottone(o.etichetta, "", function () { e.scelte[imp.id] = k; salva(); ridisegna(); });
        b.setAttribute("aria-pressed", String((e.scelte[imp.id] || 0) === k));
        gr.append(b);
      });
      corpo.append(el("div", { className: "sc-campo" }, el("span", { textContent: imp.domanda }), gr));
    });
    if (finitoEs) corpo.append(el("p", { className: "sc-intro", textContent: "Hai fatto tutte le serie di questo esercizio. Puoi farne un'altra o passare al prossimo." }));
    if (conCamera) {
      corpo.append(passo("Carico (kg)", kg, 2.5, 0, 999, memorizzaKg, virgola, "carico"));
      corpo.append(bottone(finitoEs ? "Serie in più con la camera" : "▶ Avvia serie con la camera", "btn primario sc-enorme", function () { al.kg = kg; al.kgUid = e.uid; salvaInCorso(); avviaSerieCamera(e); }));
      corpo.append(el("p", { className: "nota", textContent: "Appoggia il telefono a 2–3 metri. Quando hai finito tocca «Serie finita» (o resta fermo 6 secondi): si apre il recupero." }));
    } else {
      if (al.modo === "camera" && v && !v.analizzabile) corpo.append(el("p", { className: "nota", textContent: "Questo esercizio non ha l'analisi con la camera: segna tu la serie." }));
      corpo.append(el("div", { className: "sc-griglia" },
        passo(tempo ? "Secondi fatti" : "Ripetizioni fatte", rip, 1, 0, 300, function (x) { rip = x; }, String, "ripetizioni fatte"),
        passo("Carico (kg)", kg, 2.5, 0, 999, memorizzaKg, virgola, "carico")));
    }
    var segna = bottone(finitoEs ? "✓ Serie in più fatta" : "✓ Serie fatta", conCamera ? "btn sc-grande" : "btn primario sc-enorme", function () {
      serieFatta({ rip: rip, kg: kg });
    });
    if (conCamera) segna.textContent = "Segna la serie senza camera";
    corpo.append(segna);
    aggiungi(corpo, [
      el("div", { className: "sc-tre" },
        bottone("◀ Indietro", "btn sc-grande", function () { vaiEsercizio(al.i - 1); }),
        v ? bottone("Come si fa", "btn sc-grande", function () { api.apriCome(e.id); }) : el("span"),
        bottone(al.i === g.esercizi.length - 1 ? "Fine ▶" : "Salta ▶", "btn sc-grande", function () { vaiEsercizio(al.i + 1); }))
    ]);
    corpo.querySelector(".sc-tre button").disabled = al.i === 0;
    return [t, corpo];
  }


  // --- storico degli allenamenti (solo su questo telefono)
  function oraBreve(iso) { var d = new Date(iso); return isNaN(d) ? "" : ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function paginaStorico() {
    var sto = leggiStorico(), corpo = el("div", { className: "sc-corpo" });
    var sessioni = sto.sessioni.slice().reverse();
    if (!sessioni.length) corpo.append(el("div", { className: "sc-vuoto" }, el("b", { textContent: "Nessun allenamento ancora" }),
      el("span", { textContent: "Apri un giorno di una scheda e premi «Inizia allenamento»: ogni serie fatta finisce qui." })));
    sessioni.forEach(function (s) {
      var serie = 0; (s.esercizi || []).forEach(function (x) { serie += (x.serie || []).length; });
      var minuti = s.fine ? Math.max(1, Math.round((new Date(s.fine) - new Date(s.data)) / 60000)) : 0;
      var dett = el("div", { className: "sc-sto-dettaglio", hidden: true });
      (s.esercizi || []).forEach(function (x) { dett.append(el("div", { className: "sc-riepilogo-es" }, el("b", { textContent: x.nome }), el("small", { textContent: testoSerie(x.serie || []) }))); });
      dett.append(bottone("Elimina questo allenamento", "btn sc-rosso", function () {
        conferma("Eliminare l'allenamento del " + dataBreve(s.data) + "?", "Non si può annullare.", "Elimina").then(function (si) {
          if (!si) return;
          var tutto = leggiStorico(); tutto.sessioni = tutto.sessioni.filter(function (x) { return x.id !== s.id; });
          salvaStorico(tutto); ridisegna();
        });
      }));
      var testa = el("button", { type: "button", className: "sc-riga", aria: { expanded: "false" } },
        el("span", { className: "sc-riga-testo" },
          el("b", { textContent: dataBreve(s.data) + " · " + oraBreve(s.data) }),
          el("small", { textContent: [(s.scheda && s.scheda.nome) || "", (s.giorno && s.giorno.nome) || ""].filter(Boolean).join(" · ") }),
          el("small", { textContent: serie + " serie" + (minuti ? " · " + minuti + " min" : "") + (s.modo === "camera" ? " · con camera" : " · senza camera") })),
        el("span", { className: "sc-freccia", textContent: "▾", aria: { hidden: "true" } }));
      testa.onclick = function () { dett.hidden = !dett.hidden; testa.setAttribute("aria-expanded", String(!dett.hidden)); };
      corpo.append(el("div", { className: "sc-sto" }, testa, dett));
    });
    if (sessioni.length) corpo.append(el("p", { className: "nota", textContent: "Lo storico resta su questo telefono ed entra nel file di «Esporta»." }));
    return [testata("Storico allenamenti", sessioni.length ? sessioni.length + (sessioni.length === 1 ? " allenamento" : " allenamenti") : "", function () { vai({ pagina: "elenco" }); }), corpo];
  }
  // ultime volte di un esercizio (pagina dei dettagli)
  function storicoEsercizio(uid, idEs) {
    var out = [], sto = leggiStorico().sessioni;
    for (var i = sto.length - 1; i >= 0 && out.length < 5; i--) {
      var x = trova(sto[i].esercizi || [], "uid", uid) || trova(sto[i].esercizi || [], "id", idEs);
      if (x && x.serie && x.serie.length) out.push(dataBreve(sto[i].data) + ": " + testoSerie(x.serie));
    }
    return out;
  }

  // ------------------------------------------------------------------ pagine
  function vista() { return api.$("mie-schede"); }
  function vai(nuova) { rotta = nuova; disegna(); vista().scrollTop = 0; }
  function ridisegna() { var y = vista().scrollTop; disegna(); vista().scrollTop = y; }

  function testata(titolo, sotto, indietro, azione) {
    return el("header", { className: "testata" },
      bottone("Indietro", "", indietro),
      el("div", {}, el("b", { textContent: titolo }), sotto ? el("small", { textContent: sotto }) : null),
      azione || null);
  }
  function avvisoSalvataggio() {
    if (salvataggioOk) return null;
    return el("p", { className: "avviso-rosso", textContent: "Non riesco a salvare su questo telefono (forse la navigazione privata è attiva). Le modifiche si perderanno chiudendo la pagina." });
  }
  function riga(titolo, sotto, fn, numero) {
    return el("button", { type: "button", className: "sc-riga", onclick: fn },
      numero ? el("span", { className: "sc-numero", textContent: numero }) : null,
      el("span", { className: "sc-riga-testo" }, el("b", { textContent: titolo }), sotto ? el("small", { textContent: sotto }) : null),
      el("span", { className: "sc-freccia", textContent: "›", aria: { hidden: "true" } }));
  }

  // --- elenco delle schede
  function paginaElenco() {
    var corpo = el("div", { className: "sc-corpo" });
    corpo.append(el("p", { className: "sc-intro", textContent: "Costruisci la tua scheda: giorni, esercizi, serie e carichi. Tutto resta su questo telefono." }));
    var inCorso = !al && leggiInCorso();
    if (inCorso) {
      var gi = trova(trova(dati.schede, "id", inCorso.scheda).giorni, "id", inCorso.giorno);
      corpo.append(el("div", { className: "sc-riprendi" }, el("b", { textContent: "Allenamento in corso: " + gi.nome }),
        el("div", { className: "sc-due" },
          bottone("Riprendi", "btn primario sc-grande", function () { al = inCorso; al.recupero = null; bloccaSchermo(); vai({ pagina: "allena" }); }),
          bottone("Chiudi", "btn sc-grande", function () { try { localStorage.removeItem(CHIAVE_IN_CORSO); } catch (e) {} ridisegna(); }))));
    }
    if (!dati.schede.length) {
      corpo.append(el("div", { className: "sc-vuoto" }, el("b", { textContent: "Nessuna scheda per ora" }),
        el("span", { textContent: "Crea la tua scheda oppure parti da una delle «Schede pronte»." })));
    } else {
      var lista = el("div", { className: "sc-lista" });
      dati.schede.forEach(function (s) {
        var es = s.giorni.reduce(function (t, g) { return t + g.esercizi.length; }, 0);
        lista.append(riga(s.nome, contaGiorni(s.giorni.length) + " · " + contaEsercizi(es), function () { vai({ pagina: "scheda", scheda: s.id }); }));
      });
      corpo.append(lista);
    }
    aggiungi(corpo, [
      bottone("+ Nuova scheda", "btn primario sc-grande", nuovaScheda),
      api.apriPronte ? bottone("Parti da una scheda pronta", "btn sc-grande", function () { api.apriPronte(); }) : null,
      avvisoSalvataggio(),
      (function () {
        var n = leggiStorico().sessioni.length;
        return bottone("Storico allenamenti" + (n ? " (" + n + ")" : ""), "btn sc-grande", function () { vai({ pagina: "storico" }); });
      })(),
      el("div", { className: "sc-in-fondo" },
        el("b", { className: "sc-titoletto", textContent: "Backup e cambio telefono" }),
        el("div", { className: "sc-due" },
          bottone("Esporta", "btn sc-grande", function () {
            if (!dati.schede.length) { avviso("Non ci sono schede da esportare"); return; }
            esporta(dati.schede, "juta-schede-" + oggi(), true);
          }),
          bottone("Importa", "btn sc-grande", scegliFile)),
        el("small", { className: "nota", textContent: "«Esporta» crea un file con tutte le schede e lo storico: salvalo su File o mandalo a te stesso. Sul nuovo telefono usa «Importa»." })),
      el("p", { className: "nota", textContent: "Le schede restano solo su questo telefono, nessun account. Consiglio: aggiungi l'app alla schermata Home (Condividi → Aggiungi alla schermata Home), altrimenti Safari può cancellarle se non apri l'app per qualche settimana." })
    ]);
    return [testata("Le mie schede", "", function () { api.esci(); }), corpo];
  }
  function nuovaScheda() {
    chiediNome("Nome della nuova scheda", "La mia scheda", "Crea").then(function (nome) {
      if (!nome) return;
      var s = { id: nuovoId(), nome: nome, giorni: [{ id: nuovoId(), nome: "Giorno 1", esercizi: [] }] };
      dati.schede.unshift(s); salva();
      vai({ pagina: "scheda", scheda: s.id });
    });
  }

  // --- una scheda: i suoi giorni
  function paginaScheda() {
    var s = trova(dati.schede, "id", rotta.scheda);
    if (!s) { rotta = { pagina: "elenco" }; return paginaElenco(); }
    var corpo = el("div", { className: "sc-corpo" });
    if (s.da && api.avvisoPronte) corpo.append(el("p", { className: "avviso-rosso", textContent: api.avvisoPronte }));
    if (s.note) corpo.append(el("p", { className: "sc-intro", textContent: s.note }));
    if (s.nota_cardio) corpo.append(el("p", { className: "nota", textContent: s.nota_cardio }));
    if (!s.giorni.length) corpo.append(el("div", { className: "sc-vuoto" }, el("b", { textContent: "Nessun giorno" }), el("span", { textContent: "Aggiungi il primo giorno di allenamento." })));
    var lista = el("div", { className: "sc-lista" });
    s.giorni.forEach(function (g, i) {
      lista.append(el("div", { className: "sc-riga-doppia" },
        riga(g.nome, contaEsercizi(g.esercizi.length), function () { vai({ pagina: "giorno", scheda: s.id, giorno: g.id }); }),
        bottone("⋯", "sc-altro", function () { azioniGiorno(s, g, i); }, "Altre azioni per " + g.nome)));
    });
    corpo.append(lista);
    aggiungi(corpo, [
      bottone("+ Aggiungi giorno", "btn sc-grande sc-tratteggio", function () {
        s.giorni.push({ id: nuovoId(), nome: "Giorno " + (s.giorni.length + 1), esercizi: [] }); salva(); ridisegna();
      }),
      avvisoSalvataggio(),
      el("div", { className: "sc-in-fondo" },
        bottone("Rinomina scheda", "btn sc-grande", function () {
          chiediNome("Nuovo nome della scheda", s.nome).then(function (n) { if (n) { s.nome = n; salva(); ridisegna(); } });
        }),
        bottone("Esporta questa scheda", "btn sc-grande", function () { esporta([s], nomeFile(s.nome), false); }),
        bottone("Elimina scheda", "btn sc-grande sc-rosso", function () {
          conferma("Eliminare «" + s.nome + "»?", "Si cancellano la scheda e tutti i suoi giorni. Non si può annullare.", "Elimina").then(function (si) {
            if (!si) return;
            dati.schede = dati.schede.filter(function (x) { return x !== s; }); salva(); vai({ pagina: "elenco" });
          });
        }))
    ]);
    return [testata(s.nome, contaGiorni(s.giorni.length), function () { vai({ pagina: "elenco" }); }), corpo];
  }
  function azioniGiorno(s, g, i) {
    var pulsanti = [{ testo: "Rinomina", valore: "rinomina" }, { testo: "Duplica", valore: "duplica" }];
    if (i > 0) pulsanti.push({ testo: "Sposta su", valore: "su" });
    if (i < s.giorni.length - 1) pulsanti.push({ testo: "Sposta giù", valore: "giu" });
    pulsanti.push({ testo: "Elimina", valore: "elimina", tipo: "pericolo" });
    foglio({ titolo: g.nome, pulsanti: pulsanti }).then(function (r) {
      if (r.valore === "rinomina") {
        chiediNome("Nuovo nome del giorno", g.nome).then(function (n) { if (n) { g.nome = n; salva(); ridisegna(); } });
      } else if (r.valore === "duplica") {
        var c = copia(g); c.id = nuovoId(); c.nome = testo(g.nome + " (copia)", g.nome);
        c.esercizi.forEach(function (e) { e.uid = nuovoId(); });
        s.giorni.splice(i + 1, 0, c); salva(); ridisegna();
      } else if (r.valore === "su" || r.valore === "giu") {
        s.giorni.splice(i, 1); s.giorni.splice(r.valore === "su" ? i - 1 : i + 1, 0, g); salva(); ridisegna();
      } else if (r.valore === "elimina") {
        conferma("Eliminare «" + g.nome + "»?", g.esercizi.length ? "Si cancellano anche i suoi " + contaEsercizi(g.esercizi.length) + ". Non si può annullare." : "Non si può annullare.", "Elimina")
          .then(function (si) { if (si) { s.giorni.splice(i, 1); salva(); ridisegna(); } });
      }
    });
  }

  // --- un giorno: i suoi esercizi
  function paginaGiorno() {
    var s = trova(dati.schede, "id", rotta.scheda), g = s && trova(s.giorni, "id", rotta.giorno);
    if (!g) { rotta = s ? { pagina: "scheda", scheda: s.id } : { pagina: "elenco" }; return s ? paginaScheda() : paginaElenco(); }
    var corpo = el("div", { className: "sc-corpo" });
    if (!g.esercizi.length) {
      corpo.append(el("div", { className: "sc-vuoto" }, el("b", { textContent: "Nessun esercizio" }), el("span", { textContent: "Aggiungi gli esercizi dal catalogo Juta." })));
    } else {
      corpo.append(bottone("▶ Inizia allenamento", "btn primario sc-enorme", function () { iniziaAllenamento(s, g); }));
      var lista = el("div", { className: "sc-lista" });
      g.esercizi.forEach(function (e, i) {
        var su = bottone("▲", "sc-mini", function () { g.esercizi.splice(i, 1); g.esercizi.splice(i - 1, 0, e); salva(); ridisegna(); }, "Sposta su " + nomeEs(e));
        var giu = bottone("▼", "sc-mini", function () { g.esercizi.splice(i, 1); g.esercizi.splice(i + 1, 0, e); salva(); ridisegna(); }, "Sposta giù " + nomeEs(e));
        su.disabled = i === 0; giu.disabled = i === g.esercizi.length - 1;
        var togli = bottone("✕", "sc-mini sc-mini-rosso", function () {
          conferma("Togliere «" + nomeEs(e) + "»?", "Si perdono anche serie, carico e note di questo esercizio.", "Togli").then(function (si) {
            if (si) { g.esercizi.splice(i, 1); salva(); ridisegna(); }
          });
        }, "Togli " + nomeEs(e));
        lista.append(el("div", { className: "sc-es" },
          riga(nomeEs(e), riassunto(e), function () { vai({ pagina: "esercizio", scheda: s.id, giorno: g.id, uid: e.uid }); }, String(i + 1)),
          el("div", { className: "sc-es-comandi" }, su, giu, togli)));
      });
      corpo.append(lista);
    }
    aggiungi(corpo, [
      bottone("+ Aggiungi esercizio", "btn sc-grande sc-tratteggio", function () { vai({ pagina: "aggiungi", scheda: s.id, giorno: g.id }); }),
      avvisoSalvataggio(),
      el("div", { className: "sc-in-fondo" },
        bottone("Rinomina giorno", "btn sc-grande", function () {
          chiediNome("Nuovo nome del giorno", g.nome).then(function (n) { if (n) { g.nome = n; salva(); ridisegna(); } });
        }))
    ]);
    return [testata(g.nome, s.nome + " · " + contaEsercizi(g.esercizi.length), function () { vai({ pagina: "scheda", scheda: s.id }); }), corpo];
  }

  // --- aggiunta di esercizi dal catalogo: ricerca per nome e filtro per gruppo muscolare
  function paginaAggiungi() {
    var s = trova(dati.schede, "id", rotta.scheda), g = s && trova(s.giorni, "id", rotta.giorno);
    if (!g) { rotta = { pagina: "elenco" }; return paginaElenco(); }
    var indietro = function () { vai({ pagina: "giorno", scheda: s.id, giorno: g.id }); };
    var corpo = el("div", { className: "sc-corpo" });
    var campo = el("input", { type: "search", value: ricerca.testo, placeholder: "Cerca: panca, squat, curl…", autocomplete: "off", spellcheck: false, aria: { label: "Cerca esercizio" } });
    var gruppi = [];
    api.elenco.forEach(function (v) { if (gruppi.indexOf(v.gruppo) < 0) gruppi.push(v.gruppo); });
    gruppi.sort(function (a, b) { return a.localeCompare(b, "it"); });
    var chips = el("div", { className: "sc-chips", attr: { role: "group", "aria-label": "Gruppo muscolare" } });
    var lista = el("div", { className: "sc-lista sc-catalogo" });
    function disegnaChips() {
      chips.replaceChildren();
      [""].concat(gruppi).forEach(function (gr) {
        var b = bottone(gr || "Tutti", "", function () { ricerca.gruppo = gr; disegnaChips(); disegnaLista(); });
        b.setAttribute("aria-pressed", String(ricerca.gruppo === gr));
        chips.append(b);
      });
    }
    function disegnaLista() {
      var parole = api.normalizza(ricerca.testo).trim().split(/\s+/).filter(Boolean), frase = parole.join(" ");
      // prima i nomi che iniziano con la ricerca, poi quelli che la contengono, poi quelli con tutte le parole nel nome
      var punti = function (v) {
        if (!parole.length) return 0;
        var n = api.normalizza(v.nome);
        return n.indexOf(frase) === 0 ? 0 : n.indexOf(frase) > 0 ? 1 : parole.every(function (p) { return n.indexOf(p) >= 0; }) ? 2 : 3;
      };
      var voci = api.elenco.filter(function (v) {
        return (!ricerca.gruppo || v.gruppo === ricerca.gruppo) && parole.every(function (p) { return api.testoRicerca(v).indexOf(p) >= 0; });
      }).sort(function (a, b) { return punti(a) - punti(b) || a.nome.localeCompare(b.nome, "it"); });
      lista.replaceChildren();
      if (!voci.length) { lista.append(el("p", { className: "vuoto", textContent: "Nessun esercizio trovato." })); return; }
      voci.slice(0, MAX_LISTA).forEach(function (v) {
        var quante = g.esercizi.filter(function (e) { return e.id === v.id; }).length;
        var b = el("button", { type: "button", className: "sc-voce" },
          el("span", { className: "sc-riga-testo" }, el("b", { textContent: v.nome }),
            el("small", { textContent: v.gruppo + (v.analizzabile ? "" : " · solo scheda, senza camera") })),
          el("span", { className: "sc-piu", textContent: quante ? "✓ " + quante : "+" }));
        b.onclick = function () {
          g.esercizi.push(pulisciEsercizio({ id: v.id, tempo: tempoCatalogo(v.id) }));
          salva(); avviso("Aggiunto: " + v.nome); disegnaLista(); aggiornaTitolo();
        };
        lista.append(b);
      });
      if (voci.length > MAX_LISTA) lista.append(el("p", { className: "vuoto", textContent: "Altri " + (voci.length - MAX_LISTA) + " esercizi: scrivi qualcosa nella ricerca o scegli un gruppo." }));
    }
    var t = testata("Aggiungi esercizi", "", indietro, bottone("Fatto", "sc-fatto", indietro));
    function aggiornaTitolo() { t.querySelector("small") ? t.querySelector("small").textContent = g.nome + " · " + contaEsercizi(g.esercizi.length) : null; }
    t.querySelector("div").append(el("small", { textContent: "" }));
    campo.oninput = function () { ricerca.testo = campo.value; disegnaLista(); };
    corpo.append(el("label", { className: "cerca" }, "Esercizio", campo), chips, lista);
    disegnaChips(); disegnaLista(); aggiornaTitolo();
    return [t, corpo];
  }

  // --- dettagli di un esercizio della scheda
  function contatore(etichetta, valore, passo, min, max, cambia, formato, modo) {
    var campo = el("input", { type: "text", value: valore === null ? "" : formato(valore), placeholder: "—", attr: { inputmode: modo || "numeric" }, aria: { label: etichetta } });
    var imposta = function (v) { var n = v === null ? null : Math.min(max, Math.max(min, Math.round(v * 100) / 100)); cambia(n); campo.value = n === null ? "" : formato(n); };
    campo.onchange = function () {
      var t = campo.value.trim();
      if (t === "") { imposta(min === 0 && etichetta.indexOf("kg") >= 0 ? null : min); return; }
      var n = etichetta.indexOf("Recupero") >= 0 ? secondi(t.replace(":", "'")) : Number(t.replace(",", "."));
      imposta(isFinite(n) ? n : min);
    };
    var meno = bottone("−", "sc-passo", function () { var n = Number(String(campo.value).replace(",", ".")); n = etichetta.indexOf("Recupero") >= 0 ? secondi(campo.value.replace(":", "'")) : (isFinite(n) ? n : 0); imposta(n - passo); }, "Meno " + etichetta);
    var piu = bottone("+", "sc-passo", function () { var n = Number(String(campo.value).replace(",", ".")); n = etichetta.indexOf("Recupero") >= 0 ? secondi(campo.value.replace(":", "'")) : (isFinite(n) ? n : 0); imposta(n + passo); }, "Più " + etichetta);
    return el("div", { className: "sc-campo" }, el("span", { textContent: etichetta }), el("div", { className: "sc-contatore" }, meno, campo, piu));
  }
  function paginaEsercizio() {
    var s = trova(dati.schede, "id", rotta.scheda), g = s && trova(s.giorni, "id", rotta.giorno), e = g && trova(g.esercizi, "uid", rotta.uid);
    if (!e) { rotta = g ? { pagina: "giorno", scheda: s.id, giorno: g.id } : { pagina: "elenco" }; return disegnaPagina(); }
    var v = api.catalogo[e.id];
    var indietro = function () { vai({ pagina: "giorno", scheda: s.id, giorno: g.id }); };
    var corpo = el("div", { className: "sc-corpo" });
    var cambia = function (campo) { return function (n) { e[campo] = n; salva(); }; };
    var info = v ? [v.gruppo, v.analizzabile ? "analisi con la camera" : "solo scheda, senza camera"].join(" · ") : "Esercizio non più nel catalogo";
    corpo.append(el("p", { className: "sc-intro", textContent: info }));
    if (v && v.cfg && v.cfg.avviso_sicurezza) corpo.append(el("p", { className: "avviso-rosso", textContent: v.cfg.avviso_sicurezza }));
    var rip = el("input", { type: "text", value: e.rip, maxLength: 20, aria: { label: "Ripetizioni" } });
    rip.onchange = function () { e.rip = testo(rip.value, PARTENZA.rip, 20); rip.value = e.rip; salva(); };
    var ripPasso = function (d) { return function () { var n = parseInt(e.rip, 10); n = isFinite(n) ? n : 0; e.rip = String(Math.max(1, Math.min(200, n + d))); rip.value = e.rip; salva(); }; };
    var tempo = el("input", { type: "text", value: e.tempo, maxLength: 20, placeholder: "es. 3-0-1-0", aria: { label: "Tempo di esecuzione" } });
    tempo.onchange = function () { e.tempo = tempo.value.trim().slice(0, 20); salva(); };
    var note = el("textarea", { value: e.note, maxLength: 500, rows: 3, placeholder: "Es. sedile al 4, presa larga…", aria: { label: "Note" } });
    note.onchange = function () { e.note = note.value.slice(0, 500); salva(); };
    var tempoCat = tempoCatalogo(e.id);
    aggiungi(corpo, [
      el("div", { className: "sc-griglia" },
        contatore("Serie", e.serie, 1, 1, 20, cambia("serie"), String),
        el("div", { className: "sc-campo" }, el("span", { textContent: "Ripetizioni" }),
          el("div", { className: "sc-contatore" }, bottone("−", "sc-passo", ripPasso(-1), "Meno ripetizioni"), rip, bottone("+", "sc-passo", ripPasso(1), "Più ripetizioni"))),
        contatore("Carico (kg)", e.kg, 2.5, 0, 999, cambia("kg"), virgola, "decimal"),
        contatore("Recupero", e.recupero, 15, 0, 900, cambia("recupero"), function (n) { return n < 60 ? n + " s" : Math.floor(n / 60) + "'" + ("0" + (n % 60)).slice(-2) + "\""; })),
      el("p", { className: "nota", textContent: "Ripetizioni: puoi scrivere anche «8-10» o «30 s». Carico vuoto = corpo libero. Recupero in secondi (es. 90) o minuti (es. 1:30)." }),
      el("label", { className: "sc-campo" }, el("span", { textContent: "Tempo di esecuzione" }), tempo,
        el("small", { className: "nota", textContent: tempoCat ? "Dalla scheda Juta: " + tempoCat + " (discesa-pausa-salita-pausa, secondi)" : "Discesa-pausa-salita-pausa, in secondi" })),
      el("label", { className: "sc-campo" }, el("span", { textContent: "Note" }), note),
      (function () {
        var righe = storicoEsercizio(e.uid, e.id);
        if (!righe.length) return null;
        return el("div", { className: "sc-campo" }, el("span", { textContent: "Le ultime volte" }),
          aggiungi(el("div", { className: "sc-ultime" }), righe.map(function (r) { return el("div", { textContent: r }); })));
      })(),
      v ? bottone("Come si fa", "btn sc-grande", function () { api.apriCome(e.id); }) : null,
      el("div", { className: "sc-in-fondo" },
        bottone("Togli dalla scheda", "btn sc-grande sc-rosso", function () {
          conferma("Togliere «" + nomeEs(e) + "»?", "Si perdono anche serie, carico e note di questo esercizio.", "Togli").then(function (si) {
            if (si) { g.esercizi.splice(g.esercizi.indexOf(e), 1); salva(); indietro(); }
          });
        }))
    ]);
    return [testata(nomeEs(e), g.nome, indietro), corpo];
  }

  function disegnaPagina() {
    return rotta.pagina === "scheda" ? paginaScheda() : rotta.pagina === "giorno" ? paginaGiorno()
      : rotta.pagina === "aggiungi" ? paginaAggiungi() : rotta.pagina === "esercizio" ? paginaEsercizio()
      : rotta.pagina === "allena" ? paginaAllena() : rotta.pagina === "storico" ? paginaStorico() : paginaElenco();
  }
  function disegna() {
    var v = vista();
    v.replaceChildren.apply(v, disegnaPagina().filter(Boolean));
  }

  return {
    // api: { $, mostraVista, esci, catalogo (id -> voce), elenco, normalizza, testoRicerca, apriCome(id),
    //        apriPronte(), avvisoPronte }
    avvia: function (a) { api = a; dati = carica(); },
    apri: function () { dati = carica(); api.mostraVista("mie-schede"); vai(al ? { pagina: "allena" } : { pagina: "elenco" }); },
    // ritorno da "Come si fa": ridisegna la pagina dove si era
    torna: function () { api.mostraVista("mie-schede"); ridisegna(); },
    // "Usa questa scheda" dalle Schede pronte: copia in "Le mie schede" e la apre
    usaPronta: function (pronta) {
      dati = carica();
      var s = daPronta(pronta);
      dati.schede.unshift(s); salva();
      api.mostraVista("mie-schede"); vai({ pagina: "scheda", scheda: s.id });
    },
    conta: function () { return (dati || carica()).schede.length; },
    _dati: function () { return dati; },
    _al: function () { return al; },          // per le prove automatiche
    _pulisci: pulisci,
    _importa: function (t) { importa(t); }
  };
})();
