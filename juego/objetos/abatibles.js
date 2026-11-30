/* Puertas abatibles (giran sobre sus bisagras): sencilla, de dos hojas y portón, en 5 niveles.
   Modelos, texturas, animaciones y sonidos 100% por código. Hecho para Three.js r128.

   Objetos y en qué van:
     puerta, puerta_dos_hojas                  en la pared con marco de puerta (pared_puerta)
     puerta_curva, puerta_curva_dos_hojas      en la curva con marco de puerta (pared_curva_puerta)
     porton                                    en el marco de pared de 3 palos (marco_pared)

     p.userData.animar(t, dt)              llamar en cada cuadro
     p.userData.ponerEn(pared)             la coloca en su pared o marco (ya puesta en su base)
     p.userData.abrir(true, jugador.position)   se abre hacia el lado contrario del jugador; abrir(false) la cierra
     p.userData.alternar(posicion)         cambia de estado (devuelve true si queda abierta)
     p.userData.abierta / paso()           estado pedido / ¿ya se puede cruzar?
     p.userData.segmentos()                cada hoja como línea {x0,z0,x1,z1} en el mundo, para colisiones
     p.userData.mejorar(), ponerNivel(n, true)   0 madera fina, 1 tablas, 2 piedra, 3 metal, 4 nave
     p.userData.info()                     { tipo: 'hoja', curva, hojas, para, nivel, nombre, vida } */
