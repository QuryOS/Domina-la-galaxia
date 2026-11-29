/* Generador eléctrico gastado, 100% procedural (texturas, modelo, animación y sonido).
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
  function texturaChasis() {
    var d = superficieM(), r = azar(1101);
    porPixel(d, function (u, v, i) {
      var dano = fbm(u, v, 6, 5, 1102), fino = fbm(u, v, 48, 3, 1103), ox = suave(0.54, 0.57, dano);
      var l = (fino - 0.5) * 24 + (fbm(u, v, 3, 3, 1104) - 0.5) * 26;
      d.C[i * 3] = 52 + l; d.C[i * 3 + 1] = 55 + l; d.C[i * 3 + 2] = 48 + l;
      pintar(d, i, 126 + (fino - 0.5) * 90, 64 + (fino - 0.5) * 50, 28, ox);
      d.H[i] = 0.55 - ox * 0.1 + ox * (fino - 0.5) * 0.4; d.R[i] = mez(0.55, 0.95, ox); d.M[i] = mez(0.35, 0.2, ox);
    });
    rayones(d, r, 40, 22, [150, 144, 132]);
    return terminar(d, 4, 1.2);
  }
  function texturaMotor() {
    var d = superficieM(), r = azar(1201);
    porPixel(d, function (u, v, i) {
      var fino = fbm(u, v, 56, 3, 1202), masa = fbm(u, v, 5, 5, 1203), grasa = suave(0.5, 0.68, fbm(u, v, 4, 5, 1204));
      var l = (fino - 0.5) * 50 + (masa - 0.5) * 46;
      d.C[i * 3] = 134 + l; d.C[i * 3 + 1] = 130 + l; d.C[i * 3 + 2] = 120 + l;
      pintar(d, i, 196, 194, 178, suave(0.62, 0.74, fbm(u, v, 11, 3, 1205)) * 0.55);   // corrosión blanca
      pintar(d, i, 38, 28, 16, grasa * 0.82);
      pintar(d, i, 132, 76, 36, suave(0.64, 0.72, fbm(u, v, 8, 4, 1206)) * 0.7);
      d.H[i] = 0.5 + (fino - 0.5) * 0.3 + masa * 0.1;
      d.R[i] = mez(0.62 + fino * 0.2, 0.22, grasa); d.M[i] = mez(0.65, 0.3, grasa);
    });
    rayones(d, r, 30, 16, [200, 198, 190]);
    return terminar(d, 3.5, 1);
  }
  function texturaOxido() {
    var d = superficieM(), r = azar(1301);
    porPixel(d, function (u, v, i) {
      var fino = fbm(u, v, 40, 3, 1302), a = fbm(u, v, 7, 5, 1303), b = fbm(u, v, 4, 4, 1304);
      var c = celdas(u, v, 40, 1305), poro = 1 - suave(0.1, 0.4, c.f1);
      var t = lim((a - 0.3) * 2.2);
      d.C[i * 3] = mez(56, 168, t) + (fino - 0.5) * 60; d.C[i * 3 + 1] = mez(32, 82, t) + (fino - 0.5) * 36; d.C[i * 3 + 2] = mez(24, 34, t);
      pintar(d, i, 34, 28, 26, suave(0.52, 0.68, b) * 0.85);       // hollín
      d.H[i] = 0.4 + a * 0.3 + fino * 0.2 - poro * 0.15 * (c.id > 0.6 ? 1 : 0); d.R[i] = 0.9; d.M[i] = 0.25;
    });
    return terminar(d, 4.5, 1.2);
  }
  function lienzoRect(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function texCanvas(c) { var t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t; }
  function desgastar(g, w, h, r, n) {
    for (var i = 0; i < n; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(92,48,20,' + (0.15 + r() * 0.5) + ')' : 'rgba(30,22,14,' + r() * 0.4 + ')';
      g.beginPath(); g.arc(r() * w, r() * h, 0.5 + r() * r() * 9, 0, 6.29); g.fill();
    }
  }
  function texturaReloj() {
    var c = lienzoRect(256, 256), g = c.getContext('2d'), r = azar(1401);
    g.fillStyle = '#d8ccaa'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#2a241a'; g.lineWidth = 7; g.beginPath(); g.arc(128, 150, 86, Math.PI * 1.18, Math.PI * 1.82); g.stroke();
    g.strokeStyle = '#a3281c'; g.lineWidth = 12; g.beginPath(); g.arc(128, 150, 76, Math.PI * 1.18, Math.PI * 1.31); g.stroke();
    g.fillStyle = '#2a241a'; g.font = 'bold 38px sans-serif'; g.textAlign = 'center';
    g.fillText('E', 42, 118); g.fillText('F', 214, 118); g.font = 'bold 22px sans-serif'; g.fillText('GASOLINA', 128, 208);
    desgastar(g, 256, 256, r, 110);
    g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1.5;     // vidrio rajado
    [[[70, 20], [104, 66], [96, 112], [150, 166], [148, 236]], [[104, 66], [160, 52], [238, 78]]].forEach(function (l) {
      g.beginPath(); l.forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }); g.stroke();
    });
    return texCanvas(c);
  }
  function texturaCalcomania() {
    var c = lienzoRect(512, 160), g = c.getContext('2d'), r = azar(1501);
    g.fillStyle = '#d9d2bd'; g.fillRect(8, 8, 496, 144);
    g.fillStyle = '#c99a12'; g.beginPath(); g.moveTo(82, 22); g.lineTo(144, 134); g.lineTo(20, 134); g.closePath(); g.fill();
    g.strokeStyle = '#171410'; g.lineWidth = 8; g.stroke();
    g.fillStyle = '#171410'; g.beginPath(); [[90, 50], [62, 96], [80, 96], [70, 126], [104, 80], [85, 80], [100, 50]].forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }); g.fill();
    g.font = 'bold 58px sans-serif'; g.textAlign = 'left'; g.fillText('PELIGRO', 176, 76);
    g.font = 'bold 34px sans-serif'; g.fillText('ALTO VOLTAJE', 178, 126);
    desgastar(g, 512, 160, r, 260);
    g.globalCompositeOperation = 'destination-out';        // pedazos arrancados
    g.beginPath(); g.moveTo(512, 0); g.lineTo(396, 0); g.lineTo(430, 30); g.lineTo(470, 24); g.lineTo(486, 66); g.lineTo(512, 74); g.fill();
    for (var i = 0; i < 40; i++) { g.beginPath(); g.arc(r() < 0.5 ? r() * 512 : (r() < 0.5 ? 8 : 504), r() < 0.5 ? (r() < 0.5 ? 8 : 152) : r() * 160, r() * 14, 0, 6.29); g.fill(); }
    return texCanvas(c);
  }
  function texturaMancha() {
    var c = lienzo(256), g = c.getContext('2d'), im = g.createImageData(256, 256);
    for (var y = 0; y < 256; y++) for (var x = 0; x < 256; x++) {
      var u = x / 256, v = y / 256, d = Math.hypot(u - 0.5, v - 0.5) * 2 + (fbm(u, v, 6, 4, 1601) - 0.5) * 1.1, k = (y * 256 + x) * 4;
      im.data[k] = 18; im.data[k + 1] = 12; im.data[k + 2] = 6; im.data[k + 3] = 235 * (1 - suave(0.58, 0.68, d));
    }
    g.putImageData(im, 0, 0); return texCanvas(c);
  }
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
          var barro = mez(0.55, 1, suave(SUELO, SUELO + 0.45, p[1]));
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
     SONIDO (generado por código)
     ===================================================================== */
  function crearSonido() {
    var ctx = null, fuente = null, volumen = null, ruidoBlanco = null, silencio = false;
    function iniciar() {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      if (!ctx) {
        ctx = cache.audio || (cache.audio = new AC());
        var sr = ctx.sampleRate, b = ctx.createBuffer(1, sr, sr), d = b.getChannelData(0), r = azar(1701), i;
        for (var k = 0; k < 24; k++) {        // explosiones del motor, desiguales
          var ini = Math.floor((k + (r() - 0.5) * 0.12) * sr / 24), amp = k % 5 === 3 ? 0.45 : 0.7 + r() * 0.3;
          for (i = 0; i < sr * 0.04; i++) {
            var t = i / sr, j = (ini + i + sr) % sr;
            d[j] += amp * Math.exp(-t / 0.009) * ((r() - 0.5) * 0.9 + Math.sin(t * 6.283 * 72) * 0.8);
          }
        }
        for (i = 0; i < sr; i++) d[i] = Math.max(-1, Math.min(1, d[i] * 0.75 + Math.sin(i / sr * 6.283 * 192) * 0.05 + (r() - 0.5) * 0.05));
        ruidoBlanco = ctx.createBuffer(1, sr, sr);
        var w = ruidoBlanco.getChannelData(0); for (i = 0; i < sr; i++) w[i] = r() * 2 - 1;
        var filtro = ctx.createBiquadFilter(); filtro.type = 'lowpass'; filtro.frequency.value = 1100;
        volumen = ctx.createGain(); volumen.gain.value = 0;
        fuente = ctx.createBufferSource(); fuente.buffer = b; fuente.loop = true;
        fuente.connect(filtro); filtro.connect(volumen); volumen.connect(ctx.destination); fuente.start();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    function estallido(frec, dura, fuerza, retraso) {
      if (!ctx || silencio) return;
      var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime + (retraso || 0);
      s.buffer = ruidoBlanco; f.type = 'bandpass'; f.frequency.value = frec; f.Q.value = 0.9;
      g.gain.setValueAtTime(fuerza, t); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      s.connect(f); f.connect(g); g.connect(ctx.destination); s.start(t, Math.random() * 0.5); s.stop(t + dura);
    }
    return {
      iniciar: iniciar,
      cuerda: function () { for (var i = 0; i < 11; i++) estallido(1500 + i * 130, 0.03, 0.22, i * 0.033); },
      tos: function () { estallido(170, 0.28, 0.8); estallido(900, 0.09, 0.25); },
      motor: function (rpm) {
        if (!ctx) return;
        var t = ctx.currentTime, v = silencio ? 0 : 0.34 * lim(rpm * 1.6);
        fuente.playbackRate.setTargetAtTime(0.4 + rpm * 0.72, t, 0.04);
        volumen.gain.cancelScheduledValues(t); volumen.gain.setTargetAtTime(v, t, 0.03);
        volumen.gain.setTargetAtTime(0, t + 0.3, 0.06);     // si la imagen se detiene, el sonido se apaga solo
      },
      alternar: function () { silencio = !silencio; return silencio; },
      parar: function () { if (fuente) { try { fuente.stop(); } catch (e) {} fuente.disconnect(); volumen.disconnect(); fuente = null; ctx = null; } }
    };
  }

  /* =====================================================================
     EL GENERADOR
     ===================================================================== */
  function crearGenerador() {
    var S = SUELO, raiz = new T.Group(), cuerpo = new T.Group(); raiz.add(cuerpo);
    var tp = cache.pintura || (cache.pintura = texturaPintura());
    var tc = cache.chasis || (cache.chasis = conTamano(256, texturaChasis));
    var tm = cache.motor || (cache.motor = conTamano(256, texturaMotor));
    var to = cache.oxido || (cache.oxido = conTamano(256, texturaOxido));
    var mats = {
      pintura: metalico(tp), parche: metalico(tp, new T.Color(0.3, 0.55, 0.75)),
      chasis: metalico(tc), motor: metalico(tm), oxido: metalico(to),
      goma: liso('#17140f', 0.92), cinta: liso('#77736a', 0.55, 0.15), loza: liso('#cfc6ae', 0.35)
    };
    function cubeta() { return {}; }
    var fijo = cubeta();
    function a(destino, mat, pieza) { (destino[mat] || (destino[mat] = [])).push(pieza); return pieza; }
    function volcar(destino, padre) {
      Object.keys(destino).forEach(function (k) { padre.add(malla(unir(destino[k]), mats[k])); });
    }
    function perno(destino, x, y, z, giro) { a(destino, 'oxido', mover(cil(0.014, 0.016, 6, 0.003), [x, y, z], giro || [Math.PI / 2, 0, 0])); }

    /* armazón de tubos, con una barra doblada */
    [-0.69, 0.69].forEach(function (x) {
      a(fijo, 'chasis', tubo(curva([[x, S + 0.09, 0.3], [x, S + 0.09, -0.3], [x, S + 0.1, -0.39], [x, S + 0.19, -0.41], [x, S + 0.82, -0.41],
        [x, S + 0.91, -0.39], [x, S + 0.93, -0.3], [x, S + 0.93, 0.3], [x, S + 0.91, 0.39], [x, S + 0.82, 0.41], [x, S + 0.19, 0.41], [x, S + 0.1, 0.39], [x, S + 0.09, 0.3]], 3), 0.027, 8));
      [-0.34, 0.34].forEach(function (z) {
        a(fijo, 'goma', mover(caja(0.12, 0.055, 0.11, 0.015), [x, S + 0.035, z]));
      });
    });
    [-0.39, 0.39].forEach(function (z) {
      a(fijo, 'chasis', tubo([[-0.69, S + 0.12, z], [0.69, S + 0.12, z]], 0.024, 8));
      a(fijo, 'chasis', tubo(curva([[-0.69, S + 0.91, z], [-0.25, S + 0.91, z], [0.18, S + (z > 0 ? 0.875 : 0.91), z + (z > 0 ? 0.025 : 0)], [0.45, S + 0.91, z], [0.69, S + 0.91, z]], 4), 0.024, 8));
    });
    a(fijo, 'chasis', mover(caja(1.32, 0.028, 0.74, 0.01), [0, S + 0.135, 0]));
    a(fijo, 'cinta', tubo([[-0.5, S + 0.91, 0.39], [-0.38, S + 0.91, 0.39]], 0.031, 8));

    /* motor: cárter, cilindro con aletas, culata, bujía y filtro */
    a(fijo, 'motor', mover(caja(0.46, 0.3, 0.42, 0.075), [-0.27, S + 0.3, 0]));
    a(fijo, 'motor', mover(cil(0.095, 0.2, 14), [-0.27, S + 0.53, 0]));
    for (var f = 0; f < 6; f++) {
      var roto = f === 3;
      a(fijo, 'motor', mover(caja(roto ? 0.25 : 0.3, 0.012, 0.28 - f * 0.004, 0.005), [-0.27 - (roto ? 0.025 : 0), S + 0.465 + f * 0.027, 0], [0, 0, 0]));
    }
    a(fijo, 'motor', mover(caja(0.23, 0.05, 0.23, 0.02), [-0.27, S + 0.64, 0]));
    [[-0.34, -0.07], [-0.2, -0.07], [-0.34, 0.07]].forEach(function (p) { perno(fijo, p[0], S + 0.67, p[1], [0, 0, 0]); });
    a(fijo, 'loza', mover(cil(0.017, 0.07, 8), [-0.27, S + 0.6, 0.165], [Math.PI / 2, 0, 0]));
    a(fijo, 'oxido', mover(cil(0.027, 0.022, 6), [-0.27, S + 0.6, 0.14], [Math.PI / 2, 0, 0]));
    a(fijo, 'goma', tubo(curva([[-0.27, S + 0.6, 0.2], [-0.3, S + 0.61, 0.25], [-0.45, S + 0.55, 0.22], [-0.49, S + 0.4, 0.17], [-0.43, S + 0.33, 0.16]], 5), 0.012, 6));
    a(fijo, 'pintura', mover(caja(0.14, 0.17, 0.22, 0.035, function (p) {
      var d = Math.hypot(p[0] + 0.07, p[1] - 0.02, p[2] - 0.04); if (d < 0.09) p[0] += (0.09 - d) * 0.35;
    }), [-0.55, S + 0.52, -0.02]));
    a(fijo, 'goma', tubo(curva([[-0.5, S + 0.5, -0.02], [-0.42, S + 0.47, -0.02], [-0.37, S + 0.46, -0.02]], 4), 0.035, 8));
    perno(fijo, -0.55, S + 0.52, 0.098);
    [[-0.47, 0.19], [-0.07, 0.19], [-0.47, 0.41], [-0.07, 0.41]].forEach(function (p) { perno(fijo, p[0], S + p[1], 0.212); });

    /* arranque de cuerda */
    a(fijo, 'pintura', mover(torno([[0.0001, -0.035], [0.14, -0.035], [0.14, 0.005], [0.12, 0.032], [0.05, 0.04], [0.0001, 0.04]], 20), [-0.32, S + 0.31, 0.235], [Math.PI / 2, 0, 0]));
    for (var v = 0; v < 8; v++) {
      var av = v / 8 * 6.283;
      a(fijo, 'goma', mover(caja(0.055, 0.014, 0.008, 0.003), [-0.32 + Math.cos(av) * 0.077, S + 0.31 + Math.sin(av) * 0.077, 0.272], [0, 0, av]));
    }
    perno(fijo, -0.32, S + 0.31, 0.28);

    /* alternador y eje */
    a(fijo, 'oxido', mover(cil(0.055, 0.14, 10), [0.02, S + 0.33, -0.03], [0, 0, Math.PI / 2]));
    a(fijo, 'motor', mover(cil(0.17, 0.36, 18, 0.03), [0.29, S + 0.33, -0.05], [0, 0, Math.PI / 2]));
    [0.16, 0.29, 0.42].forEach(function (x) { a(fijo, 'chasis', mover(aro(0.172, 0.012, 22, 5), [x, S + 0.33, -0.05], [0, Math.PI / 2, 0])); });
    a(fijo, 'pintura', mover(cil(0.14, 0.07, 16), [0.5, S + 0.33, -0.05], [0, 0, Math.PI / 2]));
    a(fijo, 'chasis', mover(caja(0.3, 0.05, 0.28, 0.012), [0.29, S + 0.165, -0.05]));
    a(fijo, 'oxido', mover(cil(0.022, 0.18, 8), [0.27, S + 0.31, 0.19], [Math.PI / 2, 0, 0]));

    /* escape oxidado, amarrado con alambre */
    a(fijo, 'oxido', tubo(curva([[-0.27, S + 0.62, -0.1], [-0.27, S + 0.61, -0.23], [-0.22, S + 0.55, -0.3], [-0.14, S + 0.5, -0.34]], 5), 0.036, 8));
    a(fijo, 'oxido', mover(cil(0.1, 0.4, 16, 0.035), [-0.24, S + 0.49, -0.345], [0, 0, Math.PI / 2]));
    a(fijo, 'oxido', tubo(curva([[-0.43, S + 0.49, -0.345], [-0.62, S + 0.49, -0.36], [-0.76, S + 0.52, -0.39], [-0.84, S + 0.58, -0.41]], 5), 0.033, 8));
    a(fijo, 'goma', tubo([[-0.832, S + 0.575, -0.408], [-0.85, S + 0.59, -0.413]], 0.025, 8));
    [-0.34, -0.31, -0.13].forEach(function (x, i) {
      a(fijo, 'cinta', mover(aro(0.106, 0.0045, 18, 4), [x, S + 0.49, -0.345], [0, Math.PI / 2 + (i - 1) * 0.14, 0]));
    });

    /* tanque abollado, parche remachado y manguera */
    a(fijo, 'pintura', mover(caja(1.14, 0.2, 0.6, 0.08, function (p) {
      var d1 = Math.hypot(p[0] + 0.24, p[2] - 0.12); if (p[1] > 0 && d1 < 0.2) p[1] -= (1 - d1 / 0.2) * 0.035;
      var d2 = Math.hypot(p[0] - 0.4, p[1] + 0.01); if (p[2] > 0 && d2 < 0.13) p[2] -= (1 - d2 / 0.13) * 0.04;
    }), [0, S + 0.78, 0]));
    a(fijo, 'chasis', mover(aro(0.062, 0.012, 18, 5), [0.26, S + 0.884, 0], [Math.PI / 2, 0, 0]));
    a(fijo, 'goma', mover(cil(0.054, 0.012, 14), [0.26, S + 0.878, 0]));
    [-0.4, 0.15].forEach(function (x) {
      a(fijo, 'chasis', mover(caja(0.05, 0.215, 0.615, 0.02), [x, S + 0.775, 0]));
    });
    a(fijo, 'parche', mover(caja(0.24, 0.11, 0.012, 0.004), [-0.17, S + 0.775, 0.303], [0, 0, -0.09]));
    [[-0.27, 0.825], [-0.065, 0.807], [-0.278, 0.743], [-0.072, 0.723]].forEach(function (p) { perno(fijo, p[0], S + p[1], 0.312); });
    a(fijo, 'goma', tubo(curva([[-0.46, S + 0.69, 0.2], [-0.54, S + 0.64, 0.2], [-0.52, S + 0.48, 0.15], [-0.45, S + 0.38, 0.13]], 5), 0.015, 6));
    [[-0.52, 0.5], [-0.47, 0.67]].forEach(function (p, i) { a(fijo, 'oxido', mover(aro(0.021, 0.006, 10, 4), [p[0] - i * 0.04, S + p[1], 0.17 + i * 0.03], [Math.PI / 2, i * 0.7, 0])); });

    /* tablero */
    a(fijo, 'parche', mover(caja(0.34, 0.25, 0.05, 0.015), [0.43, S + 0.545, 0.345]));
    [[0.285, 0.645], [0.575, 0.645], [0.285, 0.445]].forEach(function (p) { perno(fijo, p[0], S + p[1], 0.372); });
    a(fijo, 'chasis', tubo([[0.52, S + 0.43, 0.32], [0.58, S + 0.15, 0.33]], 0.016, 6));
    a(fijo, 'chasis', tubo([[0.34, S + 0.43, 0.32], [0.3, S + 0.15, 0.22]], 0.016, 6));
    a(fijo, 'chasis', mover(aro(0.07, 0.009, 22, 5), [0.365, S + 0.585, 0.374]));
    [0.34, 0.43].forEach(function (x) {
      a(fijo, 'loza', mover(cil(0.027, 0.016, 12), [x, S + 0.465, 0.375], [Math.PI / 2, 0, 0]));
      [-0.009, 0.009].forEach(function (dx) { a(fijo, 'goma', mover(cil(0.0045, 0.006, 6), [x + dx, S + 0.465, 0.385], [Math.PI / 2, 0, 0])); });
    });
    a(fijo, 'goma', mover(caja(0.05, 0.08, 0.018, 0.006), [0.525, S + 0.59, 0.375]));
    volcar(fijo, cuerpo);

    var reloj = new T.Mesh(new T.CircleGeometry(0.066, 28), new T.MeshStandardMaterial({ map: cache.reloj || (cache.reloj = texturaReloj()), roughness: 0.25, envMapIntensity: 0.6 }));
    reloj.position.set(0.365, S + 0.585, 0.373); cuerpo.add(reloj);
    var aguja = new T.Group(); aguja.position.set(0.365, S + 0.575, 0.379); cuerpo.add(aguja);
    var palito = new T.Mesh(new T.BoxGeometry(0.006, 0.055, 0.003), new T.MeshBasicMaterial({ color: 0xc92a16 })); palito.position.y = 0.022; aguja.add(palito);
    var pivoteSw = new T.Group(); pivoteSw.position.set(0.525, S + 0.59, 0.384); cuerpo.add(pivoteSw);
    var palanca = malla(unir([mover(cil(0.011, 0.065, 8), [0, 0, 0.03], [Math.PI / 2, 0, 0]), mover(cil(0.018, 0.024, 10), [0, 0, 0.065], [Math.PI / 2, 0, 0])]), mats.motor); pivoteSw.add(palanca);
    var matPiloto = new T.MeshStandardMaterial({ color: 0x1a0503, roughness: 0.2, emissive: 0xff2208, emissiveIntensity: 0.25 });
    var piloto = new T.Mesh(unir([mover(torno([[0.019, 0], [0.017, 0.01], [0.01, 0.017], [0.0001, 0.02]], 12), [0.525, S + 0.475, 0.37], [Math.PI / 2, 0, 0])]), matPiloto); cuerpo.add(piloto);
    var calco = new T.Mesh(new T.PlaneGeometry(0.28, 0.0875), new T.MeshStandardMaterial({ map: cache.calco || (cache.calco = texturaCalcomania()), transparent: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 }));
    calco.position.set(0.15 + 0.1, S + 0.775, 0.3095); calco.rotation.set(0, 0, 0.035); cuerpo.add(calco);

    /* poleas y correa */
    function polea(radio, x, y) {
      var l = [aro(radio, 0.016, 22, 6), mover(cil(radio * 0.28, 0.045, 10), [0, 0, 0], [Math.PI / 2, 0, 0])];
      for (var i = 0; i < 3; i++) { var an = i / 3 * 6.283; l.push(mover(caja(radio, 0.017, 0.012, 0.004), [Math.cos(an) * radio / 2, Math.sin(an) * radio / 2, 0], [0, 0, an])); }
      var m = malla(unir(l, 2.5), mats.oxido); m.position.set(x, y, 0.285); cuerpo.add(m); return m;
    }
    var P1 = [-0.07, S + 0.28], P2 = [0.27, S + 0.31], R1 = 0.088, R2 = 0.058;
    var polea1 = polea(R1, P1[0], P1[1]), polea2 = polea(R2, P2[0], P2[1]);
    var correaPos = [], correaUv = [], vuelta = [];
    (function () {
      var dx = P2[0] - P1[0], dy = P2[1] - P1[1], dist = Math.hypot(dx, dy), base = Math.atan2(dy, dx), ab = Math.acos((R1 - R2) / dist);
      var i;
      for (i = 0; i <= 14; i++) { var u = base + ab + (6.2832 - 2 * ab) * i / 14; vuelta.push([P1[0] + Math.cos(u) * (R1 + 0.014), P1[1] + Math.sin(u) * (R1 + 0.014)]); }
      for (i = 0; i <= 10; i++) { var w = base - ab + 2 * ab * i / 10; vuelta.push([P2[0] + Math.cos(w) * (R2 + 0.014), P2[1] + Math.sin(w) * (R2 + 0.014)]); }
      vuelta.push(vuelta[0]);
      var largo = 0;
      for (i = 0; i < vuelta.length - 1; i++) {
        var A = vuelta[i], B = vuelta[i + 1], l2 = largo + Math.hypot(B[0] - A[0], B[1] - A[1]);
        [[A, 0.272, largo, 0], [A, 0.3, largo, 1], [B, 0.272, l2, 0], [B, 0.272, l2, 0], [A, 0.3, largo, 1], [B, 0.3, l2, 1]].forEach(function (q) {
          correaPos.push(q[0][0], q[0][1], q[1]); correaUv.push(q[2] * 11, q[3]);
        });
        largo = l2;
      }
    })();
    var cc = lienzo(64), gc = cc.getContext('2d');
    gc.fillStyle = '#211c15'; gc.fillRect(0, 0, 64, 64); gc.fillStyle = '#0c0a07'; gc.fillRect(0, 0, 26, 64); gc.fillStyle = '#4a4034'; gc.fillRect(40, 8, 6, 20);
    var texCorrea = texCanvas(cc); texCorrea.wrapS = T.RepeatWrapping;
    var gCorrea = new T.BufferGeometry();
    gCorrea.setAttribute('position', new T.Float32BufferAttribute(correaPos, 3));
    gCorrea.setAttribute('uv', new T.Float32BufferAttribute(correaUv, 2));
    gCorrea.computeVertexNormals();
    cuerpo.add(new T.Mesh(gCorrea, new T.MeshStandardMaterial({ map: texCorrea, roughness: 0.9, side: T.DoubleSide })));

    /* tirador de la cuerda */
    var salidaCuerda = new T.Vector3(-0.41, S + 0.41, 0.268), reposo = new T.Vector3(-0.5, S + 0.465, 0.31), extendido = new T.Vector3(-0.86, S + 0.78, 0.55);
    var tirador = malla(unir([caja(0.045, 0.11, 0.045, 0.02)], 3), mats.goma); cuerpo.add(tirador);
    var cuerda = new T.Mesh(unir([cil(0.0055, 1, 6, 0)]), mats.cinta); cuerpo.add(cuerda);
    function ponerTirador(k) {
      tirador.position.set(0, 0, 0).lerpVectors(reposo, extendido, k); tirador.rotation.set(0, 0, 0.75);
      var d = tirador.position.clone().sub(salidaCuerda), l = d.length();
      cuerda.position.copy(salidaCuerda).addScaledVector(d, 0.5); cuerda.scale.set(1, l, 1);
      cuerda.quaternion.setFromUnitVectors(EJE_Y, d.normalize());
    }
    ponerTirador(0);

    /* tapa del tanque */
    var tapa = new T.Group(); tapa.position.set(0.26, S + 0.89, -0.058); cuerpo.add(tapa);
    var tapaM = malla(unir([mover(torno([[0.0001, 0], [0.058, 0], [0.058, 0.025], [0.045, 0.038], [0.0001, 0.04]], 16), [0, 0, 0.058]), mover(caja(0.09, 0.012, 0.022, 0.005), [0, 0.045, 0.058])], 3), mats.oxido); tapa.add(tapaM);

    /* aceite derramado y goteo */
    var matAceite = new T.MeshStandardMaterial({ map: cache.mancha || (cache.mancha = texturaMancha()), transparent: true, depthWrite: false, roughness: 0.07, metalness: 0.25, envMapIntensity: 0.9 });
    [[-0.2, 0.24, 0.62], [-0.72, -0.33, 0.35], [0.1, 0.5, 0.2]].forEach(function (m, i) {
      var p = new T.Mesh(new T.PlaneGeometry(m[2], m[2] * 0.8), matAceite); p.rotation.set(-Math.PI / 2, 0, i * 2.1); p.position.set(m[0], S - 0.002 + i * 0.001, m[1]); p.receiveShadow = true; raiz.add(p);
    });
    var gota = new T.Mesh(unir([torno([[0.0001, -0.014], [0.011, -0.008], [0.01, 0.003], [0.0001, 0.02]], 8)]), new T.MeshStandardMaterial({ color: 0x1c1206, roughness: 0.08, metalness: 0.3 }));
    gota.visible = false; raiz.add(gota);

    /* humo (siempre las mismas piezas, sin crear nuevas) y destello de la bujía */
    var texHumo = cache.humo || (cache.humo = texturaHumo()), nubes = [], turno = 0;
    for (var n = 0; n < 18; n++) {
      var s = new T.Sprite(new T.SpriteMaterial({ map: texHumo, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; raiz.add(s); nubes.push({ s: s, edad: 0, vida: 0, tam: 0, op: 0, v: new T.Vector3() });
    }
    var boca = new T.Vector3(-0.87, S + 0.605, -0.42);
    function humear(color, tam, vida, opacidad, empuje) {
      var o = nubes[turno++ % nubes.length];
      o.edad = 0; o.vida = vida; o.tam = tam; o.op = opacidad; o.s.visible = true;
      o.s.material.color.set(color).convertSRGBToLinear(); o.s.position.copy(boca);
      o.v.set(-empuje * (0.7 + Math.random() * 0.6), 0.12 + Math.random() * 0.16, (Math.random() - 0.5) * 0.2);
    }
    var chispa = new T.Sprite(new T.SpriteMaterial({ map: texHumo, color: 0x9fd4ff, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    chispa.position.set(-0.27, S + 0.6, 0.22); chispa.visible = false; raiz.add(chispa);

    /* letrero de estado */
    var cl = lienzoRect(512, 128), gl = cl.getContext('2d'), texLetrero = texCanvas(cl);
    var letrero = new T.Sprite(new T.SpriteMaterial({ map: texLetrero, transparent: true, depthTest: false }));
    letrero.position.set(-0.05, S + 1.28, 0); letrero.scale.set(0.84, 0.21, 1); letrero.renderOrder = 10; raiz.add(letrero);
    var escrito = '';
    function rotular(texto, nivel) {
      var clave = texto + Math.ceil(nivel);
      if (clave === escrito) return;
      escrito = clave;
      gl.clearRect(0, 0, 512, 128); gl.fillStyle = 'rgba(14,17,22,0.82)'; gl.fillRect(0, 0, 512, 128);
      gl.fillStyle = '#fff'; gl.font = 'bold 36px sans-serif'; gl.textAlign = 'center'; gl.fillText(texto, 256, 50);
      gl.font = 'bold 28px sans-serif'; gl.textAlign = 'left'; gl.fillText('⛽ ' + Math.ceil(nivel) + '%', 24, 103);
      gl.fillStyle = '#3a4252'; gl.fillRect(160, 80, 326, 24);
      gl.fillStyle = nivel > 20 ? '#e6a423' : '#e0442c'; gl.fillRect(160, 80, 326 * lim(nivel / 100), 24);
      texLetrero.needsUpdate = true;
    }

    /* ---------- Funcionamiento ---------- */
    var sonido = crearSonido();
    var estado = 'apagado', tiempo = 0, rpm = 0, gasolina = 60, tirones = 0, tos = 0, proximaTos = 6, giro = 0;
    var energia = 0, esperaHumo = 0, flash = 0, goteo = 0, cayendo = 0;

    function toser(fuerte) {
      tos = 0.35; sonido.tos(); flash = 0.12;
      for (var i = 0; i < (fuerte ? 5 : 3); i++) humear('#1d1a17', 0.18 + Math.random() * 0.14, 1.5, 0.8, 0.5);
    }
    function alternar() {
      sonido.iniciar();
      if (estado === 'apagado') {
        if (gasolina <= 0) { flash = 0.15; escrito = ''; estado = 'apagado'; return; }
        estado = 'arrancando'; tiempo = 0; tirones = 0;
      } else if (estado !== 'apagando') { estado = 'apagando'; }
    }
    // Para el juego: llama a llenar(cantidad) cuando el jugador le ponga combustible (sin cantidad, lo llena)
    function llenar(cantidad) {
      gasolina = Math.max(0, Math.min(100, gasolina + (typeof cantidad === 'number' ? cantidad : 100)));
    }

    function actualizar(t, dt) {
      var jalon = 0;
      if (estado === 'arrancando') {
        tiempo += dt;
        var n = Math.floor(tiempo / 0.75), fase = (tiempo % 0.75) / 0.55;
        if (n < 3 && fase < 1) jalon = fase < 0.45 ? suave(0, 0.45, fase) : 1 - suave(0.45, 1, fase);
        if (n >= tirones && n < 3) { tirones = n + 1; sonido.cuerda(); }
        rpm += ((fase < 0.6 ? 0.28 : 0.02) - rpm) * Math.min(1, dt * 8);
        if ((n < 2 && tiempo - n * 0.75 > 0.3 && tiempo - dt - n * 0.75 <= 0.3)) toser(false);
        if (tiempo > 1.85) { estado = 'encendido'; toser(true); proximaTos = 5 + Math.random() * 4; }
      } else if (estado === 'encendido') {
        tos = Math.max(0, tos - dt);
        var meta = tos > 0 ? 0.55 : 1 + Math.sin(t * 5.3) * 0.025;
        rpm += (meta - rpm) * Math.min(1, dt * (tos > 0 ? 9 : 2.5));
        gasolina = Math.max(0, gasolina - dt * 1.1);
        proximaTos -= dt;
        if (proximaTos <= 0) { toser(false); proximaTos = gasolina < 12 ? 0.6 + Math.random() : 6 + Math.random() * 7; }
        if (gasolina <= 0) estado = 'apagando';
      } else if (estado === 'apagando') {
        rpm = Math.max(0, rpm - dt * (0.25 + rpm * 0.7));
        if (rpm <= 0.02) { rpm = 0; estado = 'apagado'; humear('#55504a', 0.2, 1.8, 0.5, 0.15); }
      }
      sonido.motor(estado === 'apagado' ? 0 : rpm);
      ponerTirador(jalon);

      // vibración y piezas móviles
      var temblor = rpm * (tos > 0 ? 2.2 : 1) + jalon * 0.8;
      cuerpo.position.set(Math.sin(t * 91) * 0.0035 * temblor, Math.abs(Math.sin(t * 77)) * 0.004 * temblor, Math.cos(t * 83) * 0.0025 * temblor);
      cuerpo.rotation.set(0, 0, Math.sin(t * 63) * 0.004 * temblor);
      giro += dt * rpm * 23;
      polea1.rotation.set(0, 0, -giro); polea2.rotation.set(0, 0, -giro * R1 / R2); texCorrea.offset.x = giro * R1 * 11 % 1;
      var encendido = estado === 'encendido' || estado === 'arrancando';
      pivoteSw.rotation.x += ((encendido ? -0.55 : 0.55) - pivoteSw.rotation.x) * Math.min(1, dt * 14);
      matPiloto.emissive.set(estado === 'encendido' ? 0x35ff4a : 0xff2208);
      matPiloto.emissiveIntensity = estado === 'encendido' ? 1.4 : (estado === 'arrancando' && Math.sin(t * 22) > 0 ? 1.2 : (gasolina <= 0 && Math.sin(t * 6) > 0 ? 1 : 0.25));
      aguja.rotation.z += (1.0 - gasolina / 100 * 2.0 + Math.sin(t * 31) * 0.035 * rpm - aguja.rotation.z) * Math.min(1, dt * 6);

      // electricidad que entrega (0 a 1): cae sola cuando el motor tose
      energia = estado === 'encendido' ? suave(0.5, 0.95, rpm) : 0;

      // humo, chispa y goteo
      esperaHumo -= dt;
      if (rpm > 0.4 && esperaHumo <= 0) { esperaHumo = 0.16; humear('#8a8580', 0.1 + Math.random() * 0.05, 1.6, 0.55, 0.4); }
      for (var i = 0; i < nubes.length; i++) {
        var o = nubes[i]; if (!o.s.visible) continue;
        o.edad += dt; var k = o.edad / o.vida;
        if (k >= 1) { o.s.visible = false; continue; }
        o.v.x *= Math.exp(-1.6 * dt); o.v.y += dt * 0.1; o.s.position.addScaledVector(o.v, dt);
        o.s.scale.setScalar(o.tam * (0.5 + k * 2.6)); o.s.material.opacity = o.op * Math.sin(Math.PI * Math.sqrt(k)); o.s.material.rotation = i + o.edad * 0.5;
      }
      flash = Math.max(0, flash - dt); chispa.visible = flash > 0; chispa.scale.setScalar(0.06 + flash * 0.9);
      goteo += dt * (1 + rpm * 1.8);
      if (goteo > 3 && !cayendo) { goteo = 0; cayendo = 0.001; gota.visible = true; }
      if (cayendo) {
        cayendo += dt; var y = S + 0.14 - 2.2 * Math.max(0, cayendo - 0.5) * Math.max(0, cayendo - 0.5);
        gota.position.set(-0.13, y, 0.23); gota.scale.setScalar(Math.min(1, cayendo * 2.5));
        if (y < S + 0.01) { cayendo = 0; gota.visible = false; }
      }

      var texto = { apagado: gasolina <= 0 ? 'SIN COMBUSTIBLE' : 'APAGADO', arrancando: 'ARRANCANDO…', encendido: gasolina < 12 ? 'POCO COMBUSTIBLE' : 'ENCENDIDO', apagando: 'APAGÁNDOSE…' }[estado];
      rotular(texto, gasolina);
    }

    var limite = new T.Box3(), toque = new T.Vector3();
    raiz.userData.tocar = function (rayo) {
      limite.min.set(raiz.position.x - 0.9, SUELO, raiz.position.z - 0.48); limite.max.set(raiz.position.x + 0.75, SUELO + 0.97, raiz.position.z + 0.45);
      if (!rayo.ray.intersectBox(limite, toque)) return null;
      return { d: toque.distanceTo(rayo.ray.origin), p: toque.clone(), n: new T.Vector3(0, 0, 1) };
    };
    raiz.userData.golpear = alternar;
    raiz.userData.minar = alternar;
    raiz.userData.llenar = llenar;
    raiz.userData.sonido = function () { return sonido.alternar() ? '🔇 Sin sonido' : '🔊 Sonido'; };
    raiz.userData.destruir = sonido.parar;
    raiz.userData.animar = actualizar;
    raiz.userData.info = function () { return { estado: estado, gasolina: gasolina, rpm: rpm, energia: energia }; };
    actualizar(0, 0);
    return raiz;
  }

  /* ================= Registro en el visor ================= */
  window.Visor.registrar({
    id: 'generador', nombre: '⚡ Generador', crear: crearGenerador, accion: '⚡ Encender / Apagar',
    botones: [{ texto: '⛽ Llenar', metodo: 'llenar' }, { texto: '🔊 Sonido', metodo: 'sonido' }],
    radio: 1.05, centro: -0.02, tam: 2, mosaico: 2
  });
})();
