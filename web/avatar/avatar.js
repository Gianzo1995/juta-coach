/* Juta Coach — avatar dimostrativo 3D (sezione "Come si fa").
   Un manichino con scheletro esegue l'esercizio. Ogni esercizio = uno SCHEMA di movimento + parametri
   (esercizi/avatar.json). Tutto gira nel telefono: nessuna richiesta esterna oltre ai file dell'app.
   Dipende da three.js r128 (THREE, THREE.OrbitControls, THREE.GLTFLoader), caricati prima di questo file. */
(function () {
"use strict";
const rad = d => d * Math.PI / 180, lerp = (a, b, t) => a + (b - a) * t;
const ease = x => x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z), X = V(1, 0, 0);
const COLORI = { corpo: 0xe9e6de, giunti: 0x2fbf71, guida: 0xf2b530, guida2: 0x8d9aa5, acciaio: 0xc9c9c4, gomma: 0x141414 };

// ---------------------------------------------------------------- modello (scaricato una volta sola)
let modelloBuf = null;
function caricaModello(url) {
  if (!modelloBuf) modelloBuf = fetch(url).then(r => { if (!r.ok) throw new Error("modello " + r.status); return r.arrayBuffer(); })
    .catch(e => { modelloBuf = null; throw e; });
  return modelloBuf.then(buf => new Promise((ok, ko) => new THREE.GLTFLoader().parse(buf, "", ok, ko)));
}

// ---------------------------------------------------------------- scheletro: posa per direzioni (non per angoli locali)
const OSSA = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
  ...["Left", "Right"].flatMap(l => [l + "UpLeg", l + "Leg", l + "Foot", l + "ToeBase", l + "Toe_End",
    l + "Shoulder", l + "Arm", l + "ForeArm", l + "Hand",
    ...["Index", "Middle", "Ring", "Pinky", "Thumb"].flatMap(f => [1, 2, 3, 4].map(i => l + "Hand" + f + i))])];

function creaRig(gltf) {
  const m = gltf.scene, bn = {};
  const idle = gltf.animations.find(a => a.name === "idle");      // posa di riposo naturale (mani rilassate)
  if (idle) { const mx = new THREE.AnimationMixer(m); mx.clipAction(idle).play(); mx.update(0); }
  m.updateMatrixWorld(true);
  OSSA.forEach(n => { const o = m.getObjectByName("mixamorig" + n); if (o) bn[n] = o; });
  const riposo = {}, qRiposo = {}, pRiposo = {};
  for (const n in bn) {
    riposo[n] = { q: bn[n].quaternion.clone(), p: bn[n].position.clone() };
    qRiposo[n] = bn[n].getWorldQuaternion(new THREE.Quaternion());
    pRiposo[n] = bn[n].getWorldPosition(new THREE.Vector3());
  }
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
  const wp = n => bn[n].getWorldPosition(new THREE.Vector3());
  const wq = n => bn[n].getWorldQuaternion(new THREE.Quaternion());
  const R = {
    m, bn, pRiposo, qRiposo, wp, wq,
    lung: (a, b) => pRiposo[a].distanceTo(pRiposo[b]),
    azzera() { for (const n in bn) { bn[n].quaternion.copy(riposo[n].q); bn[n].position.copy(riposo[n].p); } },
    setQ(n, qw) { const p = bn[n].parent; p.updateMatrixWorld(true); p.getWorldQuaternion(q2);
      bn[n].quaternion.copy(q2.invert().multiply(qw)); bn[n].updateMatrixWorld(true); },
    ruotaRiposo(n, asse, ang) { R.setQ(n, new THREE.Quaternion().setFromAxisAngle(asse, ang).multiply(qRiposo[n])); },
    // orienta l'osso n in modo che il figlio stia nella direzione dir (rotazione minima)
    punta(n, figlio, dir) { bn[n].updateMatrixWorld(true);
      const cur = wp(figlio).sub(wp(n)).normalize(); q1.setFromUnitVectors(cur, dir.clone().normalize());
      R.setQ(n, q1.clone().multiply(wq(n))); },
    ruota(n, asse, ang) { R.setQ(n, new THREE.Quaternion().setFromAxisAngle(asse, ang).multiply(wq(n))); },
    sposta(n, posMondo) { const p = bn[n].parent; p.updateMatrixWorld(true); bn[n].position.copy(p.worldToLocal(posMondo.clone())); bn[n].updateMatrixWorld(true); },
  };
  // braccio a due segmenti (IK): spalla -> gomito -> polso sul bersaglio T, gomito verso "polo"
  const la = R.lung("LeftArm", "LeftForeArm"), lf = R.lung("LeftForeArm", "LeftHand");
  R.braccia = la + lf;
  // catena a due segmenti a -> b -> c con c sul bersaglio T e il giunto b spinto verso "polo"
  R.ik2 = (a, b, c, T, polo) => {
    const l1 = R.lung(a, b), l2 = R.lung(b, c);
    const S = wp(a), d = T.clone().sub(S), L = Math.max(Math.abs(l1 - l2) + .001, Math.min(d.length(), l1 + l2 - 0.001)), dir = d.normalize();
    const co = Math.max(-1, Math.min(1, (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L))), si = Math.sqrt(1 - co * co);
    const p = polo.clone().addScaledVector(dir, -polo.dot(dir)).normalize();
    const E = S.clone().addScaledVector(dir, l1 * co).addScaledVector(p, l1 * si);
    R.punta(a, b, E.clone().sub(S));
    R.punta(b, c, T.clone().sub(wp(b)));
  };
  // gomito: il braccio ruota sul proprio asse (come fa la spalla vera) finché la cerniera del gomito sta nel piano
  // in cui il gomito si piega; così il gomito si piega sempre in avanti, mai al contrario o di lato.
  // Con il braccio quasi dritto la cerniera non conta: la correzione sfuma (da 4° a 16° di piega).
  const cerniera0 = {};
  ["Left", "Right"].forEach(l => { const a0 = pRiposo[l + "ForeArm"].clone().sub(pRiposo[l + "Arm"]).normalize(), n0 = V(0, 0, 1);
    cerniera0[l] = a0.clone().cross(n0.addScaledVector(a0, -n0.dot(a0))).normalize(); });
  // polo = da che parte punta il gomito (come nell'IK): decide la cerniera anche a braccio dritto, senza salti.
  // Senza polo la cerniera si ricava dalla piega e la correzione sfuma a braccio quasi dritto (da 4° a 16° di piega).
  R.allinea = (l, polo) => {
    const S = wp(l + "Arm"), E = wp(l + "ForeArm"), W = wp(l + "Hand"), u = E.clone().sub(S).normalize(), f = W.clone().sub(E).normalize();
    let D, peso = 1;
    if (polo) { const dir = W.clone().sub(S).normalize(), p = polo.clone().addScaledVector(dir, -polo.dot(dir)); if (p.lengthSq() < 1e-8) return; D = p.normalize().cross(dir).normalize(); }
    else { peso = Math.min(1, Math.max(0, (u.angleTo(f) - rad(4)) / rad(12))); if (peso <= 0) return; D = u.clone().cross(f).normalize(); }
    const C = cerniera0[l].clone().applyQuaternion(wq(l + "Arm").multiply(qRiposo[l + "Arm"].clone().invert()));
    C.addScaledVector(u, -C.dot(u)).normalize();
    const ang = Math.atan2(u.dot(C.clone().cross(D)), C.dot(D)) * peso;
    R.ruota(l + "Arm", u, ang); R.punta(l + "ForeArm", l + "Hand", W.clone().sub(wp(l + "ForeArm")));
  };
  R.ik = (l, T, polo) => { R.ik2(l + "Arm", l + "ForeArm", l + "Hand", T, polo); R.allinea(l, polo); };
  // rotazione dell'avambraccio (pronazione/supinazione): metà la fa l'avambraccio e metà il polso, come nel corpo vero,
  // così la pelle non si attorciglia tutta in un punto. La mano resta esattamente dov'è.
  R.ripartisci = l => {
    const qH = wq(l + "Hand"), ax = wp(l + "Hand").sub(wp(l + "ForeArm")).normalize();
    const dF = wq(l + "ForeArm").multiply(qRiposo[l + "ForeArm"].clone().invert()), dH = qH.clone().multiply(qRiposo[l + "Hand"].clone().invert());
    const rel = dF.clone().invert().multiply(dH), a0 = pRiposo[l + "Hand"].clone().sub(pRiposo[l + "ForeArm"]).normalize();
    const tw = 2 * Math.atan2(V(rel.x, rel.y, rel.z).dot(a0), rel.w);
    R.ruota(l + "ForeArm", ax, tw / 2); R.setQ(l + "Hand", qH);
  };
  // come ik, ma il gomito si sceglie tra tutte le posizioni possibili: quella con il costo più basso, costo(E) con E = gomito
  R.ikScegli = (l, T, costo) => {
    const S = wp(l + "Arm"), d = T.clone().sub(S), L = Math.max(Math.abs(la - lf) + .001, Math.min(d.length(), la + lf - .001)), dir = d.clone().normalize();
    const co = Math.max(-1, Math.min(1, (la * la + L * L - lf * lf) / (2 * la * L))), C = S.clone().addScaledVector(dir, la * co), r = la * Math.sqrt(1 - co * co);
    const u = Math.abs(dir.y) < .9 ? V(0, 1, 0).cross(dir).normalize() : V(1, 0, 0).cross(dir).normalize(), w = dir.clone().cross(u);
    let best = null, bc = Infinity, fb = 0;
    const prova = f => { const E = C.clone().addScaledVector(u, r * Math.cos(f)).addScaledVector(w, r * Math.sin(f)), c = costo(E); if (c < bc) { bc = c; best = E; fb = f; } };
    for (let i = 0; i < 96; i++) prova(i / 96 * Math.PI * 2);
    // rifinitura attorno al migliore: niente piccoli salti del gomito tra un fotogramma e l'altro
    const f0 = fb; for (let i = -20; i <= 20; i++) prova(f0 + i / 20 * Math.PI * 2 / 96);
    R.ik(l, T, best.sub(C));
  };
  R.gamba = (l, T, polo) => { R.ik2(l + "UpLeg", l + "Leg", l + "Foot", T, polo); };
  // palmo: verso calcolato una volta dalla posa di riposo (le dita a riposo sono un po' piegate verso il palmo)
  const verso = {};
  ["Left", "Right"].forEach(l => {
    const P = pRiposo, n0 = V().crossVectors(P[l + "HandIndex1"].clone().sub(P[l + "HandPinky1"]), P[l + "HandMiddle1"].clone().sub(P[l + "Hand"])).normalize();
    const al = P[l + "HandMiddle1"].clone().sub(P[l + "Hand"]).normalize(), tip = P[l + "HandMiddle4"].clone().sub(P[l + "HandMiddle1"]);
    verso[l] = tip.addScaledVector(al, -tip.dot(al)).dot(n0) >= 0 ? 1 : -1;
  });
  R.palmo = l => V().crossVectors(wp(l + "HandIndex1").sub(wp(l + "HandPinky1")), wp(l + "HandMiddle1").sub(wp(l + "Hand"))).normalize().multiplyScalar(verso[l]);
  // mano: dita verso fdir, palmo verso nrm; chiusa = dita avvolte (presa su un bilanciere)
  R.mano = (l, fdir, nrm, chiusa) => {
    R.punta(l + "Hand", l + "HandMiddle1", fdir);
    let pn = R.palmo(l); const f = fdir.clone().normalize();
    const p1 = pn.clone().addScaledVector(f, -pn.dot(f)).normalize(), p2 = nrm.clone().addScaledVector(f, -nrm.dot(f)).normalize();
    R.setQ(l + "Hand", new THREE.Quaternion().setFromUnitVectors(p1, p2).multiply(wq(l + "Hand")));
    if (!chiusa) { R.ripartisci(l); return; }
    pn = R.palmo(l);
    const piega = { Index: [1.25, 1.45, .9], Middle: [1.3, 1.5, .9], Ring: [1.3, 1.5, .9], Pinky: [1.3, 1.45, .9], Thumb: [.35, .5, .4] };
    // asse di piegatura fisso (di traverso alla mano): se lo si ricalcola dopo la prima falange diventa casuale
    const asse = V().crossVectors(f, pn).normalize();
    for (const d in piega) for (let i = 1; i <= 3; i++) {
      const n = l + "Hand" + d + i, dd = wp(l + "Hand" + d + (i + 1)).sub(wp(n)).normalize();
      R.ruota(n, d === "Thumb" ? V().crossVectors(dd, pn).normalize() : asse, piega[d][i - 1]);
    }
    R.ripartisci(l);
  };
  return R;
}

