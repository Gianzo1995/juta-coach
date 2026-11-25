/* Juta Coach — manichino 3D costruito interamente nel codice (nessun file di terzi, nessuna licenza esterna).
   Stile "manichino articolato": segmenti lisci bianchi + giunti sferici verdi, ognuno attaccato a un osso.
   Lo scheletro usa gli stessi nomi di Mixamo ("mixamorig..."), così il motore di avatar.js funziona uguale.
   Misure in metri, persona di circa 1,78 m, rivolta verso +z, sinistra del manichino = +x. */
(function () {
"use strict";
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- scheletro (posizioni nel mondo, a riposo)
const S = {
  Hips: [0, .98, 0], Spine: [0, 1.06, -.005], Spine1: [0, 1.17, -.01], Spine2: [0, 1.29, -.012],
  Neck: [0, 1.5, -.02], Head: [0, 1.575, -.005], HeadTop_End: [0, 1.78, 0],
};
const LATO = {
  Shoulder: [.045, 1.445, -.02], Arm: [.185, 1.43, -.025], ForeArm: [.205, 1.15, -.035], Hand: [.215, .895, -.01],
  UpLeg: [.092, .935, 0], Leg: [.1, .51, .012], Foot: [.105, .085, -.012], ToeBase: [.11, .018, .125], Toe_End: [.112, .018, .2],
};
// dita: attacco sulla mano (dx = verso il palmo per il sinistro: -x) e tre falangi che scendono, un po' piegate verso il palmo
const DITA = {
  Index: { base: [-.006, -.088, .032], l: [.042, .026, .021] },
  Middle: { base: [-.006, -.092, .011], l: [.046, .029, .022] },
  Ring: { base: [-.006, -.088, -.009], l: [.043, .027, .021] },
  Pinky: { base: [-.004, -.08, -.027], l: [.034, .021, .019] },
};
const PADRE = { Spine: "Hips", Spine1: "Spine", Spine2: "Spine1", Neck: "Spine2", Head: "Neck", HeadTop_End: "Head" };

function creaScheletro() {
  const pos = {}, padre = { ...PADRE };
  for (const k in S) pos[k] = V(...S[k]);
  ["Left", "Right"].forEach(l => {
    const s = l === "Left" ? 1 : -1, m = a => V(a[0] * s, a[1], a[2]);
    for (const k in LATO) pos[l + k] = m(LATO[k]);
    Object.assign(padre, { [l + "Shoulder"]: "Spine2", [l + "Arm"]: l + "Shoulder", [l + "ForeArm"]: l + "Arm", [l + "Hand"]: l + "ForeArm",
      [l + "UpLeg"]: "Hips", [l + "Leg"]: l + "UpLeg", [l + "Foot"]: l + "Leg", [l + "ToeBase"]: l + "Foot", [l + "Toe_End"]: l + "ToeBase" });
    const H = pos[l + "Hand"];
    for (const d in DITA) {
      const f = DITA[d]; let p = H.clone().add(m(f.base)), prec = l + "Hand";
      for (let i = 1; i <= 4; i++) {
        const n = l + "Hand" + d + i; pos[n] = p.clone(); padre[n] = prec; prec = n;
        if (i < 4) p = p.clone().add(V(-.006 * s * i, -f.l[i - 1], .002));
      }
    }
    // pollice: davanti al palmo, verso il basso e in avanti
    let p = H.clone().add(m([-.018, -.025, .03])), prec = l + "Hand";
    const lp = [.035, .03, .024], dir = [V(-.012 * s, -.6, .55), V(-.01 * s, -.75, .35), V(-.008 * s, -.85, .2)];
    for (let i = 1; i <= 4; i++) {
      const n = l + "HandThumb" + i; pos[n] = p.clone(); padre[n] = prec; prec = n;
      if (i < 4) p = p.clone().addScaledVector(dir[i - 1].normalize(), lp[i - 1]);
    }
  });
  const ossa = {};
  for (const n in pos) { const b = new THREE.Bone(); b.name = "mixamorig" + n; ossa[n] = b; }
  for (const n in pos) {
    const b = ossa[n];
    if (padre[n]) { ossa[padre[n]].add(b); b.position.copy(pos[n]).sub(pos[padre[n]]); } else b.position.copy(pos[n]);
  }
  return { ossa, pos };
}

// ---------------------------------------------------------------- forme lisce (tornio) con estremi arrotondati
// profilo: [[t, r], ...] con t da 0 (osso A) a 1 (osso B); calotte sferiche ai due capi
function segmento(len, profilo, { scalaX = 1, scalaZ = 1, calotte = true, fondo = .9 } = {}) {
  const pts = [], r0 = profilo[0][1], r1 = profilo[profilo.length - 1][1];
  if (calotte) for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(1e-4, r0 * Math.sin(a)), -r0 * Math.cos(a) * fondo)); }
  // raggio lungo il pezzo: curva morbida (Catmull-Rom) che passa per i punti del profilo, senza "gradini"
  const curva = new THREE.SplineCurve(profilo.map(([tt, r]) => new THREE.Vector2(tt, r)));
  const N = 40;
  for (let i = 1; i < N; i++) { const q = curva.getPointAt(i / N); pts.push(new THREE.Vector2(Math.max(.002, q.y), q.x * len)); }
  if (calotte) for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(1e-4, r1 * Math.cos(a)), len + r1 * Math.sin(a) * .9)); }
  const g = new THREE.LatheGeometry(pts, 40);
  g.scale(scalaX, 1, scalaZ); g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- materiali
