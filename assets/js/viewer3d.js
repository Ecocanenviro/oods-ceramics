/* OODS Ceramics — 360° tile viewer and 3D room.
   Drawn with ordinary page elements turned in 3D (no extra library), so it works online
   and also when the pages are opened straight from a folder on a computer. */
(function () {
  var V = window.OODSViewer = {};
  V.supported = function () { var s = document.createElement("div").style; return "transformStyle" in s || "webkitTransformStyle" in s; };
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function loadImage(src) { return new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { rej(new Error("image")); }; im.src = src; }); }
  function unitOf(p) { var u = (p && p.unit) || [1200, 600]; return [u[0] / 1000, u[1] / 1000]; }
  var HIDE = ";backface-visibility:hidden;-webkit-backface-visibility:hidden";

  /* Tiles laid flat on a canvas that stands for wM x hM metres of surface.
     o.bottom starts the rows at the bottom edge (walls), o.rot turns the tile 90°, o.layout "brick" staggers rows. */
  V.lay = function (cv, img, p, wM, hM, o) {
    o = o || {};
    var ppm = Math.min(o.ppm || 230, 2048 / wM, 2048 / hM), W = Math.max(8, Math.round(wM * ppm)), H = Math.max(8, Math.round(hM * ppm));
    cv.width = W; cv.height = H;
    var g = cv.getContext("2d"), u = unitOf(p), uw = u[0] * ppm, uh = u[1] * ppm, rot = !!o.rot, tw = rot ? uh : uw, th = rot ? uw : uh;
    var grout = o.grout === undefined ? "#bdb6ab" : o.grout, gr = grout ? Math.max(1, ppm * 0.004) : 0, keep = /Endless|Bookmatch/.test(p.col || "");
    g.fillStyle = grout || "#999"; g.fillRect(0, 0, W, H);
    for (var r = 0; r * th < H; r++) {
      var y = o.bottom ? H - (r + 1) * th : r * th;
      for (var x = (o.layout === "brick" && r % 2) ? -tw / 2 : 0, k = 0; x < W; x += tw, k++) {
        var flip = !keep && ((r * 7 + k * 13) % 3 === 0);
        g.save(); g.translate(x + tw / 2, y + th / 2); if (rot) g.rotate(Math.PI / 2); if (flip) g.rotate(Math.PI);
        g.drawImage(img, -uw / 2 + gr / 2, -uh / 2 + gr / 2, uw - gr, uh - gr); g.restore();
      }
    }
  };

  /* A stage you can turn with the mouse or a finger, and zoom with the wheel or a pinch */
  function base(host, st) {
    var stage = document.createElement("div");
    stage.style.cssText = "position:absolute;left:0;top:0;right:0;bottom:0;overflow:hidden;touch-action:none;cursor:grab;-webkit-user-select:none;user-select:none";
    var scene = document.createElement("div");
    scene.style.cssText = "position:absolute;left:50%;top:50%;width:0;height:0;transform-style:preserve-3d;-webkit-transform-style:preserve-3d";
    stage.appendChild(scene); host.insertBefore(stage, host.firstChild);
    var B = { host: host, stage: stage, scene: scene, st: st, auto: !!st.auto, dead: false };
    B.place = function () {
      var s = B.st; s.pitch = clamp(s.pitch, s.minPitch, s.maxPitch); s.zoom = clamp(s.zoom, s.minZoom, s.maxZoom);
      stage.style.perspective = Math.max(1100, 2.1 * (host.clientWidth || 600)) + "px";
      scene.style.transform = "scale3d(" + s.zoom + "," + s.zoom + "," + s.zoom + ") rotateX(" + (-s.pitch) + "deg) rotateY(" + s.yaw + "deg)";
    };
    var pts = {}, lastD = 0;
    stage.addEventListener("pointerdown", function (e) { pts[e.pointerId] = [e.clientX, e.clientY]; try { stage.setPointerCapture(e.pointerId); } catch (x) { } B.auto = false; stage.style.cursor = "grabbing"; });
    stage.addEventListener("pointermove", function (e) {
      var p = pts[e.pointerId]; if (!p) return; var ids = Object.keys(pts);
      if (ids.length === 1) { B.st.yaw += (e.clientX - p[0]) * 0.4; B.st.pitch += (e.clientY - p[1]) * 0.3; }
      pts[e.pointerId] = [e.clientX, e.clientY];
      if (ids.length === 2) { var a = pts[ids[0]], b = pts[ids[1]], dd = Math.hypot(a[0] - b[0], a[1] - b[1]); if (lastD && dd) B.st.zoom *= dd / lastD; lastD = dd; }
      B.place();
    });
    function up(e) { delete pts[e.pointerId]; lastD = 0; stage.style.cursor = "grab"; }
    stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
    stage.addEventListener("wheel", function (e) { e.preventDefault(); B.st.zoom *= Math.exp(-e.deltaY * 0.0012); B.auto = false; B.place(); }, { passive: false });
    (function spin() { if (B.dead || !B.auto) return; B.st.yaw += 0.25; B.place(); requestAnimationFrame(spin); })();
    var ro = window.ResizeObserver ? new ResizeObserver(function () { if (B.onresize) { clearTimeout(B._t); B._t = setTimeout(function () { if (!B.dead) B.onresize(); }, 150); } }) : null;
    if (ro) ro.observe(host);
    B.dispose = function () { B.dead = true; if (ro) ro.disconnect(); if (stage.parentNode) stage.parentNode.removeChild(stage); };
    B.place();
    return B;
  }
  function put(scene, node, w, h, tf, hide) {
    node.style.cssText += ";position:absolute;max-width:none;max-height:none;left:" + (-w / 2) + "px;top:" + (-h / 2) + "px;width:" + w + "px;height:" + h + "px;transform:" + tf + (hide === false ? "" : HIDE);
    scene.appendChild(node); return node;
  }

  /* One tile (or one bookmatch block) as a slab you can turn around */
  V.tile = function (host, p) {
    var u = unitOf(p), B = base(host, { yaw: -28, pitch: 40, zoom: 1, minPitch: -80, maxPitch: 88, minZoom: 0.5, maxZoom: 3.2, auto: true }), lastW = 0;
    function build() {
      var bw = host.clientWidth || 600, bh = host.clientHeight || 420; lastW = bw;
      var S = Math.min(bw * 0.6 / u[0], bh * 0.95 / Math.max(u[1], u[0] * 0.62)), w = u[0] * S, d = u[1] * S, t = Math.max(5, 0.018 * S);
      B.scene.innerHTML = "";
      var sh = document.createElement("div"); sh.style.cssText = "background:radial-gradient(closest-side,rgba(40,30,20,.28),rgba(40,30,20,0));pointer-events:none";
      put(B.scene, sh, w * 1.35, d * 1.7, "translateY(" + (t / 2 + Math.max(26, d * 0.16)) + "px) rotateX(90deg)", false);
      var top = document.createElement("img"); top.src = p.img; top.alt = ""; top.draggable = false; top.style.cssText = "display:block;object-fit:fill;background:#ddd";
      put(B.scene, top, w, d, "translateY(" + (-t / 2) + "px) rotateX(90deg)");
      if (/gloss/i.test(p.finish || "")) { var gl = document.createElement("div"); gl.style.cssText = "pointer-events:none;background:linear-gradient(115deg,rgba(255,255,255,0) 30%,rgba(255,255,255,.22) 48%,rgba(255,255,255,0) 62%)"; put(B.scene, gl, w, d, "translateY(" + (-t / 2 - 0.6) + "px) rotateX(90deg)"); }
      function side(len, tf, col) { var s = document.createElement("div"); s.style.cssText = "background:" + col; put(B.scene, s, len, t, tf); }
      var under = document.createElement("div"); under.style.cssText = "background:#c9c2b6"; put(B.scene, under, w, d, "translateY(" + (t / 2) + "px) rotateX(-90deg)");
      side(w, "translateZ(" + (d / 2) + "px)", "#e3ded4"); side(w, "translateZ(" + (-d / 2) + "px) rotateY(180deg)", "#d6d0c4");
      side(d, "translateX(" + (-w / 2) + "px) rotateY(-90deg)", "#dcd6cb"); side(d, "translateX(" + (w / 2) + "px) rotateY(90deg)", "#cfc8bc");
      B.place();
    }
    B.onresize = function () { if (Math.abs((host.clientWidth || 0) - lastW) > 4) build(); };
    B.update = function () { };
    build();
    return B;
  };

  /* A room built from its measurements, with tiles on the floor, walls and ceiling.
     It is shown like a model with the nearest walls taken away: look from above for the floor, from below for the ceiling. */
  V.room = function (host, opts) {
    var B = base(host, { yaw: -32, pitch: 26, zoom: 1, minPitch: -72, maxPitch: 86, minZoom: 0.45, maxZoom: 3.2 }), cache = {}, seq = 0, lastW = 0;
    function img(p) { return !p ? Promise.resolve(null) : cache[p.id] ? Promise.resolve(cache[p.id]) : loadImage(p.img).then(function (im) { cache[p.id] = im; return im; }); }
    B.update = function (o) {
      opts = o; var my = ++seq, L = o.L, W = o.W, H = o.H;
      Promise.all([img(o.floor), img(o.wall), img(o.ceiling)]).then(function (im) {
        if (my !== seq || B.dead) return;
        var bw = host.clientWidth || 600, bh = host.clientHeight || 420; lastW = bw;
        var S = Math.min(bw, bh * 1.3) * 0.58 / Math.max(L, W, H * 1.2), hx = L * S / 2, hy = H * S / 2, hz = W * S / 2;
        B.scene.innerHTML = "";
        function surf(wM, hM, p, image, plain, tf, shade, wall, door) {
          var c = document.createElement("canvas"), g;
          if (p && image) { V.lay(c, image, p, wM, hM, { bottom: wall }); g = c.getContext("2d"); }
          else { c.width = Math.max(8, Math.round(wM * 80)); c.height = Math.max(8, Math.round(hM * 80)); g = c.getContext("2d"); g.fillStyle = plain; g.fillRect(0, 0, c.width, c.height); }
          if (shade) { g.fillStyle = "rgba(40,30,20," + shade + ")"; g.fillRect(0, 0, c.width, c.height); }
          if (door) { var k = c.width / wM, dw = 0.9 * k, dh = Math.min(2.1, hM * 0.9) * k, dx = clamp(wM * 0.66, 0.15, Math.max(0.15, wM - 1.05)) * k; g.fillStyle = "#6b5a48"; g.fillRect(dx, c.height - dh, dw, dh); g.fillStyle = "#d9c9a6"; g.fillRect(dx + dw * 0.8, c.height - dh * 0.5, dw * 0.08, dh * 0.035); }
          put(B.scene, c, wM * S, hM * S, tf);
        }
        surf(L, W, o.floor, im[0], "#cfc9be", "translateY(" + hy + "px) rotateX(90deg)", 0, false);
        surf(L, W, o.ceiling, im[2], "#fbfaf7", "translateY(" + (-hy) + "px) rotateX(-90deg)", 0, false);
        surf(L, H, o.wall, im[1], "#f1ede6", "translateZ(" + (-hz) + "px)", 0.03, true, true);
        surf(L, H, o.wall, im[1], "#f1ede6", "translateZ(" + hz + "px) rotateY(180deg)", 0.03, true);
        surf(W, H, o.wall, im[1], "#f1ede6", "translateX(" + (-hx) + "px) rotateY(90deg)", 0.1, true);
        surf(W, H, o.wall, im[1], "#f1ede6", "translateX(" + hx + "px) rotateY(-90deg)", 0.1, true);
        if (!B.inited) { B.st.zoom = 1; B.inited = true; }
        B.place();
      }).catch(function () { V.fail(host); });
    };
    B.onresize = function () { if (Math.abs((host.clientWidth || 0) - lastW) > 4) B.update(opts); };
    B.update(opts);
    return B;
  };

  V.fail = function (el) {
    if (el.querySelector(".note")) return;
    var n = document.createElement("div"); n.className = "note"; n.style.cssText = "position:absolute;left:14px;right:14px;top:14px;z-index:2";
    n.textContent = "The 3D view could not start in this browser."; el.appendChild(n);
  };
})();
