/* Generador nuevo (premio de los drops), 100% procedural: texturas, modelo, animación y sonido.
   Súbelo al visor. Hecho para Three.js r128. */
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
  function lienzoRect(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function texCanvas(c) { var t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t; }
  function texturaHumo() {
    var c = lienzo(128), g = c.getContext('2d'), r = azar(401);
    for (var k = 0; k < 60; k++) {
      var x = 64 + (r() - 0.5) * 70, y = 64 + (r() - 0.5) * 70, R = 10 + r() * 20, gr = g.createRadialGradient(x, y, 0, x, y, R);
      gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, R, 0, 6.29); g.fill();
    }
    return new T.CanvasTexture(c);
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
            if (o.u[0] * n[0] + o.u[1] * n[1] + o.u[2] * n[2] > 0.7) { s[0] += o.n[0]; s[1] += o.n[1]; s[2] += o.n[2]; }
          }
          var l = Math.hypot(s[0], s[1], s[2]) || 1;
          pos.push(p[0], p[1], p[2]); nor.push(s[0] / l, s[1] / l, s[2] / l);
          if (ax >= ay && ax >= az) uv.push(p[2] * esc + 0.31, p[1] * esc + 0.17);
          else if (ay >= az) uv.push(p[0] * esc + 0.57, p[2] * esc + 0.73);
          else uv.push(p[0] * esc + 0.11, p[1] * esc + 0.47);
          var barro = 1;
          col.push(barro, barro, barro);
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
     TEXTURAS DE FÁBRICA (sin óxido ni golpes)
     ===================================================================== */
  function texturaEsmalte() {       // pintura nueva con la "piel de naranja" típica; el color lo pone el material
    var d = superficieM();
    porPixel(d, function (u, v, i) {
      var piel = fbm(u, v, 42, 2, 3001), suaveza = fbm(u, v, 4, 3, 3002), chispa = hash(Math.floor(u * N), Math.floor(v * N), 3003);
      var c = 226 + (suaveza - 0.5) * 14 + (piel - 0.5) * 8 + (chispa > 0.985 ? 22 : 0);
      d.C[i * 3] = d.C[i * 3 + 1] = d.C[i * 3 + 2] = c;
      d.H[i] = 0.5 + (piel - 0.5) * 0.16; d.R[i] = 0.3 + suaveza * 0.08; d.M[i] = 0.16;
    });
    return terminar(d, 1.6, 0.25);
  }
  function texturaInox() {
    var d = superficieM(), r = azar(3101);
    porPixel(d, function (u, v, i) {
      var cepillo = ruido(u * 1, v, 128, 3102) * 0.35 + hash(0, Math.floor(v * N), 3103) * 0.65, masa = fbm(u, v, 4, 4, 3104);
      var c = 196 + (cepillo - 0.5) * 30 + (masa - 0.5) * 18;
      d.C[i * 3] = c; d.C[i * 3 + 1] = c + 2; d.C[i * 3 + 2] = c + 6;
      d.H[i] = 0.5 + (cepillo - 0.5) * 0.06; d.R[i] = 0.2 + cepillo * 0.14; d.M[i] = 1;
    });
    rayones(d, r, 10, 14, [226, 228, 232]);
    return terminar(d, 2, 0.5);
  }
  function texturaAntideslizante() {   // chapa con relieves en diagonal
    var d = superficieM();
    porPixel(d, function (u, v, i) {
      var P = 8, x = u * P, y = v * P, cx = Math.floor(x), cy = Math.floor(y), fx = x - cx - 0.5, fy = y - cy - 0.5;
      var a = (cx + cy) % 2 ? 0.785 : -0.785, co = Math.cos(a), se = Math.sin(a);
      var q = Math.hypot((fx * co + fy * se) / 0.42, (-fx * se + fy * co) / 0.11), alto = 1 - suave(0.7, 1.05, q);
      var fino = fbm(u, v, 64, 2, 3201), c = 104 + alto * 52 + (fino - 0.5) * 18;
      d.C[i * 3] = c; d.C[i * 3 + 1] = c + 2; d.C[i * 3 + 2] = c + 5;
      d.H[i] = 0.3 + alto * 0.5 + fino * 0.04; d.R[i] = 0.46 - alto * 0.16; d.M[i] = 0.9;
    });
    return terminar(d, 4, 0.7);
  }
  function plano2D(w, h, dibujar) {
    var c = lienzoRect(w, h), g = c.getContext('2d'); dibujar(g);
    var t = texCanvas(c); t.anisotropy = Math.min(4, window.Visor.anisotropia); return t;
  }
  function texturaMarcaFrente() {
    return plano2D(512, 128, function (g) {
      g.fillStyle = '#f4f1e6'; g.font = 'bold 66px sans-serif'; g.textAlign = 'left'; g.fillText('VOLTRA', 14, 70);
      g.fillStyle = '#ff8a1e'; g.fillText('X8', 298, 70);
      g.fillRect(16, 84, 372, 8);
      g.fillStyle = '#f4f1e6'; g.font = 'bold 24px sans-serif'; g.fillText('SUMINISTRO AÉREO · 8 kW', 16, 120);
      g.strokeStyle = '#f4f1e6'; g.lineWidth = 5; g.strokeRect(414, 14, 84, 84);
      g.beginPath(); [[466, 22], [434, 62], [454, 62], [444, 92], [480, 48], [459, 48], [476, 22]].forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }); g.fillStyle = '#ff8a1e'; g.fill();
    });
  }
  function texturaAviso() {
    return plano2D(512, 128, function (g) {
      g.fillStyle = '#ffd21c'; g.fillRect(0, 0, 512, 128); g.strokeStyle = '#14120e'; g.lineWidth = 8; g.strokeRect(6, 6, 500, 116);
      g.fillStyle = '#14120e'; g.beginPath(); g.moveTo(70, 20); g.lineTo(122, 108); g.lineTo(18, 108); g.closePath(); g.fill();
      g.fillStyle = '#ffd21c'; g.beginPath(); [[76, 46], [56, 80], [69, 80], [63, 102], [86, 68], [73, 68], [84, 46]].forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }); g.fill();
      g.fillStyle = '#14120e'; g.font = 'bold 48px sans-serif'; g.textAlign = 'left'; g.fillText('PELIGRO', 150, 60);
      g.font = 'bold 32px sans-serif'; g.fillText('ALTO VOLTAJE', 152, 104);
    });
  }
  function texturaRotulos() {        // letras impresas en el tablero (fondo transparente)
    return plano2D(512, 512, function (g) {
      g.fillStyle = '#e8ebee'; g.textAlign = 'center'; g.font = 'bold 23px sans-serif';
      // las posiciones corresponden al tablero de 0.54 x 0.60
      [['ARRANQUE', 100, 333], ['PARO', 256, 333], ['LLAVE', 412, 333], ['230 V', 100, 506], ['230 V', 256, 506], ['400 V', 412, 506]].forEach(function (t) { g.fillText(t[0], t[1], t[2]); });
    });
  }

  /* =====================================================================
     SONIDO: motor parejo y silencioso, arranque eléctrico y pitidos
     ===================================================================== */
  function crearSonidoNuevo() {
    var ctx = null, fuente = null, volumen = null, silencio = false;
    function iniciar() {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ctx) {
        ctx = cache.audio || (cache.audio = new AC());
        var sr = ctx.sampleRate, b = ctx.createBuffer(1, sr, sr), d = b.getChannelData(0), r = azar(3301), i;
        for (var k = 0; k < 42; k++) {
          var ini = Math.floor(k * sr / 42);
          for (i = 0; i < sr * 0.022; i++) {
            var t = i / sr;
            d[(ini + i) % sr] += Math.exp(-t / 0.006) * ((r() - 0.5) * 0.35 + Math.sin(t * 6.283 * 84) * 0.55);
          }
        }
        for (i = 0; i < sr; i++) { var s = i / sr * 6.283; d[i] = Math.max(-1, Math.min(1, d[i] * 0.6 + Math.sin(s * 84) * 0.16 + Math.sin(s * 168) * 0.07 + (r() - 0.5) * 0.025)); }
        var filtro = ctx.createBiquadFilter(); filtro.type = 'lowpass'; filtro.frequency.value = 650;
        volumen = ctx.createGain(); volumen.gain.value = 0;
        fuente = ctx.createBufferSource(); fuente.buffer = b; fuente.loop = true;
        fuente.connect(filtro); filtro.connect(volumen); volumen.connect(ctx.destination); fuente.start();
      }
      if (ctx.state === 'suspended') ctx.resume();
    }
    function tono(tipo, desde, hasta, dura, fuerza, retraso, vibra) {
      if (!ctx || silencio) return;
      var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + (retraso || 0);
      o.type = tipo; o.frequency.setValueAtTime(desde, t); o.frequency.linearRampToValueAtTime(hasta, t + dura);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(fuerza, t + 0.015);
      if (vibra) for (var x = 0.08; x < dura - 0.05; x += 0.09) { g.gain.setValueAtTime(fuerza, t + x); g.gain.linearRampToValueAtTime(fuerza * 0.35, t + x + 0.045); }
      g.gain.exponentialRampToValueAtTime(0.0001, t + dura);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dura + 0.02);
    }
    return {
      iniciar: iniciar,
      pitido: function (veces, frec) { for (var i = 0; i < veces; i++) tono('sine', frec, frec, 0.09, 0.12, i * 0.14); },
      arranque: function () { tono('sawtooth', 70, 175, 1.0, 0.11, 0.18, true); },
      motor: function (rpm) {
        if (!ctx || !fuente) return;
        var t = ctx.currentTime, v = silencio ? 0 : 0.26 * lim(rpm * 1.5);
        fuente.playbackRate.setTargetAtTime(0.45 + rpm * 0.62, t, 0.06);
        volumen.gain.cancelScheduledValues(t); volumen.gain.setTargetAtTime(v, t, 0.04);
        volumen.gain.setTargetAtTime(0, t + 0.3, 0.06);     // si la imagen se detiene, el sonido se apaga solo
      },
      alternar: function () { silencio = !silencio; return silencio; },
      parar: function () { if (fuente) { try { fuente.stop(); } catch (e) {} fuente.disconnect(); volumen.disconnect(); fuente = null; ctx = null; } }
    };
  }

  /* =====================================================================
     EL GENERADOR NUEVO
     ===================================================================== */
  function crearGeneradorDrop() {
    var S = SUELO, raiz = new T.Group(), cuerpo = new T.Group(); raiz.add(cuerpo);
    var esmalte = cache.esmalte || (cache.esmalte = conTamano(256, texturaEsmalte));
    var inox = cache.inox || (cache.inox = conTamano(256, texturaInox));
    var chapa = cache.chapa || (cache.chapa = conTamano(256, texturaAntideslizante));
    function conTextura(t, tinte, entorno) {
      var m = metalico(t, tinte); m.envMapIntensity = entorno; return m;
    }
    function tinte(hex) { return new T.Color(hex).convertSRGBToLinear(); }
    var mats = {
      verde: conTextura(esmalte, tinte('#59693a'), 0.95), grafito: conTextura(esmalte, tinte('#3a4048'), 0.9),
      naranja: conTextura(esmalte, tinte('#f27412'), 0.85), rojo: conTextura(esmalte, tinte('#d11a12'), 0.8),
      inox: conTextura(inox, null, 1.1), chapa: conTextura(chapa, null, 0.9),
      negro: liso('#16181b', 0.34, 0.35), goma: liso('#0f1012', 0.9), hueco: liso('#050607', 0.95),
      azul: liso('#1764c8', 0.35), amarillo: liso('#f5c414', 0.35), blanco: liso('#d9dde0', 0.4)
    };
    var fijo = {};
    function a(mat, pieza) { (fijo[mat] || (fijo[mat] = [])).push(pieza); return pieza; }
    var FRENTE = [Math.PI / 2, 0, 0], LADO = [0, 0, Math.PI / 2];
    function tornillo(x, y, z, giro) { a('inox', mover(cil(0.013, 0.014, 8, 0.003), [x, y, z], giro || FRENTE)); }

    /* base: largueros, chapa antideslizante, patas y ruedas */
    [-0.4, 0.4].forEach(function (z) {
      a('negro', mover(caja(1.84, 0.09, 0.1, 0.025), [0, S + 0.11, z]));
      [-0.5, 0.3].forEach(function (x) { a('hueco', mover(caja(0.22, 0.04, 0.008, 0.003), [x, S + 0.11, z + (z > 0 ? 0.05 : -0.05)])); });
      a('goma', mover(caja(0.17, 0.07, 0.13, 0.025), [-0.76, S + 0.036, z]));
    });
    [-0.78, 0, 0.78].forEach(function (x) { a('negro', mover(caja(0.12, 0.06, 0.74, 0.015), [x, S + 0.105, 0])); });
    a('chapa', mover(caja(1.8, 0.03, 0.92, 0.008), [0, S + 0.166, 0]));
    a('negro', mover(cil(0.022, 1.14, 10), [0.76, S + 0.125, 0], FRENTE));
    [-0.55, 0.55].forEach(function (z) {
      var l = z > 0 ? 1 : -1;
      a('goma', mover(aro(0.092, 0.037, 28, 10), [0.76, S + 0.129, z]));
      a('inox', mover(cil(0.064, 0.05, 20, 0.012), [0.76, S + 0.129, z], FRENTE));
      a('negro', mover(cil(0.024, 0.016, 10), [0.76, S + 0.129, z + l * 0.03], FRENTE));
      for (var i = 0; i < 5; i++) { var an = i / 5 * 6.283; tornillo(0.76 + Math.cos(an) * 0.042, S + 0.129 + Math.sin(an) * 0.042, z + l * 0.028); }
    });

    /* jaula protectora, esquineros y argollas para el paracaídas */
    [-0.93, 0.93].forEach(function (x) {
      a('negro', tubo(curva([[x, S + 0.15, 0.4], [x, S + 0.2, 0.47], [x, S + 0.3, 0.485], [x, S + 0.98, 0.485], [x, S + 1.08, 0.46], [x, S + 1.12, 0.37], [x, S + 1.12, -0.37], [x, S + 1.08, -0.46], [x, S + 0.98, -0.485], [x, S + 0.3, -0.485], [x, S + 0.2, -0.47], [x, S + 0.15, -0.4]], 4), 0.031, 10));
      [-0.455, 0.455].forEach(function (z) {
        a('naranja', mover(caja(0.1, 0.1, 0.1, 0.035), [x, S + 1.082, z]));
        a('inox', mover(aro(0.034, 0.009, 18, 6), [x, S + 1.16, z * 0.9], [0, Math.PI / 2, 0]));
      });
    });
    [-0.375, 0.375].forEach(function (z) { a('negro', tubo([[-0.93, S + 1.12, z], [0.93, S + 1.12, z]], 0.024, 10)); });
    a('negro', tubo(curva([[0.93, S + 0.74, 0.34], [1.05, S + 0.76, 0.32], [1.08, S + 0.77, 0.22], [1.08, S + 0.77, -0.22], [1.05, S + 0.76, -0.32], [0.93, S + 0.74, -0.34]], 4), 0.022, 8));
    a('goma', mover(cil(0.031, 0.3, 12), [1.08, S + 0.77, 0], FRENTE));

    /* carcasa del motor (verde) y módulo eléctrico (grafito) */
    a('verde', mover(caja(1.06, 0.6, 0.76, 0.075), [-0.31, S + 0.48, 0]));
    a('grafito', mover(caja(0.62, 0.63, 0.78, 0.055), [0.545, S + 0.495, 0]));
    a('naranja', mover(caja(0.022, 0.61, 0.79, 0.008), [0.228, S + 0.485, 0]));
    // rejilla de ventilación frontal
    a('hueco', mover(caja(0.66, 0.25, 0.02, 0.008), [-0.31, S + 0.345, 0.375]));
    for (var s = 0; s < 6; s++) a('negro', mover(caja(0.65, 0.022, 0.024, 0.006), [-0.31, S + 0.25 + s * 0.038, 0.392], [0.55, 0, 0]));
    [-0.655, 0.035].forEach(function (x) { a('negro', mover(caja(0.035, 0.28, 0.028, 0.008), [x, S + 0.345, 0.387])); tornillo(x, S + 0.465, 0.404); tornillo(x, S + 0.225, 0.404); });
    [[-0.76, 0.72], [0.14, 0.72], [-0.76, 0.24], [0.14, 0.24]].forEach(function (p) { tornillo(p[0], S + p[1], 0.382); });

    /* tanque grande, tapa cromada y asideros */
    a('verde', mover(caja(1.66, 0.22, 0.68, 0.095, function (p) { if (p[1] > 0.06 && Math.abs(p[2]) < 0.15) p[1] += 0.018; }), [-0.01, S + 0.915, 0]));
    a('negro', mover(caja(1.68, 0.03, 0.7, 0.012), [-0.01, S + 0.812, 0]));
    a('inox', mover(torno([[0.0001, 0], [0.085, 0], [0.085, 0.016], [0.07, 0.022], [0.07, 0.05], [0.055, 0.062], [0.0001, 0.064]], 24), [-0.42, S + 1.035, 0]));
    for (var m = 0; m < 10; m++) { var am = m / 10 * 6.283; a('negro', mover(caja(0.012, 0.03, 0.012, 0.004), [-0.42 + Math.cos(am) * 0.073, S + 1.071, Math.sin(am) * 0.073], [0, -am, 0])); }
    // visor de nivel
    a('negro', mover(caja(0.5, 0.06, 0.018, 0.008), [-0.5, S + 0.905, 0.338]));
    a('hueco', mover(caja(0.46, 0.03, 0.008, 0.003), [-0.5, S + 0.905, 0.346]));

    /* ventilador lateral */
    a('negro', mover(aro(0.215, 0.026, 36, 8), [-0.855, S + 0.48, 0], [0, Math.PI / 2, 0]));
    a('hueco', mover(cil(0.208, 0.016, 32, 0.004), [-0.842, S + 0.48, 0], LADO));
    [0.075, 0.125, 0.172].forEach(function (R) { a('inox', mover(aro(R, 0.0045, 32, 5), [-0.9, S + 0.48, 0], [0, Math.PI / 2, 0])); });
    for (var b = 0; b < 4; b++) a('inox', mover(cil(0.005, 0.43, 6, 0.001), [-0.904, S + 0.48, 0], [b * Math.PI / 4 + 0.39, 0, 0]));
    [-1, 1].forEach(function (u) { [-1, 1].forEach(function (v) { a('negro', mover(cil(0.014, 0.065, 8), [-0.872, S + 0.48 + u * 0.152, v * 0.152], LADO)); }); });

    /* escape de acero inoxidable con protector, atrás */
    a('inox', mover(cil(0.115, 0.5, 24, 0.045), [-0.34, S + 0.55, -0.425], LADO));
    a('negro', mover(caja(0.4, 0.2, 0.035, 0.015), [-0.34, S + 0.55, -0.535]));
    for (var h = 0; h < 6; h++) a('hueco', mover(caja(0.032, 0.14, 0.008, 0.003), [-0.485 + h * 0.058, S + 0.55, -0.556], [0, 0, -0.4]));
    a('inox', tubo(curva([[-0.57, S + 0.55, -0.43], [-0.68, S + 0.57, -0.45], [-0.74, S + 0.65, -0.49], [-0.76, S + 0.73, -0.54]], 5), 0.043, 12));
    a('hueco', tubo([[-0.759, S + 0.725, -0.536], [-0.763, S + 0.742, -0.549]], 0.032, 10));
    [-0.5, -0.18].forEach(function (x) { a('negro', mover(aro(0.119, 0.008, 28, 5), [x, S + 0.55, -0.425], [0, Math.PI / 2, 0])); });
    // tapas de servicio del módulo eléctrico
    a('negro', mover(caja(0.42, 0.4, 0.012, 0.006), [0.545, S + 0.48, -0.394]));
    [[0.37, 0.65], [0.72, 0.65], [0.37, 0.31], [0.72, 0.31]].forEach(function (p) { tornillo(p[0], S + p[1], -0.403); });
    a('inox', mover(caja(0.09, 0.022, 0.016, 0.006), [0.545, S + 0.48, -0.406]));

    /* tablero de control (0.54 x 0.60) */
    var Z = 0.402, CX = 0.545, CY = S + 0.495;
    a('negro', mover(caja(0.56, 0.57, 0.03, 0.014), [CX, CY, 0.392]));
    a('inox', mover(caja(0.42, 0.205, 0.016, 0.008), [CX, CY + 0.15, Z + 0.004]));
    [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (p) { tornillo(CX + p[0] * 0.25, CY + p[1] * 0.255, Z + 0.01); });
    a('inox', mover(aro(0.04, 0.008, 24, 6), [CX - 0.165, CY - 0.012, Z + 0.012]));
    a('amarillo', mover(cil(0.05, 0.012, 24, 0.003), [CX, CY - 0.012, Z + 0.01], FRENTE));
    a('inox', mover(cil(0.032, 0.022, 20), [CX + 0.165, CY - 0.012, Z + 0.016], FRENTE));
    [-0.165, 0, 0.165].forEach(function (dx, i) {          // enchufes con su tapa abierta
      var x = CX + dx, y = CY - 0.178, color = i === 2 ? 'rojo' : 'azul';
      a(color, mover(cil(0.058, 0.04, 24, 0.008), [x, y, Z + 0.02], FRENTE));
      a('hueco', mover(cil(0.038, 0.008, 20, 0.002), [x, y, Z + 0.041], FRENTE));
      var polos = i === 2 ? [[0, 0.019], [-0.019, 0.004], [0.019, 0.004], [-0.011, -0.019], [0.011, -0.019]] : [[-0.016, 0], [0.016, 0], [0, 0.021]];
      polos.forEach(function (p) { a('inox', mover(cil(0.0065, 0.008, 8, 0.001), [x + p[0], y + p[1], Z + 0.043], FRENTE)); });
      a(color, mover(caja(0.085, 0.022, 0.05, 0.01), [x, y + 0.062, Z + 0.025], [-0.45, 0, 0]));
    });
    // fundas, asas y baliza
    a('inox', mover(torno([[0.0001, 0], [0.05, 0], [0.05, 0.018], [0.038, 0.026], [0.0001, 0.026]], 20), [0.62, S + 1.032, 0]));

    Object.keys(fijo).forEach(function (k) { cuerpo.add(malla(unir(fijo[k], k === 'chapa' ? 2.2 : 1.8), mats[k])); });

    /* calcomanías */
    function calco(tex, w, h, x, y, z, giroY) {
      var p = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }));
      p.position.set(x, y, z); p.rotation.set(0, giroY || 0, 0); cuerpo.add(p); return p;
    }
    var marca = cache.marcaF || (cache.marcaF = texturaMarcaFrente());
    calco(marca, 0.56, 0.14, -0.31, S + 0.625, 0.3815);
    calco(marca, 0.5, 0.125, 0.26, S + 0.915, 0.3415);
    var aviso = cache.aviso || (cache.aviso = texturaAviso());
    calco(aviso, 0.26, 0.065, 0.545, S + 0.725, -0.4015, Math.PI);
    calco(cache.rotulos || (cache.rotulos = texturaRotulos()), 0.54, 0.54, CX, CY, Z + 0.0075);

    /* piezas móviles */
    function pieza(geo, mat, x, y, z) { var p = malla(geo, mat); p.position.set(x, y, z); cuerpo.add(p); return p; }
    var aspas = [mover(cil(0.04, 0.03, 16), [0, 0, 0], LADO)];
    for (var f = 0; f < 7; f++) {
      var af = f / 7 * 6.283;
      var hoja = mover(caja(0.008, 0.15, 0.062, 0.003), [0, 0.105, 0], [0, 0.55, 0]);
      aspas.push(mover(hoja, [0, 0, 0], [af, 0, 0]));
    }
    var ventilador = pieza(unir(aspas, 3), mats.blanco, -0.869, S + 0.48, 0);
    var arranque = pieza(unir([mover(torno([[0.0001, 0], [0.032, 0], [0.031, 0.016], [0.022, 0.024], [0.0001, 0.026]], 20), [0, 0, 0], FRENTE)], 3), new T.MeshStandardMaterial({ color: 0x0c5a1c, roughness: 0.25, emissive: 0x23ff55, emissiveIntensity: 0.05, vertexColors: true }), CX - 0.165, CY - 0.012, Z + 0.012);
    var paro = pieza(unir([mover(torno([[0.0001, 0], [0.018, 0], [0.018, 0.022], [0.038, 0.026], [0.036, 0.04], [0.022, 0.05], [0.0001, 0.052]], 22), [0, 0, 0], FRENTE)], 3), mats.rojo, CX, CY - 0.012, Z + 0.015);
    var llave = new T.Group(); llave.position.set(CX + 0.165, CY - 0.012, Z + 0.03); cuerpo.add(llave);
    llave.add(malla(unir([mover(caja(0.014, 0.05, 0.028, 0.005), [0, 0, 0.01])], 3), mats.negro));
    var matNivel = new T.MeshBasicMaterial({ color: 0xffa416 });
    var nivel = new T.Mesh(new T.BoxGeometry(0.45, 0.022, 0.006), matNivel); cuerpo.add(nivel);
    var leds = [];
    for (var l = 0; l < 5; l++) {
      var ml = new T.MeshBasicMaterial({ color: 0x14210f });
      var led = new T.Mesh(new T.CircleGeometry(0.0095, 14), ml); led.position.set(CX - 0.08 + l * 0.04, CY + 0.266, Z + 0.012); cuerpo.add(led); leds.push(ml);
    }
    var matBaliza = new T.MeshStandardMaterial({ color: 0x24302a, roughness: 0.08, emissive: 0x23ff55, emissiveIntensity: 0, transparent: true, opacity: 0.92, envMapIntensity: 1 });
    var baliza = new T.Mesh(new T.CylinderGeometry(0.026, 0.037, 0.055, 20), matBaliza); baliza.position.set(0.62, S + 1.085, 0); cuerpo.add(baliza);

    /* pantalla digital */
    var cp = lienzoRect(512, 256), gp = cp.getContext('2d'), texPantalla = texCanvas(cp);
    var pantalla = new T.Mesh(new T.PlaneGeometry(0.39, 0.18), new T.MeshBasicMaterial({ map: texPantalla }));
    pantalla.position.set(CX, CY + 0.15, Z + 0.0135); cuerpo.add(pantalla);
    /* letrero flotante (en el juego se puede ocultar) */
    var cl = lienzoRect(512, 128), gl = cl.getContext('2d'), texLetrero = texCanvas(cl);
    var letrero = new T.Sprite(new T.SpriteMaterial({ map: texLetrero, transparent: true, depthTest: false }));
    letrero.position.set(0, S + 1.46, 0); letrero.scale.set(0.9, 0.225, 1); letrero.renderOrder = 10; raiz.add(letrero);

    /* humo muy tenue del escape (siempre las mismas piezas) */
    var texHumo = cache.humo || (cache.humo = texturaHumo()), nubes = [], turno = 0;
    for (var n = 0; n < 10; n++) {
      var sp = new T.Sprite(new T.SpriteMaterial({ map: texHumo, transparent: true, depthWrite: false, opacity: 0 }));
      sp.visible = false; raiz.add(sp); nubes.push({ s: sp, edad: 0, op: 0, v: new T.Vector3() });
    }
    function humear(opacidad) {
      var o = nubes[turno++ % nubes.length];
      o.edad = 0; o.op = opacidad; o.s.visible = true; o.s.position.set(-0.77, S + 0.765, -0.57);
      o.v.set(-0.04 - Math.random() * 0.08, 0.28 + Math.random() * 0.12, -0.1 - Math.random() * 0.08);
    }

    /* ---------- Funcionamiento ---------- */
    var sonido = crearSonidoNuevo();
    var estado = 'apagado', tiempo = 0, rpm = 0, gasolina = 100, energia = 0, giro = 0, pulsaA = 0, pulsaP = 0, esperaHumo = 0, escrito = '', rotulado = '';

    function alternar() {
      sonido.iniciar();
      if (estado === 'apagado') {
        pulsaA = 0.28;
        if (gasolina <= 0) { sonido.pitido(3, 520); return; }
        estado = 'arrancando'; tiempo = 0; sonido.pitido(1, 1760); sonido.arranque();
      } else if (estado !== 'apagando') { pulsaP = 0.28; estado = 'apagando'; sonido.pitido(2, 1100); }
    }
    // Para el juego: llama a llenar(cantidad) cuando el jugador le ponga combustible (sin cantidad, lo llena)
    function llenar(cantidad) {
      gasolina = Math.max(0, Math.min(100, gasolina + (typeof cantidad === 'number' ? cantidad : 100)));
    }

    function dibujarPantalla(titulo, volts, kw) {
      var clave = titulo + Math.ceil(gasolina) + volts + kw;
      if (clave === escrito) return;
      escrito = clave;
      var viva = estado !== 'apagado';
      gp.fillStyle = viva ? '#07303a' : '#07151a'; gp.fillRect(0, 0, 512, 256);
      var tinta = viva ? '#7ff2ff' : '#3d7c88';
      gp.fillStyle = tinta; gp.textAlign = 'left'; gp.font = 'bold 40px monospace'; gp.fillText(titulo, 22, 50);
      gp.fillRect(22, 66, 468, 4);
      gp.font = 'bold 76px monospace'; gp.fillText(volts + ' V', 22, 146);
      gp.textAlign = 'right'; gp.font = 'bold 48px monospace'; gp.fillText(kw + ' kW', 490, 140);
      gp.textAlign = 'left'; gp.font = 'bold 34px monospace'; gp.fillText('GAS ' + Math.ceil(gasolina) + '%', 22, 205);
      gp.strokeStyle = tinta; gp.lineWidth = 3; gp.strokeRect(22, 218, 468, 24);
      gp.fillStyle = gasolina > 20 ? tinta : '#ff6a4a';
      for (var i = 0; i < Math.ceil(gasolina / 5); i++) gp.fillRect(27 + i * 23.1, 223, 19, 14);
      texPantalla.needsUpdate = true;
    }
    function rotular(texto) {
      var clave = texto + Math.ceil(gasolina);
      if (clave === rotulado) return;
      rotulado = clave;
      gl.clearRect(0, 0, 512, 128); gl.fillStyle = 'rgba(14,17,22,0.82)'; gl.fillRect(0, 0, 512, 128);
      gl.fillStyle = '#fff'; gl.font = 'bold 36px sans-serif'; gl.textAlign = 'center'; gl.fillText(texto, 256, 50);
      gl.font = 'bold 28px sans-serif'; gl.textAlign = 'left'; gl.fillText('⛽ ' + Math.ceil(gasolina) + '%', 24, 103);
      gl.fillStyle = '#3a4252'; gl.fillRect(160, 80, 326, 24);
      gl.fillStyle = gasolina > 20 ? '#35c46a' : '#e0442c'; gl.fillRect(160, 80, 326 * lim(gasolina / 100), 24);
      texLetrero.needsUpdate = true;
    }

    function actualizar(t, dt) {
      if (estado === 'arrancando') {
        tiempo += dt;
        var meta = tiempo < 0.2 ? 0 : tiempo < 1.05 ? 0.22 + Math.sin(t * 34) * 0.05 : 1;
        rpm += (meta - rpm) * Math.min(1, dt * 6);
        if (tiempo > 1.7) { estado = 'encendido'; humear(0.5); }
      } else if (estado === 'encendido') {
        rpm += (1 + Math.sin(t * 3.1) * 0.006 - rpm) * Math.min(1, dt * 3);
        gasolina = Math.max(0, gasolina - dt * 0.5);       // tanque grande y motor ahorrador
        if (gasolina <= 0) { estado = 'apagando'; sonido.pitido(3, 520); }
      } else if (estado === 'apagando') {
        rpm = Math.max(0, rpm - dt * (0.25 + rpm * 0.8));
        if (rpm <= 0.02) { rpm = 0; estado = 'apagado'; }
      }
      sonido.motor(estado === 'apagado' ? 0 : rpm);
      energia = estado === 'encendido' ? suave(0.5, 0.95, rpm) : 0;

      // casi no vibra: está nuevo
      cuerpo.position.set(Math.sin(t * 95) * 0.0011 * rpm, Math.abs(Math.sin(t * 81)) * 0.0013 * rpm, 0);
      giro += dt * rpm * 19; ventilador.rotation.set(giro, 0, 0);
      pulsaA = Math.max(0, pulsaA - dt); pulsaP = Math.max(0, pulsaP - dt);
      arranque.position.z = Z + 0.012 - (pulsaA > 0 ? 0.013 : 0);
      paro.position.z = Z + 0.015 - (pulsaP > 0 ? 0.018 : 0);
      var activo = estado === 'encendido' || estado === 'arrancando';
      llave.rotation.z += ((activo ? -0.95 : 0) - llave.rotation.z) * Math.min(1, dt * 12);
      arranque.material.emissiveIntensity = estado === 'encendido' ? 1.2 : (estado === 'arrancando' && Math.sin(t * 20) > 0 ? 1.3 : 0.05);

      var lleno = Math.max(0.002, gasolina / 100);
      nivel.scale.x = lleno; nivel.position.set(-0.5 - 0.225 * (1 - lleno), S + 0.905, 0.352); nivel.visible = gasolina > 0;
      matNivel.color.set(gasolina > 20 ? 0xffa416 : 0xff3318);

      var prendidos = estado === 'encendido' ? 5 : estado === 'arrancando' ? Math.floor(tiempo * 4) : estado === 'apagando' ? Math.ceil(rpm * 5) : 0;
      for (var i = 0; i < leds.length; i++) leds[i].color.set(i < prendidos ? 0x45ff6c : (i === 0 ? (gasolina <= 0 && Math.sin(t * 7) > 0 ? 0xff3318 : 0x5a1408) : 0x14210f));
      var poco = gasolina < 15;
      matBaliza.emissive.set(poco ? 0xff3318 : 0x23ff55);
      matBaliza.emissiveIntensity = estado === 'encendido' ? 0.5 + 0.9 * Math.pow(0.5 + 0.5 * Math.sin(t * (poco ? 9 : 3)), 3) : (gasolina <= 0 && Math.sin(t * 6) > 0 ? 1.2 : 0);

      esperaHumo -= dt;
      if (rpm > 0.5 && esperaHumo <= 0) { esperaHumo = 0.28; humear(0.2); }
      for (var j = 0; j < nubes.length; j++) {
        var o = nubes[j]; if (!o.s.visible) continue;
        o.edad += dt; var k = o.edad / 1.4;
        if (k >= 1) { o.s.visible = false; continue; }
        o.s.position.addScaledVector(o.v, dt); o.s.scale.setScalar(0.07 + k * 0.24);
        o.s.material.opacity = o.op * Math.sin(Math.PI * Math.sqrt(k)); o.s.material.rotation = j + o.edad * 0.4;
      }

      var texto = { apagado: gasolina <= 0 ? 'SIN COMBUSTIBLE' : 'APAGADO', arrancando: 'ARRANCANDO…', encendido: poco ? 'POCO COMBUSTIBLE' : 'ENCENDIDO', apagando: 'APAGÁNDOSE…' }[estado];
      var corto = { apagado: gasolina <= 0 ? 'SIN GASOLINA' : 'EN ESPERA', arrancando: 'ARRANCANDO', encendido: poco ? 'POCO GAS' : 'EN LÍNEA', apagando: 'DETENIENDO' }[estado];
      dibujarPantalla(corto, Math.round(230 * lim(energia)), (8 * energia).toFixed(1));
      rotular(texto);
    }

    var limite = new T.Box3(), toque = new T.Vector3();
    raiz.userData.tocar = function (rayo) {
      limite.min.set(raiz.position.x - 0.97, SUELO, raiz.position.z - 0.62); limite.max.set(raiz.position.x + 1.12, SUELO + 1.18, raiz.position.z + 0.62);
      if (!rayo.ray.intersectBox(limite, toque)) return null;
      return { d: toque.distanceTo(rayo.ray.origin), p: toque.clone(), n: new T.Vector3(0, 0, 1) };
    };
    raiz.userData.golpear = alternar;
    raiz.userData.minar = alternar;
    raiz.userData.llenar = llenar;
    raiz.userData.sonido = function () { return sonido.alternar() ? '🔇 Sin sonido' : '🔊 Sonido'; };
    raiz.userData.destruir = sonido.parar;
    raiz.userData.animar = actualizar;
    raiz.userData.letrero = letrero;
    raiz.userData.info = function () { return { estado: estado, gasolina: gasolina, rpm: rpm, energia: energia }; };
    actualizar(0, 0);
    return raiz;
  }

  /* ================= Registro en el visor ================= */
  window.Visor.registrar({
    id: 'generador_drop', nombre: '⚡ Generador nuevo', crear: crearGeneradorDrop, accion: '⚡ Encender / Apagar',
    botones: [{ texto: '⛽ Llenar', metodo: 'llenar' }, { texto: '🔊 Sonido', metodo: 'sonido' }],
    radio: 1.3, centro: 0.03, tam: 2.5, mosaico: 2.5
  });
})();