// I colori sono scritti in sRGB (come in grafica) e convertiti: così il verde resta il verde Juta e non diventa menta.
const COL = {
  corpo: 0xf2f0eb,        // lato sinistro: bianco caldo
  corpoDx: 0xaeb7c1,      // lato destro: grigio freddo, per distinguere le due gambe/braccia di lato
  giunto: 0x2fbf71,       // giunture: verde Juta
  perno: 0x145c37,        // perno delle cerniere (ginocchio, gomito): verde scuro, mostra l'asse di rotazione
  visiera: 0x1d252c,      // viso: indica dove guarda la testa
  suola: 0x262c32,
  contorno: 0x10161b,     // bordo scuro: la sagoma si legge anche su schermi piccoli
};
function mat(hex, o = {}) {
  const m = new THREE.MeshPhysicalMaterial(Object.assign({ roughness: .34, metalness: 0, clearcoat: .55, clearcoatRoughness: .3 }, o));
  m.color.setHex(hex).convertSRGBToLinear(); return m;
}

// bordo: copia della forma gonfiata lungo le normali e disegnata "dal retro" (tecnica dei cartoni)
function contorno(mesh, spess, materiale) {
  const g = mesh.geometry.clone(), p = g.attributes.position, n = g.attributes.normal, sc = mesh.scale;
  const somma = new Map(), chiave = i => Math.round(p.getX(i) * 1e4) + "," + Math.round(p.getY(i) * 1e4) + "," + Math.round(p.getZ(i) * 1e4);
  for (let i = 0; i < p.count; i++) { const k = chiave(i), v = somma.get(k) || V(0, 0, 0); v.x += n.getX(i); v.y += n.getY(i); v.z += n.getZ(i); somma.set(k, v); }
  for (let i = 0; i < p.count; i++) {   // normali mediate sui vertici doppi: il bordo resta chiuso sulle cuciture
    const d = somma.get(chiave(i)).clone().normalize();
    p.setXYZ(i, p.getX(i) + d.x * spess / sc.x, p.getY(i) + d.y * spess / sc.y, p.getZ(i) + d.z * spess / sc.z);
  }
  const o = new THREE.Mesh(g, materiale); o.name = "contorno"; o.userData.contorno = true; o.castShadow = false;
  mesh.add(o); return o;
}