(function () {
  var T = window.THREE;
  var N = 512;              // resolución de las texturas (potencia de 2)
  var cache = window.CacheConstruccion || (window.CacheConstruccion = {});

  /* ================= Utilidades y ruido sin costuras ================= */
  function azar(semilla) {
    var a = semilla >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(x, y, s) {
    var h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 1, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function env(n, p) { return ((n % p) + p) % p; }
  function lim(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function suave(a, b, v) { var t = lim((v - a) / (b - a)); return t * t * (3 - 2 * t); }
  function mez(a, b, t) { return a + (b - a) * t; }

  function ruido(u, v, p, s) {
    var x = u * p, y = v * p, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var x0 = env(xi, p), x1 = env(xi + 1, p), y0 = env(yi, p), y1 = env(yi + 1, p);
    return mez(mez(hash(x0, y0, s), hash(x1, y0, s), fx), mez(hash(x0, y1, s), hash(x1, y1, s), fx), fy);
  }
  function fbm(u, v, p, oct, s) {
    var suma = 0, amp = 0.5, total = 0;
    for (var i = 0; i < oct; i++) {
      suma += ruido(u, v, p, s + i * 17) * amp; total += amp; amp *= 0.5; p *= 2;
    }
    return suma / total;
  }
  var W = { f1: 0, f2: 0, id: 0 };
  function celdas(u, v, p, s) {
    var x = u * p, y = v * p, xi = Math.floor(x), yi = Math.floor(y), f1 = 9, f2 = 9, id = 0;
    for (var j = -1; j <= 1; j++) for (var i = -1; i <= 1; i++) {
      var cx = env(xi + i, p), cy = env(yi + j, p);
      var dx = xi + i + hash(cx, cy, s) - x, dy = yi + j + hash(cx, cy, s + 5) - y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < f1) { f2 = f1; f1 = d; id = hash(cx, cy, s + 9); } else if (d < f2) f2 = d;
    }
    W.f1 = f1; W.f2 = f2; W.id = id; return W;
  }

  /* ================= Fábrica de texturas ================= */
  function lienzo(w) { var c = document.createElement('canvas'); c.width = c.height = w; return c; }

  function nuevaSuperficie() {
    return { H: new Float32Array(N * N), C: new Float32Array(N * N * 3), R: new Float32Array(N * N) };
  }
  function pintar(d, i, r, g, b, a) {
    var k = i * 3;
    d.C[k] = mez(d.C[k], r, a); d.C[k + 1] = mez(d.C[k + 1], g, a); d.C[k + 2] = mez(d.C[k + 2], b, a);
  }
  function porPixel(d, fn) {
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) fn(x / N, 1 - y / N, y * N + x);
  }
  // Dibuja una mancha irregular (piedrita, concha, grano) que continúa por los bordes
  function estampar(cx, cy, rx, ry, ang, fase, fn) {
    var R = Math.ceil(Math.max(rx, ry) * 1.3), co = Math.cos(ang), se = Math.sin(ang);
    for (var j = -R; j <= R; j++) for (var i = -R; i <= R; i++) {
      var a = (i * co + j * se) / rx, b = (-i * se + j * co) / ry;
      var borde = 1 + 0.16 * Math.sin(3 * Math.atan2(b, a) + fase) + 0.08 * Math.sin(7 * Math.atan2(b, a) + fase * 2);
      var q = Math.sqrt(a * a + b * b) / borde;
      if (q < 1) fn(env(Math.round(cy) + j, N) * N + env(Math.round(cx) + i, N), q, a, b);
    }
  }
  function desenfocar(H, r) {
    var tmp = new Float32Array(N * N), out = new Float32Array(N * N), n = 2 * r + 1, x, y, s, k;
    for (y = 0; y < N; y++) {
      s = 0; for (k = -r; k <= r; k++) s += H[y * N + env(k, N)];
      for (x = 0; x < N; x++) { tmp[y * N + x] = s / n; s += H[y * N + env(x + r + 1, N)] - H[y * N + env(x - r, N)]; }
    }
    for (x = 0; x < N; x++) {
      s = 0; for (k = -r; k <= r; k++) s += tmp[env(k, N) * N + x];
      for (y = 0; y < N; y++) { out[y * N + x] = s / n; s += tmp[env(y + r + 1, N) * N + x] - tmp[env(y - r, N) * N + x]; }
    }
    return out;
  }
  function textura(c, esColor) {
    var t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = Math.min(4, window.Visor.anisotropia);
    if (esColor) t.encoding = T.sRGBEncoding;
    return t;
  }
  function mapaNormal(H, fuerza) {
    var c = lienzo(N), g = c.getContext('2d'), im = g.createImageData(N, N), p = im.data;
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      var dx = (H[y * N + env(x + 1, N)] - H[y * N + env(x - 1, N)]) * fuerza;
      var dy = (H[env(y + 1, N) * N + x] - H[env(y - 1, N) * N + x]) * fuerza;
      var l = Math.sqrt(dx * dx + dy * dy + 1), k = (y * N + x) * 4;
      p[k] = (-dx / l * 0.5 + 0.5) * 255; p[k + 1] = (dy / l * 0.5 + 0.5) * 255;
      p[k + 2] = (1 / l * 0.5 + 0.5) * 255; p[k + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    return textura(c, false);
  }
  function terminar(d, fuerza, sombra) {
    var amplio = desenfocar(d.H, 7);
    var cc = lienzo(N), cr = lienzo(N), gc = cc.getContext('2d'), gr = cr.getContext('2d');
    var ic = gc.createImageData(N, N), ir = gr.createImageData(N, N);
    for (var i = 0; i < N * N; i++) {
      var ao = Math.max(0.5, Math.min(1.12, 1 + (d.H[i] - amplio[i]) * sombra));   // sombra en grietas
      for (var j = 0; j < 3; j++) { ic.data[i * 4 + j] = d.C[i * 3 + j] * ao; ir.data[i * 4 + j] = lim(d.R[i]) * 255; }
      ic.data[i * 4 + 3] = ir.data[i * 4 + 3] = 255;
    }
    gc.putImageData(ic, 0, 0); gr.putImageData(ir, 0, 0);
    var res = { map: textura(cc, true), normalMap: mapaNormal(d.H, fuerza), roughnessMap: textura(cr, false) };
    if (d.M) {      // mapa de zonas metálicas
      var cm = lienzo(N), gm = cm.getContext('2d'), im = gm.createImageData(N, N);
      for (var q = 0; q < N * N; q++) { im.data[q * 4] = im.data[q * 4 + 1] = im.data[q * 4 + 2] = lim(d.M[q]) * 255; im.data[q * 4 + 3] = 255; }
      gm.putImageData(im, 0, 0); res.metalnessMap = textura(cm, false);
    }
    return res;
  }

  function malla(geo, mat) { var m = new T.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m; }

  /* ================= PIEDRA ================= */
  function texturaPiedra() {
    var d = nuevaSuperficie();
    porPixel(d, function (u, v, i) {
      var wu = u + (fbm(u, v, 5, 4, 41) - 0.5) * 0.22, wv = v + (fbm(u, v, 5, 4, 42) - 0.5) * 0.22;
      var c = celdas(wu, wv, 4, 43), arista = c.f2 - c.f1, id = c.id;
      var mascara = suave(0.4, 0.6, fbm(u, v, 3, 3, 44));
      var grieta = (1 - suave(0.0, 0.055, arista)) * mascara;
      var c2 = celdas(wu, wv, 13, 45);
      var fisura = (1 - suave(0.0, 0.045, c2.f2 - c2.f1)) * suave(0.55, 0.72, fbm(u, v, 6, 3, 46));
      var masa = fbm(wu, wv, 4, 6, 47), fino = fbm(u, v, 48, 3, 48);
      var cresta = 1 - Math.abs(fbm(wu, wv, 7, 4, 49) * 2 - 1);
      var veta = Math.pow(1 - Math.abs(Math.sin((wv * 5 + wu + fbm(u, v, 6, 3, 50)) * Math.PI * 2)), 14);
      d.H[i] = 0.12 + masa * 0.48 + cresta * cresta * 0.2 + fino * 0.12 + (id - 0.5) * 0.12 * mascara - grieta * 0.3 - fisura * 0.14;
      var tono = 118 + (masa - 0.5) * 118 + (fino - 0.5) * 48 + (id - 0.5) * 22;
      d.C[i * 3] = tono; d.C[i * 3 + 1] = tono + 1; d.C[i * 3 + 2] = tono + 3;
      d.R[i] = 0.78 + fino * 0.2;
      var min = celdas(u, v, 120, 51);
      if (min.f1 < 0.45) {
        if (min.id > 0.9) { pintar(d, i, 205, 205, 198, 0.7); d.R[i] = 0.28; }      // cuarzo
        else if (min.id < 0.13) { pintar(d, i, 42, 42, 46, 0.7); d.R[i] = 0.45; }   // mica oscura
        else if (min.id > 0.84) pintar(d, i, 146, 124, 112, 0.5);                   // feldespato
      }
      pintar(d, i, 190, 188, 180, veta * 0.35);
      var liquen = suave(0.63, 0.74, fbm(u, v, 5, 5, 52)) * suave(0.35, 0.65, fbm(u, v, 40, 2, 53));
      pintar(d, i, 132, 142, 98, liquen * 0.6);
      pintar(d, i, 36, 34, 34, lim(grieta * 0.85 + fisura * 0.6));
    });
    return terminar(d, 6.5, 1.5);
  }
  var SUELO = -0.575, EJE_Y = new T.Vector3(0, 1, 0);

  function conTamano(n, fn) { var antes = N; N = n; var r = fn(); N = antes; return r; }

  /* =====================================================================
     TEXTURAS GASTADAS
     ===================================================================== */
  function superficieM() { var d = nuevaSuperficie(); d.M = new Float32Array(N * N); return d; }

  function rayones(d, r, cantidad, largo, claro) {
    for (var k = 0; k < cantidad; k++) {
      var l = 4 + r() * r() * largo;
      estampar(r() * N, r() * N, l, 0.6 + r() * 0.8, r() * 3.14, 0, function (i, q) {
        pintar(d, i, claro[0], claro[1], claro[2], (1 - q) * 0.9); d.H[i] -= 0.05 * (1 - q); d.R[i] = mez(d.R[i], 0.35, 1 - q); d.M[i] = mez(d.M[i], 0.8, 1 - q);
      });
    }
  }
  // Pintura descascarada: capa de color, imprimación, óxido, chorreones y aceite
  function texturaPintura() {
    var d = superficieM(), r = azar(1001);
    porPixel(d, function (u, v, i) {
      var wu = u + (fbm(u, v, 12, 3, 1002) - 0.5) * 0.12, wv = v + (fbm(u, v, 12, 3, 1003) - 0.5) * 0.12;
      var dano = fbm(wu, wv, 5, 5, 1004), fino = fbm(u, v, 64, 3, 1005), sol = fbm(u, v, 3, 4, 1006);
      var primer = suave(0.565, 0.575, dano), oxido = suave(0.605, 0.62, dano), halo = suave(0.5, 0.6, dano);
      var luz = (sol - 0.5) * 70 + (fino - 0.5) * 22;
      d.C[i * 3] = 188 + luz; d.C[i * 3 + 1] = 142 + luz * 0.9; d.C[i * 3 + 2] = 44 + luz * 0.7;
      pintar(d, i, 134, 78, 32, halo * (1 - primer) * 0.5);
      pintar(d, i, 128 + fino * 40, 118 + fino * 36, 102 + fino * 30, primer);
      var tono = fbm(u, v, 22, 3, 1007);
      pintar(d, i, mez(64, 168, tono) + (fino - 0.5) * 50, mez(32, 82, tono) + (fino - 0.5) * 30, mez(20, 32, tono), oxido);
      d.H[i] = 0.62 - primer * 0.16 - oxido * 0.08 + oxido * (fino - 0.5) * 0.35 + fino * 0.03;
      d.R[i] = mez(0.46 + sol * 0.2, 0.95, oxido); d.M[i] = mez(0.08, 0.25, oxido);
      var mugre = suave(0.55, 0.75, fbm(u, v, 9, 4, 1008));
      pintar(d, i, 70, 54, 36, mugre * 0.45);
    });
    for (var k = 0; k < 46; k++) {        // chorreones de óxido hacia abajo
      var x = r() * N, y = r() * N, l = 18 + r() * 60, a = 0.3 + r() * 0.4;
      estampar(x, y, l, 1.5 + r() * 3.5, Math.PI / 2, 0, function (i, q, p) {
        pintar(d, i, 118, 60, 24, a * (1 - q) * lim(1 - p * 0.5));
      });
    }
    rayones(d, r, 90, 38, [196, 188, 172]);
    for (var m = 0; m < 9; m++) {          // manchas de aceite
      var rad = 8 + r() * 26;
      estampar(r() * N, r() * N, rad, rad * (0.5 + r() * 0.5), r() * 6, r() * 6, function (i, q) {
        var f = (1 - q * q) * 0.75; pintar(d, i, 26, 18, 10, f); d.R[i] = mez(d.R[i], 0.18, f);
      });
    }
    return terminar(d, 4.5, 1.3);
  }
  /* =====================================================================
     PIEZAS (mallas propias que se unen para dibujarse de una vez)
     ===================================================================== */
  // Caja de bordes redondeados; "golpe" permite abollarla
  function caja(w, h, d, radio, golpe) {
    var medio = [w / 2, h / 2, d / 2], r = Math.min(radio, w / 2, h / 2, d / 2) * 0.999;
    var ejes = medio.map(function (m) {
      var l = [-m, -m + r * 0.3, -m + r], tramos = Math.max(1, Math.min(9, Math.round((m - r) * 2 / 0.09)));
      for (var i = 1; i < tramos; i++) l.push(-m + r + (m - r) * 2 * i / tramos);
      l.push(m - r, m - r * 0.3, m); return l;
    });
    var V = [], F = [], mapa = {};
    function vert(p) {
      var clave = p[0].toFixed(5) + ',' + p[1].toFixed(5) + ',' + p[2].toFixed(5);
      if (mapa[clave] !== undefined) return mapa[clave];
      var q = p.map(function (c, i) { return Math.max(-medio[i] + r, Math.min(medio[i] - r, c)); });
      var dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2], l = Math.hypot(dx, dy, dz) || 1;
      var s = [q[0] + dx / l * r, q[1] + dy / l * r, q[2] + dz / l * r];
      if (golpe) golpe(s);
      return (mapa[clave] = V.push(s) - 1);
    }
    for (var e = 0; e < 3; e++) [-1, 1].forEach(function (lado) {
      var a = (e + 1) % 3, b = (e + 2) % 3, A = ejes[a], B = ejes[b];
      function p(i, j) { var v = [0, 0, 0]; v[e] = lado * medio[e]; v[a] = A[i]; v[b] = B[j]; return vert(v); }
      for (var i = 0; i < A.length - 1; i++) for (var j = 0; j < B.length - 1; j++) {
        var p00 = p(i, j), p10 = p(i + 1, j), p01 = p(i, j + 1), p11 = p(i + 1, j + 1);
        [[p00, p10, p11], [p00, p11, p01]].forEach(function (t) {
          if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) F.push(lado > 0 ? t : [t[0], t[2], t[1]]);
        });
      }
    });
    return { V: V, F: F };
  }
  // Pieza torneada a partir de un perfil [radio, altura]
  function torno(perfil, seg) {
    var V = [], F = [], n = seg || 14;
    perfil.forEach(function (p) { for (var i = 0; i < n; i++) { var a = i / n * 6.2832; V.push([Math.sin(a) * p[0], p[1], Math.cos(a) * p[0]]); } });
    for (var j = 0; j < perfil.length - 1; j++) for (var i = 0; i < n; i++) {
      var a = j * n + i, b = j * n + (i + 1) % n, c = a + n, d = b + n;
      F.push([a, b, c], [c, b, d]);
    }
    return { V: V, F: F };
  }
  function cil(radio, largo, seg, bisel) {
    var b = bisel === undefined ? Math.min(radio, largo) * 0.15 : bisel, h = largo / 2;
    return torno([[0.0001, -h], [radio - b, -h], [radio, -h + b], [radio, h - b], [radio - b, h], [0.0001, h]], seg);
  }
  function curva(puntos, pasos) {     // suaviza un recorrido (Catmull-Rom)
    var res = [];
    for (var i = 0; i < puntos.length - 1; i++) {
      var a = puntos[Math.max(0, i - 1)], b = puntos[i], c = puntos[i + 1], d = puntos[Math.min(puntos.length - 1, i + 2)];
      for (var k = 0; k < pasos; k++) {
        var t = k / pasos, t2 = t * t, t3 = t2 * t;
        res.push([0, 1, 2].map(function (e) {
          return 0.5 * (2 * b[e] + (c[e] - a[e]) * t + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * t2 + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * t3);
        }));
      }
    }
    res.push(puntos[puntos.length - 1]); return res;
  }
  function tubo(camino, radio, seg) {
    var V = [], F = [], n = seg || 8, u = null;
    for (var i = 0; i < camino.length; i++) {
      var a = camino[Math.max(0, i - 1)], b = camino[Math.min(camino.length - 1, i + 1)];
      var t = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      if (!u) u = new T.Vector3(Math.abs(t.y) > 0.9 ? 1 : 0, Math.abs(t.y) > 0.9 ? 0 : 1, 0);
      u.addScaledVector(t, -u.dot(t)).normalize();
      var v = t.clone().cross(u);
      for (var k = 0; k < n; k++) {
        var an = k / n * 6.2832, c = Math.cos(an) * radio, s = Math.sin(an) * radio;
        V.push([camino[i][0] + u.x * c + v.x * s, camino[i][1] + u.y * c + v.y * s, camino[i][2] + u.z * c + v.z * s]);
      }
    }
    for (var j = 0; j < camino.length - 1; j++) for (var m = 0; m < n; m++) {
      var p = j * n + m, q = j * n + (m + 1) % n;
      F.push([p, q, p + n], [p + n, q, q + n]);
    }
    var ini = V.push(camino[0].slice()) - 1, fin = V.push(camino[camino.length - 1].slice()) - 1, ult = (camino.length - 1) * n;
    for (var w = 0; w < n; w++) F.push([ini, (w + 1) % n, w], [fin, ult + w, ult + (w + 1) % n]);
    return { V: V, F: F };
  }
  function aro(radio, grosor, seg, lados) {      // anillo acostado en el plano XY
    var p = []; for (var i = 0; i <= seg; i++) { var a = i / seg * 6.2832; p.push([Math.cos(a) * radio, Math.sin(a) * radio, 0]); }
    return tubo(p, grosor, lados || 6);
  }
  // Gira (primero X, luego Y, luego Z) y traslada una pieza
  function mover(m, en, giro) {
    var g = giro || [0, 0, 0];
    m.V.forEach(function (v) {
      var x = v[0], y = v[1], z = v[2], c, s, a;
      c = Math.cos(g[0]); s = Math.sin(g[0]); a = y * c - z * s; z = y * s + z * c; y = a;
      c = Math.cos(g[1]); s = Math.sin(g[1]); a = x * c + z * s; z = -x * s + z * c; x = a;
      c = Math.cos(g[2]); s = Math.sin(g[2]); a = x * c - y * s; y = x * s + y * c; x = a;
      v[0] = x + en[0]; v[1] = y + en[1]; v[2] = z + en[2];
    });
    return m;
  }
  // Une piezas en una sola geometría, con textura proyectada, aristas y mugre
  function unir(piezas, escala) {
    var pos = [], nor = [], uv = [], col = [], esc = escala || 1.6;
    piezas.forEach(function (m) {
      var V = m.V, vecinas = V.map(function () { return []; });
      var cara = m.F.map(function (f, i) {
        var a = V[f[0]], b = V[f[1]], c = V[f[2]];
        var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        var n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(n[0], n[1], n[2]);
        vecinas[f[0]].push(i); vecinas[f[1]].push(i); vecinas[f[2]].push(i);
        return { n: n, u: l ? [n[0] / l, n[1] / l, n[2] / l] : [0, 0, 0], l: l };
      });
      m.F.forEach(function (f, i) {
        if (cara[i].l < 1e-9) return;
        var n = cara[i].u, ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
        for (var c = 0; c < 3; c++) {
          var p = V[f[c]], s = [0, 0, 0], lista = vecinas[f[c]];
          for (var k = 0; k < lista.length; k++) {
            var o = cara[lista[k]];
            if (m.plano ? lista[k] === i : o.u[0] * n[0] + o.u[1] * n[1] + o.u[2] * n[2] > 0.7) { s[0] += o.n[0]; s[1] += o.n[1]; s[2] += o.n[2]; }
          }
          var l = Math.hypot(s[0], s[1], s[2]) || 1;
          pos.push(p[0], p[1], p[2]); nor.push(s[0] / l, s[1] / l, s[2] / l);
          if (m.uvc) uv.push(m.uvc[i][c][0], m.uvc[i][c][1]);
          else if (ax >= ay && ax >= az) uv.push(p[2] * esc + 0.31, p[1] * esc + 0.17);
          else if (ay >= az) uv.push(p[0] * esc + 0.57, p[2] * esc + 0.73);
          else uv.push(p[0] * esc + 0.11, p[1] * esc + 0.47);
          var barro = mez(0.72, 1, suave(SUELO, SUELO + 0.2, p[1]));
          col.push(barro, barro * 0.96, barro * 0.9);
        }
      });
    });
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    return g;
  }
  function metalico(m, tinte) {
    return new T.MeshStandardMaterial({
      map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap, roughness: 1, metalness: 1,
      vertexColors: true, envMapIntensity: 0.75, color: tinte || new T.Color(1, 1, 1)
    });
  }
  function liso(color, rugoso, metal) {
    return new T.MeshStandardMaterial({ color: new T.Color(color).convertSRGBToLinear(), roughness: rugoso, metalness: metal || 0, vertexColors: true, envMapIntensity: 0.4 });
  }

  /* =====================================================================
     TEXTURAS DE LOS PICOS
     ===================================================================== */
  // Ruido sin costuras con distinta frecuencia a lo ancho y a lo largo (vetas y cepillados)
  function ruido2(u, v, pu, pv, s) {
    var x = u * pu, y = v * pv, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var x0 = env(xi, pu), x1 = env(xi + 1, pu), y0 = env(yi, pv), y1 = env(yi + 1, pv);
    return mez(mez(hash(x0, y0, s), hash(x1, y0, s), fx), mez(hash(x0, y1, s), hash(x1, y1, s), fx), fy);
  }
  function texturaMadera() {
    var d = nuevaSuperficie(), r = azar(2001);
    porPixel(d, function (u, v, i) {
      var tuerce = (fbm(u, v, 4, 3, 2002) - 0.5) * 0.16;
      var veta = ruido2(u + tuerce, v, 22, 3, 2003) * 0.6 + ruido2(u + tuerce, v, 60, 8, 2004) * 0.4;
      var anillo = Math.pow(Math.abs(Math.sin((u + tuerce) * 6.2832 * 5 + veta * 5)), 6);
      var masa = fbm(u, v, 3, 4, 2005), fino = fbm(u, v, 64, 2, 2006);
      var l = (veta - 0.5) * 70 + (masa - 0.5) * 46 + (fino - 0.5) * 18;
      d.C[i * 3] = 136 + l; d.C[i * 3 + 1] = 94 + l * 0.8; d.C[i * 3 + 2] = 54 + l * 0.55;
      pintar(d, i, 74, 46, 26, anillo * 0.55);
      var seco = suave(0.58, 0.72, fbm(u, v, 6, 4, 2007));
      pintar(d, i, 164, 146, 118, seco * 0.4);                              // zonas resecas
      var mugre = suave(0.52, 0.72, fbm(u, v, 5, 5, 2008));
      pintar(d, i, 42, 28, 18, mugre * 0.6);
      d.H[i] = 0.5 + (veta - 0.5) * 0.35 - anillo * 0.06 + (fino - 0.5) * 0.1;
      d.R[i] = mez(0.72 + fino * 0.15, 0.4, mugre);
    });
    for (var k = 0; k < 34; k++) {        // rajaduras a lo largo de la veta
      var l = 10 + r() * 46;
      estampar(r() * N, r() * N, l, 0.7 + r() * 1.1, Math.PI / 2 + (r() - 0.5) * 0.12, r() * 6, function (i, q) {
        pintar(d, i, 30, 18, 10, (1 - q) * 0.95); d.H[i] -= (1 - q) * 0.25;
      });
    }
    return terminar(d, 3.5, 1.3);
  }
  function texturaForja() {
    var d = superficieM(), r = azar(2101);
    porPixel(d, function (u, v, i) {
      var wu = u + (fbm(u, v, 6, 3, 2102) - 0.5) * 0.15, wv = v + (fbm(u, v, 6, 3, 2103) - 0.5) * 0.15;
      var c = celdas(wu, wv, 7, 2104), golpe = c.f1, tono = c.id;
      var fino = fbm(u, v, 48, 3, 2105), masa = fbm(wu, wv, 4, 5, 2106), ox = suave(0.53, 0.62, masa);
      var l = (tono - 0.5) * 22 + (fino - 0.5) * 36;
      d.C[i * 3] = 88 + l; d.C[i * 3 + 1] = 84 + l; d.C[i * 3 + 2] = 80 + l;
      pintar(d, i, 112 + (fino - 0.5) * 100, 58 + (fino - 0.5) * 56, 28, ox * 0.92);
      d.H[i] = 0.35 + golpe * golpe * 0.45 + fino * 0.1 + ox * (fino - 0.5) * 0.35;    // marcas de martillo
      d.R[i] = mez(0.4 + fino * 0.2, 0.92, ox); d.M[i] = mez(0.85, 0.25, ox);
    });
    rayones(d, r, 40, 20, [178, 172, 162]);
    return terminar(d, 4.5, 1.2);
  }
  function texturaAcero() {
    var d = superficieM(), r = azar(2201);
    porPixel(d, function (u, v, i) {
      var cepillo = ruido2(u, v, 4, 90, 2202), masa = fbm(u, v, 4, 5, 2203), fino = fbm(u, v, 56, 2, 2204);
      var l = (cepillo - 0.5) * 30 + (masa - 0.5) * 44 + (fino - 0.5) * 12;
      d.C[i * 3] = 164 + l; d.C[i * 3 + 1] = 169 + l; d.C[i * 3 + 2] = 176 + l;
      var mancha = suave(0.62, 0.72, fbm(u, v, 9, 4, 2205));
      pintar(d, i, 112, 82, 56, mancha * 0.55);
      d.H[i] = 0.5 + (cepillo - 0.5) * 0.08 + fino * 0.03;
      d.R[i] = mez(0.24 + cepillo * 0.16 + masa * 0.1, 0.7, mancha); d.M[i] = mez(1, 0.6, mancha);
    });
    rayones(d, r, 70, 26, [225, 228, 232]);
    return terminar(d, 3, 1);
  }
  function texturaCuerda() {
    var d = nuevaSuperficie();
    porPixel(d, function (u, v, i) {
      var hebra = Math.abs(Math.sin((u * 3 + v * 9 + (fbm(u, v, 8, 2, 2301) - 0.5) * 0.25) * Math.PI));
      var fibra = fbm(u, v, 40, 3, 2302), masa = fbm(u, v, 3, 3, 2303);
      var l = (hebra - 0.6) * 66 + (fibra - 0.5) * 60 + (masa - 0.5) * 40;
      d.C[i * 3] = 166 + l; d.C[i * 3 + 1] = 134 + l * 0.9; d.C[i * 3 + 2] = 86 + l * 0.7;
      pintar(d, i, 70, 50, 30, suave(0.55, 0.75, fbm(u, v, 6, 4, 2304)) * 0.6);
      d.H[i] = Math.sqrt(hebra) * 0.6 + fibra * 0.25; d.R[i] = 0.95;
    });
    return terminar(d, 3.5, 1.4);
  }
  function texturaCuero() {
    var d = nuevaSuperficie(), r = azar(2401);
    porPixel(d, function (u, v, i) {
      var c = celdas(u, v, 36, 2402), poro = suave(0, 0.18, c.f2 - c.f1);
      var masa = fbm(u, v, 4, 5, 2403), fino = fbm(u, v, 56, 2, 2404);
      var l = (masa - 0.5) * 62 + (fino - 0.5) * 20 - (1 - poro) * 16;
      d.C[i * 3] = 112 + l; d.C[i * 3 + 1] = 76 + l * 0.8; d.C[i * 3 + 2] = 50 + l * 0.6;
      pintar(d, i, 170, 132, 94, suave(0.6, 0.75, fbm(u, v, 8, 4, 2405)) * 0.5);    // roces
      d.H[i] = 0.4 + poro * 0.25 + fino * 0.1; d.R[i] = 0.6 + fino * 0.3;
    });
    for (var k = 0; k < 30; k++) {        // rayones claros
      estampar(r() * N, r() * N, 4 + r() * 18, 0.6 + r(), r() * 3.14, 0, function (i, q) { pintar(d, i, 176, 146, 114, (1 - q) * 0.8); d.H[i] -= (1 - q) * 0.05; });
    }
    return terminar(d, 3, 1.2);
  }

  function texturaSintetico() {     // mango de fibra amarilla: sin óxido, solo roces y mugre
    var d = nuevaSuperficie(), r = azar(2501);
    porPixel(d, function (u, v, i) {
      var fibra = ruido2(u, v, 70, 5, 2502), masa = fbm(u, v, 4, 5, 2503), fino = fbm(u, v, 56, 2, 2504);
      var l = (fibra - 0.5) * 22 + (masa - 0.5) * 34 + (fino - 0.5) * 12;
      d.C[i * 3] = 214 + l; d.C[i * 3 + 1] = 160 + l * 0.9; d.C[i * 3 + 2] = 28 + l * 0.4;
      var mugre = suave(0.54, 0.74, fbm(u, v, 6, 5, 2505));
      pintar(d, i, 52, 38, 20, mugre * 0.68);
      d.H[i] = 0.5 + (fibra - 0.5) * 0.12 + fino * 0.04; d.R[i] = mez(0.38 + fino * 0.1, 0.78, mugre);
    });
    for (var k = 0; k < 90; k++) {        // golpes y rayones
      var claro = r() < 0.55;
      estampar(r() * N, r() * N, 3 + r() * r() * 24, 0.6 + r() * 1.4, r() * 3.14, r() * 6, function (i, q) {
        pintar(d, i, claro ? 238 : 48, claro ? 214 : 34, claro ? 150 : 18, (1 - q) * 0.85); d.H[i] -= (1 - q) * 0.08;
      });
    }
    return terminar(d, 3, 1);
  }

  /* =====================================================================
     PIEZA "BARRIDA": una sección que cambia de tamaño a lo largo de un recorrido
     ===================================================================== */
  // seccion(t, angulo) devuelve [medio alto, medio ancho]; e = 2 redonda, 4 o más cuadrada
  function barrido(puntos, seccion, lados, o) {
    o = o || {};
    var camino = curva(puntos, 10), largo = [0], i;
    for (i = 1; i < camino.length; i++) {
      var a = camino[i - 1], b = camino[i];
      largo.push(largo[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    var total = largo[largo.length - 1];
    function punto(t) {
      var s = lim(t) * total, k = 1;
      while (k < largo.length - 1 && largo[k] < s) k++;
      var f = lim((s - largo[k - 1]) / (largo[k] - largo[k - 1] || 1)), p = camino[k - 1], q = camino[k];
      return [mez(p[0], q[0], f), mez(p[1], q[1], f), mez(p[2], q[2], f)];
    }
    var t0 = o.t0 || 0, t1 = o.t1 === undefined ? 1 : o.t1, tramos = o.tramos || 24;
    var e = o.e || 2, ref = o.ref || [1, 0, 0], uRep = o.u || 1, vRep = o.v || 1;
    var V = [], F = [], uvc = [], u = null, r = azar(o.semilla || 1);
    function forma(c) { return (c < 0 ? -1 : 1) * Math.pow(Math.abs(c), 2 / e); }
    for (i = 0; i <= tramos; i++) {
      var t = mez(t0, t1, i / tramos), c = punto(t), antes = punto(t - 0.004), luego = punto(t + 0.004);
      var tg = new T.Vector3(luego[0] - antes[0], luego[1] - antes[1], luego[2] - antes[2]).normalize();
      u = new T.Vector3(ref[0], ref[1], ref[2]); u.addScaledVector(tg, -u.dot(tg)).normalize();
      var v = tg.clone().cross(u);
      for (var k = 0; k < lados; k++) {
        var an = k / lados * 6.2832, m = seccion(t, an), g = o.golpes ? 1 + (r() - 0.5) * o.golpes(t) : 1;
        var x = forma(Math.cos(an)) * m[0] * g, y = forma(Math.sin(an)) * m[1] * g;
        V.push([c[0] + u.x * x + v.x * y, c[1] + u.y * x + v.y * y, c[2] + u.z * x + v.z * y]);
      }
    }
    function cara(f, uv) { F.push(f); uvc.push(uv); }
    for (var j = 0; j < tramos; j++) {
      var va = mez(t0, t1, j / tramos) * total * vRep, vb = mez(t0, t1, (j + 1) / tramos) * total * vRep;
      for (var n = 0; n < lados; n++) {
        var p0 = j * lados + n, p1 = j * lados + (n + 1) % lados, ua = n / lados * uRep, ub = (n + 1) / lados * uRep;
        cara([p0, p1, p0 + lados], [[ua, va], [ub, va], [ua, vb]]);
        cara([p0 + lados, p1, p1 + lados], [[ua, vb], [ub, va], [ub, vb]]);
      }
    }
    // tapas
    var ini = V.push(punto(t0)) - 1, fin = V.push(punto(t1)) - 1, ult = tramos * lados;
    function disco(k) { var a = k / lados * 6.2832; return [0.5 + Math.cos(a) * 0.12, 0.5 + Math.sin(a) * 0.12]; }
    for (var w = 0; w < lados; w++) {
      var s = (w + 1) % lados;
      cara([ini, s, w], [[0.5, 0.5], disco(s), disco(w)]);
      cara([fin, ult + w, ult + s], [[0.5, 0.5], disco(w), disco(s)]);
    }
    return { V: V, F: F, uvc: uvc, plano: o.plano };
  }
  // Interpola una tabla [t, valor, valor] a lo largo de la pieza
  function tabla(filas) {
    return function (t) {
      var i = 1; while (i < filas.length - 1 && filas[i][0] < t) i++;
      var a = filas[i - 1], b = filas[i], f = lim((t - a[0]) / (b[0] - a[0]));
      return [mez(a[1], b[1], f), mez(a[2], b[2], f)];
    };
  }
  // Cuerda o cordón enrollado en espiral alrededor del mango
  function espiral(y0, y1, vueltas, radio, grosor, centroX) {
    var p = [], n = Math.round(vueltas * 7);
    for (var i = 0; i <= n; i++) {
      var f = i / n, a = f * vueltas * 6.2832;
      p.push([(centroX || 0) + Math.cos(a) * radio, mez(y0, y1, f), Math.sin(a) * radio]);
    }
    return barrido(p, function () { return [grosor, grosor]; }, 6, { tramos: n * 2, ref: [0, 1, 0], v: 3 });
  }
  // Venda de cuero o cinta: funda con los bordes de cada vuelta marcados
  function venda(y0, y1, radio, vueltas) {
    return barrido([[0, y0, 0], [0, (y0 + y1) / 2, 0], [0, y1, 0]], function (t, an) {
      var paso = (t * vueltas + an / 6.2832) % 1, borde = t < 0.03 || t > 0.97 ? -0.003 : 0;
      var R = radio + paso * 0.0055 + borde;
      return [R, R * 0.88];
    }, 14, { tramos: Math.round(vueltas * 7), u: 1, v: 2.5 });
  }
  function material(tex, tinte, entorno) {
    var p = { map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.roughnessMap, roughness: 1, metalness: 0,
      vertexColors: true, envMapIntensity: entorno === undefined ? 0.5 : entorno, color: tinte || new T.Color(1, 1, 1) };
    if (tex.metalnessMap) { p.metalnessMap = tex.metalnessMap; p.metalness = 1; p.envMapIntensity = entorno === undefined ? 0.9 : entorno; }
    return new T.MeshStandardMaterial(p);
  }
  function guardada(nombre, tam, fn) { return cache[nombre] || (cache[nombre] = conTamano(tam, fn)); }

  /* =====================================================================
     TEXTURAS PROPIAS DE LAS BASES
     ===================================================================== */
  function texturaTabla() {          // tablón aserrado: veta a lo largo, nudos y rajaduras, sin manchones
    var d = nuevaSuperficie(), r = azar(5901);
    porPixel(d, function (u, v, i) {
      var tuerce = (fbm(u, v, 4, 3, 5902) - 0.5) * 0.13;
      var veta = ruido2(u + tuerce, v, 26, 2, 5903) * 0.55 + ruido2(u + tuerce, v, 84, 6, 5904) * 0.45;
      var anillo = Math.pow(Math.abs(Math.sin((u + tuerce) * 6.2832 * 6 + veta * 4)), 9);
      var masa = fbm(u, v, 3, 4, 5905), fino = fbm(u, v, 72, 2, 5906);
      var l = (veta - 0.5) * 62 + (masa - 0.5) * 20 + (fino - 0.5) * 20;
      d.C[i * 3] = 150 + l; d.C[i * 3 + 1] = 116 + l * 0.84; d.C[i * 3 + 2] = 80 + l * 0.62;
      pintar(d, i, 86, 60, 38, anillo * 0.6);
      pintar(d, i, 158, 148, 128, suave(0.56, 0.78, fbm(u, v, 7, 4, 5907)) * 0.35);     // gris de intemperie
      d.H[i] = 0.5 + (veta - 0.5) * 0.4 - anillo * 0.09 + (fino - 0.5) * 0.12;
      d.R[i] = 0.7 + fino * 0.2;
    });
    for (var k = 0; k < 7; k++) {          // nudos
      var rad = 5 + r() * 7;
      estampar(r() * N, r() * N, rad * 2.1, rad, Math.PI / 2, 0, function (i, q) {
        pintar(d, i, 58, 36, 20, (1 - q * q) * (0.55 + 0.4 * Math.abs(Math.sin(q * 11)))); d.H[i] += (1 - q) * 0.1;
      });
    }
    for (var m = 0; m < 22; m++) {         // rajaduras
      estampar(r() * N, r() * N, 10 + r() * 40, 0.7 + r() * 0.9, Math.PI / 2 + (r() - 0.5) * 0.08, r() * 6, function (i, q) {
        pintar(d, i, 34, 22, 12, (1 - q) * 0.9); d.H[i] -= (1 - q) * 0.22;
      });
    }
    return terminar(d, 3.5, 1.2);
  }
  function texturaChapa() {          // chapa de acero pintada: la pintura saltada deja ver el óxido
    var d = superficieM(), r = azar(5951);
    porPixel(d, function (u, v, i) {
      var wu = u + (fbm(u, v, 12, 3, 5952) - 0.5) * 0.12, wv = v + (fbm(u, v, 12, 3, 5953) - 0.5) * 0.12;
      var dano = fbm(wu, wv, 9, 5, 5954), fino = fbm(u, v, 64, 3, 5955), sol = fbm(u, v, 3, 4, 5956);
      var oxido = suave(0.668, 0.69, dano), halo = suave(0.575, 0.68, dano), luz = (sol - 0.5) * 50 + (fino - 0.5) * 18;
      d.C[i * 3] = 176 + luz; d.C[i * 3 + 1] = 178 + luz; d.C[i * 3 + 2] = 176 + luz;
      pintar(d, i, 140, 96, 62, halo * (1 - oxido) * 0.5);
      var tono = fbm(u, v, 22, 3, 5957);
      pintar(d, i, mez(70, 160, tono) + (fino - 0.5) * 50, mez(40, 84, tono) + (fino - 0.5) * 30, mez(26, 38, tono), oxido * 0.82);
      d.H[i] = 0.6 - oxido * 0.14 + oxido * (fino - 0.5) * 0.35 + fino * 0.03;
      d.R[i] = mez(0.38 + sol * 0.2, 0.92, oxido); d.M[i] = mez(0.55, 0.3, oxido);
    });
    for (var k = 0; k < 30; k++) {         // chorreones de óxido
      var l = 18 + r() * 50, a = 0.25 + r() * 0.35;
      estampar(r() * N, r() * N, l, 1.5 + r() * 3, Math.PI / 2, 0, function (i, q, p) { pintar(d, i, 124, 70, 34, a * (1 - q) * lim(1 - p * 0.5)); });
    }
    rayones(d, r, 70, 30, [214, 214, 208]);
    return terminar(d, 4, 1.2);
  }
  function texturaDiamante() {       // chapa antideslizante: rombos en relieve, gastada
    var d = superficieM(), r = azar(6001);
    porPixel(d, function (u, v, i) {
      var cu = u * 12, cv = v * 12, i0 = Math.floor(cu), j0 = Math.floor(cv), x = cu - i0 - 0.5, y = cv - j0 - 0.5;
      var giro = (i0 + j0) % 2 ? 0.7854 : -0.7854, a = x * Math.cos(giro) + y * Math.sin(giro), b = -x * Math.sin(giro) + y * Math.cos(giro);
      var rombo = 1 - suave(0.7, 1.05, Math.hypot(a / 0.42, b / 0.1));
      var masa = fbm(u, v, 4, 5, 6002), fino = fbm(u, v, 56, 2, 6003), ox = suave(0.55, 0.8, fbm(u, v, 5, 5, 6004)) * (1 - rombo * 0.85) * 0.75;
      var l = (masa - 0.5) * 34 + (fino - 0.5) * 18 + rombo * 40;
      d.C[i * 3] = 100 + l; d.C[i * 3 + 1] = 103 + l; d.C[i * 3 + 2] = 106 + l;
      pintar(d, i, 104 + (fino - 0.5) * 60, 66 + (fino - 0.5) * 36, 44, ox * 0.85);
      d.H[i] = 0.35 + rombo * 0.42 + (fino - 0.5) * 0.08;
      d.R[i] = mez(mez(0.5, 0.28, rombo), 0.9, ox); d.M[i] = mez(0.9, 0.3, ox);
    });
    rayones(d, r, 60, 22, [196, 198, 200]);
    return terminar(d, 5, 1.1);
  }
  function texturaNave() {           // aleación oscura cepillada con juntas finas
    var d = superficieM(), r = azar(6101);
    porPixel(d, function (u, v, i) {
      var cepillo = ruido2(u, v, 6, 96, 6102), masa = fbm(u, v, 3, 4, 6103), fino = fbm(u, v, 64, 2, 6104);
      var linea = Math.max(1 - suave(0, 0.012, Math.abs((u * 3 + 0.5) % 1 - 0.5)), 1 - suave(0, 0.012, Math.abs((v * 2 + 0.5) % 1 - 0.5)));
      var l = (cepillo - 0.5) * 24 + (masa - 0.5) * 30 + (fino - 0.5) * 8;
      d.C[i * 3] = 132 + l; d.C[i * 3 + 1] = 142 + l; d.C[i * 3 + 2] = 158 + l;
      pintar(d, i, 36, 40, 50, linea * 0.8);
      d.H[i] = 0.5 - linea * 0.2 + (cepillo - 0.5) * 0.04;
      d.R[i] = mez(0.3 + cepillo * 0.14 + masa * 0.08, 0.7, linea); d.M[i] = 0.92;
    });
    rayones(d, r, 36, 18, [200, 210, 226]);
    return terminar(d, 3, 0.9);
  }

  // Caja redondeada con pocos triángulos (las bases se repiten muchas veces en el juego)
  function ladrillo(w, h, d, radio, golpe, paso) {
    var medio = [w / 2, h / 2, d / 2], r = Math.min(radio, w / 2, h / 2, d / 2) * 0.999;
    var ejes = medio.map(function (m) {
      var l = [-m, -m + r], tramos = Math.max(1, Math.min(8, Math.round((m - r) * 2 / (paso || 0.4))));
      for (var i = 1; i < tramos; i++) l.push(-m + r + (m - r) * 2 * i / tramos);
      l.push(m - r, m); return l;
    });
    var V = [], F = [], mapa = {};
    function vert(p) {
      var clave = p[0].toFixed(5) + ',' + p[1].toFixed(5) + ',' + p[2].toFixed(5);
      if (mapa[clave] !== undefined) return mapa[clave];
      var q = p.map(function (c, i) { return Math.max(-medio[i] + r, Math.min(medio[i] - r, c)); });
      var dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2], l = Math.hypot(dx, dy, dz) || 1;
      var s = [q[0] + dx / l * r, q[1] + dy / l * r, q[2] + dz / l * r];
      if (golpe) golpe(s);
      return (mapa[clave] = V.push(s) - 1);
    }
    for (var e = 0; e < 3; e++) [-1, 1].forEach(function (lado) {
      var a = (e + 1) % 3, b = (e + 2) % 3, A = ejes[a], B = ejes[b];
      function p(i, j) { var v = [0, 0, 0]; v[e] = lado * medio[e]; v[a] = A[i]; v[b] = B[j]; return vert(v); }
      for (var i = 0; i < A.length - 1; i++) for (var j = 0; j < B.length - 1; j++) {
        var p00 = p(i, j), p10 = p(i + 1, j), p01 = p(i, j + 1), p11 = p(i + 1, j + 1);
        [[p00, p10, p11], [p00, p11, p01]].forEach(function (t) {
          if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) F.push(lado > 0 ? t : [t[0], t[2], t[1]]);
        });
      }
    });
    return { V: V, F: F };
  }
  function palo(puntos, radio, semilla, lados) {                    // rama delgada
    return barrido(puntos, function (t, an) { var R = radio * (1 + Math.sin(an * 3 + t * 11 + (semilla || 0)) * 0.08 - (t > 0.96 || t < 0.04 ? 0.25 : 0)); return [R, R]; },
      lados || 7, { tramos: Math.max(5, puntos.length * 2), ref: [0.31, 0.9, 0.2], v: 1.4 });
  }
  function disco(x, y, z, radio, alto, lados) { return mover(cil(radio, alto, lados || 10, Math.min(radio, alto) * 0.3), [x, y, z]); }
  function remache(radio, alto, lados) { var h = alto / 2; return torno([[radio, -h], [radio * 0.85, h * 0.5], [0.0001, h]], lados || 6); }
  function amarre(y0, y1, radio) {                              // cuerda enrollada en un poste
    var p = []; for (var i = 0; i <= 18; i++) { var a = i / 18 * 3 * 6.2832; p.push([Math.cos(a) * radio, mez(y0, y1, i / 18), Math.sin(a) * radio]); }
    return barrido(p, function () { return [0.016, 0.016]; }, 5, { tramos: 24, ref: [0, 1, 0], v: 3 });
  }

  function emisivo(r, g, b, fuerza) {
    return new T.MeshStandardMaterial({ color: new T.Color(0.01, 0.02, 0.025), emissive: new T.Color(r, g, b), emissiveIntensity: fuerza, roughness: 0.4, metalness: 0, vertexColors: true, side: T.DoubleSide });
  }
  function materialesNivel(n) {
    if (cache['matsP' + n]) return cache['matsP' + n];
    var m, madera = function (r, g, b) { return material(guardada('madera', 512, texturaMadera), new T.Color(r, g, b), 0.3); };
    if (n === 0) m = { clara: madera(1.08, 0.98, 0.8), corteza: madera(0.62, 0.48, 0.36), cuerda: material(guardada('cuerda', 256, texturaCuerda), null, 0.25) };
    else if (n === 1) {
      var tabla = guardada('tabla', 512, texturaTabla), t = function (r, g, b) { return material(tabla, new T.Color(r, g, b), 0.3); };
      m = { tabla: t(0.95, 0.9, 0.82), tablaB: t(0.7, 0.62, 0.54), tablaC: t(0.82, 0.8, 0.76), viga: t(0.46, 0.37, 0.29), sombra: liso('#1c130b', 0.95), clavo: material(guardada('forja', 512, texturaForja), new T.Color(0.55, 0.52, 0.5), 0.6) };
    } else if (n === 2) {
      var p = guardada('piedra', 512, texturaPiedra);
      m = { piedra: material(p, new T.Color(0.82, 0.8, 0.76), 0.3), piedraB: material(p, new T.Color(0.62, 0.6, 0.57), 0.3), argamasa: material(p, new T.Color(0.34, 0.3, 0.25), 0.15) };
    } else if (n === 3) {
      var pint = guardada('chapaPared', 512, texturaChapa);
      m = { diamante: material(guardada('diamante', 512, texturaDiamante)), chapaPintada: material(pint, new T.Color(0.26, 0.38, 0.47), 0.8), chapaB: material(pint, new T.Color(0.44, 0.43, 0.4), 0.8),
        viga: material(pint, new T.Color(0.2, 0.205, 0.22), 1.0), perno: material(guardada('acero', 256, texturaAcero), new T.Color(0.62, 0.6, 0.56), 0.9), sombra: liso('#0d0e10', 0.9) };
      m.chapaPintada.side = m.chapaB.side = T.DoubleSide;
    } else {
      var nave = guardada('nave', 512, texturaNave);
      m = { casco: material(nave, new T.Color(0.24, 0.27, 0.34), 1.0), placa: material(nave, new T.Color(0.66, 0.72, 0.82), 1.05), luz: emisivo(0.08, 0.75, 1, 1.7), brillo: emisivo(0.03, 0.4, 0.7, 0.9) };
      m.casco.side = T.DoubleSide;
    }
    return (cache['matsP' + n] = m);
  }
  /* =====================================================================
     EFECTOS Y SONIDO DE LA MEJORA
     ===================================================================== */
  function texturaPolvo() {
    return cache.polvo || (cache.polvo = (function () {
      var c = lienzo(128), g = c.getContext('2d'), r = azar(7601);
      for (var k = 0; k < 50; k++) {
        var x = 64 + (r() - 0.5) * 62, y = 64 + (r() - 0.5) * 62, R = 10 + r() * 20, gr = g.createRadialGradient(x, y, 0, x, y, R);
        gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, R, 0, 6.29); g.fill();
      }
      var t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t;
    })());
  }
  var silencio = false;
  function sonidoObra(tipo) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || silencio) return;
    var ctx = cache.audio || (cache.audio = new AC());
    if (ctx.state === 'suspended') ctx.resume();
    if (!cache.blanco) {
      cache.blanco = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var d = cache.blanco.getChannelData(0), r = azar(7701); for (var i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    }
    function ruidoCorto(frec, dura, fuerza, en) {
      var s = ctx.createBufferSource(), fi = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime + en;
      s.buffer = cache.blanco; fi.type = 'bandpass'; fi.frequency.value = frec; fi.Q.value = 1.1;
      g.gain.setValueAtTime(fuerza, t); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      s.connect(fi); fi.connect(g); g.connect(ctx.destination); s.start(t, Math.random() * 0.5); s.stop(t + dura + 0.02);
    }
    function tono(a, b, dura, fuerza, en) {
      var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + en;
      o.frequency.setValueAtTime(a, t); o.frequency.exponentialRampToValueAtTime(b, t + dura);
      g.gain.setValueAtTime(fuerza, t); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dura + 0.02);
    }
    if (tipo === 'nave') { tono(180, 1100, 0.45, 0.16, 0); tono(360, 2200, 0.45, 0.07, 0.03); tono(880, 870, 0.35, 0.1, 0.45); ruidoCorto(3000, 0.4, 0.09, 0); return; }
    [0, 0.17, 0.36].forEach(function (en) {
      if (tipo === 'madera') { ruidoCorto(700, 0.09, 0.6, en); tono(210, 120, 0.08, 0.25, en); }
      else if (tipo === 'piedra') { ruidoCorto(420, 0.16, 0.75, en); ruidoCorto(2100, 0.05, 0.25, en); }
      else { ruidoCorto(1800, 0.07, 0.35, en); tono(640, 620, 0.28, 0.13, en); tono(1710, 1680, 0.2, 0.07, en); }
    });
  }

  (function () {
  /* =====================================================================
     PUERTAS ABATIBLES  (giran sobre sus bisagras)
     Cada hoja se modela con s = distancia desde la bisagra, y = altura sobre el piso, w = grueso.
     ===================================================================== */
  var RADIO = 2.84, ZC = RADIO * 0.854;                // la misma curva que las paredes curvas
  var ABRE = 1.66;                                     // cuánto giran (radianes)
  var NIVELES = [
    { nombre: 'Madera fina', vida: 10, golpe: 'madera' }, { nombre: 'Tablas', vida: 250, golpe: 'madera' },
    { nombre: 'Piedra', vida: 500, golpe: 'piedra' }, { nombre: 'Metal', vida: 1000, golpe: 'metal' },
    { nombre: 'Nave espacial', vida: 2000, golpe: 'nave' }
  ];
  // bisagras: dónde gira cada hoja (u de la pared) y hacia dónde va; de: va desde s = -atras hasta s = ancho
  var TIPOS = {
    simple: { alto: 2.335, atras: 0.022, ancho: 1.222, marco: 'puerta', bisagras: [[-0.6, 1]] },
    doble: { alto: 2.335, atras: 0.022, ancho: 0.597, marco: 'puerta', bisagras: [[-0.6, 1], [0.6, -1]] },
    porton: { alto: 2.41, atras: 0.028, ancho: 1.116, marco: 'marco', bisagras: [[-1.12, 1], [1.12, -1]],
      altos: [2.58, 2.405, 2.655, 2.375, 2.405] }       // cada marco de pared deja una altura distinta
  };
  function materialesPuerta(n) {
    var m = materialesNivel(n);
    if (n === 2 && !m.hierro) m.hierro = material(guardada('forja', 512, texturaForja), new T.Color(0.4, 0.38, 0.36), 0.7);
    return m;
  }
  function enPared(curva, u, y, w) {
    if (!curva) return [u, SUELO + y, w];
    var a = u / RADIO, r = RADIO + w;
    return [Math.sin(a) * r, SUELO + y, Math.cos(a) * r - ZC];
  }

  /* ================= Piezas ================= */
  // Tabla o placa entre dos puntos de la hoja, con muchos cortes a lo largo para poder curvarla
  function liston(a, b, ancho, grueso, w, radio) {
    var ds = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(ds, dy), g = Math.atan2(dy, ds);
    return mover(ladrillo(l, ancho, grueso, radio === undefined ? 0.008 : radio, undefined, 0.11), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, w || 0], [0, 0, g]);
  }
  function panel(s0, s1, y0, y1, grueso, radio, w, golpe) {
    var r = azar(Math.round((s0 + 3) * 977 + y0 * 3571)), vistos = {};              // "golpe" = cuánto se desportilla
    var rugoso = golpe ? function (v) {
      var k = v[0].toFixed(3) + v[1].toFixed(3) + v[2].toFixed(3), j = vistos[k] || (vistos[k] = [r() - 0.5, r() - 0.5, r() - 0.5]);
      v[0] += j[0] * golpe; v[1] += j[1] * golpe; v[2] += j[2] * golpe;
    } : undefined;
    return mover(ladrillo(s1 - s0, y1 - y0, grueso, radio, rugoso, 0.11), [(s0 + s1) / 2, (y0 + y1) / 2, w || 0]);
  }
  function vara(a, b, radio, semilla, w, flojo) {
    var r = azar(semilla), pts = [];
    for (var i = 0; i <= 8; i++) { var f = i / 8, j = i && i < 8 ? flojo || 0 : 0; pts.push([mez(a[0], b[0], f) + (r() - 0.5) * j, mez(a[1], b[1], f) + (r() - 0.5) * j, (w || 0) + (r() - 0.5) * j * 0.5]); }
    return palo(pts, radio, semilla, 7);
  }
  function clavo(s, y, w, radio) { return mover(remache(radio || 0.016, 0.014), [s, y, w], [w < 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0]); }
  function argolla(s, y, w, radio, grosor) { return mover(aro(radio, grosor, 22, 6), [s, y, w]); }
  function gozne(P, mat, y, alto, radio) { P(mat, mover(cil(radio, alto, 10, 0.008), [0, y, 0])); }

  var HOJAS = [
    /* 0) MADERA FINA: varas paradas amarradas con cuerda */
    function (P, o) {
      var W = o.ancho, H = o.alto, s0 = -o.atras, r = azar(o.semilla), n = Math.round((W - s0) / 0.098), paso = (W - s0) / n;
      for (var i = 0; i < n; i++) {
        var s = s0 + paso * (i + 0.5), alto = H - r() * 0.035;
        P(i % 3 ? 'clara' : 'corteza', palo([[s, 0.014, 0], [s + (r() - 0.5) * 0.008, H * 0.5, (r() - 0.5) * 0.008], [s, alto, 0]], paso * 0.5, o.semilla + i, 7));
      }
      [-1, 1].forEach(function (c) {
        var w = c * 0.062;
        [0.36, H - 0.34].forEach(function (y, j) {
          P('corteza', vara([s0 + 0.03, y], [W - 0.025, y], 0.034, o.semilla + 30 + j, w, 0.012));
          for (var k = 0; k < n; k += (n > 8 ? 2 : 1)) P('cuerda', mover(ladrillo(0.032, 0.088, 0.02, 0.008), [s0 + paso * (k + 0.5), y, w + c * 0.028], [0, 0, (r() - 0.5) * 1.1]));
        });
        P('corteza', vara([s0 + 0.08, 0.42], [W - 0.08, H - 0.4], 0.029, o.semilla + 40, w * 0.96, 0.012));
        P('cuerda', argolla(W - 0.13, 1.1, c * 0.095, 0.062, 0.014));
        P('cuerda', mover(ladrillo(0.05, 0.05, 0.05, 0.02), [W - 0.13, 1.168, c * 0.07]));
      });
      [0.36, 1.18, H - 0.34].forEach(function (y) { [-0.045, 0.012, 0.069].forEach(function (d) { gozne(P, 'cuerda', y + d - 0.012, 0.042, 0.062); }); });
    },
    /* 1) TABLAS */
    function (P, o) {
      var W = o.ancho, H = o.alto, s0 = -o.atras, r = azar(o.semilla), n = Math.max(3, Math.round((W - s0) / 0.205)), paso = (W - s0) / n;
      P('sombra', panel(s0 + 0.012, W - 0.012, 0.03, H - 0.02, 0.022, 0.004));
      for (var i = 0; i < n; i++) P(['tabla', 'tablaB', 'tablaC'][(i + o.semilla) % 3], panel(s0 + paso * i + 0.0025, s0 + paso * (i + 1) - 0.0025, 0.012, H - r() * 0.006, 0.062 + r() * 0.006, 0.01));
      [-1, 1].forEach(function (c) {
        var w = c * 0.044;
        [0.27, H - 0.25].forEach(function (y) {
          P('viga', liston([s0 + 0.012, y], [W - 0.012, y], 0.15, 0.028, w));
          for (var k = 0; k < n; k++) [-0.04, 0.04].forEach(function (d) { P('clavo', clavo(s0 + paso * (k + 0.5), y + d, c * 0.061)); });
        });
        P('viga', liston([s0 + 0.07, 0.37], [W - 0.07, H - 0.35], 0.12, 0.024, w * 0.97));
        P('clavo', panel(W - 0.18, W - 0.07, 0.98, 1.2, 0.014, 0.005, c * 0.044));
        P('clavo', argolla(W - 0.125, 1.065, c * 0.07, 0.056, 0.012));
        P('clavo', clavo(W - 0.125, 1.125, c * 0.056, 0.022));
        [0.27, 1.16, H - 0.25].forEach(function (y, j) {                         // herrajes largos de bisagra
          var yy = y + (j === 1 ? 0 : 0);
          P('clavo', liston([0, yy], [Math.min(0.46, W * 0.55), yy], 0.052, 0.012, c * 0.063, 0.005));
          [0.09, 0.22, Math.min(0.4, W * 0.48)].forEach(function (s) { P('clavo', clavo(s, yy, c * 0.071, 0.014)); });
        });
      });
      [0.27, 1.16, H - 0.25].forEach(function (y) { gozne(P, 'clavo', y, 0.15, 0.028); });
    },
    /* 2) PIEDRA: losas sujetas con flejes de hierro */
    function (P, o) {
      var W = o.ancho, H = o.alto, s0 = -o.atras, r = azar(o.semilla), filas = 5, alto = (H - 0.012) / filas;
      P('argamasa', panel(s0 + 0.02, W - 0.02, 0.03, H - 0.02, 0.07, 0.01));
      for (var j = 0; j < filas; j++) {
        var y0 = 0.012 + j * alto, largo = W - s0, corte = largo > 0.75 ? s0 + largo * (j % 2 ? 0.38 : 0.62) : null;
        (corte === null ? [[s0, W]] : [[s0, corte], [corte, W]]).forEach(function (t, k) {
          P((j + k + o.semilla) % 2 ? 'piedra' : 'piedraB', panel(t[0] + 0.004, t[1] - 0.004, y0 + 0.004, y0 + alto - 0.004, 0.118 + r() * 0.012, 0.022, 0, 0.007));
        });
      }
      [-1, 1].forEach(function (c) {
        [alto, alto * 4].forEach(function (y) {
          P('hierro', liston([0, y], [W - 0.035, y], 0.085, 0.018, c * 0.074, 0.006));
          var k = Math.max(3, Math.round(W / 0.19));
          for (var i = 0; i < k; i++) P('hierro', clavo(0.07 + i * (W - 0.15) / (k - 1), y, c * 0.088, 0.022));
        });
        P('hierro', panel(W - 0.19, W - 0.07, 1.0, 1.24, 0.016, 0.006, c * 0.076));
        P('hierro', argolla(W - 0.13, 1.07, c * 0.103, 0.064, 0.015));
        P('hierro', clavo(W - 0.13, 1.138, c * 0.087, 0.028));
      });
      [alto, H * 0.5, alto * 4].forEach(function (y) { gozne(P, 'hierro', y, 0.17, 0.04); });
    },
    /* 3) METAL */
    function (P, o) {
      var W = o.ancho, H = o.alto, s0 = -o.atras;
      P('chapaPintada', panel(s0 + 0.05, W - 0.05, 0.06, H - 0.05, 0.045, 0.008));
      [[s0, s0 + 0.085], [W - 0.085, W]].forEach(function (t) { P('viga', panel(t[0], t[1], 0.012, H, 0.075, 0.012)); });
      [0.06, 0.82, 1.62, H - 0.048].forEach(function (y) { P('viga', liston([s0 + 0.07, y], [W - 0.07, y], 0.09, 0.072, 0, 0.012)); });
      [-1, 1].forEach(function (c) {
        var w = c * 0.027;
        P('diamante', panel(s0 + 0.095, W - 0.095, 0.115, 0.765, 0.012, 0.004, w));
        P('chapaB', panel(s0 + 0.13, W - 0.13, 1.69, H - 0.13, 0.012, 0.004, w));
        P('viga', liston([s0 + 0.11, 0.88], [W - 0.11, 1.56], 0.055, 0.014, w, 0.005));
        var k = Math.max(3, Math.round(W / 0.2));
        for (var i = 0; i < k; i++) [0.06, 0.82, 1.62, H - 0.048].forEach(function (y) { P('perno', clavo(s0 + 0.045 + i * (W - s0 - 0.09) / (k - 1), y, c * 0.037, 0.015)); });
        [0.3, 0.56, 1.2, 1.99].forEach(function (y) { [s0 + 0.042, W - 0.042].forEach(function (s) { P('perno', clavo(s, y, c * 0.038, 0.015)); }); });
        P('perno', mover(cil(0.018, 0.34, 10, 0.006), [W - 0.15, 1.18, c * 0.082]));                  // jaladera
        [1.04, 1.32].forEach(function (y) { P('perno', mover(cil(0.014, 0.06, 8, 0.004), [W - 0.15, y, c * 0.056], [Math.PI / 2, 0, 0])); });
        P('viga', panel(W - 0.215, W - 0.088, 0.94, 1.0, 0.016, 0.005, c * 0.03));
      });
      [0.3, 1.18, H - 0.28].forEach(function (y) { gozne(P, 'viga', y, 0.19, 0.033); gozne(P, 'perno', y, 0.23, 0.014); });
    },
    /* 4) NAVE ESPACIAL */
    function (P, o) {
      var W = o.ancho, H = o.alto, s0 = -o.atras;
      P('casco', panel(s0, W, 0.012, H, 0.076, 0.024));
      [-1, 1].forEach(function (c) {
        var w = c * 0.038;
        P('placa', panel(s0 + 0.085, W - 0.115, 0.1, 0.9, 0.014, 0.006, w));
        P('placa', panel(s0 + 0.085, W - 0.115, 1.3, H - 0.1, 0.014, 0.006, w));
        P('brillo', panel(s0 + 0.15, W - 0.18, 1.7, 1.74, 0.008, 0.003, c * 0.046));
        [1.0, 1.2].forEach(function (y) { P('luz', liston([s0 + 0.075, y], [W - 0.31, y], 0.016, 0.01, c * 0.04, 0.003)); });
        P('luz', liston([W - 0.058, 0.16], [W - 0.058, H - 0.16], 0.016, 0.01, c * 0.04, 0.003));
        P('casco', mover(cil(0.098, 0.024, 24, 0.008), [W - 0.19, 1.1, c * 0.042], [Math.PI / 2, 0, 0]));   // cerradura
        P('luz', argolla(W - 0.19, 1.1, c * 0.057, 0.064, 0.009));
        P('luz', mover(cil(0.022, 0.012, 14, 0.004), [W - 0.19, 1.1, c * 0.057], [Math.PI / 2, 0, 0]));
        for (var i = 0; i < 3; i++) P('luz', liston([s0 + 0.16 + i * 0.075, 0.2], [s0 + 0.2 + i * 0.075, 0.2], 0.024, 0.008, c * 0.047, 0.002));
      });
      [0.34, 1.18, H - 0.34].forEach(function (y) { gozne(P, 'placa', y, 0.2, 0.034); gozne(P, 'luz', y, 0.016, 0.04); });
    }
  ];

  /* =====================================================================
     GEOMETRÍA: cada hoja se coloca en la pared (recta o curva) respecto a su bisagra
     ===================================================================== */
  function geometriasHoja(tipo, curva, n, k) {
    var clave = 'abatible' + tipo + (curva ? 'C' : 'R') + n + '_' + k;
    if (cache[clave]) return cache[clave];
    var t = TIPOS[tipo], u0 = t.bisagras[k][0], dir = t.bisagras[k][1], eje = enPared(curva, u0, 0, 0), mats = {};
    HOJAS[n](function (mat, pieza) {
      pieza.V.forEach(function (v) { var p = enPared(curva, u0 + dir * v[0], v[1], v[2]); v[0] = p[0] - eje[0]; v[1] = p[1]; v[2] = p[2] - eje[2]; });
      if (dir < 0) { pieza.F = pieza.F.map(function (f) { return [f[0], f[2], f[1]]; }); if (pieza.uvc) pieza.uvc = pieza.uvc.map(function (c) { return [c[0], c[2], c[1]]; }); }
      (mats[mat] || (mats[mat] = [])).push(pieza);
    }, { ancho: t.ancho, alto: t.altos ? t.altos[n] : t.alto, atras: t.atras, semilla: 13001 + n * 40 + k * 17 });
    return (cache[clave] = { eje: eje, partes: Object.keys(mats).map(function (m) { return { mat: m, geo: unir(mats[m], 1.15) }; }) });
  }

  // Crujido al abrir y golpe al cerrar, según el material
  function sonidoHoja(nivel, abre) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || silencio) return;
    var ctx = cache.audio || (cache.audio = new AC());
    if (ctx.state === 'suspended') ctx.resume();
    if (!cache.blanco) {
      cache.blanco = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var d = cache.blanco.getChannelData(0), r = azar(7701); for (var i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    }
    function ruido(a, b, q, fuerza, en, dura) {
      var s = ctx.createBufferSource(), fi = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime + en;
      s.buffer = cache.blanco; s.loop = true; fi.type = 'bandpass'; fi.Q.value = q;
      fi.frequency.setValueAtTime(a, t); fi.frequency.exponentialRampToValueAtTime(b, t + dura);
      g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(fuerza, t + Math.min(0.1, dura / 3)); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      s.connect(fi); fi.connect(g); g.connect(ctx.destination); s.start(t, Math.random() * 0.5); s.stop(t + dura + 0.02);
    }
    function tono(a, b, dura, fuerza, en) {
      var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + en;
      o.frequency.setValueAtTime(a, t); o.frequency.exponentialRampToValueAtTime(b, t + dura);
      g.gain.setValueAtTime(fuerza, t); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dura + 0.02);
    }
    var fin = abre ? 0.02 : 0.66;                       // al abrir suena el pestillo; al cerrar, el golpe del final
    if (nivel === 4) { ruido(abre ? 900 : 3000, abre ? 3000 : 900, 1, 0.16, 0, 0.6); tono(abre ? 240 : 480, abre ? 480 : 240, 0.55, 0.08, 0); tono(abre ? 1480 : 990, abre ? 1470 : 980, 0.12, 0.09, fin); return; }
    if (nivel === 2) { ruido(220, 160, 1.4, 0.65, 0.05, 0.75); if (abre) tono(520, 480, 0.1, 0.1, 0); else { tono(105, 50, 0.28, 0.55, fin); ruido(400, 230, 1, 0.75, fin, 0.22); } return; }
    if (nivel === 3) { tono(300, 430, 0.5, 0.045, 0.06); ruido(1200, 1750, 6, 0.2, 0.05, 0.6); tono(870, 840, 0.09, 0.12, fin); if (!abre) { tono(135, 110, 0.35, 0.35, fin); ruido(900, 500, 1, 0.4, fin, 0.15); } return; }
    ruido(nivel ? 820 : 1100, nivel ? 1450 : 1750, 9, 0.3, 0.03, 0.6);
    if (abre) tono(700, 500, 0.05, 0.08, 0); else { tono(190, 90, 0.15, 0.42, fin); ruido(600, 420, 1, 0.55, fin, 0.12); }
  }

  /* =====================================================================
     LA PUERTA
     ===================================================================== */
  function crearPuerta(tipo, curva, nivelInicial) {
    var t = TIPOS[tipo], raiz = new T.Group(), modelo = new T.Group(), ud = raiz.userData; raiz.add(modelo);
    var nivel = -1, reloj = 9, espera = -1, pendiente = 0, avance = 0, abierta = false, lado = 1;
    var ejes = t.bisagras.map(function () { var g = new T.Group(); modelo.add(g); return g; });
    var centroZ = enPared(curva, 0, 0, 0)[2];
    var cartel = document.createElement('canvas'); cartel.width = 256; cartel.height = 64;
    var texto = new T.CanvasTexture(cartel); texto.encoding = T.sRGBEncoding;
    var letrero = new T.Sprite(new T.SpriteMaterial({ map: texto, transparent: true, depthWrite: false, depthTest: false }));
    letrero.scale.set(1.5, 0.375, 1); letrero.position.set(0, SUELO + t.alto + 0.55, centroZ); letrero.renderOrder = 5; raiz.add(letrero);
    var verTexto = 0;
    function escribir() {
      var g = cartel.getContext('2d'); g.clearRect(0, 0, 256, 64);
      g.fillStyle = 'rgba(14,18,22,0.76)'; g.fillRect(6, 6, 244, 52);
      g.fillStyle = nivel === 4 ? '#7fe4ff' : '#f1ead2'; g.font = 'bold 26px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(NIVELES[nivel].nombre, 128, 33); texto.needsUpdate = true; verTexto = 2.8;
    }
    var nubes = [];
    for (var i = 0; i < 12; i++) {
      var s = new T.Sprite(new T.SpriteMaterial({ map: texturaPolvo(), transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; raiz.add(s); nubes.push({ s: s, v: [0, 0, 0], edad: 9 });
    }
    function polvareda() {
      var azul = nivel === 4, u0 = t.marco === 'marco' ? -1.1 : -0.62;
      nubes.forEach(function (q, i) {
        var p = enPared(curva, u0 + (i % 6) / 5 * -2 * u0, azul ? 0.4 + (i % 4) * 0.5 : 0.1, (i < 6 ? 0.16 : -0.16));
        q.s.position.set(p[0], p[1], p[2]); q.edad = -Math.random() * 0.15;
        q.v = [(Math.random() - 0.5) * 0.4, azul ? 0.7 : 0.25, (i < 6 ? 0.7 : -0.7)];
        if (azul) q.s.material.color.set(0x49d8ff); else q.s.material.color.set(nivel >= 2 ? 0xa8a294 : 0xb99b72);
      });
    }
    function construir(n) {
      var mats = materialesPuerta(n);
      ejes.forEach(function (eje, k) {
        var G = geometriasHoja(tipo, curva, n, k);
        eje.children.slice().forEach(function (m) { eje.remove(m); });
        G.partes.forEach(function (d) { eje.add(malla(d.geo, mats[d.mat])); });
        eje.position.set(G.eje[0], 0, G.eje[2]);
      });
      nivel = n; ud.nivel = n; ud.vida = NIVELES[n].vida; escribir();
    }
    function girar() {
      var a = abierta ? 1 - Math.pow(1 - avance, 2.2) : suave(0, 1, avance);       // sale con impulso y se frena
      ejes.forEach(function (eje, k) { eje.rotation.y = lado * t.bisagras[k][1] * ABRE * a; });
    }
    function ponerPartes() {
      var p = lim(reloj / 0.42), q = p - 1, rebote = 1 + 2.4 * q * q * q + 1.4 * q * q;
      modelo.visible = p > 0; var s = Math.max(0.001, rebote); modelo.scale.set(1, s, 1); modelo.position.y = SUELO * (1 - s);
    }
    ud.ponerNivel = function (n, sinAnimar) {
      n = Math.max(0, Math.min(NIVELES.length - 1, Math.floor(n)));
      construir(n); girar();
      if (sinAnimar) { reloj = 9; ponerPartes(); }
      else { reloj = 0; ponerPartes(); polvareda(); sonidoObra(NIVELES[n].golpe); }
    };
    ud.mejorar = function () { if (nivel >= NIVELES.length - 1) return false; ud.ponerNivel(nivel + 1); return true; };
    ud.minar = function () { ud.ponerNivel((nivel + 1) % NIVELES.length); };
    ud.mejorarLuego = function (segundos, n) { espera = segundos; pendiente = n; };
    ud.sonido = function () { silencio = !silencio; return silencio ? '🔇 Silencio' : '🔊 Sonido'; };
    ud.info = function () { return { tipo: 'hoja', curva: curva, hojas: t.bisagras.length, para: t.marco, nivel: nivel, nombre: NIVELES[nivel].nombre, vida: ud.vida }; };

    // "desde" = posición de quien abre: la puerta se abre hacia el otro lado
    ud.abrir = function (si, desde) {
      si = si === undefined ? true : !!si;
      if (si === abierta) return;
      if (si && desde && avance === 0) {
        var g = raiz.rotation.y, dx = desde.x - raiz.position.x, dz = desde.z - raiz.position.z;
        var x = dx * Math.cos(g) - dz * Math.sin(g), z = dx * Math.sin(g) + dz * Math.cos(g);
        var fuera = curva ? Math.hypot(x, z + ZC) - RADIO : z;
        lado = fuera >= 0 ? 1 : -1;                                                  // 1 = se abre hacia -z (adentro)
      }
      abierta = si; ud.abierta = si; sonidoHoja(nivel, si);
    };
    ud.alternar = function (desde) { ud.abrir(!abierta, desde); return abierta; };
    ud.puerta = function () { return ud.alternar() ? '🚪 Cerrar' : '🚪 Abrir'; };            // botón del visor
    ud.paso = function () { return avance > 0.75; };                                        // ¿ya se puede cruzar?
    ud.golpear = function () { ud.alternar(); };
    ud.tocar = function (rayo) {
      var h = rayo.intersectObject(modelo, true)[0];
      return h ? { d: h.distance, p: h.point, n: h.face && h.face.normal } : null;
    };
    // Cada hoja como un segmento en el mundo (de la bisagra a la punta), para las colisiones
    ud.segmentos = function () {
      var g = raiz.rotation.y, co = Math.cos(g), se = Math.sin(g);
      function mundo(x, z) { return { x: raiz.position.x + x * co + z * se, z: raiz.position.z - x * se + z * co }; }
      return ejes.map(function (eje, k) {
        var b = t.bisagras[k], p = enPared(curva, b[0] + b[1] * t.ancho, 0, 0), dx = p[0] - eje.position.x, dz = p[2] - eje.position.z, a = eje.rotation.y;
        var A = mundo(eje.position.x, eje.position.z), B = mundo(eje.position.x + dx * Math.cos(a) + dz * Math.sin(a), eje.position.z - dx * Math.sin(a) + dz * Math.cos(a));
        return { x0: A.x, z0: A.z, x1: B.x, z1: B.z };
      });
    };
    // La coloca dentro de su pared (con marco de puerta) o de su marco de pared
    ud.ponerEn = function (pared) {
      var i = pared.userData.info && pared.userData.info();
      if (!i || i.tipo !== t.marco || !!i.curva !== curva) return false;
      raiz.position.copy(pared.position); raiz.rotation.y = pared.rotation.y;
      return true;
    };
    ud.animar = function (tiempo, dt) {
      if (avance !== (abierta ? 1 : 0)) { avance = lim(avance + (abierta ? 1 : -1) * dt / 0.7); ud.avance = avance; girar(); }
      if (espera >= 0) { espera -= dt; if (espera < 0) ud.ponerNivel(pendiente); }
      if (reloj < 2) { reloj += dt; ponerPartes(); }
      nubes.forEach(function (q) {
        if (q.edad > 1) { q.s.visible = false; return; }
        q.edad += dt; if (q.edad < 0) return;
        var p = q.s.position, freno = Math.exp(-dt * 3);
        p.set(p.x + q.v[0] * dt, p.y + q.v[1] * dt, p.z + q.v[2] * dt); q.v = [q.v[0] * freno, q.v[1] * freno, q.v[2] * freno];
        var e = lim(q.edad), tam = (nivel === 4 ? 0.2 : 0.3) + e * 0.5; q.s.scale.set(tam, tam, 1); q.s.visible = true;
        q.s.material.opacity = 0.55 * suave(0, 0.1, e) * (1 - e);
      });
      if (nivel === 4) { var m = materialesPuerta(4); m.luz.emissiveIntensity = 1.5 + Math.sin(tiempo * 2.4) * 0.45; m.brillo.emissiveIntensity = 0.8 + Math.sin(tiempo * 2.4 + 1.6) * 0.3; }
      verTexto -= dt;
      var op = lim(verTexto * 2); letrero.visible = op > 0.01 && ud.verLetrero; letrero.material.opacity = op;
    };
    ud.abierta = false; ud.avance = 0; ud.verLetrero = true; ud.letrero = letrero;
    ud.ponerNivel(nivelInicial || 0, true);
    return raiz;
  }

  /* ================= Registro en el visor ================= */
  [['puerta', '🚪 Puerta', 'simple', false], ['puerta_curva', '◗ Puerta curva', 'simple', true], ['puerta_dos_hojas', '🚪🚪 Doble', 'doble', false],
   ['puerta_curva_dos_hojas', '◗ Doble curva', 'doble', true], ['porton', '⛩ Portón doble', 'porton', false]].forEach(function (d) {
    window.Visor.registrar({ id: d[0], nombre: d[1], crear: function () { return crearPuerta(d[2], d[3], 0); }, accion: '⬆️ Mejorar',
      botones: [{ texto: '🚪 Abrir', metodo: 'puerta' }, { texto: '🔊 Sonido', metodo: 'sonido' }], radio: d[2] === 'porton' ? 2.1 : 1.8, centro: 0.6, tam: 3.2, mosaico: 3 });
  });
  })();
})();
