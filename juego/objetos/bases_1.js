/* Bases (cimientos) para construir: cuadrada, triangular y curva de 90 grados, con 5 niveles de mejora.
   Modelos, texturas, animaciones y sonidos 100% por código. Hecho para Three.js r128.
   Lado de 3 unidades y 0.5 de alto. La parte de abajo queda 0.575 por debajo del origen.

   En tu juego, con base = (objeto creado con id base_cuadrada, base_triangulo o base_curva):
     base.userData.animar(t, dt)          llamar en cada cuadro
     base.userData.mejorar()              sube un nivel (false si ya está al máximo)
     base.userData.ponerNivel(n, true)    0 madera fina, 1 tablas, 2 piedra, 3 metal, 4 nave (true = sin animación)
     base.userData.info()                 { forma, nivel, nombre, vida }
     base.userData.pegarA(otra, i, j)     la encaja en el lado i de otra base usando su lado j
     base.userData.enganches              centro y dirección de cada lado recto
     base.userData.verLetrero             false para ocultar el nombre del nivel */
(function () {
  var T = window.THREE;
  var N = 512;              // resolución de las texturas (potencia de 2)
  var cache = {};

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
      var dano = fbm(wu, wv, 5, 5, 5954), fino = fbm(u, v, 64, 3, 5955), sol = fbm(u, v, 3, 4, 5956);
      var oxido = suave(0.635, 0.66, dano), halo = suave(0.54, 0.645, dano), luz = (sol - 0.5) * 50 + (fino - 0.5) * 18;
      d.C[i * 3] = 176 + luz; d.C[i * 3 + 1] = 178 + luz; d.C[i * 3 + 2] = 176 + luz;
      pintar(d, i, 140, 96, 62, halo * (1 - oxido) * 0.5);
      var tono = fbm(u, v, 22, 3, 5957);
      pintar(d, i, mez(70, 160, tono) + (fino - 0.5) * 50, mez(40, 84, tono) + (fino - 0.5) * 30, mez(26, 38, tono), oxido);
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

  /* =====================================================================
     GEOMETRÍA DE LAS FORMAS  (el plano del piso es XZ)
     ===================================================================== */
  var LADO = 3, ALTO = 0.5, Y0 = SUELO, YT = SUELO + ALTO;     // lado de 3 unidades (3 metros) y medio metro de alto

  // Cada forma es una lista de lados; cada lado es una línea de puntos [x, z], en sentido antihorario visto desde arriba
  function definirForma(nombre) {
    var m = LADO / 2, a = LADO * 0.288675;                      // a = distancia del centro a cada lado del triángulo
    if (nombre === 'cuadrada') return { lados: [[[-m, m], [m, m]], [[m, m], [m, -m]], [[m, -m], [-m, -m]], [[-m, -m], [-m, m]]], rectos: [0, 1, 2, 3] };
    if (nombre === 'triangulo') return { lados: [[[-m, a], [m, a]], [[m, a], [0, -2 * a]], [[0, -2 * a], [-m, a]]], rectos: [0, 1, 2] };
    var arco = [];                                              // curva: un cuarto de círculo de radio 3
    for (var i = 0; i <= 18; i++) { var f = (1 - i / 18) * Math.PI / 2; arco.push([-m + Math.cos(f) * LADO, -m + Math.sin(f) * LADO]); }
    return { lados: [[[m, -m], [-m, -m]], [[-m, -m], [-m, m]], arco], rectos: [0, 1] };
  }
  function largoDe(linea) { var s = 0; for (var i = 1; i < linea.length; i++) s += Math.hypot(linea[i][0] - linea[i - 1][0], linea[i][1] - linea[i - 1][1]); return s; }
  // Punto a una fracción t de un lado, con su dirección, su normal hacia afuera y el giro que alinea una pieza con él
  function enLado(linea, t, adentro) {
    var resto = lim(t) * largoDe(linea), i = 1, l;
    for (;; i++) { l = Math.hypot(linea[i][0] - linea[i - 1][0], linea[i][1] - linea[i - 1][1]); if (resto <= l || i === linea.length - 1) break; resto -= l; }
    var p = linea[i - 1], q = linea[i], f = lim(resto / l), tx = (q[0] - p[0]) / l, tz = (q[1] - p[1]) / l, d = adentro || 0;
    return { x: mez(p[0], q[0], f) + tz * d, z: mez(p[1], q[1], f) - tx * d, tx: tx, tz: tz, nx: -tz, nz: tx, giro: Math.atan2(-tz, tx) };
  }
  function contorno(forma) { var p = []; forma.lados.forEach(function (l) { for (var i = 0; i < l.length - 1; i++) p.push(l[i]); }); return p; }
  // Corta un polígono convexo dejando la parte donde a·x + b·z <= c
  function cortar(poli, a, b, c) {
    var r = [];
    for (var i = 0; i < poli.length; i++) {
      var p = poli[i], q = poli[(i + 1) % poli.length], dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
      if (dp <= 0) r.push(p);
      if (dp * dq < 0) { var f = dp / (dp - dq); r.push([mez(p[0], q[0], f), mez(p[1], q[1], f)]); }
    }
    return r;
  }
  function achicar(poli, d) {
    var r = poli;
    for (var i = 0; i < poli.length; i++) {
      var p = poli[i], q = poli[(i + 1) % poli.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1e-5) continue;
      var nx = -(q[1] - p[1]) / l, nz = (q[0] - p[0]) / l;
      r = cortar(r, nx, nz, nx * p[0] + nz * p[1] - d);
    }
    return r;
  }
  // Mueve cada vértice hacia adentro conservando la cantidad de puntos (para perfiles alrededor del borde)
  function desplazar(poli, d) {
    var n = poli.length;
    return poli.map(function (p, i) {
      function normal(a, b) { var l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; }
      var m = normal(poli[(i + n - 1) % n], p), s = normal(p, poli[(i + 1) % n]), k = d / (1 + m[0] * s[0] + m[1] * s[1]);
      return [p[0] - (m[0] + s[0]) * k, p[1] - (m[1] + s[1]) * k];
    });
  }
  function centroDe(poli) { var x = 0, z = 0; poli.forEach(function (p) { x += p[0]; z += p[1]; }); return [x / poli.length, z / poli.length]; }
  // Une anillos [puntos, altura] formando paredes; con "tapas" cierra arriba y abajo
  function anillos(lista, tapas, esc, aLoLargoX) {
    var V = [], F = [], uvc = [], n = lista[0][0].length, i, k;
    lista.forEach(function (a) { a[0].forEach(function (p) { V.push([p[0], a[1], p[1]]); }); });
    function cara(a, b, c, uv) { F.push([a, b, c]); uvc.push(uv); }
    for (k = 0; k < lista.length - 1; k++) {
      var recorrido = 0;
      for (i = 0; i < n; i++) {
        var j = (i + 1) % n, a = k * n + i, b = k * n + j, c = a + n, d = b + n;
        var l = Math.hypot(V[b][0] - V[a][0], V[b][2] - V[a][2]), u0 = recorrido * esc, u1 = (recorrido + l) * esc; recorrido += l;
        var va = (V[a][1] + Math.hypot(V[a][0], V[a][2]) * 0.3) * esc, vc = (V[c][1] + Math.hypot(V[c][0], V[c][2]) * 0.3) * esc;
        cara(a, b, d, [[u0, va], [u1, va], [u1, vc]]); cara(a, d, c, [[u0, va], [u1, vc], [u0, vc]]);
      }
    }
    if (tapas) [[0, false], [lista.length - 1, true]].forEach(function (t) {
      var base = t[0] * n, m = centroDe(lista[t[0]][0]), ic = V.push([m[0], lista[t[0]][1], m[1]]) - 1;
      function uv(q) { return aLoLargoX ? [V[q][2] * esc + (aLoLargoX.u || 0), V[q][0] * esc + (aLoLargoX.v || 0)] : [V[q][0] * esc, V[q][2] * esc]; }
      for (i = 0; i < n; i++) {
        var p = base + i, s = base + (i + 1) % n;
        if (t[1]) cara(ic, p, s, [uv(ic), uv(p), uv(s)]); else cara(ic, s, p, [uv(ic), uv(s), uv(p)]);
      }
    });
    return { V: V, F: F, uvc: uvc };
  }
  // Losa con el canto superior biselado
  function losa(poli, y0, y1, bisel, esc, aLoLargoX) {
    var lista = [[poli, y0], [poli, y1 - bisel]];
    if (bisel) lista.push([desplazar(poli, bisel), y1]); else lista[1] = [poli, y1];
    return anillos(lista, true, esc || 1, aLoLargoX);
  }
  function limpiar(poli) {          // quita puntos casi repetidos
    return poli.filter(function (p, i) { var q = poli[(i + 1) % poli.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.025; });
  }
  // Reparte un polígono en celdas alrededor de unas semillas (losas de piedra, baldosas)
  function celdasEn(poli, semillas, junta) {
    return semillas.map(function (s) {
      var c = poli;
      semillas.forEach(function (o) {
        if (o === s || !c.length) return;
        c = cortar(c, o[0] - s[0], o[1] - s[1], (o[0] * o[0] + o[1] * o[1] - s[0] * s[0] - s[1] * s[1]) / 2);
      });
      return c.length > 2 ? limpiar(achicar(limpiar(c), junta)) : [];
    }).filter(function (c) {
      if (c.length < 3) return false;
      var area = 0; c.forEach(function (p, i) { var q = c[(i + 1) % c.length]; area += p[0] * q[1] - q[0] * p[1]; });
      return Math.abs(area) > 0.05;
    });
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
  function bloque(largo, alto, fondo, radio, en, golpe, semilla) {   // ladrillo orientado a lo largo de un lado
    var r = azar(semilla || 1), mapa = {};
    var m = ladrillo(largo, alto, fondo, radio, golpe ? function (s) {
      var k = s[0].toFixed(3) + s[1].toFixed(3) + s[2].toFixed(3), j = mapa[k] || (mapa[k] = [r() - 0.5, r() - 0.5, r() - 0.5]);
      s[0] += j[0] * golpe; s[1] += j[1] * golpe; s[2] += j[2] * golpe;
    } : undefined, golpe > 0.012 ? 0.17 : 0.45);
    return mover(m, [en.x, en.y, en.z], [0, en.giro || 0, 0]);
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

  /* =====================================================================
     NIVELES  (cada uno reparte sus piezas en: armazón, paredes y piso)
     ===================================================================== */
  var NIVELES = [
    { nombre: 'Madera fina', vida: 10, golpe: 'madera' }, { nombre: 'Tablas', vida: 250, golpe: 'madera' },
    { nombre: 'Piedra', vida: 500, golpe: 'piedra' }, { nombre: 'Metal', vida: 1000, golpe: 'metal' },
    { nombre: 'Nave espacial', vida: 2000, golpe: 'nave' }
  ];
  function esArco(linea) { return linea.length > 2; }

  var CONSTRUIR = [
    /* 0) MADERA FINA: ramas amarradas con cuerda */
    function (f, P) {
      var r = azar(7001), borde = contorno(f);
      function j(k) { return (r() - 0.5) * k; }
      f.lados.forEach(function (l, n) {
        var cortes = esArco(l) ? [0, 1 / 3, 2 / 3, 1] : [0, 0.5, 1];
        var postes = cortes.map(function (t) { return enLado(l, mez(0.035, 0.965, t), 0.09); });
        postes.forEach(function (p, k) {
          P(0, 'corteza', palo([[p.x + j(0.02), Y0, p.z + j(0.02)], [p.x + j(0.03), Y0 + ALTO * 0.5, p.z + j(0.03)], [p.x, YT + 0.015, p.z]], 0.068, k + n * 5, 8));
          [Y0 + 0.075, YT - 0.14].forEach(function (y) { P(0, 'cuerda', mover(amarre(y, y + 0.075, 0.08), [p.x, 0, p.z])); });
        });
        [[YT - 0.15, 0.052], [Y0 + 0.07, 0.06]].forEach(function (h, k) {
          var pts = [];
          for (var i = 0; i <= (esArco(l) ? 10 : 3); i++) { var q = enLado(l, i / (esArco(l) ? 10 : 3), 0.065); pts.push([q.x + j(0.02), h[0] + j(0.025), q.z + j(0.02)]); }
          P(0, 'corteza', palo(pts, h[1], n * 3 + k));
        });
        for (var k = 0; k < postes.length - 1; k++) {                // riostras en cruz
          var a = postes[k], b = postes[k + 1];
          P(1, 'clara', palo([[a.x, Y0 + 0.1, a.z], [(a.x + b.x) / 2 - (a.z - b.z) * j(0.02), Y0 + ALTO * 0.45, (a.z + b.z) / 2], [b.x, YT - 0.16, b.z]], 0.033, k, 5));
          P(1, 'corteza', palo([[a.x, YT - 0.17, a.z], [(a.x + b.x) / 2, Y0 + ALTO * 0.47, (a.z + b.z) / 2], [b.x, Y0 + 0.11, b.z]], 0.029, k + 3, 5));
          P(1, 'cuerda', mover(aro(0.05, 0.012, 10, 4), [(a.x + b.x) / 2, Y0 + ALTO * 0.46, (a.z + b.z) / 2], [0, postes[k].giro, 0]));
        }
      });
      var dentro = achicar(borde, 0.05), zs = dentro.map(function (p) { return p[1]; }), z0 = Math.min.apply(null, zs), z1 = Math.max.apply(null, zs);
      var n = Math.round((z1 - z0) / 0.118);
      for (var i = 0; i < n; i++) {                                 // piso de ramas juntas
        var z = z0 + (i + 0.5) * (z1 - z0) / n, tira = cortar(cortar(dentro, 0, 1, z + 0.004), 0, -1, -z + 0.004);
        if (tira.length < 3) continue;
        var xs = tira.map(function (p) { return p[0]; }), a = Math.min.apply(null, xs) + j(0.05), b = Math.max.apply(null, xs) + j(0.05);
        if (b - a < 0.15) continue;
        P(2, i % 3 ? 'clara' : 'corteza', palo([[a, YT - 0.058 + j(0.012), z], [mez(a, b, 0.35), YT - 0.058 + j(0.016), z + j(0.02)], [mez(a, b, 0.7), YT - 0.058 + j(0.016), z + j(0.02)], [b, YT - 0.058 + j(0.012), z]], 0.056, i, 6));
      }
      var c = centroDe(borde);
      [-0.62, 0.05, 0.68].forEach(function (dx, k) {                // travesaños y amarres del piso
        var x = c[0] + dx, t = cortar(cortar(achicar(borde, 0.1), 1, 0, x + 0.01), -1, 0, -x + 0.01);
        if (t.length < 3) return;
        var q = t.map(function (p) { return p[1]; }), a = Math.min.apply(null, q), b = Math.max.apply(null, q);
        P(0, 'corteza', palo([[x, YT - 0.15, a], [x + j(0.03), YT - 0.15, (a + b) / 2], [x, YT - 0.15, b]], 0.044, k));
        for (var z = a + 0.18; z < b - 0.1; z += 0.62) P(2, 'cuerda', mover(caja(0.03, 0.012, 0.15, 0.006), [x, YT - 0.0015, z], [0, 0.5 * (k - 1) + j(0.3), 0]));
      });
    },

    /* 1) TABLAS: vigas escuadradas, paredes y piso de tablones clavados */
    function (f, P) {
      var r = azar(7101), borde = contorno(f);
      P(0, 'sombra', losa(achicar(borde, 0.14), Y0 + 0.02, YT - 0.075, 0, 1));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), tr = esArco(l) ? 9 : 1;
        for (var i = 0; i < tr; i++) {
          var q = enLado(l, (i + 0.5) / tr, 0.075);
          [[Y0 + 0.055, 0.11], [YT - 0.095, 0.085]].forEach(function (h) {
            q.y = h[0]; P(0, 'viga', bloque(L / tr - (esArco(l) ? 0.006 : 0.17), h[1], 0.13, 0.018, q, 0.008, n * 20 + i));
          });
        }
        var tablas = Math.round(L / 0.235);
        for (var k = 0; k < tablas; k++) {
          var p = enLado(l, (k + 0.5) / tablas, 0.1 + r() * 0.012); p.y = Y0 + ALTO * 0.47;
          P(1, k % 3 ? 'tabla' : 'tablaB', bloque(L / tablas - 0.022, ALTO - 0.15, 0.045, 0.012, p, 0.007, n * 100 + k));
          var c = enLado(l, (k + 0.5) / tablas, 0.071);
          [Y0 + 0.15, YT - 0.175].forEach(function (y) { P(1, 'clavo', mover(remache(0.016, 0.014), [c.x, y, c.z], [-Math.PI / 2, p.giro, 0])); });
        }
        [0, esArco(l) ? 0.5 : null].forEach(function (t) {           // postes de esquina
          if (t === null) return;
          var e = enLado(l, t === 0 ? 0 : t, t === 0 ? 0.001 : 0.08), x = e.x, z = e.z;
          if (t === 0) { var c0 = centroDe(borde), d = Math.hypot(c0[0] - x, c0[1] - z); x += (c0[0] - x) / d * 0.17; z += (c0[1] - z) / d * 0.17; }
          P(0, 'viga', bloque(0.19, ALTO - 0.012, 0.19, 0.025, { x: x, y: Y0 + (ALTO - 0.012) / 2, z: z, giro: e.giro }, 0.008, n + 40));
          [[-0.045, -0.04], [0.045, 0.04]].forEach(function (o) { P(0, 'clavo', mover(remache(0.019, 0.012), [x + o[0], YT - 0.008, z + o[1]])); });
        });
      });
      var dentro = achicar(borde, 0.012), zs = dentro.map(function (p) { return p[1]; }), z0 = Math.min.apply(null, zs), z1 = Math.max.apply(null, zs);
      var n = Math.round((z1 - z0) / 0.29);
      for (var i = 0; i < n; i++) {
        var a = z0 + i * (z1 - z0) / n + 0.011, b = z0 + (i + 1) * (z1 - z0) / n - 0.011;
        var tira = limpiar(cortar(cortar(dentro, 0, 1, b), 0, -1, -a));
        if (tira.length < 3) continue;
        var todas = tira.map(function (p) { return p[0]; }), x0 = Math.min.apply(null, todas), x1 = Math.max.apply(null, todas);
        var trozos = [tira];
        if (x1 - x0 > 1.5) {                                        // empalme entre dos tablones
          var xc = mez(x0, x1, 0.3 + r() * 0.4);
          trozos = [cortar(tira, 1, 0, xc - 0.007), cortar(tira, -1, 0, -xc - 0.007)];
        }
        trozos.forEach(function (trozo, k) {
          var tabla_ = limpiar(trozo); if (tabla_.length < 3) return;
          P(2, ['tabla', 'tablaB', 'tablaC'][(i * 2 + k) % 3], losa(tabla_, YT - 0.075, YT - r() * 0.008, 0.008, 1.1, { u: r(), v: r() }));
          var junto = achicar(tabla_, 0.045);
          if (junto.length < 3) return;
          var xs = junto.map(function (p) { return p[0]; }), m = (a + b) / 2;
          [Math.min.apply(null, xs) + 0.03, Math.max.apply(null, xs) - 0.03].forEach(function (x) {
            [-0.06, 0.06].forEach(function (dz) { P(2, 'clavo', mover(remache(0.016, 0.012), [x, YT - 0.004, m + dz])); });
          });
        });
      }
    },

    /* 2) PIEDRA: sillares con argamasa y losas irregulares */
    function (f, P) {
      var r = azar(7201), borde = contorno(f);
      P(0, 'argamasa', losa(achicar(borde, 0.09), Y0, YT - 0.045, 0, 1.2));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l);
        [[Y0, 0.215, 0], [Y0 + 0.225, 0.185, 0.5]].forEach(function (h, fila) {
          var t = 0, k = 0;
          while (t < L - 0.05) {
            var a = (k === 0 && h[2] ? 0.24 : 0.36 + r() * 0.26); if (esArco(l)) a *= 0.72;
            if (L - t - a < 0.2) a = L - t;
            var q = enLado(l, (t + a / 2) / L, 0.105 + r() * 0.022); q.y = h[0] + h[1] / 2;
            P(1, (k + fila) % 3 ? 'piedra' : 'piedraB', bloque(a - 0.016, h[1] - 0.008, 0.19, 0.035, q, 0.022, n * 50 + fila * 25 + k));
            t += a; k++;
          }
        });
        var piezas = Math.max(2, Math.round(L / (esArco(l) ? 0.45 : 0.72)));
        for (var i = 0; i < piezas; i++) {                          // remate superior
          var c = enLado(l, (i + 0.5) / piezas, 0.135); c.y = YT - 0.047;
          P(1, i % 2 ? 'piedraB' : 'piedra', bloque(L / piezas - 0.018, 0.09, 0.25, 0.025, c, 0.014, n * 70 + i));
        }
        var e = enLado(l, 0, 0), c0 = centroDe(borde), d = Math.hypot(c0[0] - e.x, c0[1] - e.z), x = e.x + (c0[0] - e.x) / d * 0.22, z = e.z + (c0[1] - e.z) / d * 0.22;
        P(0, 'piedraB', bloque(0.25, ALTO + 0.004, 0.25, 0.05, { x: x, y: Y0 + (ALTO + 0.004) / 2, z: z, giro: e.giro }, 0.018, n + 90));
      });
      var dentro = achicar(borde, 0.255), semillas = [];
      for (var i = -3; i <= 3; i++) for (var k = -3; k <= 3; k++) {
        var s = [i * 0.62 + (k % 2) * 0.2 + (r() - 0.5) * 0.3, k * 0.6 + (r() - 0.5) * 0.3];
        if (achicarContiene(dentro, s, 0.06)) semillas.push(s);
      }
      celdasEn(dentro, semillas, 0.012).forEach(function (c, i) {
        P(2, i % 3 === 0 ? 'piedraB' : 'piedra', losa(c, YT - 0.085, YT - 0.002 - r() * 0.014, 0.022, 1.15));
      });
    },

    /* 3) METAL: armazón de vigas, chapa ondulada y piso antideslizante */
    function (f, P) {
      var borde = contorno(f), r = azar(7301);
      P(0, 'sombra', losa(achicar(borde, 0.15), Y0 + 0.02, YT - 0.05, 0, 1));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), tr = esArco(l) ? 12 : 1;
        for (var i = 0; i < tr; i++) {
          var q = enLado(l, (i + 0.5) / tr, 0.06);
          [[Y0 + 0.045, 0.09], [YT - 0.05, 0.085]].forEach(function (h) {
            q.y = h[0]; P(0, 'viga', bloque(L / tr + (esArco(l) ? 0.012 : -0.12), h[1], 0.12, 0.012, q));
          });
        }
        var ondas = Math.round(L / 0.17), pasos = ondas * 6, abajo = [], arriba = [], fondoA = [], fondoB = [];
        var V = [], F = [], uvc = [];
        for (var k = 0; k <= pasos; k++) {                          // chapa ondulada
          var t = mez(0.025, 0.975, k / pasos), p = enLado(l, t, 0.085 + Math.sin(k / 6 * 6.2832) * 0.022);
          V.push([p.x, Y0 + 0.085, p.z], [p.x, YT - 0.085, p.z]);
          if (k) { var a = (k - 1) * 2, u0 = (k - 1) / pasos * L * 0.8, u1 = k / pasos * L * 0.8;
            F.push([a, a + 2, a + 3], [a, a + 3, a + 1]);
            uvc.push([[u0, 0], [u1, 0], [u1, 0.4]], [[u0, 0], [u1, 0.4], [u0, 0.4]]); }
        }
        P(1, n % 2 ? 'chapaB' : 'chapaPintada', { V: V, F: F, uvc: uvc });
        var cuantos = Math.max(3, Math.round(L / 0.36));
        for (var m = 0; m < cuantos; m++) {                         // remaches
          var c = enLado(l, (m + 0.5) / cuantos, -0.002);
          [Y0 + 0.045, YT - 0.05].forEach(function (y) { P(0, 'perno', mover(remache(0.021, 0.016), [c.x, y, c.z], [-Math.PI / 2, c.giro, 0])); });
        }
        var medio = enLado(l, 0.5, 0.045); medio.y = Y0 + ALTO * 0.5;
        P(1, 'viga', bloque(0.11, ALTO - 0.1, 0.055, 0.012, medio));
        var e = enLado(l, 0, 0), c0 = centroDe(borde), d = Math.hypot(c0[0] - e.x, c0[1] - e.z), x = e.x + (c0[0] - e.x) / d * 0.2, z = e.z + (c0[1] - e.z) / d * 0.2;
        P(0, 'viga', bloque(0.23, ALTO + 0.008, 0.23, 0.03, { x: x, y: Y0 + (ALTO + 0.008) / 2, z: z, giro: e.giro }));
        P(0, 'perno', disco(x, YT + 0.014, z, 0.05, 0.022, 6));
      });
      var dentro = achicar(borde, 0.11), c = centroDe(borde);
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s, i) {
        var parte = limpiar(cortar(cortar(dentro, -s[0], 0, -s[0] * c[0] - 0.008), 0, -s[1], -s[1] * c[1] - 0.008));
        if (parte.length < 3) return;
        P(2, 'diamante', losa(parte, YT - 0.055, YT - 0.006 - (i % 2) * 0.004, 0.009, 0.7, { u: i * 0.37, v: i * 0.61 }));
        var orilla = limpiar(achicar(parte, 0.07)); if (orilla.length < 3) return;
        var total = largoDe(orilla.concat([orilla[0]])), n = Math.max(4, Math.round(total / 0.42));
        for (var k = 0; k < n; k++) { var q = enLado(orilla.concat([orilla[0]]), (k + 0.5) / n, 0); P(2, 'perno', mover(remache(0.024, 0.016), [q.x, YT - 0.004, q.z])); }
      });
    },

    /* 4) NAVE ESPACIAL: casco biselado, luces y baldosas hexagonales */
    function (f, P) {
      var borde = contorno(f);
      function a(d, y) { return [desplazar(borde, d), y]; }
      P(0, 'casco', anillos([a(0.14, Y0), a(0.015, Y0 + 0.085), a(0.015, Y0 + 0.175), a(0.085, Y0 + 0.205), a(0.085, Y0 + 0.295), a(0.012, Y0 + 0.33), a(0.012, YT - 0.075), a(0.065, YT - 0.012)], false, 1.1));
      P(1, 'luz', anillos([a(0.078, Y0 + 0.228), a(0.074, Y0 + 0.25), a(0.078, Y0 + 0.272)], false, 1));
      P(2, 'placa', anillos([a(0.065, YT - 0.012), a(0.082, YT), a(0.2, YT), a(0.215, YT - 0.014), a(0.215, YT - 0.07)], false, 1.1));
      P(0, 'brillo', losa(achicar(borde, 0.205), YT - 0.1, YT - 0.05, 0, 1));        // la luz que se ve entre las baldosas
      P(0, 'casco', losa(achicar(borde, 0.15), Y0, YT - 0.1, 0, 1));
      f.lados.forEach(function (l) {
        var L = largoDe(l), n = esArco(l) ? 7 : 4;
        for (var k = 1; k < n; k++) {                               // nervios del casco
          var q = enLado(l, k / n, 0.045); q.y = Y0 + 0.25;
          P(1, 'placa', bloque(0.075, 0.19, 0.085, 0.018, q));
          var o = enLado(l, k / n, 0.001);
          P(1, 'luz', mover(caja(0.026, 0.07, 0.006, 0.002), [o.x, Y0 + 0.25, o.z], [0, o.giro, 0]));
        }
        for (var m = 0; m < (esArco(l) ? 8 : 5); m++) {             // luces de posición sobre el borde
          var t = enLado(l, (m + 0.5) / (esArco(l) ? 8 : 5), 0.14);
          P(2, 'luz', mover(caja(0.16, 0.008, 0.022, 0.003), [t.x, YT + 0.001, t.z], [0, t.giro, 0]));
        }
        var e = enLado(l, 0, 0), c0 = centroDe(borde), d = Math.hypot(c0[0] - e.x, c0[1] - e.z), x = e.x + (c0[0] - e.x) / d * 0.23, z = e.z + (c0[1] - e.z) / d * 0.23;
        P(0, 'casco', mover(torno([[0.0001, 0], [0.15, 0], [0.165, 0.04], [0.165, ALTO - 0.04], [0.135, ALTO + 0.012], [0.0001, ALTO + 0.012]], 6), [x, Y0, z]));
        P(2, 'luz', mover(aro(0.078, 0.012, 24, 6), [x, YT + 0.016, z], [Math.PI / 2, 0, 0]));
        P(2, 'placa', disco(x, YT + 0.018, z, 0.048, 0.016, 6));
      });
      var dentro = achicar(borde, 0.235), c = centroDe(borde), semillas = [], paso = 0.56;
      for (var i = -5; i <= 5; i++) for (var k = -5; k <= 5; k++) {
        var s = [c[0] + (i + (Math.abs(k) % 2) * 0.5) * paso, c[1] + k * paso * 0.866];
        if (achicarContiene(dentro, s, -0.16)) semillas.push(s);
      }
      var oscuras = azar(7405);                                       // unas pocas baldosas más oscuras, salteadas
      celdasEn(dentro, semillas, 0.011).forEach(function (h) { P(2, oscuras() < 0.13 ? 'casco' : 'placa', losa(h, YT - 0.065, YT - 0.002, 0.016, 1.3)); });
      P(2, 'casco', disco(c[0], YT + 0.004, c[1], 0.34, 0.022, 28));                  // emblema central
      P(2, 'luz', mover(aro(0.27, 0.014, 40, 6), [c[0], YT + 0.016, c[1]], [Math.PI / 2, 0, 0]));
      P(2, 'luz', mover(aro(0.11, 0.01, 28, 6), [c[0], YT + 0.016, c[1]], [Math.PI / 2, 0, 0]));
      for (var g = 0; g < 3; g++) { var an = g * 2.0944; P(2, 'luz', mover(caja(0.13, 0.007, 0.022, 0.003), [c[0] + Math.cos(an) * 0.185, YT + 0.017, c[1] - Math.sin(an) * 0.185], [0, an, 0])); }
    }
  ];
  function achicarContiene(poli, s, margen) {   // ¿el punto está dentro, con ese margen?
    return poli.every(function (p, i) {
      var q = poli[(i + 1) % poli.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1e-5) return true;
      return (-(q[1] - p[1]) * (s[0] - p[0]) + (q[0] - p[0]) * (s[1] - p[1])) / l <= -margen;
    });
  }

  /* =====================================================================
     MATERIALES Y PIEZAS GUARDADAS (se comparten entre todas las bases)
     ===================================================================== */
  function emisivo(r, g, b, fuerza) {
    return new T.MeshStandardMaterial({ color: new T.Color(0.01, 0.02, 0.025), emissive: new T.Color(r, g, b), emissiveIntensity: fuerza, roughness: 0.4, metalness: 0, vertexColors: true, side: T.DoubleSide });
  }
  function materialesNivel(n) {
    if (cache['mats' + n]) return cache['mats' + n];
    var m, madera = function (r, g, b) { return material(guardada('madera', 512, texturaMadera), new T.Color(r, g, b), 0.3); };
    if (n === 0) m = { clara: madera(1.08, 0.98, 0.8), corteza: madera(0.62, 0.48, 0.36), cuerda: material(guardada('cuerda', 256, texturaCuerda), null, 0.25) };
    else if (n === 1) {
      var tabla = guardada('tabla', 512, texturaTabla), t = function (r, g, b) { return material(tabla, new T.Color(r, g, b), 0.3); };
      m = { tabla: t(0.95, 0.9, 0.82), tablaB: t(0.7, 0.62, 0.54), tablaC: t(0.82, 0.8, 0.76), viga: t(0.46, 0.37, 0.29), sombra: liso('#1c130b', 0.95), clavo: material(guardada('forja', 512, texturaForja), new T.Color(0.55, 0.52, 0.5), 0.6) };
    } else if (n === 2) {
      var p = guardada('piedra', 512, texturaPiedra);
      m = { piedra: material(p, new T.Color(0.82, 0.8, 0.76), 0.3), piedraB: material(p, new T.Color(0.62, 0.6, 0.57), 0.3), argamasa: material(p, new T.Color(0.34, 0.3, 0.25), 0.15) };
    } else if (n === 3) {
      var pint = guardada('chapa', 512, texturaChapa);
      m = { diamante: material(guardada('diamante', 512, texturaDiamante)), chapaPintada: material(pint, new T.Color(0.26, 0.38, 0.47), 0.8), chapaB: material(pint, new T.Color(0.44, 0.43, 0.4), 0.8),
        viga: material(pint, new T.Color(0.2, 0.205, 0.22), 1.0), perno: material(guardada('acero', 256, texturaAcero), new T.Color(0.62, 0.6, 0.56), 0.9), sombra: liso('#0d0e10', 0.9) };
      m.chapaPintada.side = m.chapaB.side = T.DoubleSide;
    } else {
      var nave = guardada('nave', 512, texturaNave);
      m = { casco: material(nave, new T.Color(0.24, 0.27, 0.34), 1.0), placa: material(nave, new T.Color(0.66, 0.72, 0.82), 1.05), luz: emisivo(0.08, 0.75, 1, 1.7), brillo: emisivo(0.03, 0.4, 0.7, 0.9) };
      m.casco.side = T.DoubleSide;
    }
    return (cache['mats' + n] = m);
  }
  // Construye una sola vez la geometría de cada forma y nivel
  function geometrias(nombre, n) {
    var clave = nombre + n;
    if (cache[clave]) return cache[clave];
    var grupos = [{}, {}, {}];
    CONSTRUIR[n](definirForma(nombre), function (g, mat, pieza) { (grupos[g][mat] || (grupos[g][mat] = [])).push(pieza); });
    return (cache[clave] = grupos.map(function (g) { return Object.keys(g).map(function (mat) { return { mat: mat, geo: unir(g[mat], 1.15) }; }); }));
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

  /* =====================================================================
     LA BASE
     ===================================================================== */
  var NOMBRES = { cuadrada: 'cuadrada', triangulo: 'triangular', curva: 'curva' };
  function crearBase(nombre, nivelInicial) {
    var forma = definirForma(nombre), raiz = new T.Group(), modelo = new T.Group(), ud = raiz.userData; raiz.add(modelo);
    var partes = [new T.Group(), new T.Group(), new T.Group()]; partes.forEach(function (p) { modelo.add(p); });
    var nivel = -1, reloj = 9, espera = -1, pendiente = 0, pulsos = [];

    var cartel = document.createElement('canvas'); cartel.width = 256; cartel.height = 64;
    var texto = new T.CanvasTexture(cartel); texto.encoding = T.sRGBEncoding;
    var letrero = new T.Sprite(new T.SpriteMaterial({ map: texto, transparent: true, depthWrite: false, depthTest: false }));
    letrero.scale.set(1.5, 0.375, 1); letrero.position.set(0, YT + 0.85, 0); letrero.renderOrder = 5; raiz.add(letrero);
    var verTexto = 0;
    function escribir() {
      var g = cartel.getContext('2d'); g.clearRect(0, 0, 256, 64);
      g.fillStyle = 'rgba(14,18,22,0.76)'; g.fillRect(6, 6, 244, 52);
      g.fillStyle = nivel === 4 ? '#7fe4ff' : '#f1ead2'; g.font = 'bold 26px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(NIVELES[nivel].nombre, 128, 33); texto.needsUpdate = true; verTexto = 2.8;
    }

    var nubes = [];
    for (var i = 0; i < 14; i++) {
      var s = new T.Sprite(new T.SpriteMaterial({ map: texturaPolvo(), transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; raiz.add(s); nubes.push({ s: s, v: [0, 0, 0], edad: 9 });
    }
    function polvareda() {
      var azul = nivel === 4;
      nubes.forEach(function (q, i) {
        var l = forma.lados[i % forma.lados.length], p = enLado(l, ((i * 0.377) % 1), -0.05);
        q.s.position.set(p.x, azul ? YT : Y0 + 0.14, p.z); q.edad = -Math.random() * 0.15;
        q.v = [p.nx * (0.5 + Math.random() * 0.5), azul ? 0.9 : 0.25, p.nz * (0.5 + Math.random() * 0.5)];
        if (azul) q.s.material.color.set(0x49d8ff); else q.s.material.color.set(nivel >= 2 ? 0xa8a294 : 0xb99b72);
      });
    }

    function construir(n) {
      var G = geometrias(nombre, n), mats = materialesNivel(n);
      partes.forEach(function (grupo, k) {
        grupo.children.slice().forEach(function (m) { grupo.remove(m); });
        G[k].forEach(function (d) { grupo.add(malla(d.geo, mats[d.mat])); });
      });
      pulsos.forEach(function (p) { raiz.remove(p.m); }); pulsos = [];
      if (n === 4) {                                    // dos destellos que recorren la franja de luz
        cache.geoPulso || (cache.geoPulso = unir([caja(0.24, 0.05, 0.026, 0.012)], 1));
        cache.matPulso || (cache.matPulso = emisivo(0.6, 0.95, 1, 2.6));
        [0, 0.5].forEach(function (f) { var m = new T.Mesh(cache.geoPulso, cache.matPulso); raiz.add(m); pulsos.push({ m: m, f: f }); });
      }
      nivel = n; ud.nivel = n; ud.vida = NIVELES[n].vida; escribir();
    }
    var perimetro = forma.lados.reduce(function (s, l) { return s + largoDe(l); }, 0);
    function ponerPartes() {
      for (var k = 0; k < 3; k++) {
        var p = lim((reloj - k * 0.14) / 0.34), q = p - 1, rebote = 1 + 2.4 * q * q * q + 1.4 * q * q;   // llega con un pequeño rebote
        var g = partes[k]; g.visible = p > 0;
        if (k < 2) { var s = Math.max(0.001, rebote); g.scale.set(1, s, 1); g.position.y = Y0 * (1 - s); }
        else g.position.y = (1 - rebote) * 0.55;
      }
    }

    ud.ponerNivel = function (n, sinAnimar) {
      n = Math.max(0, Math.min(NIVELES.length - 1, Math.floor(n)));
      construir(n);
      if (sinAnimar) { reloj = 9; ponerPartes(); }
      else { reloj = 0; ponerPartes(); polvareda(); sonidoObra(NIVELES[n].golpe); }
    };
    ud.mejorar = function () { if (nivel >= NIVELES.length - 1) return false; ud.ponerNivel(nivel + 1); return true; };
    ud.minar = function () { ud.ponerNivel((nivel + 1) % NIVELES.length); };       // botón del visor: recorre los 5 niveles
    ud.mejorarLuego = function (segundos, n) { espera = segundos; pendiente = n; };
    ud.sonido = function () { silencio = !silencio; return silencio ? '🔇 Silencio' : '🔊 Sonido'; };
    ud.info = function () { return { forma: nombre, nivel: nivel, nombre: NIVELES[nivel].nombre, vida: ud.vida }; };

    /* Enganches: el centro de cada lado recto y hacia dónde mira */
    ud.enganches = forma.rectos.map(function (i) { var p = enLado(forma.lados[i], 0.5, 0); return { x: p.x, z: p.z, nx: p.nx, nz: p.nz }; });
    // Pega esta base al lado "ladoOtra" de otra, usando mi lado "ladoMio"
    ud.pegarA = function (otra, ladoOtra, ladoMio) {
      var b = otra.userData.enganches[ladoOtra], a = ud.enganches[ladoMio || 0], g = otra.rotation.y;
      var bx = b.x * Math.cos(g) + b.z * Math.sin(g), bz = -b.x * Math.sin(g) + b.z * Math.cos(g);
      var nx = b.nx * Math.cos(g) + b.nz * Math.sin(g), nz = -b.nx * Math.sin(g) + b.nz * Math.cos(g);
      var giro = Math.atan2(-nx, -nz) - Math.atan2(a.nx, a.nz);
      raiz.rotation.y = giro;
      raiz.position.set(otra.position.x + bx - (a.x * Math.cos(giro) + a.z * Math.sin(giro)), otra.position.y,
        otra.position.z + bz - (-a.x * Math.sin(giro) + a.z * Math.cos(giro)));
      return raiz;
    };

    ud.animar = function (t, dt) {
      if (espera >= 0) { espera -= dt; if (espera < 0) ud.ponerNivel(pendiente); }
      if (reloj < 2) { reloj += dt; ponerPartes(); }
      nubes.forEach(function (q) {
        if (q.edad > 1) { q.s.visible = false; return; }
        q.edad += dt; if (q.edad < 0) return;
        var p = q.s.position, freno = Math.exp(-dt * 3);
        p.set(p.x + q.v[0] * dt, p.y + q.v[1] * dt, p.z + q.v[2] * dt); q.v = [q.v[0] * freno, q.v[1] * freno, q.v[2] * freno];
        var e = lim(q.edad), tam = (nivel === 4 ? 0.22 : 0.4) + e * 0.7; q.s.scale.set(tam, tam, 1); q.s.visible = true;
        q.s.material.opacity = 0.6 * suave(0, 0.1, e) * (1 - e);
      });
      if (nivel === 4) {
        var m = materialesNivel(4); m.luz.emissiveIntensity = 1.5 + Math.sin(t * 2.4) * 0.45; m.brillo.emissiveIntensity = 0.8 + Math.sin(t * 2.4 + 1.6) * 0.3;
        pulsos.forEach(function (d) {
          d.f = (d.f + dt * 2.2 / perimetro) % 1;
          var s = d.f * perimetro, i = 0; while (i < forma.lados.length - 1 && s > largoDe(forma.lados[i])) s -= largoDe(forma.lados[i++]);
          var q = enLado(forma.lados[i], s / largoDe(forma.lados[i]), 0.068);
          d.m.position.set(q.x, Y0 + 0.25, q.z); d.m.rotation.y = q.giro;
          d.m.visible = partes[1].scale.y > 0.95 && s > 0.34 && s < largoDe(forma.lados[i]) - 0.34;
        });
      }
      verTexto -= dt;
      var op = lim(verTexto * 2); letrero.visible = op > 0.01 && ud.verLetrero; letrero.material.opacity = op;
    };

    ud.lado = LADO; ud.altura = ALTO; ud.verLetrero = true; ud.letrero = letrero;
    ud.ponerNivel(nivelInicial || 0, true);
    return raiz;
  }

  /* ================= Registro en el visor ================= */
  [['base_cuadrada', '🟫 Cuadrada', 'cuadrada', 3], ['base_triangulo', '🔺 Triángulo', 'triangulo', 3.3], ['base_curva', '◔ Curva 90°', 'curva', 3.3]].forEach(function (d) {
    window.Visor.registrar({ id: d[0], nombre: d[1], crear: function () { return crearBase(d[2], 0); }, accion: '⬆️ Mejorar',
      botones: [{ texto: '🔊 Sonido', metodo: 'sonido' }], radio: 2.35, centro: -0.3, tam: 4.4, mosaico: d[3] });
  });
})();
