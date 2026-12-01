/* Escotillas: pisos para las plantas altas con un hueco y una tapa que abre y cierra (acceso a otra planta o al techo).
   Cuadrada, triangular y curva, con 5 niveles. Modelos, texturas, animaciones y sonidos 100% por código. Three.js r128.
   Mismo tamaño que los pisos (lado 3, alto 0.2; la parte de abajo queda 0.575 por debajo del origen).

   Objetos: escotilla_cuadrada, escotilla_triangulo, escotilla_curva
     e.userData.animar(t, dt)              llamar en cada cuadro
     e.userData.abrir(true / false)        abre o cierra la tapa (con sonido); tocarla también (golpear)
     e.userData.alternar()                 cambia de estado (devuelve true si queda abierta)
     e.userData.abierta                    estado pedido
     e.userData.hueco                      contorno del paso: lista de { x, z } en coordenadas del objeto
     e.userData.paso()                     ese contorno si ya se puede pasar, o null si está tapado
     e.userData.mejorar(), ponerNivel(n, true)   0 madera fina, 1 tablas, 2 piedra, 3 metal, 4 nave
     e.userData.ponerSobre(soporte, n)     igual que un piso: soporte = base o piso de su misma forma
     Las paredes van encima con pared.userData.ponerSobre(escotilla, lado)

   CÓMO SE SUBE (la escalera viene con la escotilla y se despliega al abrirla)
     nivel 0 escalera de cuerda, 1 cuerda y tablas, 2 madera plegable, 3 metálica telescópica
     e.userData.escalera()          null si no está lista; si no { x, z, nx, nz, abajo, arriba } en el mundo:
                                    el jugador se pone en x, z (del lado nx, nz) y sube de "abajo" a "arriba"
     e.userData.conEscalera(false)  la quita (por ejemplo si ya hay una escalera de casa debajo)
     nivel 4: la tapa es un ASCENSOR. abrir(true) la baja y abrir(false) la sube
     e.userData.plataforma()        { y, enArriba, enAbajo, moviendo }: pongan al jugador en "y" mientras esté encima
     e.userData.sobrePlataforma(x, z)   true si ese punto está sobre la plataforma */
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
  var REGISTRO_PISOS = [
    ['escotilla_cuadrada', '🟫 Escotilla cuadrada', 'cuadrada', 'escotilla'],
    ['escotilla_triangulo', '🔺 Escotilla triángulo', 'triangulo', 'escotilla'],
    ['escotilla_curva', '◔ Escotilla curva', 'curva', 'escotilla']
  ], TAM_PISOS = 4.4;
  /* =====================================================================
     GEOMETRÍA DE LAS FORMAS  (el plano del piso es XZ)
     ===================================================================== */
  var LADO = 3, ALTO = 0.2, Y0 = SUELO, YT = SUELO + ALTO;     // lado de 3 y 0.2 de alto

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
     PISOS Y MARCOS DE SUELO  (mismas formas que las bases, pero de 0.2 de alto)
     Grupos: 0 armazón, 1 relleno, 2 superficie
     ===================================================================== */
  var NIVELES = [
    { nombre: 'Madera fina', vida: 10, golpe: 'madera' }, { nombre: 'Tablas', vida: 250, golpe: 'madera' },
    { nombre: 'Piedra', vida: 500, golpe: 'piedra' }, { nombre: 'Metal', vida: 1000, golpe: 'metal' },
    { nombre: 'Nave espacial', vida: 2000, golpe: 'nave' }
  ];
  var ANCHO = 0.44;                         // ancho de la franja de los marcos de suelo
  var ORILLA = 0.014;                       // todo queda un poquito metido: así no parpadea contra las paredes de abajo
  function esArco(linea) { return linea.length > 2; }
  // El contorno metido "d" hacia adentro. En la curva se vuelve a repartir el arco entre las dos esquinas:
  // si solo se empuja cada punto, los que están junto a las esquinas se cruzan y salen puntas sueltas
  function metido(f, d) {
    if (f.rectos.length === f.lados.length) return desplazar(contorno(f), d);
    var m = LADO / 2, R = LADO - d, a0 = Math.acos(d / R), a1 = Math.asin(d / R), n = f.lados[2].length - 1;
    function arco(i) { var a = mez(a0, a1, i / n); return [-m + Math.cos(a) * R, -m + Math.sin(a) * R]; }
    var p = [arco(n), [-m + d, -m + d]];
    p[0][1] = -m + d;
    for (var i = 0; i < n; i++) p.push(arco(i));
    p[2][0] = -m + d;
    return p;
  }
  // Punto a "d" del borde en la esquina donde empieza el lado n
  function esquina(f, n, d) {
    var i = 0; for (var k = 0; k < n; k++) i += f.lados[k].length - 1;
    var p = metido(f, d)[i]; return { x: p[0], z: p[1], giro: enLado(f.lados[n], 0, 0).giro };
  }
  // Pedazo de la franja del lado n, entre las distancias d0 y d1 del borde y las fracciones a..b del lado
  function franja(f, n, d0, d1, a, b) {
    var total = metido(f, d0), otro = metido(f, d1), ini = 0;
    for (var k = 0; k < n; k++) ini += f.lados[k].length - 1;
    var largo = f.lados[n].length;
    function linea(c) { var p = []; for (var i = 0; i < largo; i++) p.push(c[(ini + i) % c.length]); return p; }
    function trozo(l) {
      var p = [], q = enLado(l, a, 0), s = 0, L = largoDe(l);
      p.push([q.x, q.z]);
      for (var i = 1; i < l.length - 1; i++) { s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); if (s / L > a + 0.01 && s / L < b - 0.01) p.push(l[i]); }
      q = enLado(l, b, 0); p.push([q.x, q.z]); return p;
    }
    return trozo(linea(total)).concat(trozo(linea(otro)).reverse());
  }
  // Aro cerrado que sigue todo el borde, entre las distancias d0 y d1
  function corona(f, d0, d1, y0, y1, b, esc) {
    var borde = contorno(f);
    function a(d, y) { return [metido(f, d), y]; }
    return anillos([a(d0, y0), a(d0, y1 - b), a(d0 + b, y1), a(d1 - b, y1), a(d1, y1 - b), a(d1, y0), a(d0, y0)], false, esc || 1.1);
  }
  // Rama que sigue un lado a cierta distancia del borde
  function ramaLado(f, n, d, y, radio, semilla, flojo) {
    var l = f.lados[n], r = azar(semilla), pts = [], k = esArco(l) ? 12 : 3;
    var a = esquina(f, n, d), b = esquina(f, (n + 1) % f.lados.length, d);
    for (var i = 0; i <= k; i++) {
      var q = enLado(l, i / k, d);
      if (i === 0) q = a; if (i === k) q = b;
      var j = i && i < k ? flojo : 0;
      pts.push([q.x + (r() - 0.5) * j, y + (r() - 0.5) * j, q.z + (r() - 0.5) * j]);
    }
    return palo(pts, radio, semilla, 7);
  }
  // Tablones a lo largo de x que cubren un polígono, con clavos
  function entablado(P, dentro, y0, y1, semilla, clavos, grupo) {
    var r = azar(semilla), zs = dentro.map(function (p) { return p[1]; }), z0 = Math.min.apply(null, zs), z1 = Math.max.apply(null, zs);
    var n = Math.round((z1 - z0) / 0.29);
    for (var i = 0; i < n; i++) {
      var a = z0 + i * (z1 - z0) / n + 0.009, b = z0 + (i + 1) * (z1 - z0) / n - 0.009;
      var tira = limpiar(cortar(cortar(dentro, 0, 1, b), 0, -1, -a));
      if (tira.length < 3) continue;
      var todas = tira.map(function (p) { return p[0]; }), x0 = Math.min.apply(null, todas), x1 = Math.max.apply(null, todas);
      var trozos = [tira];
      if (x1 - x0 > 1.5) { var xc = mez(x0, x1, 0.3 + r() * 0.4); trozos = [cortar(tira, 1, 0, xc - 0.007), cortar(tira, -1, 0, -xc - 0.007)]; }
      trozos.forEach(function (trozo, k) {
        var t = limpiar(trozo); if (t.length < 3) return;
        P(grupo, ['tabla', 'tablaB', 'tablaC'][(i * 2 + k) % 3], losa(t, y0, y1 - r() * 0.006, 0.007, 1.1, { u: r(), v: r() }));
        if (!clavos) return;
        var junto = achicar(t, 0.045); if (junto.length < 3) return;
        var xs = junto.map(function (p) { return p[0]; }), m = (a + b) / 2;
        [Math.min.apply(null, xs) + 0.03, Math.max.apply(null, xs) - 0.03].forEach(function (x) {
          [-0.06, 0.06].forEach(function (dz) { P(2, 'clavo', mover(remache(0.016, 0.012), [x, y1 - 0.003, m + dz])); });
        });
      });
    }
  }
  // Viga recta (a lo largo de z) por debajo o por dentro, recortada al polígono
  function travesano(borde, x, ancho) {
    var t = cortar(cortar(borde, 1, 0, x + 0.01), -1, 0, -x + 0.01);
    if (t.length < 3) return null;
    var q = t.map(function (p) { return p[1]; }), a = Math.min.apply(null, q), b = Math.max.apply(null, q);
    return b - a > 0.2 ? { x: x, z: (a + b) / 2, largo: b - a, a: a, b: b, giro: Math.PI / 2 } : null;
  }

  var PISOS = [
    /* 0) MADERA FINA */
    function (f, P) {
      var r = azar(9001), borde = contorno(f), c = centroDe(borde);
      function j(k) { return (r() - 0.5) * k; }
      f.lados.forEach(function (l, n) {
        P(0, 'corteza', ramaLado(f, n, 0.105, Y0 + 0.098, 0.082, 9010 + n, 0.016));
        var e = esquina(f, n, 0.125);
        P(0, 'corteza', palo([[e.x, Y0, e.z], [e.x, Y0 + ALTO * 0.5, e.z], [e.x, YT + 0.004, e.z]], 0.092, n, 8));
        [Y0 + 0.012, YT - 0.075].forEach(function (y) { P(2, 'cuerda', mover(amarre(y, y + 0.06, 0.1), [e.x, 0, e.z])); });
      });
      [-0.7, 0, 0.7].forEach(function (dx, k) {                                     // viguetas por debajo
        var t = travesano(achicar(borde, 0.12), c[0] + dx, 0.1);
        if (t) P(0, 'corteza', palo([[t.x, Y0 + 0.048, t.a], [t.x + j(0.03), Y0 + 0.046, t.z], [t.x, Y0 + 0.048, t.b]], 0.045, k));
      });
      var dentro = achicar(borde, 0.11), zs = dentro.map(function (p) { return p[1]; }), z0 = Math.min.apply(null, zs), z1 = Math.max.apply(null, zs);
      var n = Math.round((z1 - z0) / 0.112);
      for (var i = 0; i < n; i++) {                                                 // ramas juntas
        var z = z0 + (i + 0.5) * (z1 - z0) / n, tira = cortar(cortar(dentro, 0, 1, z + 0.004), 0, -1, -z + 0.004);
        if (tira.length < 3) continue;
        var xs = tira.map(function (p) { return p[0]; }), a = Math.min.apply(null, xs) + j(0.05), b = Math.max.apply(null, xs) + j(0.05);
        if (b - a < 0.15) continue;
        P(2, i % 3 ? 'clara' : 'corteza', palo([[a, YT - 0.06 + j(0.01), z], [mez(a, b, 0.35), YT - 0.06 + j(0.014), z + j(0.018)], [mez(a, b, 0.7), YT - 0.06 + j(0.014), z + j(0.018)], [b, YT - 0.06 + j(0.01), z]], 0.054, i, 6));
      }
      [-0.62, 0.05, 0.68].forEach(function (dx, k) {                                // amarres por arriba
        var t = travesano(achicar(borde, 0.18), c[0] + dx, 0.1); if (!t) return;
        for (var z = t.a + 0.12; z < t.b - 0.05; z += 0.58) P(2, 'cuerda', mover(caja(0.03, 0.012, 0.15, 0.006), [t.x, YT - 0.004, z], [0, 0.5 * (k - 1) + j(0.3), 0]));
      });
    },
    /* 1) TABLAS */
    function (f, P) {
      var borde = contorno(f), c = centroDe(borde);
      P(0, 'sombra', losa(achicar(borde, 0.08), Y0 + 0.062, YT - 0.052, 0, 1));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), tr = esArco(l) ? 16 : 1;
        for (var i = 0; i < tr; i++) {
          var q = enLado(l, (i + 0.5) / tr, ORILLA + 0.055); q.y = Y0 + ALTO / 2;
          P(0, 'viga', bloque(L / tr - (esArco(l) ? -0.004 : 0.2), ALTO - 0.012, 0.11, 0.016, q, esArco(l) ? 0.002 : 0.006, n * 20 + i));
        }
        var cuantos = Math.round(L / 0.5);
        for (var k = 0; k < cuantos; k++) { var p = enLado(l, (k + 0.5) / cuantos, ORILLA); P(0, 'clavo', mover(remache(0.02, 0.014), [p.x, Y0 + ALTO / 2, p.z], [-Math.PI / 2, p.giro, 0])); }
        var e = esquina(f, n, 0.115);
        P(0, 'viga', bloque(0.19, ALTO, 0.19, 0.025, { x: e.x, y: Y0 + ALTO / 2, z: e.z, giro: e.giro }, 0.006, n + 40));
        [[-0.04, -0.035], [0.04, 0.035]].forEach(function (o) { P(2, 'clavo', mover(remache(0.019, 0.012), [e.x + o[0], YT - 0.002, e.z + o[1]])); });
      });
      entablado(P, achicar(borde, ORILLA + 0.1), YT - 0.056, YT - 0.002, 9101, true, 2);
      entablado(P, achicar(borde, ORILLA + 0.1), Y0 + 0.028, Y0 + 0.068, 9151, false, 1);          // cara de abajo
      [-0.68, 0.04, 0.72].forEach(function (dx, k) {
        var t = travesano(achicar(borde, 0.13), c[0] + dx, 0.11);
        if (t) P(0, 'viga', bloque(t.largo, 0.032, 0.11, 0.01, { x: t.x, y: Y0 + 0.017, z: t.z, giro: t.giro }, 0.004, k));
      });
    },
    /* 2) PIEDRA */
    function (f, P) {
      var r = azar(9201), borde = contorno(f);
      P(0, 'argamasa', losa(achicar(borde, 0.09), Y0 + 0.032, YT - 0.032, 0, 1.2));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), t = 0.14, k = 0, fin = L - 0.14;
        while (t < fin - 0.05) {
          var a = 0.36 + r() * 0.28; if (esArco(l)) a *= 0.72;
          if (fin - t - a < 0.22) a = fin - t;
          var q = enLado(l, (t + a / 2) / L, ORILLA + 0.108 + r() * 0.008); q.y = Y0 + ALTO / 2;
          P(1, (k + n) % 3 ? 'piedra' : 'piedraB', bloque(a - 0.016, ALTO - 0.012 - r() * 0.006, 0.195, 0.034, q, 0.014, n * 50 + k));
          t += a; k++;
        }
        var e = esquina(f, n, 0.15);
        P(0, 'piedraB', bloque(0.25, ALTO, 0.25, 0.045, { x: e.x, y: Y0 + ALTO / 2, z: e.z, giro: e.giro }, 0.01, n + 90));
      });
      var dentro = achicar(borde, 0.225), semillas = [];
      for (var i = -3; i <= 3; i++) for (var k = -3; k <= 3; k++) {
        var s = [i * 0.62 + (k % 2) * 0.2 + (r() - 0.5) * 0.3, k * 0.6 + (r() - 0.5) * 0.3];
        if (achicarContiene(dentro, s, 0.06)) semillas.push(s);
      }
      celdasEn(dentro, semillas, 0.012).forEach(function (c, i) {
        P(2, i % 3 === 0 ? 'piedraB' : 'piedra', losa(c, YT - 0.062, YT - 0.002 - r() * 0.012, 0.018, 1.15));
        P(1, i % 2 ? 'piedraB' : 'piedra', losa(c, Y0 + 0.004 + r() * 0.012, Y0 + 0.058, 0, 1.15));
      });
    },
    /* 3) METAL */
    function (f, P) {
      var borde = contorno(f), c = centroDe(borde);
      P(0, 'sombra', losa(achicar(borde, 0.09), Y0 + 0.062, YT - 0.044, 0, 1));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), tr = esArco(l) ? 12 : 1;
        for (var i = 0; i < tr; i++) {
          var q = enLado(l, (i + 0.5) / tr, ORILLA + 0.05);
          [[Y0 + 0.03, 0.06], [YT - 0.032, 0.058]].forEach(function (h) { q.y = h[0]; P(0, 'viga', bloque(L / tr + (esArco(l) ? 0.012 : -0.16), h[1], 0.1, 0.01, q)); });
          var m = enLado(l, (i + 0.5) / tr, ORILLA + 0.062); m.y = Y0 + ALTO / 2;
          P(1, n % 2 ? 'chapaB' : 'chapaPintada', bloque(L / tr + (esArco(l) ? 0.012 : -0.16), ALTO - 0.09, 0.05, 0.008, m));
        }
        var cuantos = Math.max(3, Math.round(L / 0.36));
        for (var k = 0; k < cuantos; k++) {
          var p = enLado(l, (k + 0.5) / cuantos, ORILLA);
          [Y0 + 0.03, YT - 0.032].forEach(function (y) { P(0, 'perno', mover(remache(0.018, 0.014), [p.x, y, p.z], [-Math.PI / 2, p.giro, 0])); });
        }
        var e = esquina(f, n, 0.13);
        P(0, 'viga', bloque(0.21, ALTO, 0.21, 0.028, { x: e.x, y: Y0 + ALTO / 2, z: e.z, giro: e.giro }));
        P(2, 'perno', disco(e.x, YT + 0.006, e.z, 0.048, 0.016, 6));
      });
      var dentro = achicar(borde, 0.105);
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s, i) {
        var parte = limpiar(cortar(cortar(dentro, -s[0], 0, -s[0] * c[0] - 0.008), 0, -s[1], -s[1] * c[1] - 0.008));
        if (parte.length < 3) return;
        P(2, 'diamante', losa(parte, YT - 0.046, YT - 0.004 - (i % 2) * 0.003, 0.008, 0.7, { u: i * 0.37, v: i * 0.61 }));
        P(1, i % 2 ? 'chapaB' : 'chapaPintada', losa(parte, Y0 + 0.032, Y0 + 0.064, 0, 0.8, { u: i * 0.23, v: i * 0.71 }));
        var orilla = limpiar(achicar(parte, 0.07)); if (orilla.length < 3) return;
        var cerrada = orilla.concat([orilla[0]]), n = Math.max(4, Math.round(largoDe(cerrada) / 0.42));
        for (var k = 0; k < n; k++) { var q = enLado(cerrada, (k + 0.5) / n, 0); P(2, 'perno', mover(remache(0.022, 0.014), [q.x, YT - 0.003, q.z])); }
      });
      [-0.68, 0.04, 0.72].forEach(function (dx) {
        var t = travesano(achicar(borde, 0.11), c[0] + dx, 0.1);
        if (!t) return;
        P(0, 'viga', bloque(t.largo, 0.036, 0.09, 0.008, { x: t.x, y: Y0 + 0.018, z: t.z, giro: t.giro }));
        for (var z = t.a + 0.14; z < t.b - 0.08; z += 0.4) P(0, 'perno', mover(remache(0.016, 0.012), [t.x, Y0 - 0.001, z], [Math.PI, 0, 0]));
      });
    },
    /* 4) NAVE ESPACIAL */
    function (f, P) {
      var borde = contorno(f), c = centroDe(borde);
      function a(d, y) { return [metido(f, d), y]; }
      P(0, 'casco', anillos([a(0.07, Y0), a(ORILLA, Y0 + 0.045), a(ORILLA, Y0 + 0.07), a(0.05, Y0 + 0.085), a(0.05, Y0 + 0.125), a(ORILLA, Y0 + 0.14), a(ORILLA, YT - 0.035), a(0.05, YT - 0.01)], false, 1.1));
      P(1, 'luz', anillos([a(0.044, Y0 + 0.09), a(0.04, Y0 + 0.105), a(0.044, Y0 + 0.12)], false, 1));
      P(2, 'placa', anillos([a(0.05, YT - 0.01), a(0.065, YT), a(0.17, YT), a(0.182, YT - 0.012), a(0.182, YT - 0.05)], false, 1.1));
      P(0, 'brillo', losa(achicar(borde, 0.175), YT - 0.066, YT - 0.036, 0, 1));
      P(0, 'casco', losa(achicar(borde, 0.065), Y0 + 0.012, YT - 0.066, 0, 1));
      f.lados.forEach(function (l, n) {
        for (var m = 0; m < (esArco(l) ? 8 : 5); m++) {
          var t = enLado(l, (m + 0.5) / (esArco(l) ? 8 : 5), 0.118);
          P(2, 'luz', mover(caja(0.15, 0.008, 0.02, 0.003), [t.x, YT + 0.001, t.z], [0, t.giro, 0]));
        }
        var e = esquina(f, n, 0.18);
        P(0, 'casco', mover(torno([[0.0001, 0], [0.12, 0], [0.14, 0.03], [0.14, ALTO - 0.025], [0.115, ALTO + 0.008], [0.0001, ALTO + 0.008]], 6), [e.x, Y0, e.z]));
        P(2, 'luz', mover(aro(0.065, 0.011, 24, 6), [e.x, YT + 0.012, e.z], [Math.PI / 2, 0, 0]));
        P(2, 'placa', disco(e.x, YT + 0.012, e.z, 0.04, 0.014, 6));
      });
      var dentro = achicar(borde, 0.197), paso = 0.56, semillas = [];
      for (var i = -5; i <= 5; i++) for (var k = -5; k <= 5; k++) {
        var s = [c[0] + (i + (Math.abs(k) % 2) * 0.5) * paso, c[1] + k * paso * 0.866];
        if (achicarContiene(dentro, s, -0.16)) semillas.push(s);
      }
      var oscuras = azar(9405);
      celdasEn(dentro, semillas, 0.011).forEach(function (h) { P(2, oscuras() < 0.13 ? 'casco' : 'placa', losa(h, YT - 0.044, YT - 0.002, 0.012, 1.3)); });
      P(2, 'casco', disco(c[0], YT + 0.002, c[1], 0.27, 0.018, 28));
      P(2, 'luz', mover(aro(0.2, 0.012, 36, 6), [c[0], YT + 0.012, c[1]], [Math.PI / 2, 0, 0]));
      P(2, 'luz', mover(aro(0.075, 0.009, 24, 6), [c[0], YT + 0.012, c[1]], [Math.PI / 2, 0, 0]));
      P(1, 'casco', disco(c[0], Y0 + 0.008, c[1], 0.4, 0.016, 28));                 // cara de abajo con su lámpara
      P(1, 'luz', mover(aro(0.32, 0.014, 40, 6), [c[0], Y0 - 0.001, c[1]], [Math.PI / 2, 0, 0]));
      f.lados.forEach(function (l) {                                                // paneles y luces del techo interior
        for (var m = 0; m < (esArco(l) ? 5 : 3); m++) {
          var t = enLado(l, (m + 0.5) / (esArco(l) ? 5 : 3), 0.31);
          P(1, 'placa', mover(caja(0.52, 0.012, 0.2, 0.005), [t.x, Y0 + 0.01, t.z], [0, t.giro, 0]));
          P(1, 'luz', mover(caja(0.34, 0.008, 0.028, 0.003), [t.x, Y0 + 0.001, t.z], [0, t.giro, 0]));
        }
      });
    }
  ];

  /* Marcos de suelo: solo la franja del borde, cerrada por todos sus lados */
  var MARCOS_SUELO = [
    /* 0) MADERA FINA */
    function (f, P) {
      var r = azar(9501);
      f.lados.forEach(function (l, n) {
        P(0, 'corteza', ramaLado(f, n, 0.11, Y0 + 0.098, 0.088, 9510 + n, 0.016));
        P(1, 'clara', ramaLado(f, n, ANCHO - 0.07, Y0 + 0.09, 0.07, 9530 + n, 0.018));
        var L = largoDe(l), k = Math.round(L / 0.34);
        for (var i = 1; i < k; i++) {                                               // palitos cruzados con cuerda
          var a = enLado(l, i / k + (r() - 0.5) * 0.02, 0.06), b = enLado(l, i / k + (r() - 0.5) * 0.02, ANCHO - 0.03);
          if (i < 2 && !esArco(l) || i > k - 2 && !esArco(l)) continue;
          P(2, i % 2 ? 'clara' : 'corteza', palo([[a.x, YT - 0.038, a.z], [(a.x + b.x) / 2, YT - 0.026, (a.z + b.z) / 2], [b.x, YT - 0.045, b.z]], 0.034, i, 6));
          if (i % 2) { var m = enLado(l, i / k, 0.11); P(2, 'cuerda', mover(caja(0.07, 0.014, 0.12, 0.006), [m.x, YT - 0.006, m.z], [0, m.giro + (r() - 0.5) * 0.8, 0])); }
        }
        [ANCHO - 0.1, 0.15].forEach(function (d, k) {
          var e = esquina(f, n, d);
          P(0, 'corteza', palo([[e.x, Y0, e.z], [e.x, Y0 + ALTO * 0.5, e.z], [e.x, YT + (k ? 0.004 : -0.004), e.z]], k ? 0.1 : 0.072, n + k, 8));
          [Y0 + 0.012, YT - 0.072].forEach(function (y) { P(2, 'cuerda', mover(amarre(y, y + 0.058, k ? 0.108 : 0.08), [e.x, 0, e.z])); });
        });
      });
    },
    /* 1) TABLAS */
    function (f, P) {
      var r = azar(9601);
      P(0, 'viga', corona(f, ORILLA, 0.12, Y0, YT - 0.012, 0.016, 1));
      P(0, 'viga', corona(f, ANCHO - 0.09, ANCHO, Y0, YT - 0.02, 0.016, 1));
      P(0, 'sombra', corona(f, 0.1, ANCHO - 0.07, Y0 + 0.07, YT - 0.06, 0.006, 1));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), k = esArco(l) ? 9 : 4;
        for (var i = 0; i < k; i++) {
          var a = i / k, b = (i + 1) / k, hueco = 0.006 / L;
          var t = franja(f, n, 0.075, ANCHO - 0.045, a + hueco, b - hueco);
          P(2, ['tabla', 'tablaB', 'tablaC'][(i + n) % 3], losa(t, YT - 0.065, YT - 0.002 - r() * 0.005, 0.008, 1.1, { u: r(), v: r() }));
          P(1, ['tablaB', 'tabla', 'tablaC'][(i + n) % 3], losa(t, Y0 + 0.02, Y0 + 0.072, 0, 1.1, { u: r(), v: r() }));
          [a + 0.07 / L, b - 0.07 / L].forEach(function (s) {
            if (s * L < 0.32 || s * L > L - 0.32) return;                          // en las puntas no se salen
            [0.14, ANCHO - 0.11].forEach(function (d) { var p = enLado(l, s, d); P(2, 'clavo', mover(remache(0.017, 0.012), [p.x, YT - 0.004, p.z])); });
          });
        }
        var e = esquina(f, n, 0.13);
        P(0, 'viga', bloque(0.2, ALTO + 0.012, 0.2, 0.028, { x: e.x, y: Y0 + (ALTO + 0.012) / 2, z: e.z, giro: e.giro }, 0.006, n + 40));
        [[-0.04, -0.035], [0.04, 0.035]].forEach(function (o) { P(2, 'clavo', mover(remache(0.02, 0.014), [e.x + o[0], YT + 0.01, e.z + o[1]])); });
      });
    },
    /* 2) PIEDRA */
    function (f, P) {
      var r = azar(9701);
      P(0, 'argamasa', corona(f, 0.07, ANCHO - 0.05, Y0 + 0.02, YT - 0.04, 0.008, 1.2));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l);
        [[ORILLA + 0.1, 0.19, Y0, 0.125, 0.14], [ANCHO - 0.095, 0.185, Y0, 0.12, ANCHO - 0.05]].forEach(function (h, fila) {   // sillares por fuera y por dentro
          var t = h[4], k = 0, fin = L - h[4];
          while (t < fin - 0.05) {
            var a = 0.32 + r() * 0.26; if (esArco(l)) a *= 0.75;
            if (fin - t - a < 0.2) a = fin - t;
            var q = enLado(l, (t + a / 2) / L, h[0] + r() * 0.006); q.y = h[2] + h[3] / 2;
            if (a > 0.08) P(1, (k + fila) % 3 ? 'piedra' : 'piedraB', bloque(a - 0.016, h[3] - 0.006, h[1], 0.032, q, 0.014, n * 60 + fila * 25 + k));
            t += a; k++;
          }
        });
        var piezas = esArco(l) ? 8 : 4;
        for (var i = 0; i < piezas; i++) {                                          // losas de arriba
          var g = 0.008 / L;
          P(2, (i + n) % 3 ? 'piedra' : 'piedraB', losa(franja(f, n, 0.04, ANCHO - 0.025, i / piezas + g, (i + 1) / piezas - g), YT - 0.083, YT - 0.002 - r() * 0.012, 0.022, 1.15));
        }
        var e = esquina(f, n, 0.16);
        P(0, 'piedraB', bloque(0.27, ALTO + 0.014, 0.27, 0.05, { x: e.x, y: Y0 + (ALTO + 0.014) / 2, z: e.z, giro: e.giro }, 0.012, n + 90));
      });
    },
    /* 3) METAL */
    function (f, P) {
      P(0, 'viga', corona(f, ORILLA, 0.11, Y0, YT - 0.008, 0.012, 1));
      P(0, 'viga', corona(f, ANCHO - 0.085, ANCHO, Y0, YT - 0.016, 0.012, 1));
      P(1, 'sombra', corona(f, 0.09, ANCHO - 0.07, Y0 + 0.04, YT - 0.045, 0.004, 1));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), k = esArco(l) ? 6 : 2;
        for (var i = 0; i < k; i++) {
          var g = 0.007 / L;
          P(2, 'diamante', losa(franja(f, n, 0.085, ANCHO - 0.05, i / k + g, (i + 1) / k - g), YT - 0.048, YT - 0.002 - (i % 2) * 0.003, 0.008, 0.7, { u: i * 0.37 + n * 0.2, v: i * 0.61 }));
          P(1, n % 2 ? 'chapaB' : 'chapaPintada', losa(franja(f, n, 0.085, ANCHO - 0.05, i / k + g, (i + 1) / k - g), Y0 + 0.012, Y0 + 0.045, 0, 0.8, { u: i * 0.2, v: n * 0.3 }));
        }
        var cuantos = Math.max(3, Math.round(L / 0.34));
        for (var m = 0; m < cuantos; m++) {
          var s = (m + 0.5) / cuantos;
          var p = enLado(l, s, ORILLA); P(0, 'perno', mover(remache(0.021, 0.016), [p.x, Y0 + ALTO * 0.5, p.z], [-Math.PI / 2, p.giro, 0]));
          if (s * L > 0.3 && s * L < L - 0.3) [0.052, ANCHO - 0.043].forEach(function (d, j) { var q = enLado(l, s, d); P(2, 'perno', mover(remache(0.019, 0.012), [q.x, YT - (j ? 0.018 : 0.01), q.z])); });
        }
        var e = esquina(f, n, 0.14);
        P(0, 'viga', bloque(0.23, ALTO + 0.012, 0.23, 0.03, { x: e.x, y: Y0 + (ALTO + 0.012) / 2, z: e.z, giro: e.giro }));
        P(2, 'perno', disco(e.x, YT + 0.018, e.z, 0.052, 0.016, 6));
      });
    },
    /* 4) NAVE ESPACIAL */
    function (f, P) {
      var borde = contorno(f);
      function a(d, y) { return [metido(f, d), y]; }
      P(0, 'casco', anillos([a(0.07, Y0), a(ORILLA, Y0 + 0.045), a(ORILLA, Y0 + 0.07), a(0.05, Y0 + 0.085), a(0.05, Y0 + 0.125), a(ORILLA, Y0 + 0.14), a(ORILLA, YT - 0.035), a(0.05, YT - 0.01),
        a(ANCHO - 0.05, YT - 0.01), a(ANCHO, YT - 0.045), a(ANCHO, Y0 + 0.04), a(ANCHO - 0.045, Y0), a(0.07, Y0)], false, 1.1));
      P(1, 'luz', anillos([a(0.044, Y0 + 0.09), a(0.04, Y0 + 0.105), a(0.044, Y0 + 0.12)], false, 1));
      P(1, 'luz', anillos([a(ANCHO + 0.004, Y0 + 0.118), a(ANCHO + 0.007, Y0 + 0.105), a(ANCHO + 0.004, Y0 + 0.092)], false, 1));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), k = esArco(l) ? 6 : 3;
        for (var i = 0; i < k; i++) {
          var g = 0.012 / L;
          P(2, (i + n) % 4 === 1 ? 'casco' : 'placa', losa(franja(f, n, 0.07, ANCHO - 0.065, i / k + g, (i + 1) / k - g), YT - 0.03, YT + 0.003, 0.012, 1.3));
        }
        for (var m = 0; m < (esArco(l) ? 8 : 5); m++) {
          var t = enLado(l, (m + 0.5) / (esArco(l) ? 8 : 5), (ANCHO + 0.005) / 2);
          P(2, 'luz', mover(caja(0.17, 0.008, 0.024, 0.003), [t.x, YT + 0.004, t.z], [0, t.giro, 0]));
        }
        var e = esquina(f, n, 0.19);
        P(0, 'casco', mover(torno([[0.0001, 0], [0.14, 0], [0.165, 0.035], [0.165, ALTO - 0.02], [0.135, ALTO + 0.018], [0.0001, ALTO + 0.018]], 6), [e.x, Y0, e.z]));
        P(2, 'luz', mover(aro(0.078, 0.012, 24, 6), [e.x, YT + 0.022, e.z], [Math.PI / 2, 0, 0]));
        P(2, 'placa', disco(e.x, YT + 0.022, e.z, 0.048, 0.016, 6));
      });
    }
  ];

  /* =====================================================================
     ESCOTILLAS: piso con un hueco de su misma forma y una tapa con bisagra
     ===================================================================== */
  var HUECOS = { cuadrada: { d: 0.76, bisagra: 2 }, triangulo: { d: 0.37, bisagra: 1 }, curva: { d: 0.62, bisagra: 0 } };
  var ABRE = 1.85;                                              // cuánto se levanta la tapa (radianes)
  function definirHueco(f, nombre) {
    var D = HUECOS[nombre].d, n = HUECOS[nombre].bisagra, poli = metido(f, D), ini = 0;
    for (var k = 0; k < n; k++) ini += f.lados[k].length - 1;
    var a = poli[ini], b = poli[(ini + 1) % poli.length], medio = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    var giro = Math.atan2(-(b[1] - a[1]), b[0] - a[0]), co = Math.cos(giro), se = Math.sin(giro);
    function aLocal(p) { var x = p[0] - medio[0], z = p[1] - medio[1]; return [x * co - z * se, x * se + z * co]; }
    var tapa = metido(f, D + 0.012).map(aLocal), area = 0, c = [0, 0];       // centro por área (en la curva el promedio de puntos se va al arco)
    tapa.forEach(function (p, i) { var q = tapa[(i + 1) % tapa.length], k = p[0] * q[1] - q[0] * p[1]; area += k; c[0] += (p[0] + q[0]) * k; c[1] += (p[1] + q[1]) * k; });
    c = [c[0] / (3 * area), c[1] / (3 * area)];
    return { d: D, poli: poli, medio: medio, giro: giro, tapa: tapa, centro: c, largo: Math.hypot(b[0] - a[0], b[1] - a[1]), lado: c[1] > 0 ? 1 : -1 };
  }
  // Recorre en bandas el piso que queda entre el borde y el hueco
  function bandas(f, d0, d1, ancho, poner) {
    var n = Math.max(1, Math.round((d1 - d0) / ancho)), w = (d1 - d0) / n;
    for (var k = 0; k < n; k++) f.lados.forEach(function (l, s) { poner(d0 + k * w, d0 + (k + 1) * w, s, l, k); });
  }
  function trozosDe(f, s, d0, d1, cuantos, junta, poner) {
    var L = largoDe(f.lados[s]);
    for (var i = 0; i < cuantos; i++) poner(franja(f, s, d0, d1, i / cuantos + (i ? junta / L : 0.004 / L), (i + 1) / cuantos - (i < cuantos - 1 ? junta / L : 0.004 / L)), i);
  }
  // Tiras de la tapa, paralelas a la bisagra
  function tirasTapa(h, ancho, junta, poner) {
    var zs = h.tapa.map(function (p) { return p[1]; }), z0 = Math.min.apply(null, zs), z1 = Math.max.apply(null, zs), n = Math.max(1, Math.round((z1 - z0) / ancho));
    for (var i = 0; i < n; i++) {
      var a = z0 + i * (z1 - z0) / n + junta, b = z0 + (i + 1) * (z1 - z0) / n - junta;
      var t = limpiar(cortar(cortar(h.tapa, 0, 1, b), 0, -1, -a));
      if (t.length < 3) continue;
      var xs = t.map(function (p) { return p[0]; });
      poner(t, i, (a + b) / 2, Math.min.apply(null, xs), Math.max.apply(null, xs));
    }
  }
  // Franja a lo largo de z (travesaño de la tapa) en la posición x
  function barraTapa(h, x, margen) {
    var t = cortar(cortar(achicar(h.tapa, margen), 1, 0, x + 0.01), -1, 0, -x + 0.01);
    if (t.length < 3) return null;
    var q = t.map(function (p) { return p[1]; }), a = Math.min.apply(null, q), b = Math.max.apply(null, q);
    return b - a > 0.15 ? { x: x, z: (a + b) / 2, largo: b - a, a: a, b: b } : null;
  }
  function puntoTapa(h, f) { return [h.centro[0], mez(0, h.centro[1], f)]; }            // f = 1 en el centro, > 1 hacia el borde libre
  function bisagras(h, P, mat, radio) {
    [-0.3, 0.3].forEach(function (k) { P(3, mat, mover(cil(radio, 0.2, 10, 0.008), [k * h.largo, -0.006, h.lado * 0.012], [0, 0, Math.PI / 2])); });
  }

  var ESCOTILLAS = [
    /* 0) MADERA FINA */
    function (f, P, h) {
      var r = azar(9301), D = h.d;
      f.lados.forEach(function (l, n) {
        P(0, 'corteza', ramaLado(f, n, 0.105, Y0 + 0.098, 0.082, 9310 + n, 0.016));
        var e = esquina(f, n, 0.125);
        P(0, 'corteza', palo([[e.x, Y0, e.z], [e.x, Y0 + ALTO * 0.5, e.z], [e.x, YT + 0.004, e.z]], 0.092, n, 8));
        [Y0 + 0.012, YT - 0.075].forEach(function (y) { P(2, 'cuerda', mover(amarre(y, y + 0.06, 0.1), [e.x, 0, e.z])); });
        var cuantas = Math.round((D - 0.2) / 0.108);
        for (var k = 0; k < cuantas; k++) P(2, k % 3 ? 'clara' : 'corteza', ramaLado(f, n, 0.19 + k * (D - 0.25) / cuantas, YT - 0.062, 0.054, 9340 + n * 20 + k, 0.014));
        P(1, 'corteza', ramaLado(f, n, D - 0.04, YT - 0.032, 0.046, 9380 + n, 0.006));               // brocal del hueco
        var L = largoDe(l), viguetas = Math.max(2, Math.round(L / 0.8));
        for (var i = 0; i < viguetas; i++) {
          var a = enLado(l, (i + 0.5) / viguetas, 0.11), b = enLado(l, (i + 0.5) / viguetas, D - 0.03);
          P(0, 'corteza', palo([[a.x, Y0 + 0.05, a.z], [(a.x + b.x) / 2, Y0 + 0.046 + r() * 0.01, (a.z + b.z) / 2], [b.x, Y0 + 0.07, b.z]], 0.043, i, 6));
          var m = enLado(l, (i + 0.5) / viguetas, D - 0.04); P(2, 'cuerda', mover(caja(0.034, 0.016, 0.13, 0.006), [m.x, YT + 0.012, m.z], [0, m.giro + (r() - 0.5) * 0.8, 0]));
        }
      });
      tirasTapa(h, 0.108, 0, function (t, i, z, a, b) {
        if (b - a > 0.1) P(3, i % 3 ? 'clara' : 'corteza', palo([[a + 0.01, -0.058, z], [mez(a, b, 0.5), -0.056 + (r() - 0.5) * 0.008, z + (r() - 0.5) * 0.012], [b - 0.01, -0.058, z]], 0.05, i, 6));
      });
      [-0.22, 0.22].forEach(function (k, j) {
        var t = barraTapa(h, h.centro[0] + k * h.largo, 0.06); if (!t) return;
        P(3, 'corteza', palo([[t.x, -0.012, t.a], [t.x + (r() - 0.5) * 0.02, -0.008, t.z], [t.x, -0.012, t.b]], 0.026, j, 6));
        for (var z = t.a + 0.08; z < t.b - 0.04; z += 0.26) P(3, 'cuerda', mover(caja(0.1, 0.012, 0.03, 0.005), [t.x, 0.014, z], [0, (r() - 0.5) * 0.9, 0]));
      });
      var q = puntoTapa(h, 1.35);
      P(3, 'cuerda', mover(aro(0.085, 0.016, 18, 5), [q[0], 0.004, q[1]], [Math.PI / 2, 0, 0]));
      P(3, 'cuerda', mover(aro(0.085, 0.016, 18, 5), [q[0], -0.118, q[1]], [Math.PI / 2, 0, 0]));       // jalador de abajo
      [-0.3, 0.3].forEach(function (k) { P(3, 'cuerda', mover(caja(0.07, 0.07, 0.11, 0.025), [k * h.largo, -0.045, h.lado * 0.03])); });
    },
    /* 1) TABLAS */
    function (f, P, h) {
      var r = azar(9401), D = h.d;
      P(0, 'sombra', corona(f, 0.1, D - 0.05, Y0 + 0.062, YT - 0.052, 0.004, 1));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), tr = esArco(l) ? 16 : 1;
        for (var i = 0; i < tr; i++) {
          var q = enLado(l, (i + 0.5) / tr, ORILLA + 0.055); q.y = Y0 + ALTO / 2;
          P(0, 'viga', bloque(L / tr - (esArco(l) ? -0.004 : 0.2), ALTO - 0.012, 0.11, 0.016, q, esArco(l) ? 0.002 : 0.006, n * 20 + i));
        }
        var e = esquina(f, n, 0.115);
        P(0, 'viga', bloque(0.19, ALTO, 0.19, 0.025, { x: e.x, y: Y0 + ALTO / 2, z: e.z, giro: e.giro }, 0.006, n + 40));
        [[-0.04, -0.035], [0.04, 0.035]].forEach(function (o) { P(2, 'clavo', mover(remache(0.019, 0.012), [e.x + o[0], YT - 0.002, e.z + o[1]])); });
      });
      bandas(f, ORILLA + 0.11, D - 0.07, 0.22, function (d0, d1, s, l, k) {
        var cuantos = esArco(l) ? 5 : (largoDe(l) > 2 && k % 2 ? 2 : 1);
        trozosDe(f, s, d0 + 0.006, d1 - 0.006, cuantos, 0.006, function (t, i) {
          P(2, ['tabla', 'tablaB', 'tablaC'][(k * 2 + s + i) % 3], losa(t, YT - 0.058, YT - 0.002 - r() * 0.005, 0.007, 1.1, { u: r(), v: r() }));
          P(1, ['tablaB', 'tabla', 'tablaC'][(k + s * 2 + i) % 3], losa(t, Y0 + 0.028, Y0 + 0.068, 0, 1.1, { u: r(), v: r() }));
        });
      });
      P(1, 'viga', corona(f, D - 0.075, D, Y0 + 0.004, YT + 0.016, 0.014, 1));                       // brocal
      f.lados.forEach(function (l) {
        var cuantos = Math.max(2, Math.round(largoDe(l) / 0.55));
        for (var i = 0; i < cuantos; i++) {
          var s = (i + 0.5) / cuantos, L = largoDe(l); if (s * L < D || s * L > L - D) continue;
          [ORILLA + 0.18, D - 0.15].forEach(function (d) { var p = enLado(l, s, d); P(2, 'clavo', mover(remache(0.016, 0.012), [p.x, YT - 0.003, p.z])); });
        }
      });
      tirasTapa(h, 0.2, 0.005, function (t, i) { P(3, ['tabla', 'tablaC', 'tablaB'][i % 3], losa(t, -0.07, -0.008 - r() * 0.004, 0.007, 1.1, { u: r(), v: r() })); });
      [-0.25, 0.25].forEach(function (k, j) {
        var t = barraTapa(h, h.centro[0] + k * h.largo, 0.07); if (!t) return;
        P(3, 'viga', bloque(t.largo, 0.024, 0.11, 0.008, { x: t.x, y: -0.001, z: t.z, giro: Math.PI / 2 }, 0.002, j));
        [t.a + 0.05, t.z, t.b - 0.05].forEach(function (z) { P(3, 'clavo', mover(remache(0.019, 0.014), [t.x, 0.014, z])); });
        P(3, 'clavo', mover(caja(0.07, 0.014, 0.26, 0.005), [k * h.largo, 0.004, h.lado * 0.13]));
      });
      var q = puntoTapa(h, 1.35);
      P(3, 'clavo', mover(caja(0.14, 0.012, 0.14, 0.005), [q[0], -0.004, q[1]]));
      P(3, 'clavo', mover(aro(0.08, 0.014, 18, 5), [q[0], 0.012, q[1]], [Math.PI / 2, 0, 0]));
      P(3, 'clavo', mover(aro(0.08, 0.014, 18, 5), [q[0], -0.082, q[1]], [Math.PI / 2, 0, 0]));         // jalador de abajo
      bisagras(h, P, 'clavo', 0.022);
    },
    /* 2) PIEDRA */
    function (f, P, h) {
      var r = azar(9501), D = h.d;
      P(0, 'argamasa', corona(f, 0.09, D - 0.03, Y0 + 0.032, YT - 0.032, 0.006, 1.2));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), t = 0.14, k = 0, fin = L - 0.14;
        while (t < fin - 0.05) {
          var a = 0.36 + r() * 0.28; if (esArco(l)) a *= 0.72;
          if (fin - t - a < 0.22) a = fin - t;
          var q = enLado(l, (t + a / 2) / L, ORILLA + 0.108 + r() * 0.008); q.y = Y0 + ALTO / 2;
          P(1, (k + n) % 3 ? 'piedra' : 'piedraB', bloque(a - 0.016, ALTO - 0.012 - r() * 0.006, 0.195, 0.034, q, 0.014, n * 50 + k));
          t += a; k++;
        }
        var e = esquina(f, n, 0.15);
        P(0, 'piedraB', bloque(0.25, ALTO, 0.25, 0.045, { x: e.x, y: Y0 + ALTO / 2, z: e.z, giro: e.giro }, 0.01, n + 90));
      });
      bandas(f, ORILLA + 0.215, D - 0.13, 0.34, function (d0, d1, s, l, k) {
        var cuantos = Math.max(1, Math.round(largoDe(l) / (esArco(l) ? 0.55 : 0.75)) - (k % 2));
        trozosDe(f, s, d0 + 0.007, d1 - 0.007, cuantos, 0.009, function (t, i) {
          P(2, (i + s + k) % 3 ? 'piedra' : 'piedraB', losa(t, YT - 0.062, YT - 0.002 - r() * 0.012, 0.018, 1.15));
          P(1, (i + k) % 2 ? 'piedraB' : 'piedra', losa(t, Y0 + 0.006 + r() * 0.012, Y0 + 0.058, 0, 1.15));
        });
      });
      f.lados.forEach(function (l, n) {                                                           // brocal de sillares
        trozosDe(f, n, D - 0.125, D, esArco(l) ? 5 : Math.max(2, Math.round(largoDe(l) / 0.85)), 0.008, function (t, i) {
          P(1, (i + n) % 2 ? 'piedraB' : 'piedra', losa(t, Y0 + 0.006, YT + 0.018 - r() * 0.006, 0.022, 1.15));
        });
      });
      tirasTapa(h, 0.5, 0.006, function (t, i) { P(3, i % 2 ? 'piedra' : 'piedraB', losa(t, -0.085, -0.012 - r() * 0.006, 0.018, 1.15)); });
      [-0.24, 0.24].forEach(function (k) {
        var t = barraTapa(h, h.centro[0] + k * h.largo, 0.03); if (!t) return;
        P(3, 'hierro', mover(caja(0.085, 0.018, t.largo, 0.006), [t.x, -0.006, t.z]));
        for (var z = t.a + 0.07; z < t.b - 0.03; z += 0.24) P(3, 'hierro', mover(remache(0.022, 0.016), [t.x, 0.008, z]));
      });
      var q = puntoTapa(h, 1.35);
      P(3, 'hierro', mover(caja(0.13, 0.016, 0.13, 0.006), [q[0], -0.006, q[1]]));
      P(3, 'hierro', mover(aro(0.085, 0.017, 20, 5), [q[0], 0.012, q[1]], [Math.PI / 2, 0, 0]));
      P(3, 'hierro', mover(aro(0.085, 0.017, 20, 5), [q[0], -0.098, q[1]], [Math.PI / 2, 0, 0]));       // jalador de abajo
      bisagras(h, P, 'hierro', 0.028);
    },
    /* 3) METAL */
    function (f, P, h) {
      var D = h.d;
      P(0, 'sombra', corona(f, 0.09, D - 0.04, Y0 + 0.062, YT - 0.044, 0.004, 1));
      f.lados.forEach(function (l, n) {
        var L = largoDe(l), tr = esArco(l) ? 12 : 1;
        for (var i = 0; i < tr; i++) {
          var q = enLado(l, (i + 0.5) / tr, ORILLA + 0.05);
          [[Y0 + 0.03, 0.06], [YT - 0.032, 0.058]].forEach(function (m) { q.y = m[0]; P(0, 'viga', bloque(L / tr + (esArco(l) ? 0.012 : -0.16), m[1], 0.1, 0.01, q)); });
          var c = enLado(l, (i + 0.5) / tr, ORILLA + 0.062); c.y = Y0 + ALTO / 2;
          P(1, n % 2 ? 'chapaB' : 'chapaPintada', bloque(L / tr + (esArco(l) ? 0.012 : -0.16), ALTO - 0.09, 0.05, 0.008, c));
        }
        var cuantos = Math.max(3, Math.round(L / 0.36));
        for (var k = 0; k < cuantos; k++) {
          var s = (k + 0.5) / cuantos, p = enLado(l, s, ORILLA);
          [Y0 + 0.03, YT - 0.032].forEach(function (y) { P(0, 'perno', mover(remache(0.018, 0.014), [p.x, y, p.z], [-Math.PI / 2, p.giro, 0])); });
          if (s * L > D && s * L < L - D) [0.16, D - 0.14].forEach(function (d) { var m = enLado(l, s, d); P(2, 'perno', mover(remache(0.022, 0.014), [m.x, YT - 0.003, m.z])); });
        }
        var e = esquina(f, n, 0.13);
        P(0, 'viga', bloque(0.21, ALTO, 0.21, 0.028, { x: e.x, y: Y0 + ALTO / 2, z: e.z, giro: e.giro }));
        P(2, 'perno', disco(e.x, YT + 0.006, e.z, 0.048, 0.016, 6));
        trozosDe(f, n, 0.105, D - 0.07, esArco(l) ? 4 : 1, 0.007, function (t, i) {
          P(2, 'diamante', losa(t, YT - 0.046, YT - 0.004 - (n % 2) * 0.003, 0.008, 0.7, { u: n * 0.37 + i * 0.2, v: n * 0.61 }));
          P(1, n % 2 ? 'chapaB' : 'chapaPintada', losa(t, Y0 + 0.032, Y0 + 0.064, 0, 0.8, { u: n * 0.23, v: i * 0.71 }));
        });
        for (var j = 0; j < (esArco(l) ? 3 : 2); j++) {
          var u = (j + 0.5) / (esArco(l) ? 3 : 2), a = enLado(l, u, 0.11), b = enLado(l, u, D - 0.05);
          P(0, 'viga', mover(caja(Math.hypot(b.x - a.x, b.z - a.z), 0.036, 0.08, 0.008), [(a.x + b.x) / 2, Y0 + 0.018, (a.z + b.z) / 2], [0, Math.atan2(-(b.z - a.z), b.x - a.x), 0]));
        }
      });
      P(1, 'viga', corona(f, D - 0.075, D, Y0 + 0.004, YT + 0.018, 0.012, 1));
      P(3, 'diamante', losa(h.tapa, -0.06, -0.012, 0.006, 0.7, { u: 0.2, v: 0.4 }));
      var marco = [desplazar(h.tapa, 0.0), desplazar(h.tapa, 0.085)];
      P(3, 'chapaB', anillos([[marco[0], -0.062], [marco[0], 0.001], [desplazar(h.tapa, 0.012), 0.008], [desplazar(h.tapa, 0.073), 0.008], [marco[1], 0.001], [marco[1], -0.02]], false, 1));
      var orilla = desplazar(h.tapa, 0.042), cerrada = orilla.concat([orilla[0]]), n2 = Math.max(6, Math.round(largoDe(cerrada) / 0.3));
      for (var k2 = 0; k2 < n2; k2++) { var q2 = enLado(cerrada, (k2 + 0.5) / n2, 0); P(3, 'perno', mover(remache(0.022, 0.015), [q2.x, 0.012, q2.z])); }
      var c = h.centro, R = 0.19;                                                                  // volante
      P(3, 'viga', disco(c[0], 0.012, c[1], 0.075, 0.05, 12));
      P(3, 'perno', mover(aro(R, 0.022, 32, 6), [c[0], 0.058, c[1]], [Math.PI / 2, 0, 0]));
      for (var g = 0; g < 3; g++) { var an = g * 2.0944 + 0.5; P(3, 'perno', mover(caja(R, 0.022, 0.028, 0.008), [c[0] + Math.cos(an) * R / 2, 0.05, c[1] - Math.sin(an) * R / 2], [0, an, 0])); }
      P(3, 'perno', disco(c[0], 0.05, c[1], 0.038, 0.04, 8));
      P(3, 'perno', mover(aro(0.09, 0.018, 22, 5), [c[0], -0.076, c[1]], [Math.PI / 2, 0, 0]));          // jalador de abajo
      bisagras(h, P, 'viga', 0.032);
    },
    /* 4) NAVE ESPACIAL */
    function (f, P, h) {
      var borde = contorno(f), D = h.d;
      function a(d, y) { return [metido(f, d), y]; }
      P(0, 'casco', anillos([a(0.07, Y0), a(ORILLA, Y0 + 0.045), a(ORILLA, Y0 + 0.07), a(0.05, Y0 + 0.085), a(0.05, Y0 + 0.125), a(ORILLA, Y0 + 0.14), a(ORILLA, YT - 0.035), a(0.05, YT - 0.01),
        a(0.16, YT - 0.01), a(0.19, YT - 0.05), a(0.19, Y0 + 0.012), a(0.07, Y0)], false, 1.1));
      P(1, 'luz', anillos([a(0.044, Y0 + 0.09), a(0.04, Y0 + 0.105), a(0.044, Y0 + 0.12)], false, 1));
      P(0, 'brillo', corona(f, 0.16, D - 0.06, YT - 0.066, YT - 0.038, 0.004, 1));
      P(0, 'casco', corona(f, 0.15, D - 0.04, Y0 + 0.012, YT - 0.064, 0.004, 1));
      P(1, 'casco', corona(f, D - 0.07, D, Y0 + 0.004, YT + 0.014, 0.016, 1));
      P(1, 'luz', corona(f, D - 0.045, D - 0.028, YT + 0.01, YT + 0.019, 0.003, 1));
      f.lados.forEach(function (l, n) {
        trozosDe(f, n, 0.17, D - 0.08, esArco(l) ? 5 : (largoDe(l) > 2.5 ? 3 : 2), 0.012, function (t, i) {
          P(2, (i + n) % 4 === 1 ? 'casco' : 'placa', losa(t, YT - 0.044, YT - 0.002, 0.012, 1.3));
        });
        for (var m = 0; m < (esArco(l) ? 8 : 5); m++) {
          var t = enLado(l, (m + 0.5) / (esArco(l) ? 8 : 5), 0.105);
          P(2, 'luz', mover(caja(0.15, 0.008, 0.02, 0.003), [t.x, YT - 0.006, t.z], [0, t.giro, 0]));
        }
        for (var j = 0; j < (esArco(l) ? 4 : 2); j++) {
          var u = enLado(l, (j + 0.5) / (esArco(l) ? 4 : 2), 0.33);
          P(1, 'placa', mover(caja(0.42, 0.012, 0.16, 0.005), [u.x, Y0 + 0.01, u.z], [0, u.giro, 0]));
          P(1, 'luz', mover(caja(0.28, 0.008, 0.026, 0.003), [u.x, Y0 + 0.001, u.z], [0, u.giro, 0]));
        }
        var e = esquina(f, n, 0.18);
        P(0, 'casco', mover(torno([[0.0001, 0], [0.12, 0], [0.14, 0.03], [0.14, ALTO - 0.025], [0.115, ALTO + 0.008], [0.0001, ALTO + 0.008]], 6), [e.x, Y0, e.z]));
        P(2, 'luz', mover(aro(0.065, 0.011, 24, 6), [e.x, YT + 0.012, e.z], [Math.PI / 2, 0, 0]));
        P(2, 'placa', disco(e.x, YT + 0.012, e.z, 0.04, 0.014, 6));
      });
      P(3, 'casco', losa(h.tapa, -0.072, -0.012, 0.014, 1.2));
      var dentro = desplazar(h.tapa, 0.09);
      P(3, 'placa', losa(dentro, -0.03, -0.002, 0.012, 1.3));
      var o = desplazar(h.tapa, 0.048);
      P(3, 'luz', anillos([[o, -0.012], [o, -0.005], [desplazar(h.tapa, 0.066), -0.005], [desplazar(h.tapa, 0.066), -0.012]], false, 1));
      var c = h.centro;
      P(3, 'casco', disco(c[0], 0.004, c[1], 0.21, 0.018, 28));
      P(3, 'luz', mover(aro(0.16, 0.012, 36, 6), [c[0], 0.014, c[1]], [Math.PI / 2, 0, 0]));
      P(3, 'luz', mover(aro(0.06, 0.009, 24, 6), [c[0], 0.014, c[1]], [Math.PI / 2, 0, 0]));
      for (var g = 0; g < 3; g++) { var an = g * 2.0944 + 0.5; P(3, 'luz', mover(caja(0.08, 0.007, 0.018, 0.003), [c[0] + Math.cos(an) * 0.11, 0.016, c[1] - Math.sin(an) * 0.11], [0, an, 0])); }
      var abajo = desplazar(h.tapa, 0.1), aba2 = desplazar(h.tapa, 0.118);                           // por debajo: luces y jalador
      P(3, 'luz', anillos([[abajo, -0.07], [abajo, -0.078], [aba2, -0.078], [aba2, -0.07]], false, 1));
      P(3, 'placa', disco(c[0], -0.078, c[1], 0.15, 0.016, 24));
      P(3, 'luz', mover(aro(0.085, 0.012, 28, 6), [c[0], -0.09, c[1]], [Math.PI / 2, 0, 0]));
      bisagras(h, P, 'placa', 0.03);
    }
  ];

  // Tapa: crujido según el material y golpe al llegar
  function sonidoTapa(nivel, abre) {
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
      g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(fuerza, t + Math.min(0.12, dura / 3)); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      s.connect(fi); fi.connect(g); g.connect(ctx.destination); s.start(t, Math.random() * 0.5); s.stop(t + dura + 0.02);
    }
    function tono(a, b, dura, fuerza, en) {
      var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + en;
      o.frequency.setValueAtTime(a, t); o.frequency.exponentialRampToValueAtTime(b, t + dura);
      g.gain.setValueAtTime(fuerza, t); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dura + 0.02);
    }
    var fin = abre ? 0.82 : 0.84;
    if (nivel === 4) { ruido(abre ? 700 : 3500, abre ? 3500 : 700, 0.9, 0.2, 0, 0.75); tono(abre ? 200 : 520, abre ? 520 : 200, 0.7, 0.1, 0); tono(1180, 1170, 0.14, 0.09, fin); return; }
    if (nivel === 2) { ruido(240, 170, 1.4, 0.7, 0, 0.8); tono(110, 55, 0.25, abre ? 0.25 : 0.5, fin); ruido(420, 250, 1, abre ? 0.4 : 0.8, fin, 0.2); return; }
    if (nivel === 3) { tono(310, 420, 0.55, 0.05, 0.02); ruido(1100, 1600, 5, 0.25, 0, 0.7); tono(140, 120, 0.4, abre ? 0.12 : 0.32, fin); tono(930, 910, 0.35, abre ? 0.08 : 0.16, fin); return; }
    ruido(900, 1500, 9, 0.3, 0, 0.65); ruido(380, 480, 1.2, 0.25, 0.05, 0.6); tono(200, 95, 0.14, abre ? 0.18 : 0.4, fin); ruido(600, 450, 1, abre ? 0.3 : 0.6, fin, 0.12);
  }

  /* =====================================================================
     EL PISO
     ===================================================================== */
  function geometriasPiso(nombre, marco, n) {
    var tapa = marco === 'escotilla', clave = (tapa ? 'escotilla' : marco ? 'marcoSuelo' : 'piso') + nombre + n;
    if (cache[clave]) return cache[clave];
    var grupos = [{}, {}, {}, {}], f = definirForma(nombre);
    (tapa ? ESCOTILLAS : marco ? MARCOS_SUELO : PISOS)[n](f, function (g, mat, pieza) { (grupos[g][mat] || (grupos[g][mat] = [])).push(pieza); }, tapa ? definirHueco(f, nombre) : null);
    return (cache[clave] = grupos.map(function (g) { return Object.keys(g).map(function (mat) { return { mat: mat, geo: unir(g[mat], 1.15) }; }); }));
  }
  function materialesPiso(n) {
    var m = materialesNivel(n);
    if (n === 2 && !m.hierro) m.hierro = material(guardada('forja', 512, texturaForja), new T.Color(0.4, 0.38, 0.36), 0.7);
    return m;
  }
  function crearPiso(nombre, marco, nivelInicial) {
    var forma = definirForma(nombre), raiz = new T.Group(), modelo = new T.Group(), ud = raiz.userData; raiz.add(modelo);
    var cuerpo = new T.Group(); raiz.add(cuerpo); cuerpo.add(modelo);
    var partes = [new T.Group(), new T.Group(), new T.Group()]; partes.forEach(function (p) { modelo.add(p); });
    var escotilla = marco === 'escotilla', hueco = escotilla ? definirHueco(forma, nombre) : null, hoja = null, avance = 0, abierta = false;
    var eje = null, escala = null, ascensor = null, despliegue = 0, balanceo = 0, conEscalera = true;
    if (escotilla) {                                    // la tapa gira sobre su bisagra
      var tapa = new T.Group(); eje = new T.Group(); hoja = new T.Group();
      eje.position.set(hueco.medio[0], YT, hueco.medio[1]); eje.rotation.y = hueco.giro; eje.add(hoja); hoja.add(tapa); modelo.add(eje); partes.push(tapa);
      escala = crearEscala(hueco); modelo.add(escala.grupo);
      ascensor = crearAscensor(hueco); modelo.add(ascensor.grupo);
    }
    var nivel = -1, reloj = 9, espera = -1, pendiente = 0, pulsos = [];
    var cartel = document.createElement('canvas'); cartel.width = 256; cartel.height = 64;
    var texto = new T.CanvasTexture(cartel); texto.encoding = T.sRGBEncoding;
    var letrero = new T.Sprite(new T.SpriteMaterial({ map: texto, transparent: true, depthWrite: false, depthTest: false }));
    var centro = centroDe(contorno(forma));
    letrero.scale.set(1.5, 0.375, 1); letrero.position.set(centro[0], YT + 0.75, centro[1]); letrero.renderOrder = 5; cuerpo.add(letrero);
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
      s.visible = false; cuerpo.add(s); nubes.push({ s: s, v: [0, 0, 0], edad: 9 });
    }
    function polvareda() {
      var azul = nivel === 4;
      nubes.forEach(function (q, i) {
        var l = forma.lados[i % forma.lados.length], p = enLado(l, ((i * 0.377) % 1), -0.05);
        q.s.position.set(p.x, azul ? YT : Y0 + 0.1, p.z); q.edad = -Math.random() * 0.15;
        q.v = [p.nx * (0.5 + Math.random() * 0.5), azul ? 0.8 : 0.2, p.nz * (0.5 + Math.random() * 0.5)];
        if (azul) q.s.material.color.set(0x49d8ff); else q.s.material.color.set(nivel >= 2 ? 0xa8a294 : 0xb99b72);
      });
    }
    function construir(n) {
      var G = geometriasPiso(nombre, marco, n), mats = materialesPiso(n);
      partes.forEach(function (grupo, k) {
        grupo.children.slice().forEach(function (m) { grupo.remove(m); });
        G[k].forEach(function (d) { grupo.add(malla(d.geo, mats[d.mat])); });
      });
      pulsos.forEach(function (p) { cuerpo.remove(p.m); }); pulsos = [];
      if (n === 4) {
        cache.geoPulsoS || (cache.geoPulsoS = unir([caja(0.22, 0.036, 0.022, 0.01)], 1));
        cache.matPulso || (cache.matPulso = emisivo(0.6, 0.95, 1, 2.6));
        [0, 0.5].forEach(function (f) { var m = new T.Mesh(cache.geoPulsoS, cache.matPulso); cuerpo.add(m); pulsos.push({ m: m, f: f }); });
      }
      nivel = n; ud.nivel = n; ud.vida = NIVELES[n].vida; escribir();
      if (escotilla) { escala.construir(n); ponerSubida(0); }
    }
    function ponerSubida(t) {
      var ascensorActivo = nivel === 4;
      var a = ascensorActivo ? suave(0, 1, avance) : abierta ? 1 - Math.pow(1 - avance, 2) : avance * avance;   // la tapa se frena al abrir y cae al cerrar
      hoja.rotation.x = ascensorActivo ? 0 : -hueco.lado * ABRE * a;
      eje.position.y = YT - (ascensorActivo ? VIAJE * a : 0);
      escala.grupo.visible = conEscalera && !ascensorActivo;
      escala.mover(despliegue, t, balanceo);
      ascensor.mover(ascensorActivo ? VIAJE * a : 0, t, !abierta);
    }
    var perimetro = forma.lados.reduce(function (s, l) { return s + largoDe(l); }, 0);
    function ponerPartes() {
      for (var k = 0; k < partes.length; k++) {
        var p = lim((reloj - Math.min(k, 2) * 0.14) / 0.34), q = p - 1, rebote = 1 + 2.4 * q * q * q + 1.4 * q * q;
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
    ud.minar = function () { ud.ponerNivel((nivel + 1) % NIVELES.length); };
    ud.mejorarLuego = function (segundos, n) { espera = segundos; pendiente = n; };
    ud.sonido = function () { silencio = !silencio; return silencio ? '🔇 Silencio' : '🔊 Sonido'; };
    ud.info = function () { return { forma: nombre, marco: marco === true, escotilla: escotilla, nivel: nivel, nombre: NIVELES[nivel].nombre, vida: ud.vida }; };

    ud.enganches = forma.rectos.map(function (i) { var p = enLado(forma.lados[i], 0.5, 0); return { x: p.x, z: p.z, nx: p.nx, nz: p.nz }; });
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
    /* Planta alta: se pone encima de las paredes (o marcos) que están sobre una base u otro piso.
       "plantas" = cuántas paredes de altura quedan por debajo (normalmente 1). */
    ud.ponerSobre = function (soporte, plantas) {
      var b = soporte.userData;
      if (!b.info || b.info().forma !== nombre) return false;
      raiz.rotation.y = soporte.rotation.y;
      raiz.position.set(soporte.position.x, soporte.position.y + b.altura + 3 * (plantas || 1) - ALTO, soporte.position.z);
      cuerpo.position.y = 0;
      return true;
    };
    if (escotilla) {
      ud.abrir = function (si) {
        si = si === undefined ? true : !!si;
        if (si !== abierta) { abierta = si; if (nivel !== 4) sonidoTapa(nivel, si); if (nivel === 4 || conEscalera) sonidoEscala(nivel, si); }
        ud.abierta = abierta;
      };
      ud.alternar = function () { ud.abrir(!abierta); return abierta; };
      ud.puerta = function () { var si = ud.alternar(); return nivel === 4 ? (si ? '🛗 Subir' : '🛗 Bajar') : si ? '🕳️ Cerrar' : '🕳️ Abrir'; };   // botón del visor
      ud.hueco = hueco.poli.map(function (p) { return { x: p[0], z: p[1] }; });              // contorno del paso
      ud.paso = function () { return avance > (nivel === 4 ? 0.06 : 0.8) ? ud.hueco : null; };   // null = tapada, se puede pisar
      // Punto del objeto (x, z) pasado a coordenadas del mundo
      function alMundo(x, z) { var g = raiz.rotation.y; return { x: raiz.position.x + x * Math.cos(g) + z * Math.sin(g), z: raiz.position.z - x * Math.sin(g) + z * Math.cos(g) }; }
      function arriba() { return raiz.position.y + cuerpo.position.y + YT; }
      // La escalera lista para trepar (niveles 0 a 3): dónde está, hacia dónde queda el que sube y entre qué alturas
      ud.escalera = function () {
        if (nivel === 4 || !conEscalera || despliegue < 0.97 || !abierta) return null;
        var g = escala.giro, p = alMundo(hueco.medio[0] + Math.sin(g) * SEPARADA, hueco.medio[1] + Math.cos(g) * SEPARADA), n = g + raiz.rotation.y;
        return { x: p.x, z: p.z, nx: Math.sin(n), nz: Math.cos(n), abajo: arriba() - 3, arriba: arriba() };
      };
      // El ascensor (nivel 4): altura de la plataforma y dónde está
      ud.plataforma = function () {
        if (nivel !== 4) return null;
        return { y: arriba() - VIAJE * suave(0, 1, avance), enArriba: avance === 0, enAbajo: avance === 1, moviendo: avance !== (abierta ? 1 : 0) };
      };
      ud.sobrePlataforma = function (x, z) {
        var g = raiz.rotation.y, dx = x - raiz.position.x, dz = z - raiz.position.z;
        return achicarContiene(hueco.poli, [dx * Math.cos(g) - dz * Math.sin(g), dx * Math.sin(g) + dz * Math.cos(g)], 0.05);
      };
      ud.conEscalera = function (si) { conEscalera = !!si; ponerSubida(0); };
      ud.elevar = function (alto) { cuerpo.position.y = alto || 0; };                       // solo para verla en el visor
      ud.golpear = function () { ud.alternar(); };
      ud.tocar = function (rayo) {
        var h = rayo.intersectObject(modelo, true)[0];
        return h ? { d: h.distance, p: h.point, n: h.face && h.face.normal } : null;
      };
      ud.abierta = false;
    }
    ud.animar = function (t, dt) {
      if (escotilla) {
        var meta = abierta ? 1 : 0, sentido = abierta ? 1 : -1;
        if (avance !== meta) { avance = lim(avance + sentido * dt / (nivel === 4 ? 2.4 : 0.85)); ud.avance = avance; }
        if (despliegue !== meta) { despliegue = lim(despliegue + sentido * dt / 1.35); if (despliegue === 1) balanceo = 1; }
        balanceo *= Math.exp(-dt * 0.9);
        ud.despliegue = despliegue;
        ponerSubida(t);
      }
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
        var m = materialesPiso(4); m.luz.emissiveIntensity = 1.5 + Math.sin(t * 2.4) * 0.45; m.brillo.emissiveIntensity = 0.8 + Math.sin(t * 2.4 + 1.6) * 0.3;
        pulsos.forEach(function (d) {
          d.f = (d.f + dt * 2.2 / perimetro) % 1;
          var s = d.f * perimetro, i = 0; while (i < forma.lados.length - 1 && s > largoDe(forma.lados[i])) s -= largoDe(forma.lados[i++]);
          var q = enLado(forma.lados[i], s / largoDe(forma.lados[i]), 0.038);
          d.m.position.set(q.x, Y0 + 0.105, q.z); d.m.rotation.y = q.giro;
          d.m.visible = partes[1].scale.y > 0.95 && s > 0.4 && s < largoDe(forma.lados[i]) - 0.4;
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
  REGISTRO_PISOS.forEach(function (d) {             // [id, nombre, forma, es marco (true / false / 'escotilla')]
    var sube = d[3] === 'escotilla';
    window.Visor.registrar({ id: d[0], nombre: d[1], crear: function () { var o = crearPiso(d[2], d[3], 0); if (sube) o.userData.elevar(2.8); return o; }, accion: '⬆️ Mejorar',
      botones: (d[3] === 'escotilla' ? [{ texto: '🕳️ Abrir', metodo: 'puerta' }] : []).concat([{ texto: '🔊 Sonido', metodo: 'sonido' }]), radio: sube ? 3.1 : 2.35, centro: sube ? 0.9 : -0.35, tam: TAM_PISOS, mosaico: d[2] === 'cuadrada' ? 3 : 3.3 });
  });
  /* =====================================================================
     CÓMO SUBIR A LAS ESCOTILLAS
     0 escalera de cuerda, 1 cuerda y tablas, 2 madera plegable, 3 metálica telescópica
     y en la nave (4) la propia tapa es un ascensor.
     Todo cuelga junto a la bisagra: en este grupo +z apunta hacia el centro del hueco y y = 0 es la cara de arriba del piso.
     ===================================================================== */
  var PIVOTE = -0.17, SEPARADA = 0.13;                 // altura donde se sujeta y distancia desde el borde del hueco
  var PIE = -2.93;                                     // hasta dónde llega (el piso de abajo queda en -3)
  var VIAJE = 2.9;                                     // lo que baja la tapa-ascensor
  var LARGO_PLEGABLE = (PIVOTE - PIE) / 3;

  function materialesEscala(n) {
    var m = materialesPiso(n);
    if (n === 1 && !m.cuerda) m.cuerda = materialesNivel(0).cuerda;
    if (n === 2 && !m.escViga) { var t = materialesNivel(1); m.escViga = t.viga; m.escTabla = t.tabla; }
    return m;
  }

  // Geometrías de cada tipo (iguales para las tres formas)
  function geometriasEscala(n) {
    var clave = 'escala' + n;
    if (cache[clave]) return cache[clave];
    var partes = {};
    function P(parte, mat, pieza) { var g = partes[parte] || (partes[parte] = {}); (g[mat] || (g[mat] = [])).push(pieza); }
    var r = azar(12001 + n);
    if (n < 2) {                                       // colgante: soporte fijo, dos sogas y un peldaño repetido
      if (n === 0) P('fija', 'corteza', palo([[-0.37, PIVOTE + 0.07, 0.03], [0, PIVOTE + 0.062, 0.035], [0.37, PIVOTE + 0.07, 0.03]], 0.042, 3, 7));
      else P('fija', 'viga', mover(ladrillo(0.76, 0.07, 0.08, 0.016), [0, PIVOTE + 0.07, 0.035]));
      [-0.26, 0.26].forEach(function (x) {
        P('fija', 'cuerda', mover(ladrillo(0.07, 0.11, 0.11, 0.035), [x, PIVOTE + 0.07, 0.045]));
        P('fija', 'cuerda', palo([[x, PIVOTE + 0.09, 0.05], [x, PIVOTE + 0.075, 0.11], [x, PIVOTE + 0.04, SEPARADA]], 0.022, 5, 6));
        [-0.006, 0.006].forEach(function (d, j) {
          var pts = []; for (var i = 0; i <= 10; i++) pts.push([x + d * (i % 2 ? 1 : -1), -2.76 * i / 10, d * (j ? 1 : -1)]);
          P('soga', 'cuerda', palo(pts, 0.016, j * 3 + (x > 0 ? 1 : 0), 5));
        });
      });
      if (n === 0) {
        P('peld', 'cuerda', palo([[-0.31, 0, 0], [-0.1, -0.014, 0.004], [0.12, -0.016, -0.004], [0.31, 0, 0]], 0.027, 8, 7));
        [-0.26, 0.26].forEach(function (x) { P('peld', 'cuerda', mover(ladrillo(0.075, 0.082, 0.078, 0.034), [x, 0, 0])); });
        [-0.31, 0.31].forEach(function (x) { P('peld', 'cuerda', mover(ladrillo(0.05, 0.034, 0.034, 0.016), [x, 0, 0])); });
      } else {
        P('peld', 'tabla', mover(ladrillo(0.66, 0.048, 0.135, 0.014), [0, 0, 0]));
        [-0.26, 0.26].forEach(function (x) {
          P('peld', 'cuerda', mover(ladrillo(0.062, 0.076, 0.155, 0.024), [x, 0, 0]));
          P('peld', 'cuerda', mover(ladrillo(0.07, 0.034, 0.05, 0.016), [x, -0.048, 0]));
          P('peld', 'clavo', mover(remache(0.014, 0.012), [x + (x < 0 ? -0.05 : 0.05), 0.027, 0]));
        });
      }
    } else if (n === 2) {                              // tres tramos de madera que se despliegan
      var L = LARGO_PLEGABLE;
      P('fija', 'escViga', mover(ladrillo(0.72, 0.08, 0.07, 0.016), [0, PIVOTE + 0.055, 0.04]));
      [-0.3, 0.3].forEach(function (x) { P('fija', 'hierro', mover(ladrillo(0.05, 0.13, SEPARADA, 0.012), [x * 1.12, PIVOTE + 0.03, SEPARADA / 2 + 0.01])); });
      [-0.28, 0.28].forEach(function (x) {
        P('tramo', 'escViga', mover(ladrillo(0.062, L - 0.008, 0.062, 0.016), [x, -L / 2, 0]));
        [-0.035, -L + 0.035].forEach(function (y) {
          P('tramo', 'hierro', mover(ladrillo(0.074, 0.06, 0.07, 0.012), [x, y, 0]));
          P('tramo', 'hierro', mover(cil(0.026, 0.024, 10, 0.006), [x + (x < 0 ? -0.046 : 0.046), y, 0], [0, 0, Math.PI / 2]));
        });
      });
      [1 / 6, 1 / 2, 5 / 6].forEach(function (k) {
        P('tramo', 'escTabla', mover(ladrillo(0.54, 0.045, 0.1, 0.012), [0, -L * k, 0]));
        [-0.235, 0.235].forEach(function (x) { P('tramo', 'hierro', mover(remache(0.014, 0.012), [x, -L * k + 0.025, 0])); });
      });
    } else if (n === 3) {                              // metálica: tres tramos que se deslizan
      P('fija', 'viga', mover(ladrillo(0.78, 0.09, 0.05, 0.012), [0, PIVOTE + 0.05, 0.035]));
      [-0.36, 0.36].forEach(function (x) {
        P('fija', 'viga', mover(ladrillo(0.045, 0.12, 0.14, 0.01), [x, PIVOTE + 0.02, 0.1]));
        P('fija', 'perno', mover(remache(0.024, 0.018), [x, PIVOTE + 0.05, 0.065], [Math.PI / 2, 0, 0]));
      });
      [0.32, 0.272, 0.224].forEach(function (w, s) {
        var nom = 'tel' + s;
        [-w, w].forEach(function (x) {
          P(nom, s % 2 ? 'perno' : 'viga', mover(ladrillo(0.042, 1.0, 0.042, 0.008), [x, -0.5, 0]));
          [-0.04, -0.96].forEach(function (y) { P(nom, s % 2 ? 'viga' : 'perno', mover(ladrillo(0.058, 0.07, 0.058, 0.01), [x, y, 0])); });
          if (s === 2) P(nom, 'viga', mover(ladrillo(0.09, 0.03, 0.11, 0.01), [x, -1.0, 0.01]));
        });
        [0.12, 0.42, 0.72].forEach(function (y) { P(nom, 'diamante', mover(ladrillo(w * 2 - 0.02, 0.03, 0.075, 0.008), [0, -y, 0])); });
      });
    }
    var res = {};
    Object.keys(partes).forEach(function (k) { res[k] = Object.keys(partes[k]).map(function (mat) { return { mat: mat, geo: unir(partes[k][mat], 1.3) }; }); });
    return (cache[clave] = res);
  }

  /* ================= La escalera en movimiento ================= */
  function crearEscala(hueco) {
    var grupo = new T.Group(), colgante = null, soga = null, peldanos = [], tramos = [], tipo = -1;
    var giro = hueco.giro + (hueco.lado < 0 ? Math.PI : 0);
    grupo.position.set(hueco.medio[0], YT, hueco.medio[1]); grupo.rotation.y = giro;
    function poner(en, lista, mats) { lista.forEach(function (d) { en.add(malla(d.geo, mats[d.mat])); }); }
    function nuevoGrupo(padre, x, y, z) { var g = new T.Group(); g.position.set(x, y, z); padre.add(g); return g; }
    function construir(n) {
      grupo.children.slice().forEach(function (c) { grupo.remove(c); });
      colgante = soga = null; peldanos = []; tramos = []; tipo = n;
      if (n === 4) return;
      var G = geometriasEscala(n), mats = materialesEscala(n);
      poner(grupo, G.fija, mats);
      if (n < 2) {
        colgante = nuevoGrupo(grupo, 0, PIVOTE + 0.04, SEPARADA);
        soga = nuevoGrupo(colgante, 0, 0, 0); poner(soga, G.soga, mats);
        for (var k = 0; k < 10; k++) { var p = nuevoGrupo(colgante, 0, 0, 0); poner(p, G.peld, mats); peldanos.push(p); }
      } else if (n === 2) {
        var padre = grupo;
        for (var i = 0; i < 3; i++) { var t = nuevoGrupo(padre, 0, i ? -LARGO_PLEGABLE : PIVOTE, i ? 0 : SEPARADA); poner(t, G.tramo, mats); tramos.push(t); padre = t; }
      } else {
        var base = grupo;
        for (var j = 0; j < 3; j++) { var s = nuevoGrupo(base, 0, j ? 0 : PIVOTE, j ? 0 : SEPARADA); poner(s, G['tel' + j], mats); tramos.push(s); base = s; }
      }
    }
    // p = 0 recogida, 1 extendida; balanceo = cuánto se mece todavía la de cuerda
    function animarEscala(p, t, balanceo) {
      if (colgante) {
        var largo = 0.16 + 2.64 * Math.pow(p, 1.5);
        soga.scale.y = largo / 2.76;
        peldanos.forEach(function (m, k) {
          var sitio = 0.28 + k * 0.27;
          if (sitio <= largo - 0.04) { m.position.set(0, -sitio, 0); m.rotation.x = 0; }
          else { var a = k * 2.4 + p * 9; m.position.set(0, -largo - Math.sin(a) * 0.055, Math.cos(a) * 0.055); m.rotation.x = a; }   // enrollados
        });
        colgante.rotation.x = Math.sin(t * 3.4) * 0.05 * balanceo;
      } else if (tipo === 2) {
        var a1 = suave(0, 0.6, p), a2 = suave(0.22, 0.82, p), a3 = suave(0.45, 1, p);
        tramos[0].rotation.x = -Math.PI / 2 * (1 - a1);
        tramos[1].rotation.x = Math.PI * (1 - a2) * 0.9995; tramos[1].position.z = -0.075 * (1 - a2);
        tramos[2].rotation.x = -Math.PI * (1 - a3) * 0.9995; tramos[2].position.z = 0.075 * (1 - a3);
      } else if (tipo === 3) {
        var b = suave(0, 0.65, p), c = suave(0.35, 1, p);
        tramos[1].position.set(0, -0.9 * b, 0.036 * (1 - b) + 0.03 * b);
        tramos[2].position.set(0, -0.9 * c, 0.036 * (1 - c) + 0.03 * c);
      }
    }
    return { grupo: grupo, construir: construir, mover: animarEscala, giro: giro };
  }

  /* ================= La tapa que es ascensor ================= */
  function crearAscensor(hueco) {
    var grupo = new T.Group(), guias = [], anillos = [];
    // esquinas del hueco, un poquito hacia adentro
    var total = hueco.poli.length, esquinas = total > 8 ? [0, 1, 2, Math.round((total + 1) / 2) + 1] : null, c = [0, 0];
    hueco.poli.forEach(function (p) { c[0] += p[0] / total; c[1] += p[1] / total; });
    var puntos = (esquinas ? esquinas.map(function (i) { return hueco.poli[i]; }) : hueco.poli).map(function (p) {
      var dx = c[0] - p[0], dz = c[1] - p[1], l = Math.hypot(dx, dz) || 1; return [p[0] + dx / l * 0.09, p[1] + dz / l * 0.09];
    });
    cache.geoGuia || (cache.geoGuia = unir([torno([[0.0001, -1], [0.014, -1], [0.014, 0], [0.0001, 0]], 8)], 1));
    cache.geoAnillo || (cache.geoAnillo = unir([mover(aro(0.05, 0.01, 20, 5), [0, 0, 0], [Math.PI / 2, 0, 0])], 1));
    cache.matPulso || (cache.matPulso = emisivo(0.6, 0.95, 1, 2.6));
    cache.matGuia || (cache.matGuia = emisivo(0.05, 0.62, 0.9, 1.25));
    puntos.forEach(function (p) {
      var g = new T.Mesh(cache.geoGuia, cache.matGuia); g.position.set(p[0], YT - 0.1, p[1]); grupo.add(g); guias.push(g);
      for (var k = 0; k < 2; k++) { var a = new T.Mesh(cache.geoAnillo, cache.matPulso); a.position.set(p[0], YT, p[1]); grupo.add(a); anillos.push({ m: a, f: k * 0.5 }); }
    });
    // baja = cuánto ha bajado la plataforma (0 .. VIAJE)
    function animarAscensor(baja, t, subiendo) {
      grupo.visible = baja > 0.04;
      var tramo = Math.max(0.001, baja - 0.1);
      guias.forEach(function (g) { g.scale.y = tramo; });
      anillos.forEach(function (a) {
        var f = (a.f + t * (subiendo ? -0.55 : 0.55)) % 1; if (f < 0) f += 1;
        a.m.position.y = YT - 0.1 - f * tramo; a.m.visible = baja > 0.35;
      });
    }
    return { grupo: grupo, mover: animarAscensor };
  }

  // Sonido de la escalera (o zumbido del ascensor)
  function sonidoEscala(nivel, abre) {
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
      g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(fuerza, t + Math.min(0.08, dura / 4)); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dura + 0.02);
    }
    if (nivel === 4) {
      tono(abre ? 330 : 150, abre ? 150 : 330, 2.2, 0.11, 0); tono(abre ? 662 : 302, abre ? 302 : 662, 2.2, 0.05, 0);
      ruido(900, 1100, 1.5, 0.07, 0, 2.2); tono(1320, 1310, 0.18, 0.09, 2.35); tono(1760, 1750, 0.2, 0.07, 2.48); return;
    }
    var golpes = nivel === 3 ? 6 : nivel === 2 ? 3 : 7;
    for (var k = 0; k < golpes; k++) {
      var en = 0.15 + k * (1.0 / golpes) + Math.random() * 0.03;
      if (nivel === 3) { tono(760 - k * 40, 700 - k * 40, 0.09, 0.07, en); ruido(2200, 1800, 3, 0.12, en, 0.08); }
      else if (nivel === 2) { tono(240, 120, 0.1, 0.2, en + 0.1); ruido(700, 500, 2, 0.35, en + 0.1, 0.1); }
      else ruido(nivel ? 480 : 1400, nivel ? 300 : 900, nivel ? 2 : 1.2, nivel ? 0.28 : 0.14, en, 0.1);
    }
    if (nivel === 2) ruido(1000, 1300, 8, 0.12, 0, 0.9);                       // crujido de las bisagras
  }
  })();
})();