// ---------------------------------------------------------------- attrezzi
function bilanciere() {
  const g = new THREE.Group();
  const acciaio = new THREE.MeshStandardMaterial({ color: COLORI.acciaio, roughness: .28, metalness: .55 });
  const gomma = new THREE.MeshStandardMaterial({ color: COLORI.gomma, roughness: .8 });
  const filo = new THREE.MeshStandardMaterial({ color: COLORI.giunti, roughness: .5 });
  const cil = (r, l, mat, x) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 40), mat); c.rotation.z = Math.PI / 2; c.position.x = x; c.castShadow = true; g.add(c); };
  cil(.0145, 1.31, acciaio, 0);
  [1, -1].forEach(s => { cil(.025, .42, acciaio, s * .86); cil(.04, .03, acciaio, s * .67);
    cil(.225, .065, gomma, s * .725); cil(.226, .012, filo, s * .725); cil(.06, .067, acciaio, s * .725); cil(.032, .04, acciaio, s * .78); });
  return g;
}

// linee guida tratteggiate (aggiornabili)
function linea(scena, colore, a, b) {
  const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
  const l = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: colore, dashSize: .04, gapSize: .03 }));
  l.computeLineDistances(); scena.add(l);
  l.imposta = (p, q) => { const pos = geo.attributes.position; pos.setXYZ(0, p.x, p.y, p.z); pos.setXYZ(1, q.x, q.y, q.z); pos.needsUpdate = true; l.computeLineDistances(); };
  return l;
}

// ---------------------------------------------------------------- SCHEMI di movimento
// Ogni schema riceve (rig, parametri, scena) e restituisce { fasi, inAlto, posa(t), viste, bersaglio, guide(vis) }.
// t = 0 posizione di partenza, t = 1 punto più profondo.
const SCHEMI = {};

/* Accosciata: squat a corpo libero o con bilanciere sulla schiena.
   parametri: attrezzo ("bilanciere_schiena"), profondita (gradi coscia, 100 = sotto il parallelo),
   inclinazione_busto (gradi, solo senza bilanciere; col bilanciere si calcola per tenerlo sul metà piede) */
