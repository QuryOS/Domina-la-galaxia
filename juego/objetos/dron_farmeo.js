/**
 * DRON DE FARMEO para Three.js, sin archivos externos. Cuadricóptero con rotores entubados y casco aerodinámico,
 * pensado para recolectar recursos: bajo el casco lleva una cápsula de carga con un cabrestante y una garra de tres dedos.
 *
 *  - Casco aerodinámico con cúpula de cristal oscuro, cámara y faros en la nariz, persianas cromadas laterales y aleta de cola.
 *  - Cuatro rotores entubados (aro con borde exterior de color, forro oscuro, cinco aspas y soportes). Giran contrarrotando y,
 *    con las aspas rápidas, aparece un disco difuminado.
 *  - Tren de aterrizaje de cuatro patas que se recoge al despegar.
 *  - Luces de navegación (roja a la izquierda, verde a la derecha) que parpadean, faros y luz de nariz.
 *
 * Estados (dron.states = ['landed', 'idle', 'fly', 'collect']):
 *   'landed'  -> posado en el suelo, rotores parados
 *   'idle'    -> flotando en su sitio (altura dron.hoverHeight)
 *   'fly'     -> avanzando: inclina la nariz hacia abajo; dron.speed da la velocidad en unidades por segundo
 *   'collect' -> flotando y repitiendo el ciclo de recolección: baja la garra, atrapa, sube y suelta
 * dron.collect(cb) hace un solo ciclo de recolección desde cualquier estado de vuelo. cb (o dron.onCollect) se llama justo
 * cuando la garra se cierra sobre el recurso. dron.carrying es true mientras lleva algo.
 *
 * Uso:
 *   const dron = createDronFarmeo(THREE, { paint: 'rojo' });
 *   dron.group.position.set(x, groundY, z);          // el tren de aterrizaje toca y = 0
 *   scene.add(dron.group);
 *   dron.setState('idle');                           // despega y flota
 *   dron.update(clock.getElapsedTime());             // llámalo en cada frame con el tiempo en segundos
 *   dron.group.position.addScaledVector(forward, dron.speed * dt);   // avanza cuando está en 'fly'
 *
 * Escala: 1 unidad = 4 m (igual que el resto de modelos), así que posado mide 0.14 unidades de alto (0.56 m) y 0.31 de ancho (1.24 m).
 *   Cambia la equivalencia con opts.metersPerUnit (1 = unidades en metros) y la altura con opts.height (m).
 *   Frente del dron: lado +Z. Su izquierda es +X. Huella: dron.footprint (posado, centrada en el origen).
 *
 * opts: metersPerUnit, height, hoverHeight (altura de vuelo en m, 0.5 por defecto), paint, shell, trim, dark, glow (colores en hex).
 * opts.paint: 'blanco' (por defecto), 'azul', 'negro' o 'rojo' (rojo brillante). dron.setPaint(nombre) la cambia; dron.paints las lista.
 * dron.setAccent(hex): color de la carcasa. dron.setGlow(hex): color de las luces.
 * dron.setGhost(true, valid): modo "fantasma" para colocar (verde si valid, rojo si valid === false).
 * dron.parts: { air, hull, ducts: [4], rotors: [4], legs: [4], claw, winch }.
 * dron.dispose(): libera geometrías y materiales.
 * Las piezas fijas de cada parte se unen por material al construir, para dibujar menos mallas.
 * Compatible con Three.js r128 o superior.
 */
