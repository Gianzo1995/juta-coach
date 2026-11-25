"""Juta Coach - genera il corpo con pelle dell'avatar (web/avatar/corpo.js).

Il corpo e' descritto da forme morbide (capsule e ellissoidi) attaccate alle ossa dello scheletro di manichino.js,
fuse in un'unica superficie liscia (campo di distanza + marching cubes). Ogni vertice riceve i pesi delle ossa vicine
(skinning) e le "zone" dei vestiti (canotta, pantaloncini, scarpe, suola, capelli): valori continui che lo shader di
manichino.js usa per disegnare orli netti.
La forma si costruisce nella "posa di legame" (braccia aperte di ~35 gradi, gambe di ~6) cosi' braccia e busto
non si fondono tra loro. scheletro_legame.json contiene le posizioni delle ossa a riposo e in quella posa: e' ricavato
da JutaManichino.scheletro() applicando le rotazioni POSA (sotto); va rigenerato se cambia lo scheletro.
Richiede: numpy, scikit-image, trimesh, fast-simplification.

uso: python web/avatar/genera_corpo.py web/avatar/scheletro_legame.json web/avatar/corpo.js
"""
import sys, json, base64, struct
import numpy as np
from skimage.measure import marching_cubes
import trimesh, fast_simplification

S = json.load(open(sys.argv[1]))
J = {k: np.array(v) for k, v in S["legame"].items()}
OSSA = sorted(J.keys())
V = lambda *a: np.array(a, float)
def nrm(v): return v / np.linalg.norm(v)

# ---------------------------------------------------------------- forme
# ogni forma: funzione distanza, riquadro, ossa {nome: peso}, gruppo ("corpo" o "mano"), colore
FORME = []
def capsula(a, b, ra, rb, ossa, colore="pelle", gruppo="corpo", k=None, scala=None, forma=True, pesi=True):
    a, b = np.asarray(a, float), np.asarray(b, float); sc = None if scala is None else np.asarray(scala, float)
    def d(P):   # cono arrotondato (Inigo Quilez); con scala: sezione ellittica (approssimata)
        if sc is not None: return d0(a + (P - a) * sc) / sc.max() if False else d0(a + (P - a) * sc) / np.sqrt((sc ** 2).mean())
        return d0(P)
    def d0(P):
        ba = b - a; l2 = ba @ ba; rr = ra - rb; a2 = l2 - rr * rr; il2 = 1 / l2
        pa = P - a; y = pa @ ba; z = y - l2
        x = pa * l2 - y[:, None] * ba; x2 = (x * x).sum(1); y2 = y * y * l2; z2 = z * z * l2
        k = np.sign(rr) * rr * rr * x2
        out = (np.sqrt(x2 * a2 * il2) + y * rr) * il2 - ra
        c1 = np.sign(z) * a2 * z2 > k; c2 = np.sign(y) * a2 * y2 < k
        out = np.where(c1, np.sqrt(x2 + z2) * il2 - rb, out)
        out = np.where(c2 & ~c1, np.sqrt(x2 + y2) * il2 - ra, out)
        return out
    r = max(ra, rb); lo = np.minimum(a, b) - r; hi = np.maximum(a, b) + r
    FORME.append(dict(d=d, lo=lo, hi=hi, ossa=ossa, gruppo=gruppo, colore=colore, a=a, b=b, k=k, forma=forma, pesi=pesi))
def ellissoide(c, raggi, ossa, assi=None, colore="pelle", gruppo="corpo", k=None, forma=True, pesi=True):
    c = np.asarray(c, float); R = np.eye(3) if assi is None else np.array([nrm(np.asarray(x, float)) for x in assi])
    r = np.asarray(raggi, float)
    def d(P):   # approssimazione dell'ellissoide (Quilez)
        q = (P - c) @ R.T
        k0 = np.linalg.norm(q / r, axis=1); k1 = np.linalg.norm(q / (r * r), axis=1)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
    e = np.abs(R.T) @ r
    FORME.append(dict(d=d, lo=c - e, hi=c + e, ossa=ossa, gruppo=gruppo, colore=colore, a=c, b=c, k=k, forma=forma, pesi=pesi))
def lerp(a, b, t): return a + (b - a) * t