SCHEMI.accosciata = (R, par, scena) => {
  const P = R.pRiposo, conBil = par.attrezzo === "bilanciere_schiena";
  const L1 = R.lung("LeftLeg", "LeftFoot"), L2 = R.lung("LeftUpLeg", "LeftLeg");
  // piedi alla larghezza delle spalle, punte aperte; le ginocchia seguono la direzione delle punte
  const FX = par.piedi ?? .175, PUNTE = rad(par.punte ?? 17), FY = (P.LeftFoot.y + P.RightFoot.y) / 2, FZ = (P.LeftFoot.z + P.RightFoot.z) / 2;
  const off = P.LeftUpLeg.clone().sub(P.Hips), MIDZ = FZ + .068;              // metà piede (caviglia + ~7 cm)
  const tibiaMax = par.tibia ?? 34;
  const prof = par.profondita ?? 87, busto = par.inclinazione_busto ?? 44;
  const su = a => V(0, Math.cos(a), Math.sin(a)), dietro = a => V(0, Math.sin(a), -Math.cos(a));
  const sulBil = (n, a) => n.clone().addScaledVector(su(a), -.065).addScaledVector(dietro(a), .116);   // sbarra appoggiata sui trapezi, appena sotto la base del collo
  const HjR = P.LeftUpLeg.clone().add(P.RightUpLeg).multiplyScalar(.5), bR = sulBil(P.Neck, 0);
  const Du = bR.y - HjR.y, Db = HjR.z - bR.z, RR = Math.hypot(Du, Db), PHI = Math.atan2(Db, Du);
  const bil = conBil ? bilanciere() : null; if (bil) scena.add(bil);
  const gPunte = linea(scena, COLORI.guida, V(FX + .07, .005, FZ + .2), V(FX + .07, .95, FZ + .2));
  const gCentro = linea(scena, COLORI.guida2, V(0, .005, MIDZ), V(0, 1.8, MIDZ));
  const gProf = linea(scena, COLORI.guida, V(-.35, 0, 0), V(.35, 0, 0));
  let mostra = true;
  return {
    viste: conBil ? { lato: [4.0, 1.35, 1.25], tq: [3.2, 1.6, 2.9], fronte: [.15, 1.3, 4.3] } : { lato: [3.7, 1.3, .2], tq: [2.8, 1.5, 2.5], fronte: [.15, 1.3, 3.7] },
    bersaglio: [0, .78, .05], ombra: [0, 0, 0],
    guide(v) { mostra = v; gPunte.visible = gCentro.visible = v; },
    posa(t) {
      R.azzera();
      const a1 = rad(lerp(conBil ? 4.5 : 2, tibiaMax, t)), a2 = rad(lerp(conBil ? -4.5 : -2, prof, t));
      const pos = {};
      ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1, A = V(s * FX, FY, FZ);
        const K = V(A.x + s * L1 * Math.sin(a1) * Math.sin(PUNTE), A.y + L1 * Math.cos(a1), A.z + L1 * Math.sin(a1) * Math.cos(PUNTE));
        const H = V(P[l + "UpLeg"].x, K.y + L2 * Math.cos(a2), K.z - L2 * Math.sin(a2));
        // con i piedi larghi la gamba è un po' obliqua: l'anca scende quanto serve perché la gamba arrivi al piede
        const Lg = Math.hypot(H.y - A.y, H.z - A.z), dx = H.x - A.x;
        H.y = A.y + Math.sqrt(Math.max(.01, Lg * Lg - dx * dx - (H.z - A.z) ** 2));
        pos[l] = { A, K, H }; });
      let a3;
      if (conBil) a3 = Math.max(rad(2), PHI + Math.asin(Math.max(-1, Math.min(1, (MIDZ - pos.Left.H.z) / RR))));
      else a3 = rad(lerp(2, busto, t));
      const pr = a3 * .8, qp = new THREE.Quaternion().setFromAxisAngle(X, pr);
      R.setQ("Hips", qp.clone().multiply(R.qRiposo.Hips));
      R.sposta("Hips", pos.Left.H.clone().sub(off.clone().applyQuaternion(qp)));
      ["Left", "Right"].forEach(l => { const p = pos[l], s = l === "Left" ? 1 : -1;
        const punta = V(s * Math.sin(PUNTE), 0, Math.cos(PUNTE));
        R.gamba(l, p.A, punta.clone().add(V(0, .15, 0)));
        const qp = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), s * PUNTE);
        R.setQ(l + "Foot", qp.clone().multiply(R.qRiposo[l + "Foot"])); R.setQ(l + "ToeBase", qp.clone().multiply(R.qRiposo[l + "ToeBase"])); });
      R.punta("Spine", "Spine1", su(a3 * .9)); R.punta("Spine1", "Spine2", su(a3)); R.punta("Spine2", "Neck", su(a3));
      R.punta("Neck", "Head", su(a3 * .42)); R.ruotaRiposo("Head", X, a3 * .1);
      if (conBil) {
        const bc = sulBil(R.wp("Neck"), a3); bil.position.copy(bc);
        const fd = su(a3).addScaledVector(dietro(a3), .45).normalize(), nm = dietro(a3).negate().addScaledVector(su(a3), .45).normalize();
        ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1;
          // gomiti in basso e sotto le mani (non stretti contro la schiena), avambraccio quasi verticale, polso dritto
          const fdl = fd.clone().add(V(s * .1, 0, 0)).normalize();
          R.ik(l, bc.clone().add(V(s * (par.presa ?? .3), 0, 0)).addScaledVector(nm, -.034).addScaledVector(fdl, -.07),
            su(a3).multiplyScalar(-.8).addScaledVector(dietro(a3), .5).add(V(s * .55, 0, 0)));
          R.mano(l, fdl, nm, true); });
      } else {
        // braccia avanti per l'equilibrio: salgono e si fermano dolcemente; gomiti quasi distesi (~176°), piegati nel verso giusto
        const k = ease(Math.min(1, t * 1.2)), b = rad(lerp(8, 90, k)), xb = lerp(.22, .1, k);
        ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1;
          R.punta(l + "Arm", l + "ForeArm", V(s * xb, -Math.cos(b), Math.sin(b)));
          R.punta(l + "ForeArm", l + "Hand", V(s * (xb - .02), -Math.cos(b + .07), Math.sin(b + .07)));
          R.allinea(l); });
      }
      gProf.visible = mostra && t > .8;
      gProf.imposta(V(-.35, pos.Left.K.y, (pos.Left.H.z + pos.Left.K.z) / 2), V(.35, pos.Left.K.y, (pos.Left.H.z + pos.Left.K.z) / 2));
    },
  };
};

/* Piegamenti: corpo rigido che ruota sulle punte dei piedi, mani ferme a terra, testa in linea con il busto.
   La posizione in basso si costruisce come si insegna: avambracci quasi verticali sotto i gomiti, gomiti aperti
   del giusto angolo, petto vicino a terra; da lì si ricavano le mani. In alto il gomito arriva a ~168° (non bloccato).
   parametri: larghezza_mani (metri in più rispetto alle spalle, default .1), gomiti (apertura laterale del gomito
   rispetto alla spalla, in metri, default .06), petto (altezza della spalla in basso, default .115), gomito_alto (gradi, default 168) */