function createDronFarmeo(THREE, opts) {
  opts = opts || {};
  var P = Math.PI, TAU = P * 2;
  var MPU = opts.metersPerUnit != null ? opts.metersPerUnit : 4;
  var HEIGHT_M = opts.height != null ? opts.height : 0.56;
  var HOVER = opts.hoverHeight != null ? opts.hoverHeight : 0.5;

  // pinturas: 'blanco' (por defecto), 'azul' (azul marino), 'negro' y 'rojo' (rojo brillante como en las referencias)
  var PAINTS = {
    blanco: { shell: 0xe9ebef, trim: 0xa9adb5, dark: 0x2a2d34, sr: 0.38, sm: 0.05, tr: 0.5, tm: 0.2, dr: 0.55, dm: 0.3, cc: 0.0 },
    azul: { shell: 0x1c2e56, trim: 0x8d99b4, dark: 0x151a26, sr: 0.3, sm: 0.35, tr: 0.4, tm: 0.55, dr: 0.5, dm: 0.4, cc: 0.6 },
    negro: { shell: 0x25282e, trim: 0x7d828c, dark: 0x14161a, sr: 0.34, sm: 0.3, tr: 0.42, tm: 0.5, dr: 0.5, dm: 0.4, cc: 0.45 },
    rojo: { shell: 0xa3121c, trim: 0x9aa0aa, dark: 0x15171c, sr: 0.28, sm: 0.3, tr: 0.4, tm: 0.55, dr: 0.5, dm: 0.4, cc: 0.65 }
  };
  var paintName = PAINTS[opts.paint] ? opts.paint : 'blanco', PT = PAINTS[paintName];
  var colors = {
    shell: opts.shell != null ? opts.shell : PT.shell,
    trim: opts.trim != null ? opts.trim : PT.trim,
    dark: opts.dark != null ? opts.dark : PT.dark,
    glow: opts.glow != null ? opts.glow : 0x7fd8ff
  };

  var group = new THREE.Group();
  var body = new THREE.Group();      // cuerpo en metros, escalado a unidades
  group.add(body);

  /* ---------- Materiales ---------- */
  function mat(color, rough, metal) { return new THREE.MeshStandardMaterial({ color: color, roughness: rough, metalness: metal }); }
  function emi(color, k) { return new THREE.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: k, roughness: 0.5, metalness: 0.0 }); }
  var mats = {
    shell: new (THREE.MeshPhysicalMaterial || THREE.MeshStandardMaterial)({ color: colors.shell, roughness: PT.sr, metalness: PT.sm, clearcoat: PT.cc, clearcoatRoughness: 0.15 }),
    trim: mat(colors.trim, PT.tr, PT.tm),
    dark: mat(colors.dark, PT.dr, PT.dm),
    rubber: mat(0x101114, 0.92, 0.0),
    black: mat(0x0b0c0f, 0.1, 0.6),
    chrome: mat(0xd9dde3, 0.2, 0.9),
    glow: emi(colors.glow, 1.15),
    lamp: emi(0xf4fbff, 1.2),
    navR: emi(0xff2a2a, 1.0),
    navG: emi(0x2aff6a, 1.0)
  };
  var blurMat = new THREE.MeshBasicMaterial({ color: 0x9aa7b5, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  var origEm = {};
  for (var mk in mats) origEm[mk] = { c: mats[mk].emissive.getHex(), i: mats[mk].emissiveIntensity };
  var ghost = false;

  function setAccent(hex) { mats.shell.color.setHex(hex); }
  function setGlow(hex) {
    mats.glow.color.setHex(hex);
    mats.glow.emissive.setHex(ghost ? 0x25ff7a : hex);
    origEm.glow.c = hex;
  }
  function setPaint(name) {
    var p = PAINTS[name]; if (!p) return;
    api.paint = name;
    mats.shell.color.setHex(p.shell); mats.shell.roughness = p.sr; mats.shell.metalness = p.sm; if (mats.shell.clearcoat != null) mats.shell.clearcoat = p.cc; mats.shell.needsUpdate = true;
    mats.trim.color.setHex(p.trim); mats.trim.roughness = p.tr; mats.trim.metalness = p.tm;
    mats.dark.color.setHex(p.dark); mats.dark.roughness = p.dr; mats.dark.metalness = p.dm;
  }

  /* ---------- Ayudantes de geometría ---------- */
  function mesh(parent, geo, m, x, y, z) {
    var o = new THREE.Mesh(geo, m);
    o.position.set(x || 0, y || 0, z || 0);
    parent.add(o);
    return o;
  }
  function box(parent, w, h, d, m, x, y, z) { return mesh(parent, new THREE.BoxGeometry(w, h, d), m, x, y, z); }
  function cyl(parent, rt, rb, h, m, x, y, z, seg) { return mesh(parent, new THREE.CylinderGeometry(rt, rb, h, seg || 20), m, x, y, z); }
  function sphere(parent, r, m, sx, sy, sz, x, y, z) {
    var o = mesh(parent, new THREE.SphereGeometry(1, 24, 16), m, x, y, z);
    o.scale.set(r * (sx || 1), r * (sy || 1), r * (sz || 1));
    return o;
  }
  // Loft a lo largo de Z: secciones [z, semiancho, arriba, abajo, n]
  function loftZ(secs, seg) {
    seg = seg || 28;
    var ns = secs.length, pos = [], nor = [], uv = [], idx = [], i, j, k;
    for (i = 0; i < ns; i++) {
      var sc = secs[i], cy = (sc[2] + sc[3]) / 2, hh = (sc[2] - sc[3]) / 2, ex = 2 / (sc[4] || 2.4);
      for (j = 0; j < seg; j++) {
        var a = TAU * j / seg, c = Math.cos(a), s = Math.sin(a);
        pos.push(sc[1] * (c < 0 ? -1 : 1) * Math.pow(Math.abs(c), ex), cy + hh * (s < 0 ? -1 : 1) * Math.pow(Math.abs(s), ex), sc[0]);
        nor.push(0, 0, 0);
        uv.push(j / seg, i / Math.max(1, ns - 1));
      }
    }
    function addTri(a, b, c) {
      idx.push(a, b, c);
      var ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      var ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
      var vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, ids = [a, b, c];
      for (var q = 0; q < 3; q++) { nor[ids[q] * 3] += nx; nor[ids[q] * 3 + 1] += ny; nor[ids[q] * 3 + 2] += nz; }
    }
    for (i = 0; i < ns - 1; i++) for (j = 0; j < seg; j++) {
      var j2 = (j + 1) % seg, a0 = i * seg + j, b0 = i * seg + j2, c0 = (i + 1) * seg + j, d0 = (i + 1) * seg + j2;
      addTri(a0, b0, c0);
      addTri(b0, d0, c0);
    }
    for (i = 0; i < pos.length / 3; i++) {
      var l = Math.sqrt(nor[i * 3] * nor[i * 3] + nor[i * 3 + 1] * nor[i * 3 + 1] + nor[i * 3 + 2] * nor[i * 3 + 2]) || 1;
      nor[i * 3] /= l; nor[i * 3 + 1] /= l; nor[i * 3 + 2] /= l;
    }
    [0, ns - 1].forEach(function (e) {                                 // tapas planas en los extremos
      var base = pos.length / 3, sc = secs[e], dir = e === 0 ? -1 : 1, cy = (sc[2] + sc[3]) / 2;
      pos.push(0, cy, sc[0]); nor.push(0, 0, dir); uv.push(0.5, 0.5);
      for (k = 0; k < seg; k++) { var o = e * seg + k; pos.push(pos[o * 3], pos[o * 3 + 1], pos[o * 3 + 2]); nor.push(0, 0, dir); uv.push(0.5 + 0.5 * Math.cos(TAU * k / seg), 0.5 + 0.5 * Math.sin(TAU * k / seg)); }
      for (k = 0; k < seg; k++) {
        var k2 = (k + 1) % seg;
        if (dir < 0) idx.push(base, base + 1 + k2, base + 1 + k); else idx.push(base, base + 1 + k, base + 1 + k2);
      }
    });
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }
  function profOf(secs, z) {                                           // contorno interpolado de un loft en cualquier z
    var i = 0;
    if (z <= secs[0][0]) return secs[0];
    while (i < secs.length - 2 && z > secs[i + 1][0]) i++;
    var t = Math.min(1, Math.max(0, (z - secs[i][0]) / (secs[i + 1][0] - secs[i][0])));
    return [z, secs[i][1] + (secs[i + 1][1] - secs[i][1]) * t, secs[i][2] + (secs[i + 1][2] - secs[i][2]) * t, secs[i][3] + (secs[i + 1][3] - secs[i][3]) * t, secs[i][4]];
  }
  function lathe(parent, pts, m, x, y, z, seg) {                       // pieza de revolución a partir de un perfil [radio, altura]
    return mesh(parent, new THREE.LatheGeometry(pts.map(function (q) { return new THREE.Vector2(q[0], q[1]); }), seg || 48), m, x, y, z);
  }
  function smooth(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }

  /* ---------- Dimensiones (metros, relativas al centro del casco) ---------- */
  var HC = 0.42;                              // altura del centro del casco sobre el suelo cuando está posado
  var DX = 0.42, DZF = 0.27, DZR = -0.21, DY = 0.04;   // centros de los rotores entubados
  var LEGL = 0.3165;                          // largo de las patas del tren de aterrizaje
  var WZ = 0.1, WY = -0.208;                  // posición del cabrestante bajo la cápsula de carga

  var air = new THREE.Group();                // todo lo que vuela: se eleva, se inclina y flota
  air.position.y = HC;
  body.add(air);

  /* ---------- Casco ---------- */
  var Hs = [[-0.4, 0.03, 0.035, -0.02, 2.2], [-0.32, 0.08, 0.075, -0.06, 2.3], [-0.15, 0.125, 0.115, -0.11, 2.4], [0.05, 0.135, 0.12, -0.115, 2.4],
    [0.22, 0.115, 0.095, -0.09, 2.4], [0.34, 0.07, 0.045, -0.05, 2.3], [0.42, 0.03, 0.015, -0.025, 2.1]];
  mesh(air, loftZ(Hs, 32), mats.shell);                                                                       // casco aerodinámico
  mesh(air, loftZ([[-0.33, 0.008, 0.08, 0.06, 2.2], [-0.1, 0.014, 0.128, 0.105, 2.2], [0.1, 0.014, 0.132, 0.108, 2.2], [0.24, 0.01, 0.105, 0.088, 2.2]], 16), mats.trim);   // lomo
  mesh(air, loftZ([[-0.42, 0.004, 0.17, 0.03, 2.2], [-0.36, 0.006, 0.15, 0.03, 2.2], [-0.28, 0.006, 0.09, 0.02, 2.2]], 12), mats.shell);   // aleta de cola
  sphere(air, 1, mats.black, 0.085, 0.05, 0.17, 0, 0.095, 0.14);                                              // cúpula de cristal oscuro
  for (var vn = 0; vn < 6; vn++) {                                                                            // persianas cromadas laterales
    [-1, 1].forEach(function (sd) {
      var vz = -0.13 + vn * 0.024;
      box(air, 0.004, 0.05, 0.012, mats.chrome, sd * (profOf(Hs, vz)[1] - 0.0008), 0.015, vz).rotation.x = 0.4;
    });
  }
  [-1, 1].forEach(function (sd) { cyl(air, 0.013, 0.013, 0.008, mats.lamp, sd * 0.042, -0.01, 0.384, 16).rotation.x = P / 2; });   // faros
  box(air, 0.03, 0.006, 0.004, mats.glow, 0, 0.004, 0.418);                                                   // luz de la nariz
  cyl(air, 0.02, 0.02, 0.01, mats.trim, 0, -0.035, 0.392, 20).rotation.x = P / 2;                              // cámara de la nariz
  cyl(air, 0.014, 0.014, 0.012, mats.black, 0, -0.035, 0.396, 20).rotation.x = P / 2;
  sphere(air, 0.0035, mats.glow, 1, 1, 1, 0.005, -0.03, 0.403);

  /* ---------- Cápsula de carga, cabrestante y patas ---------- */
  mesh(air, loftZ([[-0.17, 0.05, -0.09, -0.17, 2.4], [-0.1, 0.095, -0.09, -0.2, 2.6], [0.1, 0.095, -0.09, -0.2, 2.6], [0.17, 0.05, -0.09, -0.17, 2.4]], 24), mats.dark);   // cápsula de carga
  box(air, 0.12, 0.006, 0.18, mats.trim, 0, -0.2, 0);                                                         // placa inferior
  [-0.06, 0.06].forEach(function (cz) { box(air, 0.2, 0.01, 0.016, mats.trim, 0, -0.165, cz); });              // fajas de la cápsula
  box(air, 0.12, 0.026, 0.07, mats.dark, 0, -0.2, WZ);                                                         // caja del cabrestante
  cyl(air, 0.026, 0.026, 0.09, mats.trim, 0, WY, WZ, 20).rotation.z = P / 2;                                   // tambor del cabrestante
  var cable = mesh(air, new THREE.CylinderGeometry(0.004, 0.004, 1, 8), mats.rubber, 0, WY - 0.01, WZ);          // cable (se estira en update)
  var claw = new THREE.Group();                                                                                // garra de tres dedos
  air.add(claw);
  cyl(claw, 0.03, 0.03, 0.045, mats.dark, 0, -0.0225, 0, 20);
  cyl(claw, 0.034, 0.034, 0.008, mats.trim, 0, -0.004, 0, 20);
  var fingers = [];
  for (var fi = 0; fi < 3; fi++) {
    var fa = fi * TAU / 3, fp = new THREE.Group();
    fp.position.set(Math.cos(fa) * 0.03, -0.0225, Math.sin(fa) * 0.03);
    fp.rotation.y = -fa;
    claw.add(fp);
    var fo = new THREE.Group(); fp.add(fo);                                                                    // pivote del dedo (se abre con rotation.z)
    cyl(fo, 0.007, 0.007, 0.055, mats.dark, 0, -0.0275, 0, 10);
    sphere(fo, 0.0085, mats.trim, 1, 1, 1, 0, -0.055, 0);
    var fl = new THREE.Group(); fl.position.set(0, -0.055, 0); fl.rotation.z = -0.9; fo.add(fl);                // falange que se curva hacia adentro
    cyl(fl, 0.0065, 0.0065, 0.06, mats.dark, 0, -0.03, 0, 10);
    sphere(fl, 0.01, mats.rubber, 1, 1, 1, 0, -0.06, 0);
    fingers.push(fo);
  }
  var cargo = sphere(claw, 0.022, mats.glow, 1, 1, 1, 0, -0.085, 0);                                            // recurso que lleva atrapado
  cargo.visible = false;
  var legs = [];
  [[1, 0.15], [-1, 0.15], [1, -0.15], [-1, -0.15]].forEach(function (L) {
    var lg = new THREE.Group();
    lg.position.set(L[0] * 0.108, -0.1, L[1]);
    lg.rotation.z = L[0] * 0.12;
    air.add(lg);
    cyl(lg, 0.012, 0.012, LEGL, mats.trim, 0, -LEGL / 2, 0, 12);
    var pad = cyl(lg, 0.034, 0.034, 0.012, mats.rubber, 0, -LEGL, 0, 16);                                       // pie de goma
    pad.rotation.z = -L[0] * 0.12;
    legs.push(lg);
  });

  /* ---------- Rotores entubados ---------- */
  var BLADE = loftZ([[0.02, 0.015, 0.004, -0.004, 2.2], [0.07, 0.026, 0.005, -0.004, 2.2], [0.12, 0.024, 0.004, -0.003, 2.2], [0.163, 0.01, 0.002, -0.002, 2.0]], 12).rotateZ(0.35);
  var ducts = [], rotors = [], navs = [];
  function buildDuct(sx, zc, spin) {
    var duct = new THREE.Group();
    duct.position.set(sx * DX, DY, zc);
    air.add(duct);
    lathe(duct, [[0.2, -0.032], [0.2, 0.014], [0.1985, 0.026], [0.193, 0.036], [0.184, 0.042], [0.176, 0.038], [0.172, 0.03]], mats.shell);   // carcasa exterior
    lathe(duct, [[0.172, 0.03], [0.169, 0.02], [0.169, -0.02], [0.172, -0.03]], mats.dark);                                                   // forro interior
    lathe(duct, [[0.172, -0.03], [0.186, -0.039], [0.2, -0.032]], mats.trim);                                                                // borde inferior
    cyl(duct, 0.036, 0.036, 0.05, mats.dark, 0, -0.02, 0, 20);                                                                                // motor
    for (var k = 0; k < 3; k++) {                                                                                                              // soportes del motor
      var sa = P / 2 + k * TAU / 3;
      box(duct, 0.14, 0.008, 0.012, mats.dark, Math.cos(sa) * 0.1, -0.012, Math.sin(sa) * 0.1).rotation.y = -sa;
    }
    var rotor = new THREE.Group();
    rotor.position.y = 0.005;
    duct.add(rotor);
    cyl(rotor, 0.034, 0.034, 0.03, mats.trim, 0, 0, 0, 20);
    sphere(rotor, 0.03, mats.trim, 1, 1.1, 1, 0, 0.018, 0);
    for (var b = 0; b < 5; b++) mesh(rotor, BLADE.clone().rotateY(b * TAU / 5), mats.dark);
    var blur = new THREE.Mesh(new THREE.CircleGeometry(0.165, 36), blurMat);                                                                 // disco difuminado de las aspas
    blur.rotation.x = -P / 2; blur.position.y = 0.014;
    duct.add(blur);
    // pilón que une el casco con el aro
    var pg = loftZ([[0, 0.045, 0.055, 0.0, 2.4], [0.06, 0.04, 0.05, 0.004, 2.4], [0.13, 0.03, 0.047, 0.012, 2.4]], 20).rotateY(sx * P / 2);
    mesh(air, pg, mats.shell, sx * 0.09, 0, zc);
    ducts.push(duct); rotors.push({ g: rotor, ang: Math.random() * TAU, dir: spin });
    return duct;
  }
  buildDuct(1, DZF, 1); buildDuct(-1, DZF, -1); buildDuct(1, DZR, -1); buildDuct(-1, DZR, 1);
  var navL = sphere(air, 0.012, mats.navR, 1, 1, 1, 0.2, 0.054, DZF);                                          // luz de navegación izquierda (roja)
  var navR = sphere(air, 0.012, mats.navG, 1, 1, 1, -0.2, 0.054, DZF);                                         // luz de navegación derecha (verde)

  /* ---------- Escalado a unidades y apoyo en y = 0 ---------- */
  body.updateMatrixWorld(true);
  var bb = new THREE.Box3().setFromObject(body);
  var K = (HEIGHT_M / (bb.max.y - bb.min.y)) / MPU;
  body.scale.setScalar(K);
  body.position.y = -bb.min.y * K;

  /* ---------- Eficiencia: une las piezas fijas de cada parte (por material) para dibujar menos mallas ---------- */
  function bake(root) {
    var groups = [];
    root.traverse(function (o) { if (!o.isMesh) groups.push(o); });
    groups.forEach(function (g) {
      var byMat = {}, list = [];
      g.children.forEach(function (c) {
        if (c.isMesh && c.visible && c.geometry && c.geometry.index && c !== cable) {
          c.updateMatrix();
          if (c.matrix.determinant() > 0) list.push(c);
        }
      });
      list.forEach(function (c) { var id = c.material.uuid; (byMat[id] = byMat[id] || { m: c.material, items: [] }).items.push(c); });
      for (var id in byMat) {
        var grp = byMat[id];
        if (grp.items.length < 2) continue;
        var pos = [], nor = [], uv = [], idx = [], off = 0;
        grp.items.forEach(function (c) {
          var gm = c.geometry.clone().applyMatrix4(c.matrix), p = gm.attributes.position.array, n = gm.attributes.normal.array, ix = gm.index.array, uu = gm.attributes.uv ? gm.attributes.uv.array : null, i;
          for (i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
          for (i = 0; i < p.length / 3; i++) uv.push(uu ? uu[2 * i] : 0, uu ? uu[2 * i + 1] : 0);
          for (i = 0; i < ix.length; i++) idx.push(ix[i] + off);
          off += p.length / 3;
          g.remove(c);
          c.geometry.dispose();
          gm.dispose();
        });
        var mg = new THREE.BufferGeometry();
        mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        mg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        mg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        mg.setIndex(idx);
        g.add(new THREE.Mesh(mg, grp.m));
      }
    });
  }

  /* ---------- Animación ---------- */
  var STATES = ['landed', 'idle', 'fly', 'collect'];
  var state = 'landed', lift = 0, th = 0, pitch = 0, lastT = null;
  var collecting = false, collT = 0, collCb = null, carrying = false, grabbed = false;
  var CYCLE = 6.0;

  function update(t) {
    var dt = lastT == null ? 0 : Math.max(0, Math.min(0.1, t - lastT));
    lastT = t;
    var flying = state !== 'landed';
    th += ((flying ? 1 : (lift < 0.03 ? 0 : 1)) - th) * Math.min(1, dt * 1.4);              // las aspas aceleran antes de despegar y frenan al aterrizar
    lift += (((flying && th > 0.7) ? HOVER : 0) - lift) * Math.min(1, dt * 1.6);
    var hw = smooth(lift / Math.max(0.05, HOVER));                                           // 0 en el suelo, 1 flotando
    pitch += (((state === 'fly' ? 0.17 : 0) * hw) - pitch) * Math.min(1, dt * 2.5);
    var bob = hw * 0.012 * Math.sin(t * 1.7), roll = hw * (0.02 * Math.sin(t * 0.9) + (state === 'fly' ? 0.02 * Math.sin(t * 1.3) : 0));
    air.position.y = HC + lift + bob;
    air.rotation.set(pitch + hw * 0.01 * Math.sin(t * 1.1), hw * 0.05 * Math.sin(t * 0.4), roll);

    for (var i = 0; i < rotors.length; i++) { var r = rotors[i]; r.ang += dt * 36 * th * r.dir; r.g.rotation.y = r.ang; }
    if (!ghost) {
      blurMat.opacity = 0.2 * th;
      var blink = Math.sin(t * 4) > 0.6 ? 1.4 : 0.15, blink2 = Math.sin(t * 4 + 2) > 0.6 ? 1.4 : 0.15;
      mats.navR.emissiveIntensity = 0.2 + blink * th; mats.navG.emissiveIntensity = 0.2 + blink2 * th;
      mats.lamp.emissiveIntensity = 0.2 + 1.2 * th;
    }
    var fold = smooth((lift - 0.06) / 0.2);                                                    // el tren de aterrizaje se recoge al despegar
    for (i = 0; i < legs.length; i++) legs[i].scale.y = 1 - 0.78 * fold;

    // ciclo de recolección: baja la garra abierta, se cierra sobre el recurso, sube con él y lo suelta
    var e = 0, open = 0;
    if (collecting) {
      collT += dt;
      if (collT >= CYCLE) { if (state === 'collect') collT -= CYCLE; else { collecting = false; collT = 0; carrying = false; grabbed = false; } }
    }
    if (collecting) {
      var c = collT;
      if (c < 1.4) { e = smooth(c / 1.4); open = 1; carrying = false; grabbed = false; }
      else if (c < 2.0) { e = 1; open = 1 - smooth((c - 1.4) / 0.6); if (c > 1.9 && !grabbed) { grabbed = true; carrying = true; if (collCb) { var cb = collCb; collCb = null; cb(api); } if (api.onCollect) api.onCollect(api); } }
      else if (c < 3.4) { e = 1 - smooth((c - 2.0) / 1.4); open = 0; }
      else if (c < 4.4) { e = 0; open = 0; }
      else if (c < 5.0) { e = 0; open = smooth((c - 4.4) / 0.6) * 0.6; if (c > 4.6) carrying = false; }
      else { e = 0; open = 0.6 * (1 - smooth((c - 5.0) / 1.0)); }
    } else { carrying = false; }
    var lmax = Math.max(0.03, HC + lift - 0.208 - 0.17);                                       // hasta dónde llega la garra para tocar el suelo
    var L = 0.02 + e * (lmax - 0.02);
    cable.scale.y = L; cable.position.y = WY - L / 2;
    claw.position.set(0, WY - L, WZ);
    for (i = 0; i < fingers.length; i++) fingers[i].rotation.z = open * 0.85 - 0.1;
    cargo.visible = carrying;
    api.carrying = carrying;
    api.lift = lift;
    api.speed = state === 'fly' ? 4.0 * K * (pitch / 0.17) : 0;
  }

  /* ---------- API ---------- */
  var api = {
    group: group,
    footprint: { w: (bb.max.x - bb.min.x) * K, d: (bb.max.z - bb.min.z) * K },
    height: HEIGHT_M / MPU,
    hoverHeight: HOVER / MPU,
    version: 'farmeo',
    state: 'landed',
    states: STATES.slice(),
    speed: 0,
    lift: 0,
    carrying: false,
    onCollect: null,
    paint: paintName,
    paints: Object.keys(PAINTS),
    parts: { air: air, hull: air, ducts: ducts, rotors: rotors.map(function (r) { return r.g; }), legs: legs, claw: claw, winch: cable },
    setState: function (name) {
      if (STATES.indexOf(name) < 0) return;
      state = name; api.state = name;
      if (name === 'collect' && !collecting) { collecting = true; collT = 0; }
    },
    collect: function (cb) {                                                                   // un solo ciclo de recolección (si ya está volando)
      if (state === 'landed') return false;
      if (!collecting) { collecting = true; collT = 0; }
      collCb = cb || null;
      return true;
    },
    setPaint: setPaint,
    setAccent: setAccent,
    setGlow: setGlow,
    setGhost: function (on, valid) {
      ghost = !!on;
      for (var key in mats) {
        var m = mats[key];
        m.transparent = ghost;
        m.opacity = ghost ? 0.45 : 1;
        m.depthWrite = !ghost;
        if (ghost) { m.emissive.setHex(valid === false ? 0xff2a2a : 0x25ff7a); m.emissiveIntensity = 0.5; }
        else { m.emissive.setHex(origEm[key].c); m.emissiveIntensity = origEm[key].i; }
        m.needsUpdate = true;
      }
      blurMat.visible = !ghost;
    },
    dispose: function () {
      group.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
      BLADE.dispose();
      for (var key in mats) mats[key].dispose();
      blurMat.dispose();
    },
    update: update
  };
  bake(body);
  update(0);
  return api;
}
