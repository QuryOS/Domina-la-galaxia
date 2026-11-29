/* Dos cañas de pescar (de madera y profesional), 100% procedurales y sin animaciones.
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
          var barro = 1;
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
      if (o.xy) u = new T.Vector3(-tg.y, tg.x, 0).normalize();
      else { u = new T.Vector3(ref[0], ref[1], ref[2]); u.addScaledVector(tg, -u.dot(tg)).normalize(); }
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
     PARTES COMUNES DE LAS HERRAMIENTAS
     ===================================================================== */
  // El grupo "herramienta" tiene el origen donde va la mano, con la cabeza hacia +Y
  function armar(partes, punta, pose) {
    var raiz = new T.Group(), g = new T.Group(); raiz.add(g);
    partes.forEach(function (p) { g.add(malla(unir(p[1], p[2] || 2), p[0])); });
    g.position.set(pose.x || 0, pose.y, 0); g.rotation.set(0, 0, pose.giro);
    raiz.userData.herramienta = g;                                   // para ponerla en la mano del jugador
    raiz.userData.punta = new T.Vector3(punta[0], punta[1], punta[2]);
    return raiz;
  }
  function perno(x, y, z, radio, giro) { return mover(cil(radio, 0.016, 6, 0.003), [x, y, z], giro || [Math.PI / 2, 0, 0]); }
  function redondo(puntos, radio, lados, tramos, ref) {
    return barrido(puntos, function () { return [radio, radio]; }, lados || 8, { tramos: tramos || 20, ref: ref || [0, 0, 1], v: 3 });
  }
  // Lámina curva (hoja de pala): ancho, curvatura y grosor cambian a lo largo; u va de -1 a 1
  function lamina(y0, y1, ancho, fondo, grosor, t0, t1, tramos) {
    var V = [], F = [], uvc = [], nu = 10, nt = tramos || 14, i, j;
    for (var cara = 0; cara < 2; cara++) for (j = 0; j <= nt; j++) {
      var t = mez(t0, t1, j / nt);
      for (i = 0; i <= nu; i++) {
        var u = i / nu * 2 - 1, g = grosor(t) * (1 - u * u * 0.6);
        V.push([u * ancho(t), mez(y0, y1, t), fondo(t, u) + (cara ? -g : g) / 2]);
      }
    }
    var capa = (nu + 1) * (nt + 1);
    function id(c, i, j) { return c * capa + j * (nu + 1) + i; }
    function tri(a, b, c) { F.push([a, b, c]); uvc.push([a, b, c].map(function (k) { return [V[k][0] * 3.2 + (k >= capa ? 0.47 : 0), V[k][1] * 1.4]; })); }
    function quad(a, b, c, d) { tri(a, b, c); tri(c, b, d); }
    for (j = 0; j < nt; j++) {
      for (i = 0; i < nu; i++) {
        quad(id(0, i, j), id(0, i + 1, j), id(0, i, j + 1), id(0, i + 1, j + 1));
        quad(id(1, i + 1, j), id(1, i, j), id(1, i + 1, j + 1), id(1, i, j + 1));
      }
      quad(id(0, nu, j), id(1, nu, j), id(0, nu, j + 1), id(1, nu, j + 1));
      quad(id(1, 0, j), id(0, 0, j), id(1, 0, j + 1), id(0, 0, j + 1));
    }
    for (i = 0; i < nu; i++) {
      quad(id(0, i, nt), id(0, i + 1, nt), id(1, i, nt), id(1, i + 1, nt));
      quad(id(1, i, 0), id(1, i + 1, 0), id(0, i, 0), id(0, i + 1, 0));
    }
    return { V: V, F: F, uvc: uvc };
  }
  // Materiales de cada juego de herramientas
  function deMadera() {
    return {
      madera: material(guardada('madera', 512, texturaMadera), new T.Color(1.05, 1, 0.92), 0.35),
      dura: material(guardada('madera', 512, texturaMadera), new T.Color(0.62, 0.5, 0.42), 0.35),
      quemada: material(guardada('madera', 512, texturaMadera), new T.Color(0.2, 0.15, 0.12), 0.35),
      cuerda: material(guardada('cuerda', 256, texturaCuerda), null, 0.25),
      cuero: material(guardada('cuero', 256, texturaCuero), new T.Color(0.8, 0.72, 0.62), 0.3)
    };
  }
  function dePro() {
    var pintura = guardada('pintura', 512, texturaPintura);
    return {
      acero: material(guardada('acero', 256, texturaAcero)),
      oscuro: material(guardada('acero', 256, texturaAcero), new T.Color(0.2, 0.22, 0.26)),
      roja: material(pintura, new T.Color(0.74, 0.12, 0.09), 0.55),
      amarilla: material(guardada('sintetico', 256, texturaSintetico)),
      goma: liso('#15161a', 0.82), negra: liso('#24262b', 0.45, 0.1), correa: liso('#b4541a', 0.8)
    };
  }
  // Rama pelada que sirve de mango
  function rama(puntos, radios, semilla) {
    var perfil = tabla(radios);
    return barrido(puntos, function (t, an) {
      var R = perfil(t)[0] * (1 + Math.sin(an * 3 + t * 9 + (semilla || 0)) * 0.05);
      var nudo = 0.01 * Math.max(0, 1 - Math.hypot((t - 0.44) * 18, (an - 1.2) * 1.2));
      return [R + nudo, R * 0.9 + nudo];
    }, 12, { tramos: 40, v: 1.2 });
  }
  var INCLINA = 0.55;                 // inclinación de la caña en el visor
  function texturaCorcho() {
    var d = nuevaSuperficie();
    porPixel(d, function (u, v, i) {
      var c = celdas(u, v, 22, 2601), poro = (1 - suave(0.12, 0.34, c.f1)) * (c.id > 0.55 ? 1 : 0);
      var masa = fbm(u, v, 5, 5, 2602), fino = fbm(u, v, 48, 3, 2603);
      var l = (masa - 0.5) * 62 + (fino - 0.5) * 44;
      d.C[i * 3] = 188 + l; d.C[i * 3 + 1] = 146 + l * 0.9; d.C[i * 3 + 2] = 98 + l * 0.7;
      pintar(d, i, 86, 58, 34, poro * 0.85);
      pintar(d, i, 96, 74, 50, suave(0.55, 0.75, fbm(u, v, 4, 4, 2604)) * 0.55);    // sobado por las manos
      d.H[i] = 0.55 - poro * 0.35 + fino * 0.12; d.R[i] = 0.88;
    });
    return terminar(d, 3.5, 1.3);
  }
  // Pieza torneada en un punto de la lista de piezas
  function bola(perfil, x, y, z, seg) { return mover(torno(perfil, seg || 14), [x, y, z || 0]); }
  function gancho(x, y, giroY, escala) {
    var p = [[0, 0, 0], [0, -0.05, 0], [0.006, -0.068, 0], [0.022, -0.072, 0], [0.032, -0.06, 0], [0.031, -0.042, 0]];
    var m = redondo(p.map(function (q) { return [q[0] * escala, q[1] * escala, q[2]]; }), 0.0032, 5, 20);
    return mover(mover(m, [0, 0, 0], [0, giroY, 0]), [x, y, 0]);
  }
  // La parte que cuelga va en su propio grupo para que siempre caiga hacia abajo
  function colgante(raiz, punta, partes) {
    var s = new T.Group(); s.position.set(punta[0], punta[1], 0); s.rotation.set(0, 0, INCLINA);
    partes.forEach(function (p) { s.add(malla(unir(p[1], p[2] || 3), p[0])); });
    raiz.userData.herramienta.add(s); raiz.userData.sedal = s;       // ocúltalo al lanzar la línea
    return raiz;
  }
  var POSE = { x: -0.42, y: SUELO + 0.18, giro: -INCLINA };

  /* =====================================================================
     1) CAÑA DE MADERA: vara torcida, carrete tallado y flotador de corcho
     ===================================================================== */
  function canaMadera() {
    var m = deMadera();
    var corcho = material(guardada('corcho', 256, texturaCorcho), null, 0.3);
    var roja = material(guardada('pintura', 512, texturaPintura), new T.Color(0.74, 0.12, 0.09), 0.5);
    var hueso = liso('#cdbf9c', 0.6);
    var vara = rama([[0.012, -0.2, 0], [-0.008, 0.18, 0], [0.012, 0.58, 0], [-0.006, 0.98, 0], [0.018, 1.38, 0], [0.07, 1.74, 0]],
      [[0, 0.022, 0], [0.03, 0.033, 0], [0.18, 0.027, 0], [0.55, 0.019, 0], [0.85, 0.012, 0], [1, 0.0065, 0]], 3);
    var ramitas = [redondo([[0.0, 0.78, 0], [-0.03, 0.805, 0.006], [-0.044, 0.835, 0.008]], 0.007, 6, 8), redondo([[0.008, 1.24, 0], [-0.016, 1.262, -0.006], [-0.022, 1.285, -0.008]], 0.0048, 6, 8)];
    // carrete: dos discos, el cordel enrollado y una manivela
    var cx = 0.085, cy = 0.3;
    var carrete = [mover(caja(0.085, 0.028, 0.016, 0.006), [cx / 2, cy, -0.048])];
    [-0.036, 0.036].forEach(function (z) { carrete.push(mover(cil(0.068, 0.014, 18, 0.004), [cx, cy, z], [Math.PI / 2, 0, 0])); });
    carrete.push(mover(cil(0.013, 0.13, 8), [cx, cy, 0.006], [Math.PI / 2, 0, 0]));
    var manivela = [mover(cil(0.0085, 0.055, 8), [cx + 0.026, cy - 0.034, 0.068], [Math.PI / 2, 0, 0]), perno(cx, cy, 0.074, 0.017)];
    var enrollado = [mover(cil(0.05, 0.058, 18, 0.012), [cx, cy, 0], [Math.PI / 2, 0, 0])];
    for (var k = 0; k < 4; k++) enrollado.push(mover(aro(0.0505, 0.0032, 24, 4), [cx, cy, -0.021 + k * 0.014]));
    var punta = [0.088, 1.742];
    var cordel = [redondo([[cx - 0.012, cy + 0.049, 0], [0.058, 0.46, 0], [0.04, 0.62, 0], [0.032, 0.8, 0], [0.026, 0.98, 0], [0.032, 1.18, 0], [0.04, 1.36, 0], [0.062, 1.55, 0], [punta[0], punta[1], 0]], 0.0032, 5, 60)];
    var ataduras = [espiral(0.265, 0.335, 6, 0.029, 0.0065, 0.0), espiral(0.61, 0.63, 2, 0.027, 0.005, 0.017), espiral(0.97, 0.99, 2, 0.019, 0.0045, 0.007), espiral(1.35, 1.368, 2, 0.017, 0.004, 0.026), espiral(1.69, 1.738, 5, 0.0095, 0.0036, 0.066)];
    var raiz = armar([
      [m.madera, [vara].concat(ramitas)], [m.dura, carrete.concat(manivela)], [m.cuerda, enrollado.concat(cordel, ataduras)], [m.cuero, [venda(-0.115, 0.14, 0.031, 8)]]
    ], [punta[0], punta[1], 0], POSE);
    return colgante(raiz, punta, [
      [m.cuerda, [redondo([[0, 0, 0], [0.004, -0.4, 0], [0, -0.82, 0], [0.003, -1.06, 0], [0, -1.27, 0]], 0.003, 5, 30)]],
      [roja, [bola([[0.037, -0.045], [0.041, -0.028], [0.03, -0.006], [0.0001, 0.004]], 0, -0.795)]],
      [corcho, [bola([[0.0001, -0.115], [0.022, -0.103], [0.036, -0.075], [0.037, -0.045]], 0, -0.795)]],
      [m.dura, [mover(cil(0.0065, 0.2, 8), [0, -0.855, 0])]],
      [hueso, [gancho(0, -1.265, 0, 1.15), mover(cil(0.007, 0.022, 8), [0, -1.268, 0])]]
    ]);
  }

  /* =====================================================================
     2) CAÑA PROFESIONAL: fibra de carbono, carrete metálico, anillas y señuelo
     ===================================================================== */
  function canaPro() {
    var m = dePro();
    var corcho = material(guardada('corcho', 256, texturaCorcho), null, 0.3);
    var carbono = liso('#14171d', 0.24, 0.45), rojo = liso('#a3150f', 0.3, 0.35), blanco = liso('#e4e1d6', 0.35), hilo = liso('#d9e2d0', 0.25, 0.1);
    var eje = [[0, -0.2, 0], [0, 0.45, 0], [0.008, 0.95, 0], [0.034, 1.42, 0], [0.085, 1.75, 0]];
    var radio = tabla([[0, 0.022, 0], [0.18, 0.019, 0], [0.5, 0.0135, 0], [0.8, 0.0085, 0], [1, 0.0045, 0]]);
    function vara(t0, t1, k, n) { return barrido(eje, function (t) { var R = radio(t)[0] * (k || 1); return [R, R]; }, 10, { tramos: n || 40, t0: t0, t1: t1, ref: [0, 0, 1] }); }
    var empunaduras = [
      barrido([[0, -0.19, 0], [0, -0.1, 0], [0, -0.025, 0]], tabla([[0, 0.036, 0.036], [0.25, 0.031, 0.031], [0.7, 0.036, 0.036], [1, 0.029, 0.029]]), 16, { tramos: 18, v: 3 }),
      barrido([[0, 0.12, 0], [0, 0.17, 0], [0, 0.235, 0]], tabla([[0, 0.03, 0.03], [0.4, 0.033, 0.033], [1, 0.022, 0.022]]), 16, { tramos: 14, v: 3 })
    ];
    var talon = [bola([[0.0001, -0.03], [0.034, -0.025], [0.04, -0.008], [0.036, 0.012], [0.0001, 0.012]], 0, -0.2, 0)];
    var portacarrete = [mover(cil(0.0265, 0.145, 16), [0, 0.047, 0])];
    var anillosRojos = [vara(0.245, 0.256, 1.22, 2), vara(0.27, 0.276, 1.2, 2)];
    var anillos = [-0.025, 0.12].map(function (y) { return mover(aro(0.0285, 0.0055, 20, 5), [0, y, 0], [Math.PI / 2, 0, 0]); });
    // carrete de tambor fijo
    var cuerpo = [
      mover(caja(0.016, 0.12, 0.018, 0.006), [0.033, 0.047, 0]),
      mover(caja(0.06, 0.03, 0.022, 0.009), [0.062, 0.042, 0], [0, 0, -0.25]),
      mover(caja(0.074, 0.082, 0.056, 0.024), [0.105, 0.018, 0])
    ];
    var rotor = [bola([[0.0001, 0.06], [0.036, 0.062], [0.047, 0.074], [0.047, 0.092], [0.03, 0.096], [0.0001, 0.096]], 0.112, 0, 0, 18), bola([[0.0001, 0.158], [0.024, 0.158], [0.02, 0.174], [0.0001, 0.178]], 0.112, 0, 0)];
    var bobina = [bola([[0.0001, 0.092], [0.045, 0.094], [0.045, 0.102], [0.028, 0.104]], 0.112, 0, 0, 20), bola([[0.028, 0.145], [0.043, 0.148], [0.043, 0.159], [0.0001, 0.161]], 0.112, 0, 0, 20)];
    var hiloBobina = [bola([[0.028, 0.102], [0.0345, 0.108], [0.036, 0.125], [0.0345, 0.141], [0.028, 0.147]], 0.112, 0, 0, 20)];
    var arco = redondo([[0.064, 0.086, 0.01], [0.062, 0.14, 0.03], [0.078, 0.176, 0.045], [0.115, 0.19, 0.05], [0.15, 0.17, 0.04], [0.164, 0.13, 0.025], [0.161, 0.086, 0.006]], 0.0036, 6, 36, [0, 1, 0]);
    var manivela = [mover(cil(0.0095, 0.055, 10), [0.1, 0.012, 0.052], [Math.PI / 2, 0, 0]), redondo([[0.1, 0.012, 0.078], [0.1, -0.025, 0.084], [0.098, -0.055, 0.082]], 0.0065, 8, 12), perno(0.1, 0.012, 0.086, 0.012)];
    var pomo = [mover(cil(0.017, 0.045, 12, 0.008), [0.098, -0.058, 0.106], [Math.PI / 2, 0, 0])];
    // anillas por donde pasa el hilo
    var xRod = tabla([[-0.2, 0, 0], [0.45, 0, 0], [0.95, 0.008, 0], [1.42, 0.034, 0], [1.75, 0.085, 0]]);
    var guias = [], monturas = [], paso = [[0.134, 0.128, 0]];
    [[0.45, 0.034, 0.014], [0.76, 0.027, 0.011], [1.05, 0.021, 0.0095], [1.31, 0.017, 0.007], [1.54, 0.013, 0.0055]].forEach(function (g) {
      var x = xRod(g[0])[0], c = x + g[2] * 0.7 + g[1];
      guias.push(mover(aro(g[1], 0.0038, 20, 6), [c, g[0], 0], [Math.PI / 2, 0, 0]));
      [-0.034, 0.012].forEach(function (dy) { guias.push(redondo([[xRod(g[0] + dy)[0] + g[2] * 0.5, g[0] + dy, 0], [c - g[1], g[0], 0]], 0.0028, 5, 4)); });
      monturas.push(mover(cil(g[2] * 1.25, 0.024, 10), [xRod(g[0] - 0.032)[0], g[0] - 0.032, 0]));
      paso.push([c, g[0], 0]);
    });
    var punta = [0.095, 1.754];
    guias.push(mover(aro(0.011, 0.0034, 16, 6), [punta[0], punta[1], 0], [Math.PI / 2, 0, 0]));
    paso.push([punta[0], punta[1], 0]);
    var linea = [];
    for (var i = 0; i < paso.length - 1; i++) linea.push(redondo([paso[i], paso[i + 1]], 0.0024, 5, 2));
    var raiz = armar([
      [carbono, [vara(0, 1, 1, 60)]], [corcho, empunaduras], [m.goma, talon.concat(pomo)], [m.oscuro, portacarrete.concat(cuerpo, monturas)],
      [m.roja, rotor, 3], [m.acero, anillos.concat(bobina, [arco], manivela, guias), 3], [rojo, anillosRojos], [hilo, hiloBobina.concat(linea)]
    ], [punta[0], punta[1], 0], POSE);
    // señuelo con forma de pez y anzuelo triple
    var pez = bola([[0.0001, -0.075], [0.007, -0.066], [0.019, -0.04], [0.028, -0.005], [0.024, 0.026], [0.012, 0.044], [0.0001, 0.05]], 0, 0, 0, 16);
    pez.V.forEach(function (v) { v[2] *= 0.55; v[1] -= 1.2; });
    var lomo = bola([[0.0285, -0.012], [0.03, -0.002], [0.0262, 0.016]], 0, 0, 0, 16);
    lomo.V.forEach(function (v) { v[2] *= 0.57; v[1] -= 1.2; });
    var cola = redondo([[-0.022, -1.292, 0], [0, -1.268, 0], [0.022, -1.292, 0]], 0.0055, 5, 10);
    var ojos = [-1, 1].map(function (l) { return perno(0, -1.168, l * 0.012, 0.0062); });
    return colgante(raiz, punta, [
      [hilo, [redondo([[0, 0, 0], [0.003, -0.45, 0], [0, -0.8, 0], [0.002, -1.0, 0], [0, -1.152, 0]], 0.0024, 5, 30)]],
      [m.roja, [bola([[0.0001, 0.058], [0.022, 0.046], [0.034, 0.018], [0.035, 0]], 0, -0.82), lomo]],
      [blanco, [bola([[0.035, 0], [0.032, -0.022], [0.018, -0.045], [0.0001, -0.056]], 0, -0.82)]],
      [m.acero, [pez, cola, mover(aro(0.0085, 0.0025, 12, 4), [0, -1.146, 0]), mover(cil(0.0045, 0.07, 6), [0, -0.735, 0])]],
      [m.negra, ojos],
      [m.oscuro, [0, 2.09, 4.19].map(function (a) { return gancho(0, -1.285, a, 0.95); })]
    ]);
  }

  /* ================= Registro en el visor ================= */
  [['cana_madera', '🎣 Caña de madera', canaMadera], ['cana_pro', '💎 Caña profesional', canaPro]].forEach(function (p) {
    window.Visor.registrar({ id: p[0], nombre: p[1], crear: p[2], accion: false, radio: 1.1, centro: 0.22, tam: 1.35, mosaico: 1.4 });
  });
})();
