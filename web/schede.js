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
      : rotta.pagina === "aggiungi" ? paginaAggiungi() : rotta.pagina === "esercizio" ? paginaEsercizio() : paginaElenco();
  }
  function disegna() {
    var v = vista();
    v.replaceChildren.apply(v, disegnaPagina().filter(Boolean));
  }

  return {
    // api: { $, mostraVista, esci, catalogo (id -> voce), elenco, normalizza, testoRicerca, apriCome(id),
    //        apriPronte(), avvisoPronte }
    avvia: function (a) { api = a; dati = carica(); },
    apri: function () { dati = carica(); api.mostraVista("mie-schede"); vai({ pagina: "elenco" }); },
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
    _dati: function () { return dati; },          // per le prove automatiche
    _pulisci: pulisci,
    _importa: function (t) { importa(t); }
  };
})();