// ---------------------------------------------------------------- manichino
function creaManichino() {
  const { ossa, pos } = creaScheletro();
  const radice = new THREE.Group(); radice.name = "Manichino"; radice.add(ossa.Hips);
  const M = {
    corpo: mat(COL.corpo), corpoDx: mat(COL.corpoDx),
    giunto: mat(COL.giunto, { roughness: .42, clearcoat: .25 }), giuntoDx: mat(COL.giunto, { roughness: .42, clearcoat: .25 }),
    perno: mat(COL.perno, { roughness: .5, clearcoat: .1 }), visiera: mat(COL.visiera, { roughness: .18, clearcoat: 1, clearcoatRoughness: .08 }),
    suola: mat(COL.suola, { roughness: .8, clearcoat: 0 }),
    contorno: new THREE.MeshBasicMaterial({ side: THREE.BackSide }),
  };
  M.corpo.name = "corpo"; M.corpoDx.name = "corpo"; M.giunto.name = M.giuntoDx.name = "giunto";
  M.contorno.color.setHex(COL.contorno).convertSRGBToLinear();
  const su = V(0, 1, 0), P = n => pos[n];
  // mesh rigida attaccata all'osso "osso", disegnata dalla posizione A verso la posizione B (nel mondo, a riposo)
  function tra(osso, A, B, geo, m = M.corpo) {
    const ms = new THREE.Mesh(geo, m); ms.name = m.name || "corpo";
    const d = B.clone().sub(A); ms.quaternion.setFromUnitVectors(su, d.normalize());
    ms.position.copy(A).sub(pos[osso]); ossa[osso].add(ms); return ms;
  }
  function palla(osso, C, r, sc = [1, 1, 1], m = M.giunto, seg = [32, 20]) {
    const ms = new THREE.Mesh(new THREE.SphereGeometry(r, ...seg), m); ms.name = m.name || "corpo";
    ms.scale.set(...sc); ms.position.copy(C).sub(pos[osso]); ossa[osso].add(ms); return ms;
  }
  // giuntura: sfera verde; con "asse" anche un perno scuro che sporge ai lati (cerniera: si piega solo in un piano)
  function giunto(osso, C, r, m, asse) {
    const g = palla(osso, C, r, [1, 1, 1], m); g.userData.giunto = true;
    if (asse) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r * .5, r * .5, r * 2.24, 28), M.perno); c.name = "perno";
      c.quaternion.setFromUnitVectors(su, asse.clone().normalize()); g.add(c); c.userData.noContorno = true;
      const anello = new THREE.Mesh(new THREE.TorusGeometry(r * .5, r * .09, 10, 28), M.perno); anello.name = "perno";
      anello.quaternion.setFromUnitVectors(V(0, 0, 1), asse.clone().normalize()); anello.userData.noContorno = true;
      [1, -1].forEach(s => { const a = anello.clone(); a.position.copy(asse.clone().normalize().multiplyScalar(s * r * 1.12)); g.add(a); });
    }
    return g;
  }
  // pezzo tra due punti, accorciato ai capi (ga, gb) per lasciare a vista la sfera verde del giunto
  function pezzo(osso, A, B, profilo, opz = {}, ga = 0, gb = 0, m = M.corpo) {
    const d = B.clone().sub(A).normalize(), A2 = A.clone().addScaledVector(d, ga), B2 = B.clone().addScaledVector(d, -gb);
    return tra(osso, A2, B2, segmento(A2.distanceTo(B2), profilo, opz), m);
  }

  // --- tronco: bacino, addome verde a vista, guscio del torace
  tra("Hips", V(0, .9, -.004), V(0, 1.035, -.012), segmento(.135, [[0, .118], [.45, .132], [1, .112]], { scalaX: 1.14, scalaZ: .8, fondo: .45 }));
  palla("Hips", V(.058, .925, -.072), .066, [1, 1.05, .8], M.corpo);            // glutei: mostrano la spinta delle anche indietro
  palla("Hips", V(-.058, .925, -.072), .066, [1, 1.05, .8], M.corpo);
  const addome = giunto("Spine1", V(0, 1.122, -.008), .1, M.giunto); addome.scale.set(1.04, .9, .8);
  tra("Spine2", V(0, 1.2, -.014), V(0, 1.45, -.026), segmento(.25, [[0, .098], [.2, .112], [.55, .148], [.85, .142], [1, .096]], { scalaX: 1.24, scalaZ: .72 }));
  palla("Spine2", V(0, 1.335, .03), .1, [1.2, .7, .42], M.corpo);              // pettorali
  giunto("Neck", V(0, 1.49, -.022), .044, M.giunto);
  tra("Neck", V(0, 1.505, -.02), V(0, 1.565, -.01), segmento(.06, [[0, .042], [1, .038]], { calotte: false }));
  // --- testa: ovale liscio con visiera scura davanti (si capisce dove guarda)
  const testa = palla("Head", V(0, 1.67, .008), .104, [.86, 1.12, .98], M.corpo, [40, 28]); testa.rotation.x = -.16;
  const vis = palla("Head", V(0, 1.662, .058), .1, [.78, .44, .6], M.visiera, [40, 24]); vis.rotation.x = -.16; vis.name = "visiera";   // visiera ovale

  ["Left", "Right"].forEach(l => {
    const s = l === "Left" ? 1 : -1, C = s > 0 ? M.corpo : M.corpoDx, G = s > 0 ? M.giunto : M.giuntoDx;
    // --- braccio: spalla (sfera), deltoide, braccio, gomito (cerniera), avambraccio, polso
    giunto(l + "Arm", P(l + "Arm").clone().add(V(-.004 * s, .004, 0)), .058, G);
    tra(l + "Shoulder", V(.06 * s, 1.448, -.024), P(l + "Arm").clone().add(V(-.04 * s, .012, 0)), segmento(.085, [[0, .044], [1, .05]], { scalaZ: .8 }), C);
    palla(l + "Arm", P(l + "Arm").clone().add(V(.012 * s, -.075, 0)), .05, [.95, 1.35, 1], C);              // deltoide/bicipite
    pezzo(l + "Arm", P(l + "Arm"), P(l + "ForeArm"), [[0, .046], [.35, .049], [1, .036]], { scalaZ: .92 }, .06, .048, C);
    giunto(l + "ForeArm", P(l + "ForeArm"), .042, G, V(1, 0, 0));
    pezzo(l + "ForeArm", P(l + "ForeArm"), P(l + "Hand"), [[0, .039], [.28, .043], [1, .026]], { scalaX: .9 }, .046, .03, C);
    giunto(l + "Hand", P(l + "Hand"), .029, G);
    const H = P(l + "Hand");
    tra(l + "Hand", H.clone().add(V(-.004 * s, -.026, .002)), H.clone().add(V(-.006 * s, -.08, .002)),
      segmento(.054, [[0, .032], [.6, .041], [1, .037]], { scalaX: .5, scalaZ: 1.15 }), C);
    for (const d of ["Index", "Middle", "Ring", "Pinky", "Thumb"]) for (let i = 1; i <= 3; i++) {
      const a = l + "Hand" + d + i, b = l + "Hand" + d + (i + 1), r = (d === "Thumb" ? .0112 : d === "Pinky" ? .0085 : .0097) * (1 - (i - 1) * .1);
      tra(a, P(a), P(b), segmento(P(a).distanceTo(P(b)), [[0, r], [1, r * .93]]), C).userData.noContorno = true;
    }
    // --- gamba: anca (sfera), coscia con quadricipite, ginocchio (cerniera) con rotula, polpaccio, caviglia
    giunto(l + "UpLeg", P(l + "UpLeg").clone().add(V(.004 * s, -.03, 0)), .07, G);
    pezzo(l + "UpLeg", P(l + "UpLeg"), P(l + "Leg"), [[0, .068], [.3, .076], [.75, .058], [1, .047]], { scalaZ: .95 }, .132, .058, C);
    palla(l + "UpLeg", V(P(l + "UpLeg").x + .004 * s, .73, .036), .056, [.95, 1.9, .72], C);               // quadricipite (davanti)
    giunto(l + "Leg", P(l + "Leg"), .056, G, V(1, 0, 0));
    palla(l + "Leg", P(l + "Leg").clone().add(V(0, -.012, .05)), .03, [1, 1.15, .55], C);                   // rotula (davanti)
    pezzo(l + "Leg", P(l + "Leg"), P(l + "Foot"), [[0, .046], [.3, .05], [.75, .034], [1, .029]], { scalaX: .95 }, .056, .04, C);
    palla(l + "Leg", V(P(l + "Leg").x, .36, -.024), .05, [.9, 1.85, .82], C);                               // polpaccio (dietro)
    giunto(l + "Foot", P(l + "Foot"), .038, G);
    // --- piede: scarpa (tallone-pianta sull'osso Foot, punta su ToeBase) con suola scura
    tra(l + "Foot", P(l + "Foot").clone().add(V(0, -.05, -.066)), P(l + "ToeBase").clone().add(V(0, .006, 0)),
      segmento(.2, [[0, .034], [.45, .043], [1, .041]], { scalaX: 1.08, scalaZ: .66 }), C);
    tra(l + "Foot", V(P(l + "Foot").x, .012, -.088), V(P(l + "ToeBase").x, .012, P(l + "ToeBase").z),
      segmento(.21, [[0, .036], [.5, .043], [1, .045]], { scalaX: 1.12, scalaZ: .3 }), M.suola).userData.noContorno = true;
    tra(l + "ToeBase", P(l + "ToeBase").clone().add(V(0, .004, .004)), P(l + "Toe_End").clone().add(V(0, .002, 0)),
      segmento(.068, [[0, .04], [1, .03]], { scalaX: 1.12, scalaZ: .56 }), C);
    tra(l + "ToeBase", V(P(l + "ToeBase").x, .012, P(l + "ToeBase").z), V(P(l + "Toe_End").x, .012, P(l + "Toe_End").z + .012),
      segmento(.087, [[0, .045], [1, .032]], { scalaX: 1.12, scalaZ: .3 }), M.suola).userData.noContorno = true;
  });

  // bordo scuro su tutti i pezzi principali (non su dita, perni e suole)
  const pezzi = []; radice.traverse(o => { if (o.isMesh && !o.userData.noContorno && !o.userData.contorno) pezzi.push(o); });
  pezzi.forEach(o => contorno(o, .0065, M.contorno));
  radice.traverse(o => { if (o.isMesh) o.castShadow = !o.userData.contorno; });
  return { scene: radice, animations: [], proprio: true };
}

