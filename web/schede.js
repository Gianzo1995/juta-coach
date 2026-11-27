// ---------------------------------------------------------------------------
// "Le mie schede": il cliente costruisce le sue schede di allenamento.
// Tutto resta sul telefono (localStorage), nessun server e nessun account.
// Script normale (non modulo), inserito da costruisci.py; l'app lo avvia con JutaSchede.avvia(api).
// Scritto senza funzioni troppo recenti, per funzionare anche su iPhone non nuovi.
// ---------------------------------------------------------------------------
var JutaSchede = (function () {
  "use strict";

  var CHIAVE = "juta-schede";            // dati delle schede
  var CHIAVE_ATTIVA = "juta-schede-on";  // sezione visibile (finche' e' in prova: ?schede=1 nell'indirizzo)
  var PARTENZA = { serie: 3, rip: 10, recupero: 90 };   // valori di partenza (il catalogo ha solo il tempo)
  var MAX_NOME = 60;

  var api = null, dati = null, rotta = { pagina: "elenco" }, salvataggioOk = true;

  // ------------------------------------------------------------------ dati
  function nuovoId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function vuoto() { return { versione: 1, schede: [] }; }
  function testo(v, ripiego) {
    v = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, MAX_NOME) : "";
    return v || ripiego;
  }
  function numero(v, min, max, ripiego) {
    var n = Number(v);
    if (v === "" || v === null || v === undefined || !isFinite(n)) return ripiego;
    return Math.min(max, Math.max(min, n));
  }
  // rende sicuri i dati (letti dal telefono o da un file importato): campi mancanti o strani vengono sistemati
  function pulisciEsercizio(e) {
    e = e || {};
    return {
      uid: typeof e.uid === "string" && e.uid ? e.uid : nuovoId(),
      id: typeof e.id === "string" ? e.id : "",
      serie: Math.round(numero(e.serie, 1, 20, PARTENZA.serie)),
      rip: Math.round(numero(e.rip, 1, 200, PARTENZA.rip)),
      kg: numero(e.kg, 0, 999, null),
      recupero: Math.round(numero(e.recupero, 0, 900, PARTENZA.recupero)),
      tempo: typeof e.tempo === "string" ? e.tempo.slice(0, 20) : "",
      note: typeof e.note === "string" ? e.note.slice(0, 500) : "",
      scelte: e.scelte && typeof e.scelte === "object" ? e.scelte : {}
    };
  }
  function pulisciGiorno(g, i) {
    g = g || {};
    return { id: typeof g.id === "string" && g.id ? g.id : nuovoId(), nome: testo(g.nome, "Giorno " + (i + 1)),
      esercizi: (Array.isArray(g.esercizi) ? g.esercizi : []).map(pulisciEsercizio) };
  }
  function pulisciScheda(s) {
    s = s || {};
    return { id: typeof s.id === "string" && s.id ? s.id : nuovoId(), nome: testo(s.nome, "La mia scheda"),
      giorni: (Array.isArray(s.giorni) ? s.giorni : []).map(pulisciGiorno) };
  }
  function pulisci(d) {
    var r = vuoto();
    r.schede = (d && Array.isArray(d.schede) ? d.schede : []).map(pulisciScheda);
    return r;
  }
  function carica() {
    try { var t = localStorage.getItem(CHIAVE); return t ? pulisci(JSON.parse(t)) : vuoto(); }
    catch (e) { return vuoto(); }
  }
  function salva() {
    try { localStorage.setItem(CHIAVE, JSON.stringify(dati)); salvataggioOk = true; }
    catch (e) { salvataggioOk = false; }
    // chiede a Safari di non cancellare i dati (dove e' possibile)
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  }
  function copia(o) { return JSON.parse(JSON.stringify(o)); }
  function trovaScheda(id) { for (var i = 0; i < dati.schede.length; i++) if (dati.schede[i].id === id) return dati.schede[i]; return null; }
  function trovaGiorno(s, id) { if (!s) return null; for (var i = 0; i < s.giorni.length; i++) if (s.giorni[i].id === id) return s.giorni[i]; return null; }
  function contaGiorni(n) { return n === 1 ? "1 giorno" : n + " giorni"; }
  function contaEsercizi(n) { return n === 0 ? "nessun esercizio" : n === 1 ? "1 esercizio" : n + " esercizi"; }

  // ------------------------------------------------------------------ interfaccia di base
  function el(tag, props) {
    var e = document.createElement(tag);
    if (props) for (var k in props) {
      if (k === "dati") { for (var d in props.dati) e.setAttribute("data-" + d, props.dati[d]); }
      else if (k === "aria") { for (var a in props.aria) e.setAttribute("aria-" + a, props.aria[a]); }
      else e[k] = props[k];
    }
    for (var i = 2; i < arguments.length; i++) { var f = arguments[i]; if (f !== null && f !== undefined && f !== false) e.append(f); }
    return e;
  }
  function bottone(testo, classe, fn, aria) {
    var b = el("button", { type: "button", className: classe || "", textContent: testo });
    if (aria) b.setAttribute("aria-label", aria);
    b.onclick = fn;
    return b;
  }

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
      var box = el("div", { className: "sc-foglio", aria: { modal: "true" } });
      box.setAttribute("role", "dialog");
      box.append(el("h2", { textContent: opzioni.titolo }));
      if (opzioni.messaggio) box.append(el("p", { textContent: opzioni.messaggio }));
      if (opzioni.campo !== undefined) {
        campo = el("input", { type: "text", value: opzioni.campo, maxLength: MAX_NOME, autocomplete: "off" });
        campo.setAttribute("aria-label", opzioni.titolo);
        campo.onkeydown = function (ev) { if (ev.key === "Enter") { ev.preventDefault(); chiudi(opzioni.pulsanti[0].valore); } };
        box.append(campo);
      }
      var fila = el("div", { className: "sc-foglio-pulsanti" });
      opzioni.pulsanti.forEach(function (p) {
        fila.append(bottone(p.testo, "btn sc-grande " + (p.tipo || ""), function () { chiudi(p.valore); }));
      });
      fila.append(bottone("Annulla", "btn sc-grande sc-annulla", function () { chiudi(null); }));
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

  // ------------------------------------------------------------------ pagine
  function vai(nuova) { rotta = nuova; disegna(); var v = api.$("schede"); if (v) v.scrollTop = 0; }

  function testata(titolo, sotto, indietro, azione) {
    return el("header", { className: "testata" },
      bottone("Indietro", "", indietro),
      el("div", {}, el("b", { textContent: titolo }), sotto ? el("small", { textContent: sotto }) : null),
      azione || null);
  }
  function avvisoSalvataggio() {
    if (salvataggioOk) return "";
    return el("p", { className: "avviso-rosso", textContent: "Non riesco a salvare su questo telefono (forse la navigazione privata è attiva). Le modifiche si perderanno chiudendo la pagina." });
  }

  function paginaElenco() {
    var corpo = el("div", { className: "sc-corpo" });
    corpo.append(el("p", { className: "sc-intro", textContent: "Costruisci la tua scheda: giorni, esercizi, serie e carichi. Poi in sala premi «Inizia allenamento» e l'app ti guida." }));
    if (!dati.schede.length) {
      corpo.append(el("div", { className: "sc-vuoto" }, el("b", { textContent: "Nessuna scheda per ora" }),
        el("span", { textContent: "Crea la tua prima scheda: ci metti dentro i giorni e gli esercizi." })));
    } else {
      var lista = el("div", { className: "sc-lista" });
      dati.schede.forEach(function (s) {
        var es = s.giorni.reduce(function (t, g) { return t + g.esercizi.length; }, 0);
        lista.append(el("button", { type: "button", className: "sc-riga", onclick: function () { vai({ pagina: "scheda", scheda: s.id }); } },
          el("span", { className: "sc-riga-testo" }, el("b", { textContent: s.nome }), el("small", { textContent: contaGiorni(s.giorni.length) + " · " + contaEsercizi(es) })),
          el("span", { className: "sc-freccia", textContent: "›" })));
      });
      corpo.append(lista);
    }
    corpo.append(bottone("+ Nuova scheda", "btn primario sc-grande", nuovaScheda));
    corpo.append(avvisoSalvataggio());
    corpo.append(el("p", { className: "nota", textContent: "Le schede restano solo su questo telefono, nessun account. Consiglio: aggiungi l'app alla schermata Home (Condividi → Aggiungi alla schermata Home), altrimenti Safari può cancellarle se non apri l'app per qualche settimana." }));
    return [testata("Le mie schede", "", function () { api.esci(); }), corpo];
  }

  function nuovaScheda() {
    chiediNome("Nome della nuova scheda", "La mia scheda", "Crea").then(function (nome) {
      if (!nome) return;
      var s = { id: nuovoId(), nome: nome, giorni: [{ id: nuovoId(), nome: "Giorno 1", esercizi: [] }] };
      dati.schede.push(s); salva();
      vai({ pagina: "scheda", scheda: s.id });
    });
  }

  function paginaScheda() {
    var s = trovaScheda(rotta.scheda);
    if (!s) { rotta = { pagina: "elenco" }; return paginaElenco(); }
    var corpo = el("div", { className: "sc-corpo" });
    if (!s.giorni.length) corpo.append(el("div", { className: "sc-vuoto" }, el("b", { textContent: "Nessun giorno" }), el("span", { textContent: "Aggiungi il primo giorno di allenamento." })));
    var lista = el("div", { className: "sc-lista" });
    s.giorni.forEach(function (g, i) {
      var riga = el("div", { className: "sc-riga-doppia" },
        el("button", { type: "button", className: "sc-riga", onclick: function () { vai({ pagina: "giorno", scheda: s.id, giorno: g.id }); } },
          el("span", { className: "sc-riga-testo" }, el("b", { textContent: g.nome }), el("small", { textContent: contaEsercizi(g.esercizi.length) })),
          el("span", { className: "sc-freccia", textContent: "›" })),
        bottone("⋯", "sc-altro", function () { azioniGiorno(s, g, i); }, "Altre azioni per " + g.nome));
      lista.append(riga);
    });
    corpo.append(lista);
    corpo.append(bottone("+ Aggiungi giorno", "btn sc-grande sc-tratteggio", function () {
      var g = { id: nuovoId(), nome: "Giorno " + (s.giorni.length + 1), esercizi: [] };
      s.giorni.push(g); salva(); disegna();
    }));
    corpo.append(avvisoSalvataggio());
    var altre = el("div", { className: "sc-in-fondo" },
      bottone("Rinomina scheda", "btn sc-grande", function () {
        chiediNome("Nuovo nome della scheda", s.nome).then(function (n) { if (n) { s.nome = n; salva(); disegna(); } });
      }),
      bottone("Elimina scheda", "btn sc-grande sc-rosso", function () {
        conferma("Eliminare «" + s.nome + "»?", "Si cancellano la scheda e tutti i suoi giorni. Non si può annullare.", "Elimina").then(function (si) {
          if (!si) return;
          dati.schede = dati.schede.filter(function (x) { return x !== s; }); salva(); vai({ pagina: "elenco" });
        });
      }));
    corpo.append(altre);
    return [testata(s.nome, contaGiorni(s.giorni.length), function () { vai({ pagina: "elenco" }); }), corpo];
  }

  function azioniGiorno(s, g, i) {
    var pulsanti = [{ testo: "Rinomina", valore: "rinomina", tipo: "" }, { testo: "Duplica", valore: "duplica", tipo: "" }];
    if (i > 0) pulsanti.push({ testo: "Sposta su", valore: "su", tipo: "" });
    if (i < s.giorni.length - 1) pulsanti.push({ testo: "Sposta giù", valore: "giu", tipo: "" });
    pulsanti.push({ testo: "Elimina", valore: "elimina", tipo: "pericolo" });
    foglio({ titolo: g.nome, pulsanti: pulsanti }).then(function (r) {
      if (r.valore === "rinomina") {
        chiediNome("Nuovo nome del giorno", g.nome).then(function (n) { if (n) { g.nome = n; salva(); disegna(); } });
      } else if (r.valore === "duplica") {
        var c = copia(g); c.id = nuovoId(); c.nome = testo(g.nome + " (copia)", g.nome);
        c.esercizi.forEach(function (e) { e.uid = nuovoId(); });
        s.giorni.splice(i + 1, 0, c); salva(); disegna();
      } else if (r.valore === "su" || r.valore === "giu") {
        var j = r.valore === "su" ? i - 1 : i + 1;
        s.giorni.splice(i, 1); s.giorni.splice(j, 0, g); salva(); disegna();
      } else if (r.valore === "elimina") {
        conferma("Eliminare «" + g.nome + "»?", g.esercizi.length ? "Si cancellano anche i suoi " + contaEsercizi(g.esercizi.length) + ". Non si può annullare." : "Non si può annullare.", "Elimina")
          .then(function (si) { if (si) { s.giorni.splice(i, 1); salva(); disegna(); } });
      }
    });
  }

  function paginaGiorno() {
    var s = trovaScheda(rotta.scheda), g = trovaGiorno(s, rotta.giorno);
    if (!g) { rotta = s ? { pagina: "scheda", scheda: s.id } : { pagina: "elenco" }; return s ? paginaScheda() : paginaElenco(); }
    var corpo = el("div", { className: "sc-corpo" });
    corpo.append(el("div", { className: "sc-vuoto" }, el("b", { textContent: "Esercizi: in arrivo" }),
      el("span", { textContent: "Nel prossimo passo qui potrai aggiungere gli esercizi dal catalogo." })));
    corpo.append(bottone("Rinomina giorno", "btn sc-grande", function () {
      chiediNome("Nuovo nome del giorno", g.nome).then(function (n) { if (n) { g.nome = n; salva(); disegna(); } });
    }));
    return [testata(g.nome, s.nome, function () { vai({ pagina: "scheda", scheda: s.id }); }), corpo];
  }

  function disegna() {
    var v = api.$("schede");
    var parti = rotta.pagina === "scheda" ? paginaScheda() : rotta.pagina === "giorno" ? paginaGiorno() : paginaElenco();
    v.replaceChildren.apply(v, parti.filter(Boolean));
  }

  // ------------------------------------------------------------------ avvio
  // Finche' la sezione e' in prova resta nascosta: si accende aprendo l'indirizzo con ?schede=1 (e si spegne con ?schede=0)
  function attiva() {
    try {
      var p = new URLSearchParams(location.search).get("schede");
      if (p === "1") localStorage.setItem(CHIAVE_ATTIVA, "1");
      if (p === "0") localStorage.removeItem(CHIAVE_ATTIVA);
      return localStorage.getItem(CHIAVE_ATTIVA) === "1";
    } catch (e) { return p === "1"; }
  }

  return {
    // api: { $, mostraVista, esci }
    avvia: function (a) {
      api = a; dati = carica();
      return attiva();
    },
    apri: function () { dati = carica(); api.mostraVista("schede"); disegna(); },
    _dati: function () { return dati; },          // per le prove automatiche
    _pulisci: pulisci
  };
})();