SCHEMI.piegamenti = (R, par, scena) => {
  const larg = par.larghezza_mani ?? .1, fuori = par.gomiti_fuori ?? .06, spallaY = par.petto ?? .165;
  const la = R.lung("LeftArm", "LeftForeArm"), lf = R.lung("LeftForeArm", "LeftHand");
  const estesa = g => Math.sqrt(la * la + lf * lf - 2 * la * lf * Math.cos(rad(g)));     // spalla-polso con il gomito a g gradi
  function corpo(th) {
    R.azzera();
    const U = V(0, Math.sin(th), Math.cos(th));
    R.setQ("Hips", new THREE.Quaternion().setFromAxisAngle(X, Math.PI / 2 - th).multiply(R.qRiposo.Hips));
    R.punta("Spine", "Spine1", U); R.punta("Spine1", "Spine2", U); R.punta("Spine2", "Neck", U);
    R.punta("Neck", "Head", V(0, Math.sin(th) + .22, Math.cos(th))); R.ruotaRiposo("Head", X, Math.PI / 2 - th - .12);   // testa in linea col busto, sguardo a terra poco avanti
    ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1, D = U.clone().negate().add(V(-s * .012, 0, 0));
      R.punta(l + "UpLeg", l + "Leg", D); R.punta(l + "Leg", l + "Foot", D);
      // caviglia quasi neutra (piede perpendicolare alla gamba, appena in punta: ~15°), dita appoggiate a terra
      R.punta(l + "Foot", l + "ToeBase", V(0, -Math.cos(th), Math.sin(th)).addScaledVector(U, Math.tan(rad(8))));
      R.punta(l + "ToeBase", l + "Toe_End", V(0, -.04, 1)); });
    const tb = R.wp("LeftToeBase").add(R.wp("RightToeBase")).multiplyScalar(.5);
    R.sposta("Hips", R.wp("Hips").add(V(0, .028 - tb.y, -tb.z)));
    return R.wp("LeftArm");
  }
  // tabella: inclinazione del corpo -> posizione della spalla
  const tab = []; for (let d = -4; d <= 45; d += .25) { const s = corpo(rad(d)); tab.push({ th: rad(d), x: s.x, y: s.y, z: s.z }); }
  const cerca = (f, v) => { for (let i = 1; i < tab.length; i++) { const a = f(tab[i - 1]), b = f(tab[i]);
    if ((v - a) * (v - b) <= 0) return tab[i - 1].th + (tab[i].th - tab[i - 1].th) * ((v - a) / ((b - a) || 1)); }
    return tab.reduce((p, o) => Math.abs(f(o) - v) < Math.abs(f(p) - v) ? o : p).th; };
  const vicino = th => tab.reduce((p, o) => Math.abs(o.th - th) < Math.abs(p.th - th) ? o : p);
  // in basso: spalla all'altezza voluta (petto a pochi cm da terra)
  const WY = .035, thBasso = cerca(o => o.y, Math.max(spallaY, Math.min(...tab.map(o => o.y)) + .005)), S = vicino(thBasso);
  // gomito sopra il polso (avambraccio inclinato di ~10° verso la testa), un po' più in fuori della mano
  const inc = rad(4), HX = Math.abs(S.x) + larg, EX = HX + fuori, EY = WY + lf * Math.cos(inc);
  const EZ = S.z - Math.sqrt(Math.max(.0004, la * la - (EX - Math.abs(S.x)) ** 2 - (EY - S.y) ** 2));
  const HZ = EZ + lf * Math.sin(inc);
  // in alto: braccia quasi distese
  const thAlto = cerca(o => Math.hypot(HX - Math.abs(o.x), o.y - WY, o.z - HZ), estesa(par.gomito_alto ?? 168));
  const gCorpo = linea(scena, COLORI.guida, V(.33, 0, 0), V(.33, 0, 1));
  const gMano = linea(scena, COLORI.guida2, V(HX + .06, .005, HZ), V(HX + .06, .75, HZ));
  const polo = s => V(s * (EX - Math.abs(S.x)), EY - S.y + .05, EZ - S.z).normalize();
  return {
    viste: { lato: [4.7, .9, .75], tq: [3.3, 1.8, 3.5], fronte: [.9, 1.5, 4.6] },
    bersaglio: [0, .28, .72], ombra: [0, 0, .7], lungo: true,
    guide(v) { gCorpo.visible = gMano.visible = v; },
    posa(t) {
      corpo(lerp(thAlto, thBasso, t));
      ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1;
        R.ik(l, V(s * HX, WY, HZ), polo(s)); R.mano(l, V(s * .18, 0, 1), V(0, -1, 0), false); });
      const an = R.wp("LeftFoot"), hd = R.wp("Head");
      gCorpo.imposta(V(.33, an.y, an.z), V(.33, hd.y + (hd.y - an.y) * .06, hd.z + (hd.z - an.z) * .06));
    },
  };
};

// ---------------------------------------------------------------- aiuti comuni
const sopra = a => V(0, Math.cos(a), Math.sin(a));                       // direzione del busto inclinato in avanti di a
function busto(R, a, testa = .42) {
  R.punta("Spine", "Spine1", sopra(a * .9)); R.punta("Spine1", "Spine2", sopra(a)); R.punta("Spine2", "Neck", sopra(a));
  R.punta("Neck", "Head", sopra(a * testa)); R.ruotaRiposo("Head", X, a * .1);
}
function piediFermi(R) { ["Left", "Right"].forEach(l => { R.setQ(l + "Foot", R.qRiposo[l + "Foot"]); R.setQ(l + "ToeBase", R.qRiposo[l + "ToeBase"]); }); }
// bacino: ruota di "ang" in avanti e mette il centro delle anche in H
function bacino(R, H, q) {
  const P = R.pRiposo, off = P.LeftUpLeg.clone().add(P.RightUpLeg).multiplyScalar(.5).sub(P.Hips);
  R.setQ("Hips", q.clone().multiply(R.qRiposo.Hips));
  R.sposta("Hips", H.clone().sub(off.applyQuaternion(q)));
}
// mano chiusa su un bilanciere: fd = verso delle dita, nm = dal palmo verso la sbarra
function presa(R, l, bc, mezza, fd, nm, polo) {
  const s = l === "Left" ? 1 : -1;
  R.ik(l, bc.clone().add(V(s * mezza, 0, 0)).addScaledVector(nm, -.034).addScaledVector(fd, -.07), polo);
  R.mano(l, fd, nm, true);
}
function sbarraDaMano(R, fd, nm) { return R.wp("LeftHand").add(R.wp("RightHand")).multiplyScalar(.5).addScaledVector(fd, .07).addScaledVector(nm, .034); }

/* Stacco rumeno con bilanciere: ginocchia morbide e quasi ferme (da ~167° a ~160°), tibie che tornano verticali,
   il movimento lo fa il bacino che va indietro mentre il busto si inclina con la schiena dritta. Braccia tese,
   bilanciere a contatto con le gambe e il più possibile sopra il metà piede, fino a poco sotto il ginocchio.
   parametri: inclinazione_busto (gradi in basso, default 80), presa (metà larghezza in metri, default .24) */
SCHEMI.stacco_rumeno = (R, par, scena) => {
  const P = R.pRiposo, L1 = R.lung("LeftLeg", "LeftFoot"), L2 = R.lung("LeftUpLeg", "LeftLeg");
  const FX = Math.abs(P.LeftFoot.x), FY = P.LeftFoot.y, FZ = P.LeftFoot.z;
  const MIDZ = (P.LeftFoot.z + P.LeftToe_End.z) / 2 - .01;                       // metà piede (circa sopra l'arco del piede)
  const incl = rad(par.inclinazione_busto ?? 80), mezza = par.presa ?? .24;
  const bil = bilanciere(); scena.add(bil);
  const gSchiena = linea(scena, COLORI.guida, V(.3, 0, 0), V(.3, 1, 0));
  const gSbarra = linea(scena, COLORI.guida2, V(0, .005, MIDZ), V(0, 1.3, MIDZ));
  const fd = V(0, -1, 0), nm = V(0, -.15, -1).normalize();
  return {
    viste: { lato: [3.7, 1.15, .45], tq: [2.9, 1.5, 2.6], fronte: [.15, 1.2, 3.9] },
    bersaglio: [0, .72, 0], ombra: [0, 0, 0],
    guide(v) { gSchiena.visible = gSbarra.visible = v; },
    posa(t) {
      R.azzera();
      const gin = lerp(167, 160, t), a1 = rad(lerp(4, 0, t)), a2 = rad(180 - gin) - a1, a3 = lerp(rad(3), incl, t);
      const pos = {};
      ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1, A = V(s * FX, FY, FZ);
        const K = V(A.x, A.y + L1 * Math.cos(a1), A.z + L1 * Math.sin(a1));
        pos[l] = { A, K, H: V(P[l + "UpLeg"].x, K.y + L2 * Math.cos(a2), K.z - L2 * Math.sin(a2)) }; });
      bacino(R, pos.Left.H.clone().setX(0), new THREE.Quaternion().setFromAxisAngle(X, a3 * .85));
      ["Left", "Right"].forEach(l => R.gamba(l, pos[l].A, V(0, 0, 1)));
      piediFermi(R); busto(R, a3, .92);                                            // testa in linea con la schiena
      // bilanciere: braccia tese dalle spalle; sopra il metà piede ma mai dentro le gambe
      const sp = R.wp("LeftArm"), r = R.braccia * .998, p = pos.Left;
      const fronte = y => y >= p.K.y ? (f => p.K.z + (p.H.z - p.K.z) * f + lerp(.075, .1, f))(Math.min(1, (y - p.K.y) / (p.H.y - p.K.y)))
        : p.A.z + (p.K.z - p.A.z) * Math.max(0, (y - p.A.y) / (p.K.y - p.A.y)) + .058;
      let zb = MIDZ, yb = sp.y - r;
      for (let i = 0; i < 6; i++) {
        zb = Math.max(MIDZ, fronte(yb) + .016);
        const W = V(mezza, 0, zb + .034), dz = W.z - sp.z, dx = mezza - sp.x;
        yb = sp.y - Math.sqrt(Math.max(.01, r * r - dx * dx - dz * dz)) - .075;
      }
      const bc = V(0, yb, zb); bil.position.copy(bc);
      ["Left", "Right"].forEach(l => presa(R, l, bc, mezza, fd, nm, V(l === "Left" ? .5 : -.5, 0, -1)));
      const hp = R.wp("Hips"), nk = R.wp("Neck");
      gSchiena.imposta(V(.3, hp.y, hp.z), V(.3, nk.y + (nk.y - hp.y) * .15, nk.z + (nk.z - hp.z) * .15));
    },
  };
};