// ---------------------------------------------------------------- corpo con pelle (dati generati in corpo.js)
// Un'unica superficie liscia deformata dalle ossa (skinning): vestiti e pelle sono colori dei vertici.
const TINTE = { pelle: 0xd8a688, canotta: 0x2fbf71, shorts: 0x262c33, scarpa: 0xf1f1ee, suola: 0x30363c, capelli: 0x3b2a20 };
function creaUmano() {
  const C = window.JutaCorpo; if (!C) throw new Error("corpo.js non caricato");
  const { ossa, pos } = creaScheletro();
  const radice = new THREE.Group(); radice.name = "Manichino"; radice.add(ossa.Hips);
  const bin = Uint8Array.from(atob(C.dati), c => c.charCodeAt(0)), dv = new DataView(bin.buffer);
  const nV = dv.getUint32(0, true), nI = dv.getUint32(4, true); let o = 8;
  const p16 = new Int16Array(bin.slice(o, o += nV * 6).buffer), posiz = new Float32Array(nV * 3);
  for (let i = 0; i < p16.length; i++) posiz[i] = p16[i] / C.scala;
  const indici = nV < 65536 ? new Uint16Array(bin.slice(o, o += nI * 2).buffer) : new Uint32Array(bin.slice(o, o += nI * 4).buffer);
  const sIdx = bin.slice(o, o += nV * 4), sPes = bin.slice(o, o += nV * 4), zb = new Int8Array(bin.slice(o, o += nV * 5).buffer);
  const zA = new Float32Array(nV * 4), zB = new Float32Array(nV);
  for (let i = 0; i < nV; i++) { for (let k = 0; k < 4; k++) zA[i * 4 + k] = zb[i * 5 + k] * C.passo_zone; zB[i] = zb[i * 5 + 4] * C.passo_zone; }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(posiz, 3));
  g.setAttribute("zona", new THREE.BufferAttribute(zA, 4));       // canotta, pantaloncini, scarpa, suola
  g.setAttribute("zona2", new THREE.BufferAttribute(zB, 1));      // capelli
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(Uint16Array.from(sIdx), 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(Float32Array.from(sPes, x => x / 255), 4));
  g.setIndex(new THREE.BufferAttribute(indici, 1)); g.computeVertexNormals();
  const lin = h => new THREE.Color(h).convertSRGBToLinear(), v3 = c => `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`;
  const T = {}; for (const n in TINTE) T[n] = v3(lin(TINTE[n]));
  const pelle = new THREE.MeshPhysicalMaterial({ skinning: true, roughness: .6, clearcoat: .1, clearcoatRoughness: .5 });
  pelle.name = "pelle";
  // il colore si sceglie per pixel dalle zone: orli netti anche con pochi triangoli
  pelle.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 zona; attribute float zona2; varying vec4 vZona; varying float vZona2;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvZona = zona; vZona2 = zona2;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vZona; varying float vZona2;")
      .replace("vec4 diffuseColor = vec4( diffuse, opacity );", `vec3 cz = ${T.pelle};
        float e = 0.0012;
        cz = mix(cz, ${T.canotta}, smoothstep(-e, e, vZona.x));
        cz = mix(cz, ${T.shorts}, smoothstep(-e, e, vZona.y));
        cz = mix(cz, ${T.capelli}, smoothstep(-e, e, vZona2));
        cz = mix(cz, ${T.scarpa}, smoothstep(-e, e, vZona.z));
        cz = mix(cz, ${T.suola}, smoothstep(-e, e, vZona.w));
        vec4 diffuseColor = vec4( cz, opacity );`);
  };
  const corpo = new THREE.SkinnedMesh(g, pelle); corpo.name = "corpo"; corpo.castShadow = true; corpo.frustumCulled = false;
  radice.add(corpo);
  // legame: lo scheletro nella stessa posa in cui è stato modellato il corpo, poi di nuovo a riposo
  const riposo = {}; for (const n in ossa) riposo[n] = ossa[n].quaternion.clone();
  for (const n in C.posa_legame) ossa[n].quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...C.posa_legame[n])));
  radice.updateMatrixWorld(true);
  corpo.bind(new THREE.Skeleton(C.ossa.map(n => ossa[n])), corpo.matrixWorld);
  for (const n in ossa) ossa[n].quaternion.copy(riposo[n]);
  radice.updateMatrixWorld(true);
  // punti verdi sulle articolazioni (lato esterno): si illuminano quando l'articolazione lavora
  const verde = new THREE.MeshStandardMaterial({ roughness: .4 }); verde.color.setHex(0x2fbf71).convertSRGBToLinear(); verde.name = "giunto";
  ["Left", "Right"].forEach(l => {
    const s = l === "Left" ? 1 : -1;
    [["Arm", [.052, .03, 0]], ["ForeArm", [.036, 0, -.008]], ["Hand", [.024, -.004, 0]], ["UpLeg", [.075, -.035, 0]], ["Leg", [.05, 0, .004]], ["Foot", [.034, -.006, 0]]]
      .forEach(([b, d]) => { const m = new THREE.Mesh(new THREE.SphereGeometry(.018, 20, 14), verde); m.name = "giunto"; m.userData.giunto = true;
        m.position.copy(pos[l + b]).add(V(d[0] * s, d[1], d[2])).sub(pos[l + b]); m.scale.set(.6, 1, 1); ossa[l + b].add(m); });
  });
  return { scene: radice, animations: [], proprio: true };
}

window.JutaManichino = { crea: creaManichino, creaUmano, scheletro: creaScheletro };
})();