# --- tronco e testa
ellissoide(V(0, .95, -.012), (.158, .11, .112), {"Hips": 1}, colore="shorts", k=.05)                       # bacino
for s in (1, -1): ellissoide(V(.068 * s, .9, -.062), (.074, .088, .07), {"Hips": 1}, colore="shorts", k=.05)  # glutei
ellissoide(V(0, 1.065, -.006), (.138, .085, .1), {"Spine": .6, "Hips": .4}, colore="canotta", k=.05, forma=False)       # vita
ellissoide(V(0, 1.17, -.004), (.142, .09, .102), {"Spine1": 1}, colore="canotta", k=.05, forma=False)                    # addome
ellissoide(V(0, 1.3, -.016), (.158, .14, .106), {"Spine2": 1}, colore="canotta", k=.05, forma=False)                     # torace
capsula(V(0, 1.0, -.008), V(0, 1.37, -.02), .138, .158, {"Spine1": 1}, colore="canotta", k=.05, scala=(1, 1, 1.5), pesi=False)   # busto (forma)
for s in (1, -1): ellissoide(V(.062 * s, 1.335, .036), (.074, .058, .045), {"Spine2": 1}, colore="canotta", k=.05)  # pettorali
ellissoide(V(0, 1.42, -.05), (.115, .06, .06), {"Spine2": 1}, colore="canotta", k=.05)                      # trapezi
capsula(V(0, 1.43, -.026), V(0, 1.6, -.008), .054, .046, {"Neck": 1})                                # collo
ellissoide(V(0, 1.672, .008), (.084, .11, .1), {"Head": 1})                                          # cranio
ellissoide(V(0, 1.605, .034), (.06, .05, .062), {"Head": 1})                                         # mascella
ellissoide(V(0, 1.648, .1), (.011, .02, .016), {"Head": 1})                                          # naso
for s in (1, -1): ellissoide(V(.083 * s, 1.655, -.006), (.012, .026, .018), {"Head": 1})             # orecchie

for l, s in (("Left", 1), ("Right", -1)):
    A, E, W, H = J[l + "Arm"], J[l + "ForeArm"], J[l + "Hand"], J[l + "Shoulder"]
    # --- braccio
    capsula(V(.03 * s, 1.44, -.024), A + V(0, .012, 0), .046, .05, {l + "Shoulder": 1})                # spalla
    ellissoide(A + nrm(E - A) * .025 + V(.008 * s, 0, 0), (.058, .062, .056), {l + "Arm": 1})          # deltoide
    capsula(A, E, .047, .036, {l + "Arm": 1})
    ellissoide(lerp(A, E, .5) + V(0, 0, .014), (.035, .035, .035), {l + "Arm": 1}, assi=None)          # bicipite
    capsula(E, W, .039, .025, {l + "ForeArm": 1})
    capsula(E, lerp(E, W, .45), .042, .036, {l + "ForeArm": 1})                                       # muscoli avambraccio
    # --- mano: palmo orientato + falangi
    u = nrm(J[l + "HandMiddle1"] - W); lat = nrm(J[l + "HandIndex1"] - J[l + "HandPinky1"]); n = nrm(np.cross(lat, u)); lat = np.cross(u, n)
    ellissoide(W + u * .045, (.045, .015, .041), {l + "Hand": 1}, assi=(u, n, lat), gruppo="mano")
    capsula(W - u * .01, W + u * .02, .026, .024, {l + "Hand": .6, l + "ForeArm": .4}, gruppo="mano")
    for d in ("Index", "Middle", "Ring", "Pinky", "Thumb"):
        r0 = .0112 if d == "Thumb" else .0084 if d == "Pinky" else .0095
        for i in (1, 2, 3):
            a, b = J[f"{l}Hand{d}{i}"], J[f"{l}Hand{d}{i + 1}"]
            capsula(a, b, r0 * (1 - .1 * (i - 1)), r0 * (1 - .1 * i) * .95, {f"{l}Hand{d}{i}": 1}, gruppo="mano")
    capsula(W + u * .01 + lat * .012 + n * .008, J[l + "HandThumb2"], .016, .012, {l + "HandThumb1": 1, l + "Hand": .5}, gruppo="mano")
    # --- gamba
    U, K, F, T, TE = J[l + "UpLeg"], J[l + "Leg"], J[l + "Foot"], J[l + "ToeBase"], J[l + "Toe_End"]
    capsula(U + V(0, .03, -.005), K, .08, .05, {l + "UpLeg": 1}, colore="coscia")
    ellissoide(lerp(U, K, .48) + V(0, 0, .024), (.05, .14, .05), {l + "UpLeg": 1}, assi=(V(1, 0, 0), K - U, V(0, 0, 1)), colore="coscia")  # quadricipite
    ellissoide(lerp(U, K, .45) + V(-.03 * s, 0, -.01), (.045, .13, .05), {l + "UpLeg": 1}, assi=(V(1, 0, 0), K - U, V(0, 0, 1)), colore="coscia")  # adduttori
    ellissoide(K + V(0, 0, .008), (.045, .046, .044), {l + "UpLeg": .5, l + "Leg": .5})                    # ginocchio
    capsula(K, F, .049, .031, {l + "Leg": 1})
    ellissoide(lerp(K, F, .3) + V(0, 0, -.026), (.046, .11, .046), {l + "Leg": 1}, assi=(V(1, 0, 0), K - F, V(0, 0, 1)))  # polpaccio
    ellissoide(F, (.036, .036, .036), {l + "Leg": .5, l + "Foot": .5}, colore="scarpa")                  # caviglia
    # --- piede (scarpa): tallone, pianta, punta
    ellissoide(V(F[0], .045, F[2] - .03), (.04, .045, .05), {l + "Foot": 1}, colore="scarpa")
    ellissoide(V(lerp(F[0], T[0], .6), .04, lerp(F[2], T[2], .55)), (.046, .036, .1), {l + "Foot": 1}, colore="scarpa")
    ellissoide(V(T[0], .028, lerp(T[2], TE[2], .45)), (.046, .026, .055), {l + "ToeBase": 1}, colore="scarpa")

