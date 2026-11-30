/* Escaleras de casa con pasamanos: en forma de Z y curva, en 5 niveles.
   Modelos, texturas, animaciones y sonidos 100% por código. Hecho para Three.js r128.
   Suben 3: desde la cara de arriba de una base o piso hasta la cara de arriba de la planta alta.
   En la planta alta va el marco de suelo de la misma forma (por ahí se sale).

   Objetos: escalera_z (cabe en una base cuadrada), escalera_curva (cabe en una base curva)
     e.userData.animar(t, dt)            llamar en cada cuadro
     e.userData.mejorar()                sube un nivel (false si ya está al máximo)
     e.userData.ponerNivel(n, true)      0 madera fina ... 4 nave espacial (true = sin animación)
     e.userData.info()                   { tipo: 'escalera', forma: 'z' | 'curva', nivel, nombre, vida }
     e.userData.ponerSobre(base, lado)   la coloca; en la de Z, "lado" = lado por donde se empieza a subir
     e.userData.alturaEn(x, z)           altura que se pisa en ese punto del mundo (null = no hay escalón);
                                         úsenla para que el jugador suba escalón por escalón
     e.userData.barandas                 recorridos del pasamanos (coordenadas de la escalera) para colisiones */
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

  function achicarContiene(poli, s, margen) {   // ¿el punto está dentro, con ese margen?
    return poli.every(function (p, i) {
      var q = poli[(i + 1) % poli.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1e-5) return true;
      return (-(q[1] - p[1]) * (s[0] - p[0]) + (q[0] - p[0]) * (s[1] - p[1])) / l <= -margen;
    });
  }

  /* =====================================================================
     ESCALERAS DE CASA CON PASAMANOS  (en Z y curva)
     Van de un piso al de arriba: suben 3 (desde la cara de arriba de abajo hasta la cara de arriba de la planta alta).
     Grupos: 0 armazón, 1 escalones, 2 pasamanos
     ===================================================================== */
  var SUBIDA = 3, BARANDA = 0.86;                      // lo que sube y la altura del pasamanos sobre los escalones
  var NIVELES = [
    { nombre: 'Madera fina', vida: 10, golpe: 'madera' }, { nombre: 'Tablas', vida: 250, golpe: 'madera' },
    { nombre: 'Piedra', vida: 500, golpe: 'piedra' }, { nombre: 'Metal', vida: 1000, golpe: 'metal' },
    { nombre: 'Nave espacial', vida: 2000, golpe: 'nave' }
  ];

  // Deja el polígono en el sentido que usan las losas
  function ordenar(p) {
    var a = 0; p.forEach(function (q, i) { var s = p[(i + 1) % p.length]; a += q[0] * s[1] - s[0] * q[1]; });
    return a > 0 ? p.slice().reverse() : p;
  }
  function rectangulo(x0, x1, z0, z1) { return ordenar([[x0, z1], [x1, z1], [x1, z0], [x0, z0]]); }
  function entre(a, b, t) { return [mez(a[0], b[0], t), mez(a[1], b[1], t)]; }
  function distancia(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }

  /* La forma de cada escalera. Las alturas van desde 0 (piso de abajo) hasta 3.
     escalones: { poli, y, frente: [izq, der], fondo: [izq, der] }   (frente = canto por donde se empieza a pisar)
     tramos:    líneas [x, y, z] que siguen el canto de los escalones por cada lado de cada tramo
     barandas:  recorridos [x, y, z] del pasamanos (la y es la del canto; el pasamanos va BARANDA más arriba)
     postes:    { x, z, y (canto), pie } */
  function definirEscalera(nombre) {
    var f = { nombre: nombre, escalones: [], descansos: [], tramos: [], barandas: [], postes: [] }, i;
    if (nombre === 'z') {
      var h = 1.5 / 8, A = 1.06, B = -0.4, run = (A - B) / 7, nos = 0.035;
      for (i = 0; i < 7; i++) {                                          // primer tramo (izquierda), subiendo hacia el fondo
        var z1 = A - i * run + nos, z0 = A - (i + 1) * run;
        f.escalones.push({ poli: rectangulo(-1.05, -0.05, z0, z1), y: (i + 1) * h, frente: [[-1.05, z1], [-0.05, z1]], fondo: [[-1.05, z0], [-0.05, z0]], apoyado: true });
      }
      f.descansos.push({ poli: rectangulo(-1.05, 1.05, -1.15, B), y: 1.5, x0: -1.05, x1: 1.05, z0: -1.15, z1: B });
      for (i = 0; i < 7; i++) {                                          // segundo tramo (derecha), regresando hacia adelante
        var a = B + i * run - nos, b = B + (i + 1) * run;
        f.escalones.push({ poli: rectangulo(0.05, 1.05, a, b), y: 1.5 + (i + 1) * h, frente: [[1.05, a], [0.05, a]], fondo: [[1.05, b], [0.05, b]], apoyado: false });
      }
      [[-1.0, true], [-0.1, true], [0.1, false], [1.0, false]].forEach(function (t) {
        f.tramos.push({ linea: t[1] ? [[t[0], h * 0.8, A + 0.02], [t[0], 1.5, B]] : [[t[0], 1.5 + h * 0.4, B], [t[0], 3, A]], abajo: t[1] });
      });
      f.barandas.push([[-1.0, 0.22, 1.02], [-1.0, 1.5, B], [-1.0, 1.5, -1.09], [1.0, 1.5, -1.09], [1.0, 1.5, B], [1.0, 2.96, 1.02]]);
      f.barandas.push([[-0.11, 0.22, 1.02], [-0.11, 1.5, B], [0.11, 1.5, B], [0.11, 2.96, 1.02]]);
      [[-1.0, 1.02, 0.22, 0], [-1.0, B, 1.5, 0], [-1.0, -1.09, 1.5, 0], [1.0, -1.09, 1.5, 0], [1.0, B, 1.5, 0], [1.0, 1.02, 2.96, 2.5],
       [-0.11, 1.02, 0.22, 0], [-0.11, B, 1.5, 0], [0.11, B, 1.5, 0], [0.11, 1.02, 2.96, 2.5]].forEach(function (p) { f.postes.push({ x: p[0], z: p[1], y: p[2], pie: p[3] }); });
    } else {
      var C = -1.5, R0 = 1.52, R1 = 2.52, G0 = 10 * Math.PI / 180, G1 = 79 * Math.PI / 180, N = 15, dg = (G1 - G0) / N, hc = SUBIDA / (N + 1);
      var en = function (r, g) { return [C + Math.cos(g) * r, C + Math.sin(g) * r]; };
      for (i = 0; i < N; i++) {
        var g0 = G0 + i * dg - dg * 0.18, g1 = G0 + (i + 1) * dg, gm = (g0 + g1) / 2;
        f.escalones.push({ poli: ordenar([en(R0, g0), en(R1, g0), en(R1, gm), en(R1, g1), en(R0, g1), en(R0, gm)]), y: (i + 1) * hc,
          frente: [en(R1, g0), en(R0, g0)], fondo: [en(R1, g1), en(R0, g1)], apoyado: true });
      }
      var canto = function (g) { return hc * (1 + (g - G0) / dg); };
      var recorrido = function (r, a, b, n) { var l = []; for (var k = 0; k <= n; k++) { var g = mez(a, b, k / n), p = en(r, g); l.push([p[0], canto(g), p[1]]); } return l; };
      [R0 + 0.07, R1 - 0.07].forEach(function (r) {
        f.tramos.push({ linea: recorrido(r, G0, G1, 12), abajo: true });
        var l = recorrido(r, G0 + 0.02, G1 - 0.015, 10); f.barandas.push(l);
        [0, 5, 10].forEach(function (k) { f.postes.push({ x: l[k][0], z: l[k][2], y: l[k][1], pie: 0 }); });
      });
      f.curva = { C: C, R0: R0, R1: R1, G0: G0, G1: G1, dg: dg, h: hc, N: N };
    }
    return f;
  }
  // Altura que se pisa en el punto (x, z) de la escalera, o null si ahí no hay escalón
  function pisoEn(f, x, z) {
    var mejor = null;
    f.escalones.concat(f.descansos).forEach(function (e) { if (achicarContiene(e.poli, [x, z], -0.004) && (mejor === null || e.y > mejor)) mejor = e.y; });
    return mejor;
  }
  // Puntos para los barrotes: repartidos a lo largo de cada baranda
  function barrotes(f, cada, poner) {
    var k = 0;
    f.barandas.forEach(function (l) {
      var largos = [], total = 0, i;
      for (i = 1; i < l.length; i++) { largos.push(Math.hypot(l[i][0] - l[i - 1][0], l[i][2] - l[i - 1][2])); total += largos[i - 1]; }
      if (f.nombre === 'curva') {                                       // en la curva se reparten por todo el recorrido
        var n = Math.round(total / cada);
        for (var j = 0; j < n; j++) {
          var s = (j + 0.5) / n * total, m = 0; while (m < largos.length - 1 && s > largos[m]) s -= largos[m++];
          punto(l[m], l[m + 1], s / largos[m]);
        }
      } else for (i = 0; i < largos.length; i++) {
        var q = Math.round(largos[i] / cada);
        for (var t = 1; t < q; t++) punto(l[i], l[i + 1], t / q);
      }
    });
    function punto(a, b, t) {
      var x = mez(a[0], b[0], t), y = mez(a[1], b[1], t), z = mez(a[2], b[2], t), pie = pisoEn(f, x, z);
      poner(x, z, pie === null ? y : pie, y + BARANDA, k++);
    }
  }
  // Recorre los pedazos rectos de cada pasamanos (subidos "alto" sobre el canto)
  function porBaranda(f, alto, poner) {
    var k = 0;
    f.barandas.forEach(function (l, n) {
      for (var i = 1; i < l.length; i++) poner([l[i - 1][0], l[i - 1][1] + alto, l[i - 1][2]], [l[i][0], l[i][1] + alto, l[i][2]], k++, n);
    });
  }

  /* ================= Piezas ================= */
  function resta(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cruz(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function unidad(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function sumar(a, b, k) { return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]; }
  // Sólido de ocho esquinas: cuatro de abajo y las cuatro de arriba en el mismo orden
  function caja8(p) {
    var F = [];
    [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].forEach(function (c) { F.push([c[0], c[1], c[2]], [c[0], c[2], c[3]]); });
    var vol = 0;
    F.forEach(function (t) { var a = p[t[0]], n = cruz(resta(p[t[1]], p[0]), resta(p[t[2]], p[0])), d = resta(a, p[0]); vol += d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; });
    if (vol < 0) F = F.map(function (t) { return [t[0], t[2], t[1]]; });
    return { V: p.map(function (q) { return [q[0], q[1] + Y0, q[2]]; }), F: F };
  }
  // Viga entre dos puntos (alturas contadas desde el piso)
  function barra(a, b, ancho, alto) {
    var d = unidad(resta(b, a)), lado = unidad(cruz(d, [0, 1, 0])), up = unidad(cruz(lado, d));
    function v(p, i, j) { return sumar(sumar(p, lado, i * ancho / 2), up, j * alto / 2); }
    return caja8([v(a, -1, -1), v(a, 1, -1), v(b, 1, -1), v(b, -1, -1), v(a, -1, 1), v(a, 1, 1), v(b, 1, 1), v(b, -1, 1)]);
  }
  // Zanca: tabla de canto bajo los escalones; sus puntas nunca bajan del piso
  function zanca(a, b, ancho, baja, alto) {
    var dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, lx = -dz / l * ancho / 2, lz = dx / l * ancho / 2;
    function v(p, s, y) { return [p[0] + lx * s, Math.max(0.004, y), p[2] + lz * s]; }
    var ya = a[1] - baja, yb = b[1] - baja;
    return caja8([v(a, -1, ya - alto), v(a, 1, ya - alto), v(b, 1, yb - alto), v(b, -1, yb - alto),
      v(a, -1, Math.max(0.02, ya)), v(a, 1, Math.max(0.02, ya)), v(b, 1, yb), v(b, -1, yb)]);
  }
  function porTramo(f, poner) {
    f.tramos.forEach(function (t, n) { for (var i = 1; i < t.linea.length; i++) poner(t.linea[i - 1], t.linea[i], n, t, i); });
  }
  function placa(poli, y0, y1, bisel, esc) { return losa(poli, Y0 + Math.max(0.002, y0), Y0 + y1, bisel, esc || 1.15); }
  function pilar(x, z, y0, y1, ancho) { return barraV(x, z, y0, y1, ancho, ancho); }
  function barraV(x, z, y0, y1, ax, az) {
    var a = ax / 2, b = az / 2;
    return caja8([[x - a, y0, z - b], [x + a, y0, z - b], [x + a, y0, z + b], [x - a, y0, z + b], [x - a, y1, z - b], [x + a, y1, z - b], [x + a, y1, z + b], [x - a, y1, z + b]]);
  }
  function p3(p, y) { return [p[0], Y0 + y, p[1]]; }                      // punto de la planta a una altura sobre el piso
  function alzar(p) { return [p[0], Y0 + p[1], p[2]]; }

  var ESCALERAS = [
    /* 0) MADERA FINA: troncos amarrados con cuerda */
    function (f, P) {
      var r = azar(11001);
      porTramo(f, function (a, b, n, t, i) {
        var baja = 0.17, ya = Math.max(0.05, a[1] - baja), yb = b[1] - baja;
        P(0, 'corteza', palo([alzar([a[0], ya, a[2]]), alzar([(a[0] + b[0]) / 2, (ya + yb) / 2, (a[2] + b[2]) / 2]), alzar([b[0], yb, b[2]])], 0.062, n * 20 + i, 7));
      });
      f.escalones.forEach(function (e, i) {
        var hondo = (distancia(e.frente[0], e.fondo[0]) + distancia(e.frente[1], e.fondo[1])) / 2, R = Math.min(0.058, hondo * 0.27);
        [0.27, 0.74].forEach(function (k, j) {
          var a = entre(e.frente[0], e.fondo[0], k), b = entre(e.frente[1], e.fondo[1], k), m = entre(a, b, 0.5);
          P(1, (i + j) % 3 ? 'clara' : 'corteza', palo([p3(a, e.y - R), p3([m[0] + (r() - 0.5) * 0.01, m[1] + (r() - 0.5) * 0.01], e.y - R - 0.004 + r() * 0.006), p3(b, e.y - R)], R, i * 3 + j, 7));
          [0.1, 0.9].forEach(function (s) { var q = entre(a, b, s); P(1, 'cuerda', mover(ladrillo(0.034, 0.02, 0.1, 0.008), p3(q, e.y - 0.004), [0, Math.atan2(b[0] - a[0], b[1] - a[1]) + (r() - 0.5) * 0.9, 0])); });
        });
      });
      f.descansos.forEach(function (d) {
        var n = 7;
        for (var i = 0; i < n; i++) {
          var z = mez(d.z0 + 0.055, d.z1 - 0.055, i / (n - 1));
          P(1, i % 3 ? 'clara' : 'corteza', palo([[d.x0, Y0 + d.y - 0.054, z], [0, Y0 + d.y - 0.06 + r() * 0.008, z + (r() - 0.5) * 0.012], [d.x1, Y0 + d.y - 0.054, z]], 0.054, 60 + i, 7));
        }
        [d.z0 + 0.08, d.z1 - 0.06].forEach(function (z, j) { P(0, 'corteza', palo([[d.x0, Y0 + d.y - 0.17, z], [d.x1, Y0 + d.y - 0.17, z]], 0.062, 80 + j, 7)); });
        [d.x0 + 0.1, 0, d.x1 - 0.1].forEach(function (x, j) { P(0, 'corteza', palo([[x, Y0 + d.y - 0.16, d.z0], [x, Y0 + d.y - 0.16, d.z1]], 0.045, 90 + j, 6)); });
      });
      f.postes.forEach(function (q, i) {
        var tope = q.y + BARANDA + 0.12;
        P(0, 'corteza', palo([[q.x, Y0 + q.pie, q.z], [q.x + (r() - 0.5) * 0.016, Y0 + (q.pie + tope) / 2, q.z + (r() - 0.5) * 0.016], [q.x, Y0 + tope, q.z]], 0.062, 100 + i, 8));
        [q.y + BARANDA - 0.045, q.y - 0.2].forEach(function (y) { if (y > q.pie + 0.02) P(2, 'cuerda', mover(amarre(Y0 + y, Y0 + y + 0.065, 0.07), [q.x, 0, q.z])); });
      });
      porBaranda(f, BARANDA, function (a, b, k) {
        P(2, 'clara', palo([alzar(a), alzar([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + (r() - 0.5) * 0.012, (a[2] + b[2]) / 2]), alzar(b)], 0.04, 130 + k, 7));
      });
      barrotes(f, 0.34, function (x, z, y0, y1, k) {
        P(2, k % 3 ? 'corteza' : 'clara', palo([[x, Y0 + y0 - 0.1, z], [x + (r() - 0.5) * 0.03, Y0 + (y0 + y1) / 2, z + (r() - 0.5) * 0.03], [x, Y0 + y1, z]], 0.024, 160 + k, 6));
        P(2, 'cuerda', mover(ladrillo(0.058, 0.05, 0.058, 0.02), [x, Y0 + y1 - 0.015, z], [0, r() * 3, 0]));
      });
    },
    /* 1) TABLAS */
    function (f, P) {
      var r = azar(11101);
      porTramo(f, function (a, b) { P(0, 'viga', zanca(a, b, 0.07, 0.065, 0.2)); });
      f.escalones.forEach(function (e, i) {
        P(1, ['tabla', 'tablaB', 'tablaC'][i % 3], placa(e.poli, e.y - 0.065, e.y, 0.012, 1.1));
        [0.09, 0.91].forEach(function (s) {
          [0.3, 0.72].forEach(function (k) { var q = entre(entre(e.frente[0], e.frente[1], s), entre(e.fondo[0], e.fondo[1], s), k); P(1, 'clavo', mover(remache(0.016, 0.012), p3(q, e.y + 0.002))); });
        });
      });
      f.descansos.forEach(function (d) {
        var n = 4, w = (d.z1 - d.z0) / n;
        for (var i = 0; i < n; i++) {
          P(1, ['tabla', 'tablaC', 'tablaB'][i % 3], placa(rectangulo(d.x0, d.x1, d.z0 + i * w + 0.004, d.z0 + (i + 1) * w - 0.004), d.y - 0.065, d.y - r() * 0.004, 0.01, 1.1));
          [d.x0 + 0.08, -0.35, 0.35, d.x1 - 0.08].forEach(function (x) { P(1, 'clavo', mover(remache(0.016, 0.012), [x, Y0 + d.y + 0.001, d.z0 + (i + 0.5) * w])); });
        }
        [d.z0 + 0.06, d.z1 - 0.05].forEach(function (z) { P(0, 'viga', barra([d.x0, d.y - 0.16, z], [d.x1, d.y - 0.16, z], 0.08, 0.18)); });
        [d.x0 + 0.05, 0, d.x1 - 0.05].forEach(function (x) { P(0, 'viga', barra([x, d.y - 0.12, d.z0], [x, d.y - 0.12, d.z1], 0.08, 0.1)); });
        [d.x0 + 0.05, d.x1 - 0.05].forEach(function (x) { P(0, 'viga', barra([x, d.y - 0.75, d.z0 + 0.07], [x, d.y - 0.2, d.z0 + 0.55], 0.06, 0.07)); });
      });
      f.postes.forEach(function (q) {
        var tope = q.y + BARANDA + 0.11;
        P(0, 'viga', pilar(q.x, q.z, q.pie, tope, 0.11));
        P(2, 'tablaB', pilar(q.x, q.z, tope - 0.004, tope + 0.035, 0.14));
        P(2, 'clavo', mover(remache(0.026, 0.02), [q.x, Y0 + tope + 0.036, q.z]));
      });
      porBaranda(f, BARANDA, function (a, b) { P(2, 'tablaB', barra(a, b, 0.085, 0.065)); });
      barrotes(f, 0.27, function (x, z, y0, y1, k) { P(2, k % 2 ? 'tabla' : 'tablaC', pilar(x, z, y0 - 0.004, y1, 0.045)); });
    },
    /* 2) PIEDRA: escalones macizos y balaustrada */
    function (f, P) {
      var r = azar(11201);
      f.escalones.forEach(function (e, i) {
        P(1, i % 2 ? 'piedra' : 'piedraB', placa(e.poli, e.y - 0.14, e.y, 0.022));
        if (e.apoyado) {                                                // macizo de sillares hasta el piso
          var dentro = achicar(e.poli, 0.016), hay = e.y - 0.14, filas = Math.max(1, Math.round(hay / 0.27));
          if (hay > 0.03) for (var k = 0; k < filas; k++) P(0, (i + k) % 3 ? 'piedraB' : 'piedra', placa(dentro, k * hay / filas + 0.004, (k + 1) * hay / filas, 0.014));
          if (hay > 0.03) P(0, 'argamasa', placa(achicar(e.poli, 0.04), 0, hay, 0));
        }
      });
      porTramo(f, function (a, b, n, t) {                             // bajo el tramo de arriba: arco inclinado de sillares
        if (t.abajo || n !== 2) return;
        function en(x, s) { return [x, mez(a[1], b[1], s), mez(a[2], b[2], s)]; }
        for (var i = 0; i < 5; i++) {
          var corte = i % 2 ? 0.62 : 0.38;
          [[0.105, 0.105 + 0.94 * corte], [0.105 + 0.94 * corte, 1.045]].forEach(function (x, j) {
            var m = (x[0] + x[1]) / 2;
            P(0, (i + j) % 2 ? 'piedra' : 'piedraB', zanca(en(m, i / 5 + 0.008), en(m, (i + 1) / 5 - 0.008), x[1] - x[0] - 0.014, 0.13, 0.22 + r() * 0.025));
          });
        }
        P(0, 'argamasa', zanca([0.575, a[1], a[2]], [0.575, b[1], b[2]], 0.9, 0.12, 0.2));
      });
      f.descansos.forEach(function (d) {
        var nx = 3, nz = 2, wx = (d.x1 - d.x0) / nx, wz = (d.z1 - d.z0) / nz;
        for (var i = 0; i < nx; i++) for (var j = 0; j < nz; j++)
          P(1, (i + j) % 2 ? 'piedra' : 'piedraB', placa(rectangulo(d.x0 + i * wx + 0.006, d.x0 + (i + 1) * wx - 0.006, d.z0 + j * wz + 0.006, d.z0 + (j + 1) * wz - 0.006), d.y - 0.13, d.y - r() * 0.006, 0.018));
        P(0, 'argamasa', placa(rectangulo(d.x0 + 0.02, d.x1 - 0.02, d.z0 + 0.02, d.z1 - 0.02), d.y - 0.25, d.y - 0.08, 0));
        [d.x0 + 0.15, d.x1 - 0.15].forEach(function (x) {
          [d.z0 + 0.15, d.z1 - 0.15].forEach(function (z, j) {
            var alto = d.y - 0.25, n = 4;
            for (var k = 0; k < n; k++) P(0, (k + j) % 2 ? 'piedra' : 'piedraB', mover(ladrillo(0.26, alto / n - 0.008, 0.26, 0.04), [x, Y0 + (k + 0.5) * alto / n, z], [0, (r() - 0.5) * 0.08, 0]));
          });
        });
      });
      f.postes.forEach(function (q, i) {
        var tope = q.y + BARANDA + 0.1, base = Math.max(q.pie, q.y - 0.3);
        P(2, i % 2 ? 'piedra' : 'piedraB', mover(ladrillo(0.15, tope - base, 0.15, 0.028), [q.x, Y0 + (tope + base) / 2, q.z]));
        P(2, 'piedraB', mover(ladrillo(0.19, 0.06, 0.19, 0.02), [q.x, Y0 + tope + 0.02, q.z]));
        P(2, 'piedra', mover(torno([[0.0001, -0.055], [0.045, -0.045], [0.07, 0], [0.045, 0.048], [0.0001, 0.066]], 8), [q.x, Y0 + tope + 0.095, q.z]));
      });
      porBaranda(f, BARANDA - 0.01, function (a, b, k) { P(2, 'piedra', barra(a, b, 0.12, 0.085)); });
      barrotes(f, 0.27, function (x, z, y0, y1) {
        var h = y1 - 0.03 - y0;
        P(2, 'piedraB', mover(torno([[0.05, 0], [0.05, 0.04], [0.028, 0.08], [0.052, h * 0.34], [0.044, h * 0.46], [0.022, h * 0.8], [0.045, h - 0.05], [0.045, h]], 7), [x, Y0 + y0 - 0.004, z]));
      });
    },
    /* 3) METAL */
    function (f, P) {
      porTramo(f, function (a, b, n, t) {
        P(0, 'chapaPintada', zanca(a, b, 0.04, 0.05, 0.18));
        [0.035, 0.215].forEach(function (baja) { P(0, 'viga', zanca(a, b, 0.065, baja, 0.028)); });
        var l = Math.hypot(b[0] - a[0], b[2] - a[2]), k = Math.max(1, Math.round(l / 0.24));
        for (var i = 0; i < k; i++) {
          var s = (i + 0.5) / k, dx = (b[0] - a[0]) / l, dz = (b[2] - a[2]) / l;
          [-1, 1].forEach(function (c) { P(0, 'perno', mover(remache(0.015, 0.014), [mez(a[0], b[0], s) - dz * c * 0.024, Y0 + Math.max(0.03, mez(a[1], b[1], s) - 0.14), mez(a[2], b[2], s) + dx * c * 0.024], [c * dx * 1.5708, 0, c * dz * 1.5708])); });
        }
      });
      f.escalones.forEach(function (e) {
        P(1, 'diamante', placa(e.poli, e.y - 0.038, e.y, 0.008, 0.9));
        P(1, 'viga', barra([e.frente[0][0], e.y - 0.032, e.frente[0][1]], [e.frente[1][0], e.y - 0.032, e.frente[1][1]], 0.04, 0.06));
        [0.08, 0.92].forEach(function (s) { var q = entre(entre(e.frente[0], e.frente[1], s), entre(e.fondo[0], e.fondo[1], s), 0.5); P(1, 'perno', mover(remache(0.018, 0.012), p3(q, e.y + 0.002))); });
      });
      f.descansos.forEach(function (d) {
        P(1, 'diamante', placa(d.poli, d.y - 0.04, d.y, 0.008, 0.9));
        [[d.x0, d.z0, d.x1, d.z0], [d.x0, d.z1, d.x1, d.z1], [d.x0, d.z0, d.x0, d.z1], [d.x1, d.z0, d.x1, d.z1], [0, d.z0, 0, d.z1]].forEach(function (s) {
          P(0, 'viga', barra([s[0], d.y - 0.11, s[1]], [s[2], d.y - 0.11, s[3]], 0.06, 0.14));
        });
        [d.x0 + 0.05, d.x1 - 0.05].forEach(function (x) { P(0, 'viga', barra([x, 0.06, d.z0 + 0.1], [x, d.y - 0.2, d.z1 - 0.1], 0.035, 0.05)); });
        P(0, 'viga', barra([d.x0 + 0.05, 0.1, d.z0 + 0.06], [d.x1 - 0.05, d.y - 0.22, d.z0 + 0.06], 0.035, 0.05));
        [[d.x0 + 0.1, d.z0 + 0.1], [d.x1 - 0.1, d.z0 + 0.1], [-0.35, d.z0 + 0.35], [0.35, d.z0 + 0.35]].forEach(function (p) { P(1, 'perno', mover(remache(0.022, 0.012), [p[0], Y0 + d.y + 0.002, p[1]])); });
      });
      f.postes.forEach(function (q) {
        var tope = q.y + BARANDA + 0.02;
        P(0, 'viga', pilar(q.x, q.z, q.pie, tope, 0.07));
        P(2, 'perno', mover(torno([[0.046, 0], [0.046, 0.02], [0.03, 0.045], [0.0001, 0.055]], 8), [q.x, Y0 + tope - 0.004, q.z]));
        P(0, 'viga', pilar(q.x, q.z, q.pie, q.pie + 0.025, 0.14));
      });
      [[BARANDA, 0.032], [BARANDA * 0.52, 0.018]].forEach(function (m) {
        porBaranda(f, m[0], function (a, b) {
          P(2, 'perno', tubo([alzar(a), alzar(b)], m[1], 8));
          P(2, 'perno', mover(torno([[0.0001, -m[1]], [m[1] * 0.75, -m[1] * 0.7], [m[1], 0], [m[1] * 0.75, m[1] * 0.7], [0.0001, m[1]]], 8), alzar(b)));
        });
      });
      barrotes(f, 0.55, function (x, z, y0, y1) { P(2, 'viga', pilar(x, z, y0 - 0.004, y1, 0.032)); P(2, 'perno', mover(torno([[0.036, 0], [0.036, 0.014], [0.0001, 0.02]], 8), [x, Y0 + y0, z])); });
    },
    /* 4) NAVE ESPACIAL */
    function (f, P) {
      porTramo(f, function (a, b) {
        P(0, 'casco', zanca(a, b, 0.06, 0.04, 0.2));
        P(0, 'luz', zanca(a, b, 0.072, 0.135, 0.016));
      });
      f.escalones.forEach(function (e) {
        P(1, 'casco', placa(e.poli, e.y - 0.075, e.y - 0.012, 0.014, 1.2));
        P(1, 'placa', placa(achicar(e.poli, 0.022), e.y - 0.025, e.y, 0.008, 1.3));
        var a = entre(e.frente[0], e.frente[1], 0.08), b = entre(e.frente[0], e.frente[1], 0.92);
        P(1, 'luz', barra([a[0], e.y - 0.043, a[1]], [b[0], e.y - 0.043, b[1]], 0.014, 0.018));
        var c = entre(entre(e.frente[0], e.fondo[0], 0.5), entre(e.frente[1], e.fondo[1], 0.5), 0.5);
        P(1, 'brillo', placa(achicar(e.poli, Math.min(0.05, distancia(e.frente[1], e.fondo[1]) * 0.3)), e.y - 0.09, e.y - 0.074, 0));
      });
      f.descansos.forEach(function (d) {
        P(1, 'casco', placa(d.poli, d.y - 0.13, d.y - 0.012, 0.025, 1.2));
        [[d.x0 + 0.03, -0.015], [0.015, d.x1 - 0.03]].forEach(function (x) { P(1, 'placa', placa(rectangulo(x[0], x[1], d.z0 + 0.03, d.z1 - 0.03), d.y - 0.025, d.y, 0.01, 1.3)); });
        [d.x0 + 0.52, d.x1 - 0.52].forEach(function (x) {
          P(1, 'luz', mover(aro(0.19, 0.01, 32, 5), [x, Y0 + d.y + 0.003, (d.z0 + d.z1) / 2], [Math.PI / 2, 0, 0]));
          P(0, 'luz', mover(aro(0.22, 0.012, 32, 5), [x, Y0 + d.y - 0.135, (d.z0 + d.z1) / 2], [Math.PI / 2, 0, 0]));
        });
        [d.x0 + 0.14, d.x1 - 0.14].forEach(function (x) {
          P(0, 'casco', mover(torno([[0.0001, 0], [0.13, 0], [0.13, 0.05], [0.075, 0.1], [0.06, d.y - 0.24], [0.11, d.y - 0.12], [0.0001, d.y - 0.12]], 6), [x, Y0, d.z0 + 0.2]));
          P(0, 'luz', mover(aro(0.07, 0.012, 24, 6), [x, Y0 + d.y * 0.5, d.z0 + 0.2], [Math.PI / 2, 0, 0]));
        });
      });
      f.postes.forEach(function (q) {
        var tope = q.y + BARANDA + 0.06;
        P(0, 'casco', mover(torno([[0.075, q.pie], [0.075, q.pie + 0.04], [0.052, q.pie + 0.09], [0.052, tope - 0.03], [0.062, tope - 0.02], [0.062, tope], [0.04, tope + 0.025], [0.0001, tope + 0.025]], 8), [q.x, Y0, q.z]));
        P(2, 'luz', mover(aro(0.038, 0.01, 20, 5), [q.x, Y0 + tope + 0.027, q.z], [Math.PI / 2, 0, 0]));
        P(2, 'luz', mover(aro(0.056, 0.008, 20, 5), [q.x, Y0 + q.y + 0.4, q.z], [Math.PI / 2, 0, 0]));
      });
      porBaranda(f, BARANDA, function (a, b) {
        P(2, 'casco', barra(a, b, 0.07, 0.05));
        P(2, 'luz', barra(sumar(a, [0, 1, 0], 0.031), sumar(b, [0, 1, 0], 0.031), 0.022, 0.014));
      });
      porBaranda(f, BARANDA * 0.5, function (a, b) { P(2, 'brillo', barra(a, b, 0.016, 0.016)); });
      barrotes(f, 0.38, function (x, z, y0, y1) { P(2, 'placa', pilar(x, z, y0 - 0.004, y1, 0.026)); });
    }
  ];

  /* =====================================================================
     LA ESCALERA
     ===================================================================== */
  function geometriasEscalera(nombre, n) {
    var clave = 'escalera' + nombre + n;
    if (cache[clave]) return cache[clave];
    var grupos = [{}, {}, {}];
    ESCALERAS[n](definirEscalera(nombre), function (g, mat, pieza) { (grupos[g][mat] || (grupos[g][mat] = [])).push(pieza); });
    return (cache[clave] = grupos.map(function (g) { return Object.keys(g).map(function (mat) { return { mat: mat, geo: unir(g[mat], 1.15) }; }); }));
  }
  function crearEscalera(nombre, nivelInicial) {
    var forma = definirEscalera(nombre), raiz = new T.Group(), modelo = new T.Group(), ud = raiz.userData; raiz.add(modelo);
    var partes = [new T.Group(), new T.Group(), new T.Group()]; partes.forEach(function (p) { modelo.add(p); });
    var nivel = -1, reloj = 9, espera = -1, pendiente = 0, pulsos = [];
    var cartel = document.createElement('canvas'); cartel.width = 256; cartel.height = 64;
    var texto = new T.CanvasTexture(cartel); texto.encoding = T.sRGBEncoding;
    var letrero = new T.Sprite(new T.SpriteMaterial({ map: texto, transparent: true, depthWrite: false, depthTest: false }));
    letrero.scale.set(1.7, 0.425, 1); letrero.position.set(0, Y0 + SUBIDA + 1.5, 0); letrero.renderOrder = 5; raiz.add(letrero);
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
        var e = forma.escalones[(i * 5) % forma.escalones.length], p = entre(e.frente[0], e.fondo[1], (i * 0.377) % 1);
        q.s.position.set(p[0], Y0 + e.y, p[1]); q.edad = -Math.random() * 0.25;
        q.v = [(Math.random() - 0.5) * 0.9, azul ? 0.8 : 0.3, (Math.random() - 0.5) * 0.9];
        if (azul) q.s.material.color.set(0x49d8ff); else q.s.material.color.set(nivel >= 2 ? 0xa8a294 : 0xb99b72);
      });
    }
    // Luces que suben por el pasamanos (nave)
    var rutas = forma.barandas.map(function (l) {
      var s = [0]; for (var i = 1; i < l.length; i++) s.push(s[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1], l[i][2] - l[i - 1][2]));
      return { l: l, s: s, total: s[s.length - 1] };
    });
    function construir(n) {
      var G = geometriasEscalera(nombre, n), mats = materialesNivel(n);
      partes.forEach(function (grupo, k) {
        grupo.children.slice().forEach(function (m) { grupo.remove(m); });
        G[k].forEach(function (d) { grupo.add(malla(d.geo, mats[d.mat])); });
      });
      pulsos.forEach(function (p) { raiz.remove(p.m); }); pulsos = [];
      if (n === 4) {
        cache.geoPulsoE || (cache.geoPulsoE = unir([caja(0.03, 0.024, 0.2, 0.01)], 1));
        cache.matPulso || (cache.matPulso = emisivo(0.6, 0.95, 1, 2.6));
        rutas.forEach(function (r, k) { var m = new T.Mesh(cache.geoPulsoE, cache.matPulso); raiz.add(m); pulsos.push({ m: m, r: r, f: k * 0.5 }); });
      }
      nivel = n; ud.nivel = n; ud.vida = NIVELES[n].vida; escribir();
    }
    function ponerPartes() {
      for (var k = 0; k < 3; k++) {
        var p = lim((reloj - k * 0.16) / 0.36), q = p - 1, rebote = 1 + 2.4 * q * q * q + 1.4 * q * q;
        var g = partes[k]; g.visible = p > 0;
        if (k < 2) { var s = Math.max(0.001, rebote); g.scale.set(1, s, 1); g.position.y = Y0 * (1 - s); }
        else g.position.y = (1 - rebote) * 0.6;
      }
    }
    ud.ponerNivel = function (n, sinAnimar) {
      n = Math.max(0, Math.min(NIVELES.length - 1, Math.floor(n)));
      construir(n);
      if (sinAnimar) { reloj = 9; ponerPartes(); }
      else { reloj = 0; ponerPartes(); polvareda(); sonidoObra(NIVELES[n].golpe); }
    };
    ud.mejorar = function () { if (nivel >= NIVELES.length - 1) return false; ud.ponerNivel(nivel + 1); return true; };
    ud.minar = function () { ud.ponerNivel((nivel + 1) % NIVELES.length); };
    ud.mejorarLuego = function (segundos, n) { espera = segundos; pendiente = n; };
    ud.sonido = function () { silencio = !silencio; return silencio ? '🔇 Silencio' : '🔊 Sonido'; };
    ud.info = function () { return { tipo: 'escalera', forma: nombre, nivel: nivel, nombre: NIVELES[nivel].nombre, vida: ud.vida }; };

    /* Pone la escalera encima de una base o piso: la de Z en uno cuadrado ("lado" = por qué lado se empieza a subir)
       y la curva en uno curvo. En la planta de arriba va el marco de suelo de la misma forma. */
    ud.ponerSobre = function (soporte, lado) {
      var b = soporte.userData;
      if (!b.info || b.info().forma !== (nombre === 'z' ? 'cuadrada' : 'curva')) return false;
      var giro = 0;
      if (nombre === 'z') { var e = b.enganches && b.enganches[lado || 0]; if (!e) return false; giro = Math.atan2(e.nx, e.nz); }
      raiz.rotation.y = soporte.rotation.y + giro;
      raiz.position.set(soporte.position.x, soporte.position.y + b.altura, soporte.position.z);
      return true;
    };
    // Altura (en el mundo) que se pisa en el punto x, z; null si ahí no hay escalón
    ud.alturaEn = function (x, z) {
      var g = raiz.rotation.y, dx = x - raiz.position.x, dz = z - raiz.position.z;
      var y = pisoEn(forma, dx * Math.cos(g) - dz * Math.sin(g), dx * Math.sin(g) + dz * Math.cos(g));
      return y === null ? null : raiz.position.y + Y0 + y;
    };
    // Recorridos del pasamanos (coordenadas de la escalera, a la altura de la mano) para que no se atraviese
    ud.barandas = forma.barandas.map(function (l) { return l.map(function (p) { return { x: p[0], y: Y0 + p[1] + BARANDA, z: p[2] }; }); });

    ud.animar = function (t, dt) {
      if (espera >= 0) { espera -= dt; if (espera < 0) ud.ponerNivel(pendiente); }
      if (reloj < 2) { reloj += dt; ponerPartes(); }
      nubes.forEach(function (q) {
        if (q.edad > 1) { q.s.visible = false; return; }
        q.edad += dt; if (q.edad < 0) return;
        var p = q.s.position, freno = Math.exp(-dt * 3);
        p.set(p.x + q.v[0] * dt, p.y + q.v[1] * dt, p.z + q.v[2] * dt); q.v = [q.v[0] * freno, q.v[1] * freno, q.v[2] * freno];
        var e = lim(q.edad), tam = (nivel === 4 ? 0.22 : 0.36) + e * 0.65; q.s.scale.set(tam, tam, 1); q.s.visible = true;
        q.s.material.opacity = 0.55 * suave(0, 0.1, e) * (1 - e);
      });
      if (nivel === 4) {
        var m = materialesNivel(4); m.luz.emissiveIntensity = 1.5 + Math.sin(t * 2.4) * 0.45; m.brillo.emissiveIntensity = 0.8 + Math.sin(t * 2.4 + 1.6) * 0.3;
        pulsos.forEach(function (d) {
          d.f = (d.f + dt * 1.6 / d.r.total) % 1;
          var s = d.f * d.r.total, i = 1; while (i < d.r.l.length - 1 && s > d.r.s[i]) i++;
          var a = d.r.l[i - 1], b = d.r.l[i], largo = d.r.s[i] - d.r.s[i - 1], k = lim((s - d.r.s[i - 1]) / largo);
          var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], h = Math.hypot(dx, dz);
          d.m.position.set(a[0] + dx * k, Y0 + a[1] + dy * k + BARANDA + 0.04, a[2] + dz * k);
          d.m.rotation.set(-Math.atan2(dy, h), Math.atan2(dx, dz), 0, 'YXZ');
          d.m.visible = partes[2].visible && reloj > 1 && k * largo > 0.09 && (1 - k) * largo > 0.09;
        });
      }
      verTexto -= dt;
      var op = lim(verTexto * 2); letrero.visible = op > 0.01 && ud.verLetrero; letrero.material.opacity = op;
    };
    ud.subida = SUBIDA; ud.verLetrero = true; ud.letrero = letrero;
    ud.ponerNivel(nivelInicial || 0, true);
    return raiz;
  }

  /* ================= Registro en el visor ================= */
  [['escalera_z', '↯ Escalera en Z', 'z', 3], ['escalera_curva', '↻ Escalera curva', 'curva', 3]].forEach(function (d) {
    window.Visor.registrar({ id: d[0], nombre: d[1], crear: function () { return crearEscalera(d[2], 0); }, accion: '⬆️ Mejorar',
      botones: [{ texto: '🔊 Sonido', metodo: 'sonido' }], radio: 3.2, centro: 1.15, tam: 5, mosaico: d[3] });
  });
  })();
})();