/* Affondo in avanti a corpo libero (gamba sinistra davanti): passo, discesa col ginocchio dietro vicino a terra, ritorno.
   parametri: passo (metri, default .95: in basso entrambe le ginocchia a ~90°) */
SCHEMI.affondo = (R, par, scena) => {
  const P = R.pRiposo, passo = par.passo ?? .95;
  const FY = P.LeftFoot.y, L1 = R.lung("LeftLeg", "LeftFoot"), L2 = R.lung("LeftUpLeg", "LeftLeg");
  const HY0 = P.LeftUpLeg.y, off = P.LeftUpLeg.clone().add(P.RightUpLeg).multiplyScalar(.5);
  const Af0 = P.LeftFoot.clone(), Ab = P.RightFoot.clone(), puntaB = P.RightToeBase.clone();
  const AfF = Af0.clone().add(V(.02, 0, passo));
  // in basso: tibia davanti quasi verticale, coscia davanti orizzontale, ginocchio dietro a ~8 cm da terra
  const HF = V(off.x, FY + L1 + .005, AfF.z - L2 * .96);
  const Lap = Math.sqrt(L1 * L1 + L2 * L2 - 2 * L1 * L2 * Math.cos(rad(160))), dzM = passo * .55;   // anca-caviglia con il ginocchio a 160°
  let mostra = true;
  const gGin = linea(scena, COLORI.guida, V(AfF.x + .06, .005, AfF.z + .05), V(AfF.x + .06, .75, AfF.z + .05));
  return {
    viste: { lato: [3.8, 1.1, .6], tq: [3.0, 1.5, 3.1], fronte: [.4, 1.2, 4.6] },
    bersaglio: [0, .7, .4], ombra: [0, 0, .35], lungo: true,
    guide(v) { mostra = v; },
    posa(t) {
      R.azzera();
      // passo e discesa si sovrappongono un poco: il corpo comincia a scendere mentre il piede appoggia, senza fermarsi a metà
      const u = Math.min(1, t / .38), w = Math.max(0, (t - .28) / .72), eu = ease(u), ew = ease(w);
      // piede davanti: avanza radente (al massimo ~3 cm da terra), poi resta a terra
      const Af = Af0.clone().lerp(AfF, eu); Af.y += Math.sin(Math.PI * u) ** 2 * .03;   // si alza e si posa dolcemente
      // tallone dietro che si alza ruotando sulla punta
      const ht = rad(lerp(0, 38, ew)), lp = puntaB.clone().sub(Ab), ang = new THREE.Quaternion().setFromAxisAngle(X, ht);
      const AbT = puntaB.clone().sub(lp.clone().applyQuaternion(ang));
      // il bacino avanza e scende insieme al passo: all'appoggio la gamba davanti ha il ginocchio a ~160°
      const Hm = V(off.x, FY + Math.sqrt(Lap * Lap - dzM * dzM), AfF.z - dzM);
      const Hst = V(off.x, HY0, off.z).lerp(Hm, eu);
      const H = Hst.clone().lerp(HF, ew);
      bacino(R, H, new THREE.Quaternion().setFromAxisAngle(X, rad(2)));
      R.gamba("Left", Af, V(0, 0, 1)); R.gamba("Right", AbT, V(0, 0, 1));
      R.setQ("LeftFoot", R.qRiposo.LeftFoot); R.setQ("LeftToeBase", R.qRiposo.LeftToeBase);
      R.setQ("RightFoot", ang.clone().multiply(R.qRiposo.RightFoot)); R.setQ("RightToeBase", R.qRiposo.RightToeBase);
      busto(R, rad(lerp(1, 4, ew)), .3);
      // mani sui fianchi
      ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1, hp = R.wp("Hips");
        R.ik(l, V(s * .2, hp.y + .13, hp.z + .01), V(s, -.2, -.6)); R.mano(l, V(-s * .15, -.35, 1).normalize(), V(-s, 0, 0), false); });   // mani in vita, dita in avanti
      gGin.visible = mostra && t > .3;
    },
  };
};

/* Lento avanti in piedi (military press) con bilanciere: dalle clavicole a braccia distese sopra la testa.
   parametri: presa (metà larghezza in metri, default .25) */
SCHEMI.lento = (R, par, scena) => {
  const P = R.pRiposo, mezza = par.presa ?? .25, MIDZ = (P.LeftFoot.z + P.RightFoot.z) / 2 + .035;
  const bil = bilanciere(); scena.add(bil);
  const gSbarra = linea(scena, COLORI.guida2, V(0, .005, MIDZ), V(0, 2.3, MIDZ));
  const fd = V(0, 1, -.25).normalize(), nm = V(0, .25, 1).normalize();
  let mostra = true;
  return {
    viste: { lato: [3.9, 1.45, .4], tq: [3.0, 1.7, 2.8], fronte: [.15, 1.5, 4.1] },
    bersaglio: [0, 1.05, 0], ombra: [0, 0, 0],
    guide(v) { mostra = v; gSbarra.visible = v; },
    posa(t) {
      R.azzera(); busto(R, rad(-1.5), 0);
      const sp = R.wp("LeftArm"), zW = MIDZ - .02 - .05 - sp.z;
      const alto = sp.y + Math.sqrt((R.braccia * .9993) ** 2 - (mezza - sp.x) ** 2 - zW * zW) + .0761;   // in alto braccia distese (~177°)
      // verso l'alto il bilanciere rallenta: il gomito si distende in modo regolare, senza scatto finale
      const y = lerp(1.46, alto, 1 - (1 - t) * (1 - t) * (1 - .35 * t)), viso = Math.max(0, 1 - Math.abs(y - 1.62) / .2);
      const z = y < 1.62 ? .1 : lerp(.1, MIDZ - .02, (y - 1.62) / (alto - 1.62));
      // la testa va appena indietro mentre il bilanciere passa davanti al viso
      R.ruota("Neck", X, -viso * .22); R.ruota("Head", X, -viso * .1);
      const bc = V(0, y, z); bil.position.copy(bc);
      ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1;
        // gomito sotto il polso (avambraccio verticale visto di fronte e di lato), appena davanti al bilanciere in partenza
        const W = bc.clone().add(V(s * mezza, 0, 0)).addScaledVector(nm, -.034).addScaledVector(fd, -.07), avanti = lerp(.03, 0, Math.min(1, t * 1.6));
        R.ikScegli(l, W, E => (E.x - W.x) ** 2 * 2 + (E.z - W.z - avanti) ** 2 * 1 + (E.y > W.y ? 1 : 0));
        R.mano(l, fd, nm, true); });
    },
  };
};