# ---------------------------------------------------------------- campo e superficie
h = float(sys.argv[3]) if len(sys.argv) > 3 else .0036
lo = np.min([f["lo"] for f in FORME], 0) - .03; hi = np.max([f["hi"] for f in FORME], 0) + .03
dims = np.ceil((hi - lo) / h).astype(int) + 1
print("griglia", dims, dims.prod() / 1e6, "M")
def smin(a, b, k):
    hh = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * hh - k * hh * (1 - hh)
campi = {"corpo": np.full(dims, 1.0, np.float32), "mano": np.full(dims, 1.0, np.float32)}
K = {"corpo": .022, "mano": .0035}
for f in [f for f in FORME if f["forma"]]:
    kk = f.get("k") or K[f["gruppo"]]; m = kk * 2
    i0 = np.maximum(np.floor((f["lo"] - m - lo) / h).astype(int), 0); i1 = np.minimum(np.ceil((f["hi"] + m - lo) / h).astype(int) + 1, dims)
    ix, iy, iz = [np.arange(i0[k], i1[k]) for k in range(3)]
    G = np.stack(np.meshgrid(lo[0] + ix * h, lo[1] + iy * h, lo[2] + iz * h, indexing="ij"), -1).reshape(-1, 3)
    d = f["d"](G).reshape(len(ix), len(iy), len(iz)).astype(np.float32)
    sl = np.s_[i0[0]:i1[0], i0[1]:i1[1], i0[2]:i1[2]]
    campi[f["gruppo"]][sl] = smin(campi[f["gruppo"]][sl], d, kk)
campo = smin(campi["corpo"], campi["mano"], .008)
vv, ff, _, _ = marching_cubes(campo, 0, spacing=(h, h, h))
vv += lo
mesh = trimesh.Trimesh(vv, ff, process=True)
mesh = max(mesh.split(only_watertight=False), key=lambda c: len(c.faces))   # via i triangoli isolati
trimesh.smoothing.filter_taubin(mesh, iterations=8)
print("facce iniziali", len(mesh.faces))
obiettivo = int(sys.argv[4]) if len(sys.argv) > 4 else 36000
vv, ff = (fast_simplification.simplify(mesh.vertices.astype(np.float32), mesh.faces.astype(np.int32), 1 - obiettivo / len(mesh.faces))
          if obiettivo < len(mesh.faces) else (mesh.vertices, mesh.faces))
mesh = trimesh.Trimesh(vv, ff, process=True)
mesh = max(mesh.split(only_watertight=False), key=lambda c: len(c.faces))
trimesh.smoothing.filter_taubin(mesh, iterations=4)
vv, ff = np.asarray(mesh.vertices), np.asarray(mesh.faces)
print("vertici", len(vv), "facce", len(ff))

# ---------------------------------------------------------------- pesi delle ossa e colori
D = np.stack([f["d"](vv) for f in FORME], 1)                    # distanza di ogni vertice da ogni forma
gr = np.array([f["gruppo"] == "mano" for f in FORME])
sig = np.where(gr, .004, .014)
P_ = np.array([f["pesi"] for f in FORME]); Dp = np.where(P_, D, 9.0)
w = np.exp(-(Dp - Dp.min(1, keepdims=True)) / sig)
W = np.zeros((len(vv), len(OSSA)))
for i, f in enumerate(FORME):
    for o, p in f["ossa"].items(): W[:, OSSA.index(o)] += w[:, i] * p
