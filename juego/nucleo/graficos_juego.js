/* graficos_juego.js: los ajustes de imagen de visor.html / graficos.js adaptados a ESTE juego.
   No crea renderer, cámara, luces, cielo ni bucle: usa los del juego (pantalla.js y las escenas).
   Aquí viven: el registro de objetos (window.Visor), los entornos de reflejo (día, atardecer, noche),
   color() / textura() para colores correctos y poner() / quitar() / animar() de los objetos del visor.
   Se carga ANTES que three.js (Three llega después por carga.js), así que no toca THREE al cargar. */
(function (global) {
  'use strict';
  var E = global.JN = global.JN || {};
  var catalogo = {}, nombres = [], vivos = [], cargados = {};

  // Los archivos de objetos se anuncian aquí, igual que en el visor
  global.Visor = {
    anisotropia: 4,
    registrar: function (def) {
      var id = def.id, n = 2;
      while (catalogo[id]) id = def.id + '_' + n++;
      catalogo[id] = def; nombres.push(id);
    }
  };

  var G = E.Graficos = global.Graficos = {};

  // Para colores y texturas propios: así salen igual que los de los objetos
  G.color = function (valor) { return new THREE.Color(valor).convertSRGBToLinear(); };
  G.textura = function (lienzo) {
    var t = new THREE.CanvasTexture(lienzo);
    t.encoding = THREE.sRGBEncoding;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(4, global.Visor.anisotropia);
    return t;
  };

  G.listo = function (renderer) { try { global.Visor.anisotropia = renderer.capabilities.getMaxAnisotropy(); } catch (e) { } };

  /* ---- Entornos de reflejo: mismos degradados de graficos.js (día y atardecer) + uno oscuro para la noche ---- */
  var CIELOS = {
    dia: ['#3f78c4', '#86b4e4', '#d9e9f4', '#8d887c', '#3c3a34'],
    tarde: ['#232f5c', '#8a6590', '#ffb674', '#6b4a3c', '#221b1a'],
    noche: ['#03050d', '#070b1c', '#0d1330', '#07080d', '#030304']
  };
  function cielo(renderer, colores) {
    var c = document.createElement('canvas'); c.width = 512; c.height = 256;
    var g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
    [0, 0.35, 0.5, 0.52, 1].forEach(function (p, i) { grad.addColorStop(p, colores[i]); });
    g.fillStyle = grad; g.fillRect(0, 0, 512, 256);
    var fondo = new THREE.CanvasTexture(c);
    fondo.encoding = THREE.sRGBEncoding;
    fondo.mapping = THREE.EquirectangularReflectionMapping;
    var pm = new THREE.PMREMGenerator(renderer), env = pm.fromEquirectangular(fondo).texture;
    pm.dispose(); fondo.dispose();
    return env;
  }
  G.entornos = function (renderer) {
    return { dia: cielo(renderer, CIELOS.dia), tarde: cielo(renderer, CIELOS.tarde), noche: cielo(renderer, CIELOS.noche) };
  };

  /* ---- Carga de los archivos de objetos (después de Three.js; sin editarlos) ---- */
  G.cargar = function (urls, fin) {
    var i = 0;
    (function sig() {
      if (i >= urls.length) { if (fin) fin(); return; }
      var u = urls[i++];
      if (cargados[u]) return sig();
      var s = document.createElement('script');
      s.src = u + '?v=' + (global.JN_V || Date.now());
      s.onload = function () { cargados[u] = 1; sig(); };
      s.onerror = function () { if (global.console) console.error('No se pudo cargar ' + u); sig(); };
      document.head.appendChild(s);
    })();
  };

  G.lista = function () { return nombres.slice(); };
  G.tiene = function (id) { return !!catalogo[id]; };
  G.nombre = function (id) { return catalogo[id] ? catalogo[id].nombre : id; };

  G.crear = function (id) {
    var def = catalogo[id];
    if (!def) throw new Error('No existe "' + id + '". Cargados: ' + nombres.join(', '));
    var o = def.crear(THREE);
    o.userData.idObjeto = id;
    return o;
  };

  /* Pone un objeto apoyado en el suelo (su punto más bajo queda a la altura "suelo") dentro de la escena "esc" */
  var caja = null;
  G.poner = function (esc, id, x, suelo, z) {
    var o = G.crear(id);
    caja = caja || new THREE.Box3();
    o.position.set(x || 0, 0, z || 0); o.updateMatrixWorld(true);
    caja.setFromObject(o);
    o.position.y = (suelo || 0) - caja.min.y;
    esc.add(o); vivos.push(o);
    return o;
  };

  G.quitar = function (o) {
    var i = vivos.indexOf(o); if (i >= 0) vivos.splice(i, 1);
    if (o.userData.destruir) { try { o.userData.destruir(); } catch (e) { } }
    var partes = [o];
    [o.userData.herramienta, o.userData.pico, o.userData.efectos].forEach(function (p) { if (p) partes.push(p); });
    partes.forEach(function (p) {
      if (p.parent) p.parent.remove(p);
      p.traverse(function (m) {
        if (m.geometry) m.geometry.dispose();
        if (m.material) [].concat(m.material).forEach(function (x) { x.dispose(); });
      });
    });
  };

  // userData.animar(t, dt) de cada objeto, una vez por cuadro
  G.animar = function (t, dt) {
    for (var i = 0; i < vivos.length; i++) vivos[i].traverse(function (m) { if (m.userData.animar) m.userData.animar(t, dt); });
  };
})(window);