/* Curl con bilanciere in presa supina: gomiti fermi ai fianchi, avambracci che salgono fino alle spalle.
   parametri: presa (metà larghezza, default .2) */
SCHEMI.curl = (R, par, scena) => {
  const bil = bilanciere(); scena.add(bil); bil.scale.set(.82, 1, 1);
  const P = R.pRiposo;
  const gGomito = linea(scena, COLORI.guida, V(P.LeftArm.x + .1, .9, P.LeftForeArm.z), V(P.LeftArm.x + .1, 1.45, P.LeftForeArm.z));
  return {
    viste: { lato: [3.6, 1.3, .7], tq: [2.8, 1.55, 2.6], fronte: [.15, 1.3, 3.8] },
    bersaglio: [0, 1.0, .05], ombra: [0, 0, 0],
    guide(v) { gGomito.visible = v; },
    posa(t) {
      R.azzera(); busto(R, rad(1), 0);
      const al = rad(4), th = al + rad(lerp(3, 133, t));          // braccio quasi verticale, gomito da ~177° a ~47°
      let fd, nm;
      ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1;
        R.punta(l + "Arm", l + "ForeArm", V(s * .04, -Math.cos(al), Math.sin(al)));
        fd = V(0, -Math.cos(th), Math.sin(th)); nm = V(0, Math.sin(th), Math.cos(th));
        R.punta(l + "ForeArm", l + "Hand", fd.clone().add(V(s * .01, 0, 0)));
        R.mano(l, fd, nm, true); });
      bil.position.copy(sbarraDaMano(R, fd, nm)).setX(0);
      const el = R.wp("LeftForeArm"); gGomito.imposta(V(el.x + .07, el.y - .3, el.z), V(el.x + .07, el.y + .32, el.z));   // linea sul gomito
    },
  };
};

/* Ponte glutei: sdraiato sulla schiena, ginocchia piegate e piedi a terra; il bacino sale fino ad allineare
   spalle, anche e ginocchia. parametri: nessuno */
SCHEMI.ponte = (R, par, scena) => {
  const P = R.pRiposo, Lhs = P.Spine2.distanceTo(P.LeftUpLeg.clone().add(P.RightUpLeg).multiplyScalar(.5));
  const b0 = rad(2), b1 = rad(24), SY = .1, SZ = -Lhs * Math.cos(b0);
  const FZ = par.piedi ?? .51, FX = Math.abs(P.LeftFoot.x) + .02, FY = P.LeftFoot.y;
  let mostra = true;
  const gLinea = linea(scena, COLORI.guida, V(.33, 0, 0), V(.33, 1, 0));
  return {
    viste: { lato: [3.6, .75, .15], tq: [2.6, 1.4, 2.4], fronte: [.2, 1.6, 3.6] },
    bersaglio: [0, .22, .05], ombra: [0, 0, -.05], lungo: true,
    guide(v) { mostra = v; },
    posa(t) {
      R.azzera();
      const b = lerp(b0, b1, t), U = V(0, -Math.sin(b), -Math.cos(b));     // dalle anche verso la testa
      // le scapole restano appoggiate a terra: quando il busto si inclina la pelle della schiena scende, si compensa
      const H = V(0, SY + .02 + .105 * (b - b0), SZ).addScaledVector(U, -Lhs);
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, U, X.clone().cross(U)));
      bacino(R, H, q);
      R.punta("Spine", "Spine1", U); R.punta("Spine1", "Spine2", U); R.punta("Spine2", "Neck", U.clone().add(V(0, .12, 0)));
      R.punta("Neck", "Head", V(0, .1, -1)); R.ruota("Head", X, .1);
      ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1;
        R.gamba(l, V(s * FX, FY, FZ), V(s * .1, 1, .3)); R.setQ(l + "Foot", R.qRiposo[l + "Foot"]); R.setQ(l + "ToeBase", R.qRiposo[l + "ToeBase"]);
        const sp = R.wp(l + "Arm");
        R.ik(l, V(s * .3, .045, sp.z + R.braccia * .975), V(0, -1, 0)); R.mano(l, V(0, -.05, 1), V(0, -1, 0), false); });   // braccia quasi distese a terra, gomito verso il pavimento
      const sh = R.wp("LeftArm"), kn = R.wp("LeftLeg");
      gLinea.imposta(V(.33, sh.y - .03, sh.z), V(.33, kn.y + (kn.y - sh.y) * .05, kn.z + (kn.z - sh.z) * .05));
      gLinea.visible = mostra && t > .7;
    },
  };
};

/* Chest press alla macchina (seduto, impugnatura verticale), sul modello di una chest press a leve con perno in alto
   (tipo Technogym Selection 700): torre del pacco pesi di lato, telaio sopra la testa, leve che scendono ai lati
   e maniglie che vanno avanti su un arco. Macchina stilizzata, senza marchi.
   parametri: inclinazione_schienale (gradi indietro, default 12), presa (metà distanza tra le maniglie, default .23) */
