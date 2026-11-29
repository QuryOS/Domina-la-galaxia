/* Subfusil estilo Thompson gastado, con cargador de tambor, para juego de supervivencia. Modelo, animaciones y sonido 100% por código.
   Súbelo al visor. Hecho para Three.js r128.

   En tu juego, con arma = (objeto creado):
     arma.userData.animar(t, dt)     llamar en cada cuadro
     arma.userData.apretar(true)     apretar el gatillo (false para soltarlo); respeta el modo
     arma.userData.modo()            cambia de modo (si el arma tiene varios)
     arma.userData.disparar()        un solo tiro
     arma.userData.recargar()
     arma.userData.info()            { balas, capacidad, modo, estado }
     arma.userData.alDisparar = function (origen, direccion) { ... }
     arma.userData.herramienta       grupo del arma (origen en la empuñadura)
     arma.userData.efectos           casquillos, humo y cargador tirado
     arma.userData.suelo             altura del suelo donde caen
     arma.userData.verContador       false para ocultar el contador de balas
     arma.userData.verBala           false para no dibujar la bala
     arma.userData.velocidadBala     rapidez de la bala visible (5 por defecto)
     arma.userData.alcanceBala       distancia a la que desaparece */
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
     TEXTURAS DEL ARMA
     ===================================================================== */
  function texturaPavonado() {      // acero oscuro de arma, gastado: roces claros y pecas de óxido
    var d = superficieM(), r = azar(4001);
    porPixel(d, function (u, v, i) {
      var masa = fbm(u, v, 4, 5, 4002), fino = fbm(u, v, 64, 2, 4003), cepillo = ruido2(u, v, 5, 80, 4004);
      var roce = suave(0.6, 0.74, fbm(u, v, 11, 4, 4005));
      var l = (masa - 0.5) * 26 + (fino - 0.5) * 16 + (cepillo - 0.5) * 8;
      d.C[i * 3] = 54 + l; d.C[i * 3 + 1] = 57 + l; d.C[i * 3 + 2] = 62 + l;
      pintar(d, i, 124, 124, 122, roce * 0.42);                                   // metal pelado por el uso
      var ox = suave(0.66, 0.76, fbm(u, v, 9, 4, 4006)) * suave(0.35, 0.65, fbm(u, v, 44, 2, 4007));
      pintar(d, i, 116, 64, 34, ox * 0.85);
      d.H[i] = 0.5 + (fino - 0.5) * 0.09 - ox * 0.03; d.R[i] = mez(mez(0.46 + masa * 0.12, 0.28, roce), 0.85, ox); d.M[i] = mez(0.9, 0.35, ox);
    });
    for (var k = 0; k < 80; k++) {
      estampar(r() * N, r() * N, 3 + r() * r() * 28, 0.5 + r() * 0.8, r() * 3.14, 0, function (i, q) {
        pintar(d, i, 176, 176, 172, (1 - q) * 0.75); d.H[i] -= (1 - q) * 0.04; d.R[i] = mez(d.R[i], 0.3, 1 - q);
      });
    }
    return terminar(d, 2.6, 0.8);
  }
  function texturaCulata() {        // madera laminada barnizada, rojiza y golpeada (veta a lo largo de v)
    var d = nuevaSuperficie(), r = azar(4101);
    porPixel(d, function (u, v, i) {
      var tuerce = (fbm(u, v, 3, 3, 4102) - 0.5) * 0.14;
      var veta = ruido2(u + tuerce, v, 26, 3, 4103) * 0.6 + ruido2(u + tuerce, v, 72, 9, 4104) * 0.4;
      var capa = Math.pow(Math.abs(Math.sin((u + tuerce * 0.6) * 6.2832 * 9)), 14);
      var masa = fbm(u, v, 3, 4, 4105), fino = fbm(u, v, 64, 2, 4106);
      var l = (veta - 0.5) * 80 + (masa - 0.5) * 50 + (fino - 0.5) * 14;
      d.C[i * 3] = 142 + l; d.C[i * 3 + 1] = 68 + l * 0.62; d.C[i * 3 + 2] = 28 + l * 0.34;
      pintar(d, i, 62, 24, 12, capa * 0.5);
      var pelada = suave(0.62, 0.72, fbm(u, v, 6, 5, 4107));
      pintar(d, i, 178, 138, 94, pelada * 0.6);                                  // barniz saltado
      var mugre = suave(0.52, 0.72, fbm(u, v, 5, 5, 4108));
      pintar(d, i, 38, 18, 10, mugre * 0.55);
      d.H[i] = 0.5 + (veta - 0.5) * 0.12 - pelada * 0.06; d.R[i] = mez(0.3 + fino * 0.12, 0.8, pelada);
    });
    for (var k = 0; k < 46; k++) {
      var claro = r() < 0.4;
      estampar(r() * N, r() * N, 3 + r() * r() * 22, 0.6 + r() * 1.3, r() * 3.14, r() * 6, function (i, q) {
        pintar(d, i, claro ? 196 : 30, claro ? 156 : 14, claro ? 112 : 8, (1 - q) * 0.85); d.H[i] -= (1 - q) * 0.1;
      });
    }
    return terminar(d, 2.8, 1);
  }

  /* =====================================================================
     AYUDAS PARA LAS PIEZAS DE LAS ARMAS  (x = hacia la boca, y = arriba, z = lado derecho)
     ===================================================================== */
  var X = [0, 0, Math.PI / 2], Z = [Math.PI / 2, 0, 0];      // giros para acostar cilindros
  function varilla(x0, x1, y, radio, lados, z) { return mover(cil(radio, x1 - x0, lados || 16, Math.min(0.004, radio * 0.3)), [(x0 + x1) / 2, y, z || 0], X); }
  function cabeza(x, y, z, radio) { return mover(torno([[0.0001, -0.002], [radio, -0.002], [radio * 0.75, 0.004], [0.0001, 0.0055]], 12), [x, y, z], [z > 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0]); }
  function cordon(puntos, radio, lados, tramos) {
    return barrido(puntos, function () { return [radio, radio]; }, lados || 8, { tramos: tramos || 24, ref: [0, 0, 1], v: 3 });
  }
  function lomo(puntos, medidas, lados, tramos, e, extra) {      // pieza larga de sección cambiante
    var o = { tramos: tramos || 24, ref: [0, 1, 0], e: e || 3.5, u: 1, v: 1.6 };
    for (var k in extra || {}) o[k] = extra[k];
    return barrido(puntos, tabla(medidas), lados || 16, o);
  }

  function suelta(modelo, pivote, partes) {      // pieza móvil, con su origen en el punto de giro
    var g = new T.Group(); g.position.set(pivote[0], pivote[1], pivote[2]); modelo.add(g);
    partes.forEach(function (p) {
      p[1].forEach(function (m) { mover(m, [-pivote[0], -pivote[1], -pivote[2]]); });
      g.add(malla(unir(p[1], 3.2), p[0]));
    });
    return g;
  }

  /* =====================================================================
     EFECTOS: fogonazo, humo, casquillos y contador de balas
     ===================================================================== */
  function lienzoArma(w, h, pintarlo) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    pintarlo(c.getContext('2d'), w, h);
    var t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t;
  }
  function brillo(g, x, y, r, colores) {
    var gr = g.createRadialGradient(x, y, 0, x, y, r);
    colores.forEach(function (c) { gr.addColorStop(c[0], c[1]); });
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
  }
  function texturaDestello() {        // estrella de fuego vista de frente
    return lienzoArma(128, 128, function (g) {
      var r = azar(5001);
      brillo(g, 64, 64, 46, [[0, 'rgba(255,250,225,1)'], [0.3, 'rgba(255,205,90,0.85)'], [0.7, 'rgba(255,110,20,0.3)'], [1, 'rgba(255,70,0,0)']]);
      for (var k = 0; k < 9; k++) {
        var a = k / 9 * 6.2832 + r() * 0.4, largo = 34 + r() * 28;
        g.fillStyle = 'rgba(255,' + Math.round(150 + r() * 80) + ',50,0.7)';
        g.beginPath(); g.moveTo(64 + Math.cos(a + 1.57) * 7, 64 + Math.sin(a + 1.57) * 7);
        g.lineTo(64 + Math.cos(a) * largo, 64 + Math.sin(a) * largo);
        g.lineTo(64 + Math.cos(a - 1.57) * 7, 64 + Math.sin(a - 1.57) * 7); g.fill();
      }
    });
  }
  function texturaLlama() {           // lengua de fuego vista de lado (nace a la izquierda)
    return lienzoArma(256, 128, function (g) {
      var r = azar(5101);
      for (var k = 0; k < 46; k++) {
        var f = r(), x = 36 + f * 180, y = 64 + (r() - 0.5) * 56 * Math.sin(f * 2.6 + 0.25), R = (1 - f) * 26 + 7;
        brillo(g, x, y, R, [[0, 'rgba(255,' + Math.round(235 - f * 130) + ',' + Math.round(150 - f * 140) + ',0.6)'], [1, 'rgba(255,90,0,0)']]);
      }
      brillo(g, 26, 64, 24, [[0, 'rgba(255,255,240,1)'], [1, 'rgba(255,180,60,0)']]);
    });
  }
  function texturaBocanada() {
    return lienzoArma(128, 128, function (g) {
      var r = azar(5201);
      for (var k = 0; k < 50; k++) brillo(g, 64 + (r() - 0.5) * 64, 64 + (r() - 0.5) * 64, 10 + r() * 20, [[0, 'rgba(255,255,255,0.2)'], [1, 'rgba(255,255,255,0)']]);
    });
  }
  function texturaEstela() {          // trazo de la bala: se apaga hacia atrás
    return lienzoArma(256, 32, function (g) {
      var gr = g.createLinearGradient(0, 0, 256, 0);
      gr.addColorStop(0, 'rgba(255,110,10,0)'); gr.addColorStop(0.65, 'rgba(255,170,50,0.55)'); gr.addColorStop(1, 'rgba(255,240,190,1)');
      g.fillStyle = gr;
      for (var y = 0; y < 32; y++) { g.globalAlpha = Math.pow(1 - Math.abs(y + 0.5 - 16) / 16, 1.8); g.fillRect(0, y, 256, 1); }
    });
  }
  function recursosEfectos() {
    return cache.efectos || (cache.efectos = { destello: texturaDestello(), llama: texturaLlama(), humo: texturaBocanada(), estela: texturaEstela() });
  }
  // Bala (punta de cobre) con su estela, mirando hacia +x
  function crearBalas(grupo, cuantas) {
    var perfil = [[0.0001, -0.032], [0.0095, -0.032], [0.0115, -0.028], [0.0115, 0.004], [0.0098, 0.018], [0.0066, 0.028], [0.0026, 0.035], [0.0001, 0.036]];
    var geoBala = unir([mover(torno(perfil, 12), [0, 0, 0], [0, 0, -Math.PI / 2])], 1);
    var cobre = new T.MeshStandardMaterial({ color: new T.Color(0.82, 0.42, 0.18), metalness: 0.75, roughness: 0.3, vertexColors: true,
      emissive: new T.Color(0.35, 0.14, 0.03), envMapIntensity: 1.1 });
    var a = 0.018, l = 0.42, uv = [[[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 1], [0, 1]]];
    var geoEstela = unir([
      { V: [[-l, -a, 0], [0, -a, 0], [0, a, 0], [-l, a, 0]], F: [[0, 1, 2], [0, 2, 3]], uvc: uv, plano: true },
      { V: [[-l, 0, a], [0, 0, a], [0, 0, -a], [-l, 0, -a]], F: [[0, 1, 2], [0, 2, 3]], uvc: uv, plano: true }
    ], 1);
    var luz = new T.MeshBasicMaterial({ map: recursosEfectos().estela, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, toneMapped: false });
    var lista = [];
    for (var i = 0; i < cuantas; i++) {
      var g = new T.Group(), estela = new T.Mesh(geoEstela, luz);
      estela.position.x = -0.026; g.add(malla(geoBala, cobre)); g.add(estela); g.visible = false; grupo.add(g);
      lista.push({ g: g, estela: estela, d: [1, 0, 0], v: 5, recorrido: 0, max: 8 });
    }
    return lista;
  }
  function crearFogonazo() {
    var tx = recursosEfectos(), g = new T.Group();
    function mat(m) { return new T.MeshBasicMaterial({ map: m, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, toneMapped: false }); }
    var lado = mat(tx.llama), frente = mat(tx.destello);
    [0, Math.PI / 2].forEach(function (giro) {
      var m = new T.Mesh(new T.PlaneGeometry(0.3, 0.14), lado); m.position.x = 0.125; m.rotation.x = giro; g.add(m);
    });
    var f = new T.Mesh(new T.PlaneGeometry(0.17, 0.17), frente); f.position.x = 0.025; f.rotation.y = Math.PI / 2; g.add(f);
    var halo = new T.Sprite(new T.SpriteMaterial({ map: tx.destello, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0.8, toneMapped: false }));
    halo.position.x = 0.045; halo.scale.set(0.24, 0.24, 1); g.add(halo);
    g.visible = false;
    return g;
  }
  function crearContador() {
    var c = document.createElement('canvas'); c.width = 256; c.height = 64;
    var g = c.getContext('2d'), t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding;
    var s = new T.Sprite(new T.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
    s.scale.set(0.34, 0.085, 1); s.renderOrder = 5; s.visible = false;
    var antes = '';
    s.userData.escribir = function (texto, alerta) {
      if (texto === antes) return;
      antes = texto;
      g.clearRect(0, 0, 256, 64);
      g.fillStyle = 'rgba(14,18,22,0.72)'; g.fillRect(18, 8, 220, 48);
      g.fillStyle = alerta ? '#ff7a4a' : '#f1ead2'; g.font = 'bold 30px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(texto, 128, 33);
      t.needsUpdate = true;
    };
    return s;
  }

  /* =====================================================================
     SONIDO (generado por código)
     ===================================================================== */
  function sonidoArma(voz) {
    var ctx = null, salida = null, blanco = null, silencio = false;
    function iniciar() {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ctx) {
        ctx = cache.audio || (cache.audio = new AC());
        salida = ctx.createDynamicsCompressor(); salida.connect(ctx.destination);     // evita que la ráfaga sature
        blanco = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        var d = blanco.getChannelData(0), r = azar(5301);
        for (var i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
      }
      if (ctx.state === 'suspended') ctx.resume();
    }
    function rafagaRuido(tipo, f0, f1, dura, fuerza, retraso) {
      var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime + (retraso || 0);
      s.buffer = blanco; f.type = tipo; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dura);
      g.gain.setValueAtTime(fuerza, t); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      s.connect(f); f.connect(g); g.connect(salida); s.start(t, Math.random() * 0.4); s.stop(t + dura + 0.02);
    }
    function tono(f0, f1, dura, fuerza, retraso) {
      var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + (retraso || 0);
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dura);
      g.gain.setValueAtTime(fuerza, t); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      o.connect(g); g.connect(salida); o.start(t); o.stop(t + dura + 0.02);
    }
    var voces = {
      tiro: function () {
        var v = voz.fuerza, a = 0.94 + Math.random() * 0.12;
        rafagaRuido('highpass', 2400, 1800, 0.035, v * 0.7);                        // chasquido
        rafagaRuido('lowpass', voz.corte * a, 260, voz.cola, v);                    // estampido y cola
        tono(voz.grave * a, 42, 0.13, v * 0.9);                                     // golpe grave
        rafagaRuido('bandpass', 2600, 2200, 0.03, 0.12, 0.06);                      // cerrojo
      },
      clic: function () { rafagaRuido('bandpass', 3400, 2800, 0.035, 0.45); },
      sacar: function () { rafagaRuido('bandpass', 1500, 700, 0.13, 0.35); rafagaRuido('bandpass', 2900, 2500, 0.03, 0.3, 0.02); },
      meter: function () { rafagaRuido('bandpass', 900, 500, 0.08, 0.7); rafagaRuido('bandpass', 3100, 2600, 0.04, 0.5, 0.025); },
      cerrojo: function () { rafagaRuido('bandpass', 1800, 3000, 0.14, 0.35); rafagaRuido('bandpass', 2600, 2200, 0.035, 0.45, 0.13); },
      golpe: function () { rafagaRuido('bandpass', 1300, 800, 0.06, 0.65); rafagaRuido('bandpass', 3600, 3000, 0.045, 0.55, 0.012); tono(520, 380, 0.07, 0.12); },
      casquillo: function () { var f = 3600 + Math.random() * 1500; tono(f, f * 0.98, 0.13, 0.05); tono(f * 1.47, f * 1.44, 0.08, 0.03, 0.008); },
      caida: function () { rafagaRuido('bandpass', 650, 300, 0.11, 0.4); rafagaRuido('bandpass', 2100, 1700, 0.05, 0.2, 0.03); }
    };
    return {
      iniciar: iniciar,
      tocar: function (nombre) { if (ctx && !silencio && ctx.state === 'running') voces[nombre](); },
      alternar: function () { silencio = !silencio; return silencio; }
    };
  }

  /* =====================================================================
     ANIMACIÓN DEL ARMA: disparo y recarga
     ===================================================================== */
  var ETIQUETAS = { auto: '🎯 Modo: automático', rafaga: '🎯 Modo: ráfaga', tiro: '🎯 Modo: 1 tiro' };
  function botonesArma(modos) {        // el botón de modo solo sale si el arma tiene más de uno
    var lista = [{ texto: '♻️ Recargar', metodo: 'recargar' }];
    if (modos.length > 1) lista.push({ texto: ETIQUETAS[modos[0]], metodo: 'modo' });
    return lista.concat([{ texto: '🐢 Cámara lenta', metodo: 'lenta' }, { texto: '🔊 Sonido', metodo: 'sonido' }]);
  }

  function enClaves(filas, t) {       // interpola filas [tiempo, valor, valor…] con arranque y frenada suaves
    var i = 1; while (i < filas.length - 1 && filas[i][0] < t) i++;
    var a = filas[i - 1], b = filas[i], f = suave(a[0], b[0], t);
    return a.slice(1).map(function (v, k) { return mez(v, b[k + 1], f); });
  }

  function animarArma(raiz, arma, modelo, c) {
    var ud = raiz.userData, voz = sonidoArma(c.voz), R = c.recarga;
    var retroceso = new T.Group(); arma.remove(modelo); arma.add(retroceso); retroceso.add(modelo);   // gira desde la empuñadura
    var fogonazo = crearFogonazo(); fogonazo.position.set(c.boca[0], c.boca[1], c.boca[2]); modelo.add(fogonazo);
    var efectos = new T.Group(); raiz.add(efectos);      // lo que sale volando: no se mueve con el arma
    var contador = crearContador(); contador.position.set(0, 0.29, 0); efectos.add(contador);
    var base = [c.cargador.position.x, c.cargador.position.y, c.cargador.position.z];
    var baseCerrojo = c.cerrojo.position.x, placa = c.cerrojo.children[0];

    /* casquillos */
    var L = c.casquillo.largo, r = c.casquillo.radio;
    var forma = torno([[0.0001, -L / 2], [r, -L / 2], [r, -L / 2 + 0.004], [r * 0.8, -L / 2 + 0.006], [r * 0.93, -L / 2 + 0.01], [r * 0.9, L * 0.2], [r * 0.7, L * 0.33], [r * 0.7, L / 2], [r * 0.5, L / 2], [0.0001, L * 0.3]], 10);
    var geoCasquillo = unir([mover(forma, [0, 0, 0], [0, 0, -Math.PI / 2])], 1);
    var laton = new T.MeshStandardMaterial({ color: new T.Color(0.78, 0.52, 0.16), metalness: 0.9, roughness: 0.32, vertexColors: true, envMapIntensity: 1.1 });
    var casquillos = [], sigCasquillo = 0;
    for (var i = 0; i < 16; i++) {
      var m = malla(geoCasquillo, laton); m.visible = false; efectos.add(m);
      casquillos.push({ m: m, v: [0, 0, 0], w: [0, 0, 0], vida: 0, botes: 0, quieto: true });
    }
    /* humo */
    var humos = [], sigHumo = 0;
    for (var h = 0; h < 12; h++) {
      var s = new T.Sprite(new T.SpriteMaterial({ map: recursosEfectos().humo, color: new T.Color(0.62, 0.62, 0.6), transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; efectos.add(s); humos.push({ s: s, v: [0, 0, 0], edad: 9, dura: 1, tam: 0.1 });
    }
    var balasVivas = crearBalas(efectos, 24), sigBala = 0, ritmo = 1;
    /* cargador que se tira al recargar */
    var tirado = c.cargador.clone(); tirado.visible = false; efectos.add(tirado);
    var caida = { v: [0, 0, 0], vida: 0, quieto: true };

    var balas = c.capacidad, modo = c.modos[0], cola = 0, apretado = false, espera = 0, desdeTiro = 9, seco = false;
    var atras = 0, subida = 0, ladeo = 0, destello = 0, tiempoRecarga = -1, pendiente = -1, verContador = 0;

    // pasa un punto del arma (coordenadas del modelo) al grupo de efectos
    function aEfectos(p) {
      modelo.updateWorldMatrix(true, false); efectos.updateWorldMatrix(true, false);
      return efectos.worldToLocal(modelo.localToWorld(new T.Vector3(p[0], p[1], p[2])));
    }
    function direccion(desde, d) {
      var a = aEfectos(desde), b = aEfectos([desde[0] + d[0], desde[1] + d[1], desde[2] + d[2]]);
      return [b.x - a.x, b.y - a.y, b.z - a.z];
    }
    function azarEntre(a, b) { return a + Math.random() * (b - a); }

    function humo(en, v, tam, dura) {
      var q = humos[sigHumo++ % humos.length];
      q.s.position.copy(en); q.v = v; q.edad = 0; q.dura = dura; q.tam = tam; q.s.visible = true;
    }
    function lanzarBala(desde, f, alcance) {
      var q = balasVivas[sigBala++ % balasVivas.length], n = Math.hypot(f[0], f[1], f[2]) || 1;
      q.d = [f[0] / n, f[1] / n, f[2] / n]; q.v = ud.velocidadBala; q.max = alcance; q.recorrido = 0.06;
      q.g.position.set(desde.x + q.d[0] * 0.06, desde.y + q.d[1] * 0.06, desde.z + q.d[2] * 0.06);
      q.g.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), new T.Vector3(q.d[0], q.d[1], q.d[2]));
      q.estela.scale.x = 0.001; q.g.visible = q.recorrido < alcance;
    }
    function expulsar() {
      var q = casquillos[sigCasquillo++ % casquillos.length];
      q.m.position.copy(aEfectos(c.puerto));
      q.v = direccion(c.puerto, [azarEntre(-0.45, -0.1), azarEntre(0.75, 1.25), azarEntre(0.65, 1.1)]);
      q.w = [azarEntre(-18, 18), azarEntre(-18, 18), azarEntre(-12, 12)];
      q.m.rotation.set(0, 0, 0); q.m.visible = true; q.vida = 5; q.botes = 0; q.quieto = false;
    }
    function tiro() {
      balas--; desdeTiro = 0; verContador = 2.5;
      atras = Math.min(atras + c.atras, c.atras * 1.6); subida = Math.min(subida + c.subir, c.subir * 2.2); ladeo = azarEntre(-0.025, 0.025);
      destello = 0.05; fogonazo.visible = true;
      fogonazo.rotation.x = Math.random() * 3.14; var e = azarEntre(0.6, 0.95); fogonazo.scale.set(e * azarEntre(0.85, 1.2), e, e);
      var b = aEfectos(c.boca), f = direccion(c.boca, [1, 0, 0]);
      humo(b, [f[0] * 0.4, f[1] * 0.4 + 0.1, f[2] * 0.4], azarEntre(0.07, 0.11), azarEntre(0.7, 1.1));
      expulsar(); voz.tocar('tiro');
      var alcance = ud.alcanceBala;
      if (ud.alDisparar) {          // para el juego: origen y dirección de la bala en el mundo
        var o = modelo.localToWorld(new T.Vector3(c.boca[0], c.boca[1], c.boca[2]));
        var d = modelo.localToWorld(new T.Vector3(c.boca[0] + 1, c.boca[1], c.boca[2])).sub(o).normalize();
        var choque = ud.alDisparar(o, d);
        if (typeof choque === 'number') alcance = choque;      // la bala visible se detiene donde pega
      }
      if (ud.verBala) lanzarBala(b, f, alcance);
    }
    function empezarRecarga() {
      if (tiempoRecarga >= 0) return;
      tiempoRecarga = 0; cola = 0; pendiente = -1; seco = false;
      caida.vida = 0; tirado.visible = false;
    }
    function soltarCargador() {
      modelo.add(tirado);
      tirado.position.copy(c.cargador.position); tirado.rotation.set(0, 0, c.cargador.rotation.z); tirado.visible = true;
      efectos.updateWorldMatrix(true, false); modelo.updateWorldMatrix(true, true);
      efectos.attach(tirado);                            // conserva su sitio y pasa a caer solo
      caida.v = R.caida.slice(); caida.vida = 4.5; caida.quieto = false;
      c.cargador.visible = false;
    }
    function ponerCerrojo(d) {
      c.cerrojo.position.x = baseCerrojo - d;
      var s = (c.corredera.largo - d) / c.corredera.largo;   // la chapa se acorta para no salirse de la ventana
      placa.scale.x = s; placa.position.x = c.corredera.frente * (1 - s);
    }
    function ponerCargador(dx, dy, dz, giro) {
      var ex = c.eje[0], ey = c.eje[1], co = Math.cos(giro), se = Math.sin(giro);
      c.cargador.position.set(base[0] + ex - (ex * co - ey * se) + dx, base[1] + ey - (ex * se + ey * co) + dy, base[2] + dz);
      c.cargador.rotation.z = giro;
    }

    ud.animar = function (t, dt) {
      var cerrojo = 0, pose = [0, 0, 0];
      dt *= ritmo;                                         // cámara lenta
      desdeTiro += dt;
      if (destello > 0) { destello -= dt; if (destello <= 0) fogonazo.visible = false; }
      var f = Math.exp(-dt * 15); atras *= f; subida *= Math.exp(-dt * 10); ladeo *= f;

      if (tiempoRecarga >= 0) {
        var antes = tiempoRecarga; tiempoRecarga += dt;
        var ahora = tiempoRecarga;
        function paso(m) { return antes < m && ahora >= m; }
        pose = enClaves(R.pose, ahora);
        var k = enClaves(R.cargador, ahora); ponerCargador(k[0], k[1], k[2], k[3]);
        cerrojo = enClaves(R.cerrojo, ahora)[0] * c.corredera.recorrido;
        if (paso(R.soltar)) soltarCargador();
        if (paso(R.volver)) c.cargador.visible = true;
        if (paso(R.llenar)) balas = c.capacidad;
        R.sonidos.forEach(function (q) { if (paso(q[0])) voz.tocar(q[1]); });
        verContador = 1.5;
        if (ahora >= R.dura) { tiempoRecarga = -1; c.cargador.visible = true; ponerCargador(0, 0, 0, 0); pose = [0, 0, 0]; cerrojo = 0; }
      } else {
        espera -= dt;
        if (espera <= 0 && (cola > 0 || apretado)) {
          if (balas > 0) { tiro(); if (cola > 0) cola--; espera = espera > -dt ? espera + c.cadencia : c.cadencia; }
          else if (!seco) { seco = true; cola = 0; voz.tocar('clic'); verContador = 2; if (ud.autoRecarga) pendiente = 0.45; }
        }
        if (pendiente >= 0) { pendiente -= dt; if (pendiente < 0) empezarRecarga(); }
        if (desdeTiro < 0.075) cerrojo = Math.sin(Math.PI * (0.18 + desdeTiro / 0.075 * 0.82)) * c.corredera.recorrido;
      }
      ponerCerrojo(Math.max(0, cerrojo));
      retroceso.position.set(-atras, pose[2], 0);
      retroceso.rotation.set(pose[0] + ladeo, 0, pose[1] + subida);
      var meta = tiempoRecarga < 0 && (apretado || cola > 0 || desdeTiro < 0.12) ? -0.34 : 0;
      c.gatillo.rotation.z += (meta - c.gatillo.rotation.z) * Math.min(1, dt * 28);

      balasVivas.forEach(function (q) {
        if (!q.g.visible) return;
        var avance = q.v * dt, p = q.g.position;
        q.recorrido += avance; p.set(p.x + q.d[0] * avance, p.y + q.d[1] * avance, p.z + q.d[2] * avance);
        q.estela.scale.x = lim((q.recorrido - 0.06) / 0.42) || 0.001;        // la estela crece al salir del cañón
        if (q.recorrido >= q.max || p.y < ud.suelo) q.g.visible = false;
      });

      /* casquillos: vuelan, rebotan y quedan en el suelo un rato */
      var suelo = ud.suelo;
      casquillos.forEach(function (q) {
        if (!q.m.visible) return;
        q.vida -= dt; if (q.vida <= 0) { q.m.visible = false; return; }
        if (q.quieto) return;
        q.v[1] -= 7.5 * dt;
        var p = q.m.position; p.set(p.x + q.v[0] * dt, p.y + q.v[1] * dt, p.z + q.v[2] * dt);
        q.m.rotation.x += q.w[0] * dt; q.m.rotation.y += q.w[1] * dt; q.m.rotation.z += q.w[2] * dt;
        if (p.y < suelo + r && q.v[1] < 0) {
          p.y = suelo + r;
          if (q.botes++ < 2) voz.tocar('casquillo');
          q.v = [q.v[0] * 0.55, -q.v[1] * 0.34, q.v[2] * 0.55]; q.w = [q.w[0] * 0.5, q.w[1] * 0.5, q.w[2] * 0.5];
          if (q.v[1] < 0.22) { q.quieto = true; q.m.rotation.set(0, Math.random() * 6.28, 0); }
        }
      });
      humos.forEach(function (q) {
        if (!q.s.visible) return;
        q.edad += dt; var e = q.edad / q.dura;
        if (e >= 1) { q.s.visible = false; return; }
        var p = q.s.position, freno = Math.exp(-dt * 3.2);
        p.set(p.x + q.v[0] * dt, p.y + q.v[1] * dt, p.z + q.v[2] * dt);
        q.v = [q.v[0] * freno, q.v[1] * freno + 0.22 * dt, q.v[2] * freno];
        var g = q.tam * (0.55 + e * 2.4); q.s.scale.set(g, g, 1);
        q.s.material.opacity = 0.5 * suave(0, 0.08, e) * (1 - e);
      });
      if (caida.vida > 0) {
        caida.vida -= dt;
        if (caida.vida <= 0) tirado.visible = false;
        else if (!caida.quieto) {
          caida.v[1] -= 7.5 * dt;
          var p = tirado.position; p.set(p.x + caida.v[0] * dt, p.y + caida.v[1] * dt, p.z + caida.v[2] * dt);
          tirado.rotation.z += (c.giro || 2.2) * dt;
          if (p.y < suelo + c.apoyo) {                       // llega al suelo y queda acostado
            p.y = suelo + c.apoyo; caida.quieto = true; voz.tocar('caida');
            var plano = c.acostado || [Math.PI / 2, 0, tirado.rotation.z]; tirado.rotation.set(plano[0], plano[1], plano[2]);
          }
        }
      }
      verContador -= dt;
      var op = lim(verContador * 2.5); contador.visible = op > 0.01 && ud.verContador; contador.material.opacity = op;
      if (contador.visible) contador.userData.escribir(tiempoRecarga >= 0 ? 'RECARGANDO' : balas + ' / ' + c.capacidad, balas <= c.capacidad / 5);
    };

    /* ---------- Órdenes (para el visor y para el juego) ---------- */
    function tirosPorPulsacion() { return modo === 'rafaga' ? c.rafaga : 1; }
    ud.minar = function () {                              // un toque sin mantener (en automático, 10 tiros)
      voz.iniciar();
      if (tiempoRecarga >= 0) return;
      seco = false; cola = modo === 'auto' ? 10 : tirosPorPulsacion();
    };
    ud.disparar = function () { voz.iniciar(); if (tiempoRecarga < 0) { seco = false; cola = Math.max(cola, 1); } };
    ud.apretar = function (si) {                          // el gatillo: se comporta según el modo
      voz.iniciar();
      if (!si) { apretado = false; return; }
      seco = false;
      apretado = modo === 'auto';                         // automático: dispara mientras se mantenga
      if (tiempoRecarga < 0) cola = tirosPorPulsacion();  // un toque corto también dispara
    };
    ud.recargar = function () { voz.iniciar(); empezarRecarga(); };
    ud.modo = function () {
      modo = c.modos[(c.modos.indexOf(modo) + 1) % c.modos.length]; apretado = false; cola = 0;
      return ETIQUETAS[modo];
    };
    ud.sonido = function () { voz.iniciar(); return voz.alternar() ? '🔇 Silencio' : '🔊 Sonido'; };
    ud.info = function () { return { balas: balas, capacidad: c.capacidad, modo: modo, estado: tiempoRecarga >= 0 ? 'recargando' : desdeTiro < 0.15 ? 'disparando' : 'listo' }; };
    ud.lenta = function () { ritmo = ritmo < 1 ? 1 : 0.12; return ritmo < 1 ? '🐇 Velocidad normal' : '🐢 Cámara lenta'; };
    ud.destruir = function () { apretado = false; cola = 0; tiempoRecarga = -1; };
    ud.alDisparar = null;
    ud.autoRecarga = true;
    ud.verContador = true;
    ud.suelo = SUELO;
    ud.verBala = true;
    ud.velocidadBala = 5;                                  // lenta a propósito para que se vea
    ud.alcanceBala = 8;
    ud.contador = contador;
    ud.efectos = efectos;
  }

  /* =====================================================================
     LA THOMPSON  (x = hacia la boca del cañón, y = arriba, z = lado derecho)
     ===================================================================== */
  function crearThompson() {
    var acero = guardada('pavonado', 512, texturaPavonado), madera = guardada('culata', 512, texturaCulata);
    var mats = {
      acero: material(acero, new T.Color(0.9, 0.92, 0.97), 1.0),
      negro: material(acero, new T.Color(0.5, 0.51, 0.54), 0.8),
      tambor: material(acero, new T.Color(0.72, 0.72, 0.72), 0.85),
      pulido: material(guardada('acero', 256, texturaAcero), new T.Color(0.75, 0.74, 0.72), 1.0),
      madera: material(madera, new T.Color(0.5, 0.54, 0.56), 0.5),        // nogal oscuro
      cuerda: material(guardada('cuerda', 256, texturaCuerda), new T.Color(0.72, 0.64, 0.48), 0.2),
      chapa: material(guardada('acero', 256, texturaAcero), new T.Color(0.34, 0.33, 0.31), 0.7),
      hueco: liso('#050505', 0.9)
    };
    var raiz = new T.Group(), arma = new T.Group(), modelo = new T.Group(); raiz.add(arma); arma.add(modelo);
    var P = {};
    function a(mat, pieza) { (P[mat] || (P[mat] = [])).push(pieza); return pieza; }

    /* cajón superior, con la ranura del cerrojo y la ventana de expulsión */
    a('acero', mover(caja(0.44, 0.072, 0.062, 0.016), [0.09, 0.08, 0]));
    a('negro', mover(cil(0.029, 0.026, 18, 0.007), [-0.134, 0.078, 0], X));
    a('hueco', mover(caja(0.175, 0.004, 0.014, 0.0015), [0.155, 0.1158, 0]));
    a('hueco', mover(caja(0.12, 0.03, 0.004, 0.0015), [0.11, 0.087, 0.0302]));
    [-1, 1].forEach(function (l) {
      a('negro', mover(caja(0.41, 0.005, 0.003, 0.0012), [0.09, 0.061, l * 0.0314]));
      [[-0.095, 0.082], [0.0, 0.074], [0.235, 0.08], [0.285, 0.097]].forEach(function (p) { a('negro', cabeza(p[0], p[1], l * 0.0312, 0.0065)); });
    });

    /* cajón inferior (gatillo), alojamiento del tambor, pasadores y palancas */
    a('acero', mover(caja(0.31, 0.05, 0.05, 0.009, function (p) { if (p[0] < -0.1 && p[1] < 0) p[1] *= 0.6; }), [0.028, 0.022, 0]));
    a('negro', mover(caja(0.134, 0.052, 0.054, 0.006), [0.239, 0.022, 0]));        // llega hasta donde asienta el tambor
    [-1, 1].forEach(function (l) {
      [[-0.095, 0.024], [0.012, 0.03], [0.135, 0.026], [0.3, 0.032]].forEach(function (p) {
        a('pulido', mover(cil(0.0075, 0.005, 12, 0.0015), [p[0], p[1], l * 0.027], Z));
      });
    });
    [[-0.055, -0.35], [0.045, 0.2], [0.115, -0.15]].forEach(function (p) {          // selector, seguro y retén (lado izquierdo)
      a('negro', mover(cil(0.0105, 0.008, 12, 0.002), [p[0], 0.024, -0.03], Z));
      a('negro', mover(caja(0.044, 0.01, 0.006, 0.0025), [p[0] + 0.018 * Math.cos(p[1]), 0.024 + 0.018 * Math.sin(p[1]), -0.035], [0, 0, p[1]]));
    });

    /* guardamonte y empuñadura de madera */
    a('negro', cordon([[0.118, 0.004, 0], [0.114, -0.03, 0], [0.098, -0.05, 0], [0.066, -0.056, 0], [0.032, -0.052, 0], [0.012, -0.034, 0], [0.006, 0.002, 0]], 0.0056, 8, 40));
    a('madera', lomo([[-0.012, 0.008, 0], [-0.034, -0.032, 0], [-0.052, -0.082, 0], [-0.072, -0.135, 0]],
      [[0, 0.031, 0.021], [0.22, 0.026, 0.0215], [0.65, 0.031, 0.0235], [0.92, 0.034, 0.0235], [1, 0.025, 0.017]], 18, 24, 2.7, { ref: [1, 0, 0] }));
    [-1, 1].forEach(function (l) { a('pulido', cabeza(-0.047, -0.07, l * 0.0238, 0.0075)); });

    /* alza con orejas protectoras */
    a('negro', mover(caja(0.082, 0.013, 0.04, 0.004), [-0.068, 0.12, 0]));
    a('negro', mover(caja(0.007, 0.05, 0.022, 0.002), [-0.066, 0.147, 0], [0, 0, 0.12]));
    a('hueco', mover(caja(0.0085, 0.007, 0.007, 0.0015), [-0.0675, 0.16, 0], [0, 0, 0.12]));
    a('pulido', mover(cil(0.005, 0.034, 10, 0.0012), [-0.055, 0.129, 0], Z));
    [-1, 1].forEach(function (l) {
      a('negro', lomo([[-0.095, 0.12, l * 0.019], [-0.074, 0.15, l * 0.019], [-0.053, 0.16, l * 0.019], [-0.038, 0.12, l * 0.019]],
        [[0, 0.009, 0.0032], [0.5, 0.006, 0.0032], [1, 0.009, 0.0032]], 8, 22, 3, { ref: [1, 0, 0] }));
    });

    /* cañón con aletas de enfriamiento, compensador y mira delantera */
    var ejeY = 0.077;
    a('negro', varilla(0.305, 0.328, ejeY, 0.032, 22));
    var aletas = [[0.0001, 0], [0.019, 0]], y = 0;
    for (var i = 0; i < 21; i++) {
      var R = 0.0315 - i * 0.0004;
      aletas.push([0.019, y + 0.0022], [R, y + 0.0032], [R, y + 0.0074], [0.019, y + 0.0084]); y += 0.0104;
    }
    aletas.push([0.019, y + 0.004], [0.0001, y + 0.004]);
    a('acero', mover(torno(aletas, 20), [0.322, ejeY, 0], [0, 0, -Math.PI / 2]));
    a('acero', varilla(0.53, 0.738, ejeY, 0.0158, 18));
    a('negro', varilla(0.62, 0.636, ejeY, 0.019, 16));
    a('negro', varilla(0.73, 0.828, ejeY, 0.0225, 20));
    [0.755, 0.774, 0.793].forEach(function (x) { a('hueco', mover(caja(0.0085, 0.006, 0.027, 0.0018), [x, ejeY + 0.0207, 0])); });
    a('hueco', varilla(0.826, 0.8295, ejeY, 0.0095, 16));
    a('negro', lomo([[0.806, 0.095, 0], [0.809, 0.113, 0], [0.812, 0.133, 0]], [[0, 0.015, 0.0075], [0.5, 0.009, 0.0045], [1, 0.005, 0.0035]], 10, 10, 4, { ref: [1, 0, 0] }));

    /* soporte y empuñadura delantera con huecos para los dedos */
    a('acero', mover(caja(0.17, 0.022, 0.032, 0.007), [0.39, 0.038, 0]));
    a('negro', mover(caja(0.074, 0.02, 0.046, 0.006), [0.43, 0.025, 0]));
    var medidaD = tabla([[0, 0.027, 0.022], [0.15, 0.025, 0.022], [0.6, 0.028, 0.0245], [0.92, 0.031, 0.026], [1, 0.021, 0.018]]);
    a('madera', barrido([[0.43, 0.018, 0], [0.427, -0.04, 0], [0.421, -0.092, 0], [0.416, -0.128, 0]], function (t, an) {
      var m = medidaD(t), dedo = Math.cos(an) > 0 && t > 0.08 && t < 0.9 ? Math.pow(Math.sin((t - 0.08) / 0.82 * Math.PI * 4), 2) * 0.2 * Math.cos(an) : 0;
      return [m[0] * (1 - dedo), m[1]];
    }, 20, { tramos: 44, ref: [1, 0, 0], e: 2.5, u: 1, v: 1.6 }));
    a('pulido', mover(cil(0.0095, 0.007, 12, 0.002), [0.4155, -0.13, 0]));
    a('negro', mover(aro(0.012, 0.0032, 14, 6), [0.345, 0.022, 0], [0, 0, 0]));

    /* culata de madera amarrada con cuerda y cantonera de metal */
    var ejeCulata = [[-0.14, 0.052, 0], [-0.22, 0.027, 0], [-0.33, -0.002, 0], [-0.505, -0.038, 0]];
    var talla = [[0, 0.031, 0.022], [0.18, 0.0235, 0.019], [0.45, 0.043, 0.022], [0.78, 0.064, 0.0245], [1, 0.077, 0.025]];
    a('madera', lomo(ejeCulata, talla, 20, 36, 3.1));
    var medida = tabla(talla);
    a('cuerda', barrido(ejeCulata, function (t, an) {
      var m = medida(t), paso = (t * 55 + an / 6.2832) % 1, g = 0.0012 + Math.sin(paso * Math.PI) * 0.0034;
      if (t < 0.13 || t > 0.29) g = -0.001;
      return [m[0] + g, m[1] + g];
    }, 20, { tramos: 64, t0: 0.125, t1: 0.295, ref: [0, 1, 0], e: 3.1, v: 3 }));
    a('negro', mover(caja(0.034, 0.07, 0.054, 0.009), [-0.145, 0.05, 0]));
    a('negro', mover(caja(0.018, 0.163, 0.056, 0.007), [-0.511, -0.039, 0], [0, 0, -0.13]));
    [0.022, -0.1].forEach(function (py) { a('pulido', mover(cil(0.0065, 0.006, 10, 0.0015), [-0.5195 - (py + 0.039) * 0.13, py, 0], X)); });
    a('negro', mover(aro(0.014, 0.0034, 14, 6), [-0.41, -0.098, 0], [0, 0, 0]));
    [-1, 1].forEach(function (l) { a('negro', cabeza(-0.19, 0.038, l * 0.0195, 0.0058)); });

    Object.keys(P).forEach(function (k) { modelo.add(malla(unir(P[k], k === 'madera' ? 2 : 3.2), mats[k])); });

    /* ---------- piezas móviles ---------- */
    // cargador de tambor, con tapa en relieve y llave de cuerda en las dos caras
    var cx = 0.225, cy = -0.112;
    var disco = [[0.0001, -0.042], [0.066, -0.042], [0.07, -0.0385], [0.09, -0.0385], [0.094, -0.043], [0.102, -0.042], [0.1075, -0.034],
      [0.1075, 0.034], [0.102, 0.042], [0.094, 0.043], [0.09, 0.0385], [0.07, 0.0385], [0.066, 0.042], [0.0001, 0.042]];
    var plano = [0, Math.PI / 2, 0];                      // pone un aro mirando al frente
    var tambor = [mover(torno(disco, 40), [cx, cy, 0], [0, 0, -Math.PI / 2]), mover(caja(0.056, 0.034, 0.062, 0.007), [cx, -0.007, 0])];
    var oscuro = [], brillante = [];
    [-1, 1].forEach(function (l) {                        // l = 1 cara delantera, -1 cara trasera
      oscuro.push(mover(aro(0.047, 0.0035, 32, 6), [cx + l * 0.042, cy, 0], plano));
      oscuro.push(mover(aro(0.1075, 0.0028, 48, 6), [cx + l * 0.019, cy, 0], plano));        // costillas del canto
      oscuro.push(mover(cil(0.021, 0.014, 18, 0.004), [cx + l * 0.047, cy, 0], X));
      oscuro.push(mover(caja(0.008, 0.011, 0.108, 0.003), [cx + l * 0.043, cy + 0.088, 0]));   // guía que entra en el arma
      for (var k = 0; k < 6; k++) {
        var an = k / 6 * 6.2832 + 0.35;
        tambor.push(mover(caja(0.0045, 0.034, 0.008, 0.002), [cx + l * 0.0392, cy + Math.cos(an) * 0.068, Math.sin(an) * 0.068], [an, 0, 0]));
        brillante.push(mover(cil(0.0045, 0.004, 8, 0.001), [cx + l * 0.04, cy + Math.cos(an + 0.52) * 0.081, Math.sin(an + 0.52) * 0.081], X));
      }
      brillante.push(mover(cil(0.0065, 0.008, 10, 0.0015), [cx + l * 0.058, cy, 0], X));
    });
    oscuro.push(mover(caja(0.007, 0.062, 0.0105, 0.003), [cx + 0.0565, cy, 0], [0.9, 0, 0]));   // llave de cuerda, al frente
    [-1, 1].forEach(function (p) { oscuro.push(mover(cil(0.0095, 0.007, 12, 0.002), [cx + 0.0565, cy + p * 0.03 * Math.cos(0.9), p * 0.03 * Math.sin(0.9)], X)); });
    var cargador = suelta(modelo, [cx, 0, 0], [[mats.tambor, tambor], [mats.negro, oscuro], [mats.pulido, brillante]]);
    // cerrojo: chapa en la ventana y perilla de montar sobre el cajón
    var cerrojo = suelta(modelo, [0.17, 0.09, 0.03], [
      [mats.chapa, [mover(caja(0.094, 0.019, 0.005, 0.0022), [0.1105, 0.0875, 0.0313])]],
      [mats.negro, [mover(cil(0.0065, 0.026, 12, 0.0015), [0.217, 0.127, 0]), mover(cil(0.016, 0.017, 18, 0.006), [0.217, 0.1445, 0])]]
    ]);
    var gatillo = suelta(modelo, [0.062, 0.002, 0], [[mats.negro, [lomo([[0.066, 0.004, 0], [0.056, -0.015, 0], [0.054, -0.029, 0], [0.064, -0.04, 0]],
      [[0, 0.0065, 0.0055], [0.7, 0.0048, 0.0048], [1, 0.0028, 0.0035]], 10, 16, 3, { ref: [1, 0, 0] })]]]);

    modelo.position.set(0.032, 0.055, 0);               // el origen del arma queda en la empuñadura
    arma.position.set(-0.185, -0.085, 0);
    raiz.userData.herramienta = arma;                    // para ponerla en la mano del jugador
    raiz.userData.punta = new T.Vector3(0.861, 0.132, 0); // boca del cañón (en el grupo del arma)
    raiz.userData.cargador = cargador;
    raiz.userData.cerrojo = cerrojo;
    raiz.userData.gatillo = gatillo;

    animarArma(raiz, arma, modelo, {
      boca: [0.832, ejeY, 0], puerto: [0.11, 0.092, 0.042],
      capacidad: 50, cadencia: 0.082, rafaga: 8, atras: 0.026, subir: 0.034,
      casquillo: { largo: 0.037, radio: 0.0098 },
      voz: { corte: 2100, grave: 100, fuerza: 0.8, cola: 0.2 },
      modos: ['auto'],
      cargador: cargador, cerrojo: cerrojo, gatillo: gatillo,
      corredera: { recorrido: 0.068, largo: 0.094, frente: -0.0125 },
      apoyo: 0.043,                                      // medio grosor del tambor tirado
      acostado: [0, 0, Math.PI / 2], giro: 4.2,          // cómo cae y queda en el suelo
      eje: [0, 0],
      recarga: {                                         // se monta el cerrojo y el tambor sale de lado
        dura: 3.2, soltar: 1.36, volver: 1.72, llenar: 2.2, caida: [0.05, -0.15, -0.32],
        pose: [[0, 0, 0, 0], [0.32, 0.22, 0.1, 0.02], [0.72, 0.22, 0.1, 0.02], [1.0, -0.2, 0.22, 0.05], [2.25, -0.2, 0.22, 0.05], [2.55, 0.22, 0.07, 0.02], [2.82, 0.22, 0.07, 0.02], [3.2, 0, 0, 0]],
        cargador: [[0, 0, 0, 0, 0], [0.98, 0, 0, 0, 0], [1.36, 0, 0, -0.17, 0], [1.72, 0, -0.03, -0.24, 0], [2.06, 0, 0, -0.1, 0], [2.2, 0, 0, 0, 0]],
        cerrojo: [[0, 0], [0.38, 0], [0.62, 1], [2.62, 1], [2.69, 0]],
        sonidos: [[0.45, 'cerrojo'], [0.98, 'clic'], [1.34, 'sacar'], [2.04, 'sacar'], [2.2, 'meter'], [2.65, 'golpe']]
      }
    });
    return raiz;
  }

  /* ================= Registro en el visor ================= */
  window.Visor.registrar({ id: 'thompson', nombre: '🔫 Thompson', crear: crearThompson, accion: '🔫 Disparar', botones: botonesArma(['auto']), radio: 0.96, centro: -0.09, tam: 1.5, mosaico: 1.5 });
})();