idx = np.argsort(-W, 1)[:, :4]; pes = np.take_along_axis(W, idx, 1); pes /= pes.sum(1, keepdims=True)
q = np.round(pes * 255).astype(int); q[:, 0] += 255 - q.sum(1)

# zone dei vestiti: valori continui (metri), positivi dentro la zona; la scheda grafica disegna un bordo netto a 0
def parte(f):
    o = " ".join(f["ossa"])
    if f["gruppo"] == "mano" or o.startswith(("LeftHand", "RightHand")): return "mano"
    if "Head" in o: return "testa"
    if "Neck" in o: return "collo"
    if any(x in o for x in ("Shoulder", "Arm")): return "braccio"
    if any(x in o for x in ("ToeBase", "Foot")): return "piede"
    if any(x in o for x in ("UpLeg", "Leg")): return "gamba"
    return "busto"
PARTI = np.array([parte(f) for f in FORME]); FF = np.array([f["forma"] for f in FORME])
def Dp(nome): m = (PARTI == nome) & FF; return D[:, m].min(1)
Db, Dbr, Dm, Dc, Dt, Dg = Dp("busto"), Dp("braccio"), Dp("mano"), Dp("collo"), Dp("testa"), Dp("gamba")
y, z = vv[:, 1], vv[:, 2]
canotta = np.minimum.reduce([Dbr - Db - .004, Dc - Db - .014, np.maximum(Dg - Db, y - .97), Dm - Db, y - .9])
orlo = np.zeros(len(vv))
for l in ("Left", "Right"):
    U, Kn = J[l + "UpLeg"], J[l + "Leg"]; t = ((vv - U) @ (Kn - U)) / ((Kn - U) @ (Kn - U))
    lato = np.sign(vv[:, 0]) == np.sign(U[0]); orlo = np.where(lato, (.42 - t) * .42, orlo)
shorts = np.minimum.reduce([1.0 - y, np.minimum(Dbr, Dm) - np.minimum(Db, Dg) - .004, orlo])
scarpa = .104 - y; suola = .014 - y
capelli = np.minimum(Dc - Dt + .005, y - (1.664 + .62 * z) - .006 * np.cos(vv[:, 0] * 40))   # attaccatura inclinata: alta sulla fronte, bassa sulla nuca
ZONE = np.stack([canotta, shorts, scarpa, suola, capelli], 1)
zq = np.clip(np.round(ZONE / .0004), -127, 127).astype(np.int8)
# ---------------------------------------------------------------- uscita
SC = 16000
buf = b"".join([struct.pack("<II", len(vv), len(ff) * 3),
                np.round(vv * SC).astype("<i2").tobytes(), ff.astype("<u2" if len(vv) < 65536 else "<u4").tobytes(),
                idx.astype(np.uint8).tobytes(), q.astype(np.uint8).tobytes(), zq.tobytes()])
POSA = {"LeftArm": [0, 0, .62], "RightArm": [0, 0, -.62], "LeftUpLeg": [0, 0, .1], "RightUpLeg": [0, 0, -.1]}
out = ("/* Juta Coach - corpo con pelle dell'avatar, GENERATO da genera_corpo.py: non modificare a mano.\n"
       "   Dati: vertici (int16, 1/16000 m), triangoli, 4 ossa e 4 pesi per vertice, 5 zone dei vestiti per vertice (int8). */\n"
       "window.JutaCorpo = " + json.dumps({"ossa": OSSA, "zone": ["canotta", "shorts", "scarpa", "suola", "capelli"], "passo_zone": .0004, "scala": SC, "posa_legame": POSA,
                                          "dati": base64.b64encode(buf).decode()}) + ";\n")
open(sys.argv[2], "w").write(out)
print("scritto", sys.argv[2], round(len(out) / 1024), "KB")

if "--diagnosi" in sys.argv:
    # vertici legati a un osso lontano
    for i in range(len(vv)):
        b = OSSA[idx[i, 0]]
        if np.linalg.norm(vv[i] - J[b]) > .35: print("lontano", i, vv[i].round(3), b, q[i])
    e = mesh.edges_unique_length; print("spigoli lunghi", (e > .03).sum(), e.max())