SCHEMI.chest_press = (R, par, scena) => {
  const P = R.pRiposo, L1 = R.lung("LeftLeg", "LeftFoot"), FY = P.LeftFoot.y;
  const a = -rad(par.inclinazione_schienale ?? 12), mezza = par.presa ?? .23;
  const H = V(0, FY + L1 + .005, 0), U = V(0, Math.cos(a), Math.sin(a)), N = V(0, -Math.sin(a), Math.cos(a));
  // --- posa del corpo seduto (fissa): serve per sapere dove sono le spalle
  const fd = V(0, 0, 1), nmL = s => V(-s, 0, 0);
  function seduto() {
    R.azzera();
    bacino(R, H, new THREE.Quaternion().setFromAxisAngle(X, a * .9));
    ["Left", "Right"].forEach(l => { const s = l === "Left" ? 1 : -1;
      R.gamba(l, V(s * .13, FY, .5), V(0, 1, 1)); R.setQ(l + "Foot", R.qRiposo[l + "Foot"]); R.setQ(l + "ToeBase", R.qRiposo[l + "ToeBase"]); });
    busto(R, a, 1);
  }
  seduto();
  const sp = R.wp("LeftArm"), pet = R.wp("Spine2"), testa = R.wp("Head");
  // a braccia distese il polso arriva al 99% della lunghezza del braccio: gomito a circa 165° (scheda: 160-175°, senza bloccare)
  const yM = sp.y - .13, reach = R.braccia * .997;
  const man = (s, z) => V(s * mezza, yM, z);
  const zIn = pet.z + .247, zOut = sp.z + Math.sqrt(reach * reach - (mezza + .03 - sp.x) ** 2 - (yM - sp.y) ** 2) + .075;

  // --- macchina: nero opaco, accenti verdi
  const m = (hex, o = {}) => { const x = new THREE.MeshStandardMaterial(Object.assign({ roughness: .62, metalness: .2 }, o)); x.color.setHex(hex).convertSRGBToLinear(); return x; };
  const nero = m(0x1d2023), imbottitura = m(0x121315, { roughness: .78, metalness: 0 }), verde = m(COLORI.giunti, { roughness: .5, metalness: 0 }),
    gomma = m(0x0d0e10, { roughness: .9, metalness: 0 }), pesi = m(0x2a2e33, { roughness: .5, metalness: .35 }),
    levaM = m(0x24282c, { transparent: true, opacity: .55, depthWrite: false });   // leve semitrasparenti: non coprono il braccio
  const mac = new THREE.Group(); scena.add(mac);
  const ombra = o => { o.castShadow = o.receiveShadow = true; mac.add(o); return o; };
  const scatola = (w, h, d, mat, x, y, z, rx = 0, r = .02) => {
    const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1); const b = ombra(new THREE.Mesh(g, mat)); b.position.set(x, y, z); b.rotation.x = rx; return b; };
  const tubo = (r, mat, A, B, giunti = true) => {
    const c = ombra(new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 24), mat)); const posa = (A, B) => {
      c.position.copy(A).add(B).multiplyScalar(.5); c.scale.set(1, A.distanceTo(B), 1); c.quaternion.setFromUnitVectors(V(0, 1, 0), B.clone().sub(A).normalize()); };
    if (A) { posa(A, B); if (giunti) [A, B].forEach(p => { const sf = ombra(new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat)); sf.position.copy(p); }); }
    c.posa = posa; return c; };
  const percorso = (r, mat, punti) => { for (let i = 1; i < punti.length; i++) tubo(r, mat, punti[i - 1], punti[i]); };
  const RT = .038;                                         // raggio dei tubi del telaio
  // telaio a terra (rettangolo) e torre del pacco pesi a destra del corpo
  const xT = -.72, zB = -.45, zF = .42;
  percorso(RT, nero, [V(xT, .04, zF - .2), V(xT, .04, zB), V(.42, .04, zB), V(.42, .04, zF - .1)]);
  tubo(RT, nero, V(xT, .04, zF - .2), V(.42, .04, zF - .1));
  const hT = 1.62;
  scatola(.3, hT, .4, nero, xT, hT / 2 + .04, -.12);                                    // carter della torre
  scatola(.04, hT * .75, .06, gomma, xT + .152, hT * .45, -.12);                        // fessura del pacco pesi
  for (let i = 0; i < 14; i++) scatola(.22, .03, .3, pesi, xT, .12 + i * .034, -.12);
  scatola(.035, .05, .05, verde, xT + .158, .55, -.12);                                 // perno di selezione del peso
  percorso(RT * 1.1, nero, [V(xT, .04, -.38), V(xT, hT + .06, -.38), V(xT + .06, hT + .14, -.3)]);  // montante posteriore curvo
  // montante del sedile (inclinato) e sedile imbottito
  const seduta = H.y - .085;
  tubo(RT, nero, V(0, .04, .1), V(0, seduta - .06, -.02));
  const sed = scatola(.4, .075, .42, imbottitura, 0, seduta - .037, .06); 
  scatola(.03, .03, .06, verde, .14, seduta - .12, .18);                                 // leva di regolazione
  // schienale e poggiatesta sul montante dietro
  const dorso = H.clone().addScaledVector(U, .34).addScaledVector(N, -.155);
  scatola(.36, .56, .075, imbottitura, dorso.x, dorso.y, dorso.z, -a);
  const pt = testa.clone().addScaledVector(N, -.13).addScaledVector(U, .02);
  scatola(.26, .2, .075, imbottitura, pt.x, pt.y, pt.z, -a);
  const dietro = dorso.clone().addScaledVector(N, -.09);
  tubo(RT, nero, V(0, .04, zB), dietro.clone().addScaledVector(U, -.35));
  tubo(RT, nero, dietro.clone().addScaledVector(U, -.35), pt.clone().addScaledVector(N, -.09).addScaledVector(U, .12));
  // telaio superiore: dalla torre sopra la testa, con i perni delle leve
  const yP = sp.y + .62, zP = (zIn + zOut) / 2, xP = .36, cimaT = V(xT + .06, hT + .14, -.3);
  const nodoD = V(-xP, yP + .08, zP - .25), nodoS = V(xP, yP + .08, zP - .25);
  percorso(RT * 1.1, nero, [cimaT, nodoD, nodoS]);
  percorso(RT, nero, [pt.clone().addScaledVector(N, -.09).addScaledVector(U, .12), V(0, yP + .08, zP - .32)]);
  [1, -1].forEach(s => { percorso(RT, nero, [V(s * xP, yP + .08, zP - .25), V(s * xP, yP + .03, zP)]); });
  // leve: perno in alto, tubo che scende all'esterno del corpo, ponte verso l'impugnatura verticale
  const leve = { Left: { s: 1 }, Right: { s: -1 } };
  for (const l in leve) { const v = leve[l], s = v.s; v.perno = V(s * (xP + .05), yP, zP);
    const pz = ombra(new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, .09, 24), nero)); pz.rotation.z = Math.PI / 2; pz.position.copy(v.perno);
    const tp = ombra(new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .095, 24), verde)); tp.rotation.z = Math.PI / 2; tp.position.copy(v.perno);
    v.braccio = tubo(.028, levaM); v.gomito = tubo(.028, levaM); v.ponte = tubo(.02, levaM); v.manico = tubo(.018, gomma); v.tappo = tubo(.024, verde); }
  for (const l in leve) { const v = leve[l];
    v.Lng = v.perno.distanceTo(man(v.s, (zIn + zOut) / 2));
    v.d0 = man(v.s, zIn).sub(v.perno).normalize(); v.d1 = man(v.s, zOut).sub(v.perno).normalize(); }
  const gPerc = linea(scena, COLORI.guida, V(mezza + .07, yM, zIn - .05), V(mezza + .07, yM, zOut + .05));
  return {
    viste: { lato: [3.6, 1.3, .6], tq: [2.7, 1.75, 2.9], fronte: [.25, 1.4, 3.8] },
    bersaglio: [-.05, .85, 0], ombra: [-.1, 0, -.05], lungo: true,
    guide(v) { gPerc.visible = v; },
    posa(t) {
      seduto();
      ["Left", "Right"].forEach(l => { const v = leve[l], s = v.s;
        const dir = v.d0.clone().lerp(v.d1, t).normalize(), M = v.perno.clone().addScaledVector(dir, v.Lng);
        // gomiti in fuori e appena sotto le spalle (braccio a ~60° dal busto), avambraccio orizzontale in linea con la spinta
        const polo = V(s, -.4, lerp(-.3, -.05, t));
        // presa neutra sull'impugnatura verticale: la mano segue la direzione dell'avambraccio (polso dritto);
        // la direzione si affina in due passaggi perché la posizione della mano dipende da quella dell'avambraccio
        let f = fd.clone(), nm = nmL(s);
        for (let k = 0; k < 3; k++) {
          R.ik(l, M.clone().addScaledVector(nm, -.03).addScaledVector(f, -.075), polo);
          const av = R.wp(l + "Hand").sub(R.wp(l + "ForeArm")).setY(0).normalize();
          f = fd.clone().lerp(av, .85).normalize(); nm = f.clone().cross(V(0, 1, 0)).multiplyScalar(s).normalize();
        }
        R.ik(l, M.clone().addScaledVector(nm, -.03).addScaledVector(f, -.075), polo);
        R.mano(l, f, nm, true);
        // leva: dal perno scende all'esterno, piega in avanti e arriva sopra l'impugnatura
        const top = M.clone().add(V(0, .09, 0)), E = M.clone().add(V(s * .17, .2, -.05)), K = V(v.perno.x, (v.perno.y + E.y) / 2, (v.perno.z + E.z) / 2 - .06);
        v.braccio.posa(v.perno, K); v.gomito.posa(K, E); v.ponte.posa(E, top);
        v.manico.posa(M.clone().add(V(0, -.075, 0)), top); v.tappo.posa(M.clone().add(V(0, -.105, 0)), M.clone().add(V(0, -.075, 0)));
      });
    },
  };
};

const FASI = {   // nomi delle fasi e durate (secondi a velocità 1x)
  accosciata: [["In piedi", .8], ["Discesa", 1.9], ["Fondo", .45], ["Risalita", 1.4]],
  piegamenti: [["In alto", .7], ["Discesa", 1.5], ["In basso", .35], ["Spinta", 1.0]],
  stacco_rumeno: [["In piedi", .8], ["Discesa", 1.8], ["In basso", .25], ["Risalita", 1.3]],
  affondo: [["In piedi", .7], ["Passo e discesa", 1.9], ["In basso", .4], ["Ritorno", 1.5]],
  lento: [["Partenza", .7], ["Spinta", 1.2], ["In alto", .5], ["Discesa", 1.6]],
  curl: [["Braccia distese", .6], ["Salita", 1.1], ["In alto", .45], ["Discesa", 1.6]],
  ponte: [["Giù", .7], ["Salita", 1.1], ["In alto", .7], ["Discesa", 1.4]],
  chest_press: [["Maniglie al petto", .7], ["Spinta", 1.2], ["Braccia distese", .45], ["Ritorno", 1.8]],
};


// ---------------------------------------------------------------- scena
/* JutaAvatar.mostra(contenitore, voce, opzioni) -> Promise<controllo>
   voce = { schema, parametri, fasi?: {nome fase: testo}, durate?: [s, s, s, s] } (da esercizi/avatar.json)
   opzioni = { modello?: url di un .glb con scheletro Mixamo (se manca: manichino di manichino.js), suFase(nome, testo) }
   controllo = { ferma(), pausa(bool), velocita(x), vista("lato"|"tq"|"fronte"), guide(bool) } */
async function mostra(cont, voce, opz = {}) {
  const schema = SCHEMI[voce.schema]; if (!schema) throw new Error("schema sconosciuto: " + voce.schema);
  const R0 = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  R0.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); R0.shadowMap.enabled = true; R0.shadowMap.type = THREE.PCFSoftShadowMap;
  R0.outputEncoding = THREE.sRGBEncoding; cont.appendChild(R0.domElement);
  const scena = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, .1, 50);
  const ridimensiona = () => { const w = cont.clientWidth, h = cont.clientHeight; if (!w || !h) return; R0.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  ridimensiona(); const ro = new ResizeObserver(ridimensiona); ro.observe(cont);
  scena.add(new THREE.HemisphereLight(0xffffff, 0x556070, .85));
  const sole = new THREE.DirectionalLight(0xffffff, 1); sole.castShadow = true; sole.shadow.mapSize.set(1024, 1024);
  Object.assign(sole.shadow.camera, { left: -1.7, right: 1.7, top: 2.5, bottom: -1.2 }); scena.add(sole, sole.target);
  const contro = new THREE.DirectionalLight(0xbfe8da, .55); contro.position.set(-3, 2.5, -2.5); scena.add(contro);
  const pavimento = new THREE.Mesh(new THREE.CircleGeometry(1.5, 64), new THREE.ShadowMaterial({ opacity: .35 }));
  pavimento.rotation.x = -Math.PI / 2; pavimento.receiveShadow = true; scena.add(pavimento);
  const anello = new THREE.Mesh(new THREE.RingGeometry(.62, .64, 96), new THREE.MeshBasicMaterial({ color: COLORI.giunti, transparent: true, opacity: .35 }));
  anello.rotation.x = -Math.PI / 2; scena.add(anello);

  // senza file indicato: il corpo con pelle (corpo.js), oppure il manichino a pezzi se corpo.js manca
  const M = window.JutaManichino;
  const gltf = opz.modello ? await caricaModello(opz.modello) : (M.creaUmano && window.JutaCorpo ? M.creaUmano() : M.crea());
  gltf.scene.traverse(o => { if (o.isMesh) { o.frustumCulled = false;
    if (gltf.proprio) return;                          // il manichino Juta ha già i suoi materiali (colori, bordo, perni)
    o.castShadow = true;
    const giunto = /joint|giunto/i.test(o.material.name || o.name);
    o.material = new THREE.MeshPhysicalMaterial({ skinning: !!o.isSkinnedMesh, color: giunto ? COLORI.giunti : COLORI.corpo,
      roughness: giunto ? .45 : .32, metalness: .02, clearcoat: giunto ? .3 : .6, clearcoatRoughness: .25 }); } });
  scena.add(gltf.scene);
  // giunture attive: ogni giuntura si illumina quando la sua articolazione si sta muovendo (più veloce = più luce)
  const attive = [];
  gltf.scene.traverse(o => { if (o.userData.giunto) {
    o.material = o.material.clone(); o.material.emissive.setHex(0x9dffc9).convertSRGBToLinear();
    attive.push({ m: o.material, osso: o.parent, q: o.parent.quaternion.clone(), v: 0 }); } });
  function illumina(dt) {
    if (dt <= 0) return;
    for (const a of attive) {
      const q = a.osso.quaternion, ang = 2 * Math.acos(Math.min(1, Math.abs(a.q.dot(q))));
      a.v += (ang / dt - a.v) * Math.min(1, dt * 10); a.q.copy(q);
      a.m.emissiveIntensity = Math.min(.75, Math.max(0, a.v - .15) * .45);
    }
  }
  const R = creaRig(gltf), S = schema(R, voce.parametri || {}, scena);
  const [ox, , oz] = S.ombra; pavimento.position.set(ox, 0, oz); anello.position.set(ox, .002, oz); if (S.lungo) anello.scale.setScalar(1.45);
  sole.position.set(ox + 2.5, 4, oz + 2.5); sole.target.position.set(ox, 0, oz);

  const ctl = new THREE.OrbitControls(cam, R0.domElement);
  ctl.target.set(...S.bersaglio); ctl.enableDamping = true; ctl.enablePan = false; ctl.minDistance = 2; ctl.maxDistance = 7; ctl.maxPolarAngle = Math.PI * .52;
  let verso = V(...S.viste.tq), inMoto = false; cam.position.copy(verso);
  ctl.addEventListener("start", () => { inMoto = false; });

  // durate: quelle dello schema, oppure quelle dell'esercizio (avatar.json "durate", dal tempo della scheda)
  const fasi = FASI[voce.schema].map((f, i) => [f[0], voce.durate?.[i] ?? f[1]]), tot = fasi.reduce((s, f) => s + f[1], 0);
  let orologio = 0, prima = null, va = true, vel = 1, faseVista = "", attivo = true, forzaT = null;
  function giro(ts) {
    if (!attivo) return;
    if (prima == null) prima = ts; const dt = Math.min(.05, (ts - prima) / 1000); prima = ts;
    if (va) orologio = (orologio + dt * vel) % tot;
    let c = orologio, t = 0, fase = fasi[0][0];
    for (const [n, d] of fasi) { if (c < d) { fase = n; const f = c / d;
      t = n === fasi[0][0] ? 0 : n === fasi[2][0] ? 1 : n === fasi[1][0] ? ease(f) : 1 - ease(f); break; } c -= d; }
    if (forzaT != null) t = forzaT;
    S.posa(t); if (va) illumina(dt * vel);
    if (inMoto) { cam.position.lerp(verso, .08); if (cam.position.distanceTo(verso) < .01) inMoto = false; }
    ctl.update(); R0.render(scena, cam);
    if (fase !== faseVista) { faseVista = fase; opz.suFase?.(fase, voce.fasi?.[fase] || ""); }
    requestAnimationFrame(giro);
  }
  requestAnimationFrame(giro);
  return {
    pausa(p) { va = !p; }, velocita(x) { vel = x; }, guide(v) { S.guide(v); },
    vista(n, subito) { verso = V(...S.viste[n]); if (subito) cam.position.copy(verso); else inMoto = true; },
    _posa(c) { orologio = c; }, _posaT(x) { forzaT = x; }, _cam: cam, _ctl: ctl, _rig: R,
    ferma() { attivo = false; ro.disconnect(); ctl.dispose(); R0.dispose(); R0.forceContextLoss?.(); R0.domElement.remove(); },
  };
}

window.JutaAvatar = { mostra, SCHEMI, FASI };
})();
