/* OODS Ceramics — "See it in my room": lay tiles on a photo, or build a 3D room from measurements */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var P = OODS.products.filter(function (p) { return p.cat === "Tiles"; });
  var DEF = { Floor: [4, 4], Wall: [4, 2.7], Ceiling: [4, 4], Counter: [2.4, 0.6] };
  var PAD0 = (window.innerWidth || 1000) < 700 ? 0.06 : 0.1, TOUCH = !!(window.matchMedia && window.matchMedia("(pointer:coarse)").matches);
  var S = { photo: null, W: 0, H: 0, M: 0, pad: PAD0, surfaces: [], cur: -1, tool: "corners", brush: 40, before: false, gray: null };
  var cv = $("cv"), ov = $("ov"), ctx = cv.getContext("2d"), octx = ov.getContext("2d");
  /* the floor finder (assets/js/roomai.js + roomgeom.js): used for a customer's own photo wherever the browser can run it */
  var AIOK = !!(window.OODSAI && window.OODSGeom && OODSAI.supported()), AI = { room: null, run: 0, busy: false, out: null }, texCache = {}, RAD = Math.PI / 180;
  var layer = document.createElement("canvas"), imgCache = {}, picked = null, mode = "photo", room = { L: 4.8, W: 3.6, H: 2.8, floor: null, wall: null, ceiling: null }, roomView = null, target3d = "floor";

  function tileImg(p) {
    if (imgCache[p.id]) return imgCache[p.id];
    return imgCache[p.id] = new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { delete imgCache[p.id]; rej(); }; im.src = p.img; });   // a picture that failed can be asked for again
  }
  function cur() { return S.surfaces[S.cur] || null; }

  /* ---------- photo loading ---------- */
  /* the canvases are a little larger than the photo, so a corner can sit outside the picture and still be picked up */
  function sizeCanvas() { S.M = Math.round(Math.max(S.W, S.H) * S.pad); [cv, ov, layer].forEach(function (x) { x.width = S.W + 2 * S.M; x.height = S.H + 2 * S.M; }); }
  function scale() { return ov.width / (cv.clientWidth || ov.width); }
  function room_(pad) { if (S.pad === pad) return; S.pad = pad; if (!S.photo) return; sizeCanvas(); fit(); S.surfaces.forEach(function (s) { s.shadeCv = null; }); fit(); }   // space around the photo: needed only where corners are dragged by hand
  function clampPt(p) { var m = Math.max(0, S.M - (TOUCH ? 14 : 12) * scale()); return [Math.max(-m, Math.min(S.W + m, p[0])), Math.max(-m, Math.min(S.H + m, p[1]))]; }
  /* A sample room for people with no photo to hand. Its floor is already marked (corners as fractions of the picture's
     width and height; the two near ones lie outside the picture because the floor runs past its edges) and the furniture
     is cut out, so a tile shows on the floor at once and changes with every tile picked. */
  var SAMPLE = { src: "images/sample-room.jpg", mask: "images/sample-room-mask.png", pts: [[0.3, 0.5781], [0.7814, 0.5781], [1.95, 1], [-0.6, 1]], w: 7.4, d: 8.9, shade: 0.5, res: 3200 };
  /* For a customer's own photo: a first guess at the floor (the lower part of the picture), which they then drag into place. */
  function guess() { return [[0.2 * S.W, 0.6 * S.H], [0.8 * S.W, 0.6 * S.H], [1.02 * S.W, 0.98 * S.H], [-0.02 * S.W, 0.98 * S.H]]; }
  function setPhoto(img, preset) {
    var max = 1500, sc = Math.min(1, max / Math.max(img.width, img.height));
    S.W = Math.round(img.width * sc); S.H = Math.round(img.height * sc); if (S.pad < 0.05) S.pad = PAD0;
    var c = document.createElement("canvas"); c.width = S.W; c.height = S.H; c.getContext("2d").drawImage(img, 0, 0, S.W, S.H); S.photo = c;
    sizeCanvas();
    try { var d = c.getContext("2d").getImageData(0, 0, S.W, S.H).data, g = new Uint8Array(S.W * S.H); for (var i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; S.gray = g; } catch (e) { S.gray = null; }
    S.surfaces = []; S.cur = -1; AI.run++; AI.room = null; AI.busy = false; chip(null); $("empty").style.display = "none"; cv.style.display = ov.style.display = "block";
    fit(); addSurface("Floor");
    var s = cur();
    if (preset) {
      s.pts = preset.pts.map(function (p) { return [p[0] * S.W, p[1] * S.H]; }); s.w = preset.w; s.d = preset.d; s.shade = preset.shade; s.res = preset.res; s.auto = false; s.fixed = true; s.label = "Sample floor";
      if (preset.mask) { var mk = new Image(); mk.onload = function () { if (cur() !== s && S.surfaces.indexOf(s) < 0) return; s.mask = document.createElement("canvas"); s.mask.width = S.W; s.mask.height = S.H; s.mask.getContext("2d").drawImage(mk, 0, 0, S.W, S.H); render(); }; mk.src = preset.mask; }
    } else if (AIOK) { room_(0); s.pts = [[0, 0], [S.W, 0], [S.W, S.H], [0, S.H]]; s.auto = false; autoFloor(s); }
    else { s.pts = guess(); s.guess = true; autoFit(s); }
    if (!s.tile && P.length) choose(picked || P[0]); else { ui(); render(); }   /* a tile goes on straight away, so the picture responds from the first tap */
  }
  function fit() { ov.style.width = cv.clientWidth + "px"; ov.style.height = cv.clientHeight + "px"; ov.style.left = cv.offsetLeft + "px"; ov.style.top = cv.offsetTop + "px"; }
  function fromFile(f) { if (!f) return; var u = URL.createObjectURL(f), im = new Image(); im.onload = function () { setPhoto(im); URL.revokeObjectURL(u); }; im.src = u; }

  /* ---------- surfaces ---------- */
  function addSurface(type) {
    if (!S.photo) { OODS.toast("Add a photo of your room first"); return; }
    var n = S.surfaces.filter(function (s) { return s.type === type; }).length + 1;
    if (S.surfaces.length) room_(Math.max(S.pad, PAD0));   // a surface marked by hand needs room around the photo for its corners
    S.surfaces.push({ type: type, label: type + " " + n, pts: [], tile: picked, w: DEF[type][0], d: DEF[type][1], rot: 0, layout: "grid", grout: "#c9c2b6", shade: 0.7, mask: null, shadeCv: null, auto: true });
    S.cur = S.surfaces.length - 1; S.tool = "corners"; ui(); render();
  }
  function sortPts(pts) {
    var cx = 0, cy = 0; pts.forEach(function (p) { cx += p[0] / 4; cy += p[1] / 4; });
    pts.sort(function (a, b) { return Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx); });
    /* start with the edge that sits highest in the picture, so "width" is always the top edge (left to right) and "length" runs down from it */
    var k = 0, best = 1e9; pts.forEach(function (p, i) { var q = pts[(i + 1) % 4], y = p[1] + q[1]; if (y < best) { best = y; k = i; } });
    return pts.slice(k).concat(pts.slice(0, k));
  }
  function homography(q) {
    var x0 = q[0][0], y0 = q[0][1], x1 = q[1][0], y1 = q[1][1], x2 = q[2][0], y2 = q[2][1], x3 = q[3][0], y3 = q[3][1];
    var dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3, den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    var g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
    var a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
    return function (u, v) { var w = g * u + h * v + 1; return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w]; };
  }
  /* How wide the marked rectangle really is compared with its length, worked out from the way it narrows with distance
     (corners in the order top-left, top-right, bottom-right, bottom-left). This keeps the tiles in proportion whatever shape is drawn. */
  function aspect(q) {
    var u0 = S.W / 2, v0 = S.H / 2, m = q.map(function (p) { return [p[0] - u0, p[1] - v0, 1]; }), m1 = m[0], m2 = m[1], m3 = m[3], m4 = m[2];
    function cr(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
    function dt(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    var c14 = cr(m1, m4), k2 = dt(c14, m3) / dt(cr(m2, m4), m3), k3 = dt(c14, m2) / dt(cr(m3, m4), m2);
    var n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 - 1], n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 - 1];
    var f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]), fd = Math.max(S.W, S.H);
    if (!(f2 > fd * fd * 0.16 && f2 < fd * fd * 9)) f2 = fd * fd * 0.72;   /* the shape alone cannot tell: assume an ordinary phone camera */
    var r = Math.sqrt((n2[0] * n2[0] + n2[1] * n2[1] + n2[2] * n2[2] * f2) / (n3[0] * n3[0] + n3[1] * n3[1] + n3[2] * n3[2] * f2));
    return isFinite(r) && r > 0 ? Math.max(0.04, Math.min(25, r)) : 1;
  }
  function autoFit(s) {
    if (!s || !s.auto || s.pts.length !== 4) return;
    s.d = Math.round(Math.max(0.2, Math.min(60, s.w / aspect(s.pts))) * 100) / 100;
    if (s === cur()) $("sd").value = s.d;
  }
  /* the tile layout for a surface, drawn flat (before perspective) */
  function pattern(s, img) {
    var cap = s.res || 1800, ppm = Math.min(cap / s.w, cap / s.d, 380), pw = Math.max(8, Math.round(s.w * ppm)), ph = Math.max(8, Math.round(s.d * ppm));
    var c = document.createElement("canvas"); c.width = pw; c.height = ph; var g = c.getContext("2d");
    var u = s.tile.unit || [1200, 600], uw = u[0] / 1000 * ppm, uh = u[1] / 1000 * ppm, rot = s.rot % 2 === 1;
    var tw = rot ? uh : uw, th = rot ? uw : uh, gr = s.grout ? Math.max(1, ppm * 0.003) : 0, keep = /Endless|Bookmatch/.test(s.tile.col || "");
    g.fillStyle = s.grout || "#888"; g.fillRect(0, 0, pw, ph);
    for (var r = 0, y = 0; y < ph; y += th, r++) {
      for (var x = (s.layout === "brick" && r % 2) ? -tw / 2 : 0, k = 0; x < pw; x += tw, k++) {
        var flip = !keep && ((r * 7 + k * 13) % 3 === 0);
        g.save(); g.translate(x + tw / 2, y + th / 2); if (rot) g.rotate(Math.PI / 2); if (flip) g.rotate(Math.PI);
        g.drawImage(img, -uw / 2 + gr / 2, -uh / 2 + gr / 2, uw - gr, uh - gr); g.restore();
      }
    }
    return c;
  }
  function tri(g, im, s0, s1, s2, d0, d1, d2) {
    var cx = (d0[0] + d1[0] + d2[0]) / 3, cy = (d0[1] + d1[1] + d2[1]) / 3;
    function ex(p) { var vx = p[0] - cx, vy = p[1] - cy, l = Math.hypot(vx, vy) || 1; return [p[0] + vx / l * 0.7, p[1] + vy / l * 0.7]; }
    var e0 = ex(d0), e1 = ex(d1), e2 = ex(d2);
    g.save(); g.beginPath(); g.moveTo(e0[0], e0[1]); g.lineTo(e1[0], e1[1]); g.lineTo(e2[0], e2[1]); g.closePath(); g.clip();
    var den = (s0[0] - s2[0]) * (s1[1] - s2[1]) - (s1[0] - s2[0]) * (s0[1] - s2[1]);
    var a = ((d0[0] - d2[0]) * (s1[1] - s2[1]) - (d1[0] - d2[0]) * (s0[1] - s2[1])) / den, b = ((d0[1] - d2[1]) * (s1[1] - s2[1]) - (d1[1] - d2[1]) * (s0[1] - s2[1])) / den;
    var c = ((d1[0] - d2[0]) * (s0[0] - s2[0]) - (d0[0] - d2[0]) * (s1[0] - s2[0])) / den, d = ((d1[1] - d2[1]) * (s0[0] - s2[0]) - (d0[1] - d2[1]) * (s1[0] - s2[0])) / den;
    g.transform(a, b, c, d, d2[0] - a * s2[0] - c * s2[1], d2[1] - b * s2[0] - d * s2[1]); g.drawImage(im, 0, 0); g.restore();
  }
  function quadPath(g, q) { g.beginPath(); g.moveTo(q[0][0], q[0][1]); for (var i = 1; i < 4; i++) g.lineTo(q[i][0], q[i][1]); g.closePath(); }
  /* keeps the room's own light and shadow on the new tiles */
  function shadeFor(s) {
    if (!S.gray || s.shade <= 0) return null;
    var xs = s.pts.map(function (p) { return p[0]; }), ys = s.pts.map(function (p) { return p[1]; });
    var x0 = Math.max(0, Math.floor(Math.min.apply(0, xs))), y0 = Math.max(0, Math.floor(Math.min.apply(0, ys))), x1 = Math.min(S.W, Math.ceil(Math.max.apply(0, xs))), y1 = Math.min(S.H, Math.ceil(Math.max.apply(0, ys)));
    var w = x1 - x0, h = y1 - y0; if (w < 2 || h < 2) return null;
    var sample = [], stepx = Math.max(1, w >> 6), stepy = Math.max(1, h >> 6);
    for (var y = y0; y < y1; y += stepy) for (var x = x0; x < x1; x += stepx) sample.push(S.gray[y * S.W + x]);
    sample.sort(function (a, b) { return a - b; }); var ref = Math.max(40, sample[Math.floor(sample.length * 0.7)] || 128);
    var c = document.createElement("canvas"); c.width = w; c.height = h; var g = c.getContext("2d"), id = g.createImageData(w, h), o = id.data, k = s.shade;
    for (var yy = 0, i = 0; yy < h; yy++) { var row = (y0 + yy) * S.W + x0; for (var xx = 0; xx < w; xx++, i += 4) { var v = Math.min(1.06, Math.max(0.25, S.gray[row + xx] / ref)), m = 255 * (1 - k * (1 - Math.min(1, v))); o[i] = o[i + 1] = o[i + 2] = m; o[i + 3] = 255; } }
    g.putImageData(id, 0, 0);
    /* soften it, so the veins and joints of the old floor do not show through the new tile */
    var f = 14, sw = Math.max(2, Math.round(w / f)), sh = Math.max(2, Math.round(h / f)), sm = document.createElement("canvas"); sm.width = sw; sm.height = sh;
    var sg = sm.getContext("2d"); sg.imageSmoothingEnabled = true; sg.imageSmoothingQuality = "high"; sg.drawImage(c, 0, 0, sw, sh);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(sm, 0, 0, w, h);
    return { c: c, x: x0, y: y0 };
  }
  function drawSurface(s, img, N) {
    if (s.ai) { floorPixels(s, img, N < 20 ? 2 : 1); return; }
    var g = layer.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.clearRect(0, 0, layer.width, layer.height); g.setTransform(1, 0, 0, 1, S.M, S.M);
    var pat = pattern(s, img), map = homography(s.pts), pw = pat.width, ph = pat.height;
    g.save(); g.beginPath(); g.rect(0, 0, S.W, S.H); g.clip(); quadPath(g, s.pts); g.clip();
    for (var i = 0; i < N; i++) for (var j = 0; j < N; j++) {
      var u0 = i / N, u1 = (i + 1) / N, v0 = j / N, v1 = (j + 1) / N, a = map(u0, v0), b = map(u1, v0), c = map(u1, v1), d = map(u0, v1);
      tri(g, pat, [u0 * pw, v0 * ph], [u1 * pw, v0 * ph], [u0 * pw, v1 * ph], a, b, d);
      tri(g, pat, [u1 * pw, v1 * ph], [u0 * pw, v1 * ph], [u1 * pw, v0 * ph], c, d, b);
    }
    if (!s.shadeCv) s.shadeCv = shadeFor(s) || false;
    if (s.shadeCv) { g.globalCompositeOperation = "multiply"; g.drawImage(s.shadeCv.c, s.shadeCv.x, s.shadeCv.y); g.globalCompositeOperation = "source-over"; }
    g.restore();
    if (s.mask) { g.globalCompositeOperation = "destination-out"; g.drawImage(s.mask, 0, 0); g.globalCompositeOperation = "source-over"; }
    g.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(layer, 0, 0);
  }
  var token = 0;
  function render(fast) {
    if (!S.photo) return; var my = ++token;
    var todo = S.before ? [] : S.surfaces.filter(function (s) { return s.pts.length === 4 && s.tile && !s.wait; });
    Promise.all(todo.map(function (s) { return tileImg(s.tile); })).then(function (imgs) {
      if (my !== token) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(S.photo, S.M, S.M);
      todo.forEach(function (s, i) { drawSurface(s, imgs[i], fast ? 10 : 26); });
      overlay(); laid();
    }).catch(function () { laid(); OODS.toast("That tile image could not be loaded"); });
  }
  function overlay() {
    octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, ov.width, ov.height); if (S.before) return;
    var sc = scale(); octx.setTransform(1, 0, 0, 1, S.M, S.M);
    octx.lineWidth = sc; octx.strokeStyle = "rgba(255,255,255,.3)"; octx.setLineDash([6 * sc, 6 * sc]); octx.strokeRect(0, 0, S.W, S.H); octx.setLineDash([]);
    S.surfaces.forEach(function (s, i) {
      if (!s.pts.length || s.fixed || s.ai || s.wait) return; var on = i === S.cur;
      octx.lineWidth = (on ? 2.5 : 1.2) * sc; octx.strokeStyle = on ? "#ffd27a" : "rgba(255,255,255,.6)";
      octx.beginPath(); s.pts.forEach(function (p, k) { k ? octx.lineTo(p[0], p[1]) : octx.moveTo(p[0], p[1]); }); if (s.pts.length === 4) octx.closePath(); octx.stroke();
      if (on && S.tool === "corners") s.pts.forEach(function (p) { octx.beginPath(); octx.arc(p[0], p[1], (TOUCH ? 12 : 9) * sc, 0, 6.3); octx.fillStyle = "#a67e45"; octx.fill(); octx.lineWidth = 2 * sc; octx.strokeStyle = "#fff"; octx.stroke(); });
    });
  }

  /* ---------- the floor, found automatically ----------
     For a customer's own photo the floor finder says which pixels are floor (s.maskA: 0 = floor, 255 = not floor, the same
     picture the brush tools draw on), and the room's own lines say how the camera was held (s.ai.frame). The tile is then
     painted pixel by pixel straight onto the floor, so it is sharp close up, smooth far away and true to the room's angle. */
  function chip(text, share) {   // the small status line over the photo
    var c = $("aiChip"); if (!c) return;
    c.hidden = !text; if (!text) return;
    $("aiText").textContent = text; $("aiBar").style.display = share == null ? "none" : ""; if (share != null) $("aiFill").style.width = Math.round(share * 100) + "%";
  }
  function laid() {   // the first picture with the tile on it is up: the status line can go
    var any = false; S.surfaces.forEach(function (s) { if (s.laying) { s.laying = false; any = true; } }); if (any) chip(null);
  }
  function autoFloor(s) {
    var run = ++AI.run, last = Date.now(); AI.room = null; s.wait = true; chip("Looking for your floor\u2026");
    function byHandNow() {   // the finder could not run here: carry on as before, with a first guess to drag into place
      chip(null); s.wait = false; s.ai = null; s.mask = null; s.auto = true; s.pts = guess(); s.guess = true; autoFit(s); S.tool = "corners"; room_(PAD0); ui(); render();
    }
    var watch = setInterval(function () {   // nothing has moved for a long while (a stalled download, say): stop waiting
      if (run !== AI.run || !s.wait) { clearInterval(watch); return; }
      if (Date.now() - last > 60000) { clearInterval(watch); AI.run++; byHandNow(); }
    }, 2000);
    OODSAI.look(S.photo, function (step, share) {
      if (run !== AI.run) return; last = Date.now();
      if (step === "download") chip("Getting the floor finder ready\u2026", share); else chip("Looking for your floor\u2026");
    }).then(function (room) {
      if (run !== AI.run) return null; AI.room = room; last = Date.now(); return room.floor();
    }).then(function (fl) {
      if (run !== AI.run || !fl) return;
      s.wait = false; s.guess = false; s.laying = !!fl.sure; chip(fl.sure ? "Laying the tile\u2026" : null);   // the tile's own picture may still be on its way
      s.ai = { turn: 0, tilt: 0, size: 100, found: !!fl.sure, conf: fl.conf, frame: null, point: fl.point, auto: fl.score, autoW: AI.room.mw, autoH: AI.room.mh, edited: false };
      s.maskA = new Uint8Array(S.W * S.H).fill(255);
      if (fl.sure) scoreInto(s, fl.score, "more", AI.room);
      syncMask(s); camera(s); S.tool = "more"; ui(); render();
      sharpen(s, run);
    }).catch(function (err) {
      if (run !== AI.run) return;
      byHandNow();
      if (window.console) console.warn("floor finder:", (err && err.message) || err);
    });
  }
  /* On a quick computer with a large screen: read the photo once more at full size, which follows chair legs and other
     thin things more closely, and swap that outline in. Left alone if the customer has already started changing the floor. */
  function sharpen(s, run) {
    var force = OODS.qs("sharp");                    // for checking: ?sharp=1 always does it, ?sharp=0 never
    if (!s.ai.found || force === "0" || force !== "1" && (TOUCH || AI.room.ms.encode > 2200 || Math.max(window.innerWidth, window.innerHeight) < 900)) return;
    OODSAI.look(S.photo, null, 1024).then(function (big) {
      if (run !== AI.run || !s.ai) return null;
      return big.decode([[[s.ai.point[0], s.ai.point[1], 1]]]).then(function (res) {
        if (run !== AI.run || !s.ai) return;
        var small = s.ai.auto, sw = s.ai.autoW, sh = s.ai.autoH, bestJ = 0, bestV = 0;   // which of its answers is the floor already on show?
        for (var j = 1; j < 4; j++) {
          var sc = big.cut(res, 0, j), inter = 0, uni = 0;
          for (var y = 0; y < sh; y++) for (var x = 0; x < sw; x++) {
            var a = small[y * sw + x] > 0, b = sc[Math.min(big.mh - 1, Math.round((y + 0.5) * big.mh / sh - 0.5)) * big.mw + Math.min(big.mw - 1, Math.round((x + 0.5) * big.mw / sw - 0.5))] > 0;
            if (a && b) inter++; if (a || b) uni++;
          }
          var v = uni ? inter / uni : 0; if (v > bestV) { bestV = v; bestJ = j; }
        }
        AI.room = big;                               // from now on taps are answered from the sharper reading
        if (bestV < 0.8 || s.ai.edited) return;      // it sees the floor differently, or the customer has made changes: leave the floor as it is
        s.maskA.fill(255); scoreInto(s, OODSAI.tidy(big.cut(res, 0, bestJ), big.mw, big.mh), "more", big); syncMask(s); s.ai.sharp = true; render();
      });
    }).catch(function () { });
  }
  /* a region from the finder (scores on a small grid, above 0 = inside) added to the floor ("more") or taken off it ("less").
     Its outline is where the score crosses 0; pixels within about a pixel of that line are blended so the edge is smooth,
     and everything else is fully in or fully out (no faint tile where the finder was merely unsure). */
  function scoreInto(s, score, how, from) {
    var W = S.W, H = S.H, mw = from.mw, mh = from.mh, M = s.maskA, kx = mw / W, ky = mh / H, EDGE = 2.2;
    for (var y = 0; y < H; y++) {
      var sy = (y + 0.5) * ky - 0.5, y0 = Math.floor(sy), fy = sy - y0, ya = Math.max(0, Math.min(mh - 1, y0)) * mw, yb = Math.max(0, Math.min(mh - 1, y0 + 1)) * mw, row = y * W;
      for (var x = 0; x < W; x++) {
        var sx = (x + 0.5) * kx - 0.5, x0 = Math.floor(sx), fx = sx - x0, xa = Math.max(0, Math.min(mw - 1, x0)), xb = Math.max(0, Math.min(mw - 1, x0 + 1));
        var s00 = score[ya + xa], s10 = score[ya + xb], s01 = score[yb + xa], s11 = score[yb + xb], top = s00 + (s10 - s00) * fx, bot = s01 + (s11 - s01) * fx, v = top + (bot - top) * fy, a;
        if (v > 3) a = 255; else if (v < -3) a = 0;
        else {                                                       // near the outline: how many pixels from it are we?
          var gx = ((s10 - s00) * (1 - fy) + (s11 - s01) * fy) * kx, gy = (bot - top) * ky, gr = Math.sqrt(gx * gx + gy * gy);
          a = gr > 1e-6 ? 128 + 255 * v / (gr * EDGE) : (v > 0 ? 255 : 0); a = a < 0 ? 0 : a > 255 ? 255 : a;
        }
        if (how === "more") { if (255 - a < M[row + x]) M[row + x] = 255 - a; } else if (a > M[row + x]) M[row + x] = a;
      }
    }
    s.shadeG = null;
  }
  function syncMask(s) {   // s.maskA -> the picture the brush tools draw on
    if (!s.mask) { s.mask = document.createElement("canvas"); s.mask.width = S.W; s.mask.height = S.H; }
    var g = s.mask.getContext("2d"), id = g.createImageData(S.W, S.H), o = id.data, M = s.maskA;
    for (var i = 0, j = 3; i < M.length; i++, j += 4) o[j] = M[i];
    g.putImageData(id, 0, 0); s.maskStale = false;
  }
  function maskOf(s) {     // and back again, after the brush has been used
    if (s.maskStale || !s.maskA) {
      var d = s.mask.getContext("2d").getImageData(0, 0, S.W, S.H).data, M = s.maskA || (s.maskA = new Uint8Array(S.W * S.H));
      for (var i = 0, j = 3; i < M.length; i++, j += 4) M[i] = d[j];
      s.maskStale = false;
    }
    return s.maskA;
  }
  /* how the camera was held: from the room's straight edges where they say enough, otherwise a sensible guess */
  function camera(s) {
    var W = S.W, H = S.H, M = maskOf(s), top = [], k = Math.min(1, 640 / Math.max(W, H)), w = Math.max(8, Math.round(W * k)), h = Math.max(8, Math.round(H * k)), fr = null, hi = H;
    for (var c = 0; c < 40; c++) { var x = Math.min(W - 1, Math.round((c + 0.5) * W / 40)); for (var y = 0; y < H; y += 2) if (M[y * W + x] < 128) { top.push([x * k, y * k]); if (y < hi) hi = y; break; } }
    try {
      var sm = document.createElement("canvas"); sm.width = w; sm.height = h; var g = sm.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(S.photo, 0, 0, w, h);
      var d = g.getImageData(0, 0, w, h).data, gray = new Uint8Array(w * h); for (var i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
      var segs = OODSGeom.segments(gray, w, h); fr = OODSGeom.frame(segs, w, h, { floor: top });
      s.ai.read = fr;                                               // what the edges said, kept for checking
      if (fr && !fr.sure && fr.used >= 10 && Math.max(fr.level1, fr.level2) >= 0.06) {   // one clear level direction: enough to square the tiles to the room, given an ordinary lens
        var fr2 = OODSGeom.frame(segs, w, h, { floor: top, f0: 0.75, fKnown: true });
        if (fr2 && Math.max(fr2.level1, fr2.level2) >= 0.06) { fr2.sure = true; fr2.partly = true; fr = fr2; }
      }
    } catch (e) { fr = null; }
    if (!fr || !fr.sure) fr = OODSGeom.fallback(W, H, top.length ? hi : null);
    s.ai.frame = fr;
  }
  /* the tile picture as plain numbers, with half-size copies for floor that is far away */
  function tileTex(p, img) {
    if (texCache[p.id]) return texCache[p.id];
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, sc = Math.min(1, 1024 / Math.max(iw, ih)), w = Math.max(1, Math.round(iw * sc)), h = Math.max(1, Math.round(ih * sc)), src = img, L = [];
    for (;;) {
      var c = document.createElement("canvas"); c.width = w; c.height = h; var g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(src, 0, 0, w, h);
      L.push({ w: w, h: h, d: g.getImageData(0, 0, w, h).data });
      if (w <= 2 || h <= 2 || L.length >= 9) break; src = c; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
    }
    var keys = Object.keys(texCache); if (keys.length > 5) delete texCache[keys[0]];   // a handful is plenty; they are big
    return texCache[p.id] = L;
  }
  /* the room's own light and shadow on the floor, as a small grid (1 = full light), taken from floor pixels only so that
     dark furniture does not smudge the tile next to it */
  function shadeOf(s) {
    if (s.shadeG !== undefined && s.shadeG !== null) return s.shadeG || null;
    if (!S.gray) return (s.shadeG = false), null;
    var W = S.W, H = S.H, M = maskOf(s), gw = 56, gh = Math.max(8, Math.round(56 * H / W)), sum = new Float32Array(gw * gh), cnt = new Float32Array(gw * gh), x, y, i, n = gw * gh;
    for (y = 1; y < H; y += 3) { var gy = Math.min(gh - 1, (y * gh / H) | 0) * gw, row = y * W; for (x = 1; x < W; x += 3) if (M[row + x] < 40) { i = gy + Math.min(gw - 1, (x * gw / W) | 0); sum[i] += S.gray[row + x]; cnt[i]++; } }
    var v = new Float32Array(n), have = new Uint8Array(n), vals = [];
    for (i = 0; i < n; i++) if (cnt[i] >= 4) { v[i] = sum[i] / cnt[i]; have[i] = 1; vals.push(v[i]); }
    if (vals.length < 4) return (s.shadeG = false), null;
    vals.sort(function (a, b) { return a - b; }); var ref = Math.max(40, vals[Math.floor(vals.length * 0.7)]);
    for (var pass = 0; pass < gw + gh; pass++) {            // cells with no floor in them take the light of their neighbours
      var grew = false, nv = v.slice(), nh = have.slice();
      for (y = 0; y < gh; y++) for (x = 0; x < gw; x++) { i = y * gw + x; if (have[i]) continue; var a = 0, c = 0; if (x > 0 && have[i - 1]) { a += v[i - 1]; c++; } if (x < gw - 1 && have[i + 1]) { a += v[i + 1]; c++; } if (y > 0 && have[i - gw]) { a += v[i - gw]; c++; } if (y < gh - 1 && have[i + gw]) { a += v[i + gw]; c++; } if (c) { nv[i] = a / c; nh[i] = 1; grew = true; } }
      v = nv; have = nh; if (!grew) break;
    }
    for (pass = 0; pass < 2; pass++) {                      // soften, so the old floor's own pattern does not show through
      var b = new Float32Array(n);
      for (y = 0; y < gh; y++) for (x = 0; x < gw; x++) { var t = 0, q = 0; for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) { t += v[yy * gw + xx]; q++; } } b[y * gw + x] = t / q; }
      v = b;
    }
    for (i = 0; i < n; i++) { var r = v[i] / ref; v[i] = r > 1 ? 1 : r < 0.25 ? 0.25 : r; }
    return (s.shadeG = { w: gw, h: gh, d: v });
  }
  /* Paint the tile onto the floor, one photo pixel at a time: where on the floor does this pixel look, which tile is that,
     and which part of the tile. step > 1 paints a coarser picture quickly (while a slider is being dragged). */
  function floorPixels(s, img, step) {
    var A = s.ai, W = S.W, H = S.H, fr = A.frame, f = fr.f * Math.max(W, H), cx = W / 2, cy = H / 2, hgt = 1.5 * 100 / A.size;
    var R = OODSGeom.axes(Math.max(-25, Math.min(89, fr.pitch + A.tilt)), fr.roll, 0);
    var r00 = R[0][0], r10 = R[1][0], r20 = R[2][0], r01 = R[0][1], r11 = R[1][1], r21 = R[2][1], r02 = R[0][2], r12 = R[1][2], r22 = R[2][2];
    var ang = (fr.yaw + A.turn) * RAD, co = Math.cos(ang), si = Math.sin(ang);
    var u = s.tile.unit || [1200, 600], uw = u[0] / 1000, uh = u[1] / 1000, rot = s.rot % 2 === 1, tw = rot ? uh : uw, th = rot ? uw : uh;
    var keep = /Endless|Bookmatch/.test(s.tile.col || ""), brick = s.layout === "brick";
    var gc = s.grout ? [parseInt(s.grout.slice(1, 3), 16), parseInt(s.grout.slice(3, 5), 16), parseInt(s.grout.slice(5, 7), 16)] : null, GH = 0.0015;   // half a 3 mm joint
    var L = tileTex(s.tile, img), nl = L.length, tex0 = L[0].w / uw, M = maskOf(s), G = s.shade > 0 ? shadeOf(s) : null, k = s.shade;
    if (!AI.out || AI.out.width !== W || AI.out.height !== H) AI.out = new ImageData(W, H);
    var o = AI.out.data; o.fill(0);
    for (var y = 0; y < H; y += step) {
      var b = (y - cy) / f, row = y * W, gy = 0, gfy = 0;
      if (G) { var sgy = (y + 0.5) * G.h / H - 0.5; gy = Math.floor(sgy); gfy = sgy - gy; }
      for (var x = 0; x < W; x += step) {
        var mk = M[row + x]; if (mk > 252) continue;
        var a = (x - cx) / f, down = r01 * a + r11 * b + r21; if (down < 0.004) continue;          // at or above the horizon: no floor there
        var t = hgt / down, xc = t * (r00 * a + r10 * b + r20), zc = t * (r02 * a + r12 * b + r22);
        var U = co * xc - si * zc, V = -(si * xc + co * zc);
        var fmin = t / f, ratio = Math.sqrt(a * a + b * b + 1) / down;                                 // size of this pixel on the floor: across (m), and how much longer along the view
        var ns = ratio < 1.5 ? 1 : ratio > 10.4 ? 8 : Math.ceil(ratio / 1.3), fl = fmin * tex0 * (ratio > 10.4 ? ratio / 8 : 1);   // far floor is squashed: several looks along the view keep its pattern
        var lv = fl <= 1.4 ? 0 : Math.min(nl - 1, Math.round(Math.log(fl) * 1.4427)), T = L[lv], tw_ = T.w, th_ = T.h, td = T.d;
        var rd = Math.sqrt(U * U + V * V) || 1, ru = U / rd, rv = V / rd, span = fmin * ratio, cr = 0, cg = 0, cb = 0, joint = 0;
        if (gc) {                                                                                      // the joint, as much of it as this pixel covers
          var r0 = Math.floor(V / th), u0 = brick && (r0 & 1) ? U + tw / 2 : U, lu0 = u0 - Math.floor(u0 / tw) * tw, lw0 = V - r0 * th, du = lu0 < tw - lu0 ? lu0 : tw - lu0, dv = lw0 < th - lw0 ? lw0 : th - lw0;
          var fu = Math.sqrt(span * ru * span * ru + fmin * rv * fmin * rv), fv = Math.sqrt(span * rv * span * rv + fmin * ru * fmin * ru);
          var cu = (GH + fu / 2 - du) / fu, cv_ = (GH + fv / 2 - dv) / fv, mu = 2 * GH / fu, mv = 2 * GH / fv;
          cu = cu < 0 ? 0 : cu > 1 ? 1 : cu; if (cu > mu) cu = mu; cv_ = cv_ < 0 ? 0 : cv_ > 1 ? 1 : cv_; if (cv_ > mv) cv_ = mv;
          joint = 1 - (1 - cu) * (1 - cv_);
        }
        for (var q = 0; q < ns; q++) {
          var off = ns === 1 ? 0 : ((q + 0.5) / ns - 0.5) * span, Us = U + ru * off, Vs = V + rv * off;
          var rr = Math.floor(Vs / th), uu = brick && (rr & 1) ? Us + tw / 2 : Us, kk = Math.floor(uu / tw), lu = uu - kk * tw, lw = Vs - rr * th, ts, tt;
          if (rot) { ts = lw / uw; tt = 1 - lu / uh; } else { ts = lu / uw; tt = lw / uh; }
          if (!keep && ((rr * 7 + kk * 13) % 3 + 3) % 3 === 0) { ts = 1 - ts; tt = 1 - tt; }
          var px = ts * tw_ - 0.5, py = tt * th_ - 0.5; if (px < 0) px = 0; else if (px > tw_ - 1) px = tw_ - 1; if (py < 0) py = 0; else if (py > th_ - 1) py = th_ - 1;
          var x0 = px | 0, y0 = py | 0, x1 = x0 < tw_ - 1 ? x0 + 1 : x0, y1 = y0 < th_ - 1 ? y0 + 1 : y0, wx = px - x0, wy = py - y0, i00 = (y0 * tw_ + x0) * 4, i10 = (y0 * tw_ + x1) * 4, i01 = (y1 * tw_ + x0) * 4, i11 = (y1 * tw_ + x1) * 4;
          var w00 = (1 - wx) * (1 - wy), w10 = wx * (1 - wy), w01 = (1 - wx) * wy, w11 = wx * wy;
          cr += td[i00] * w00 + td[i10] * w10 + td[i01] * w01 + td[i11] * w11; cg += td[i00 + 1] * w00 + td[i10 + 1] * w10 + td[i01 + 1] * w01 + td[i11 + 1] * w11; cb += td[i00 + 2] * w00 + td[i10 + 2] * w10 + td[i01 + 2] * w01 + td[i11 + 2] * w11;
        }
        cr /= ns; cg /= ns; cb /= ns;
        if (joint > 0) { cr += (gc[0] - cr) * joint; cg += (gc[1] - cg) * joint; cb += (gc[2] - cb) * joint; }
        if (G) {
          var sgx = (x + 0.5) * G.w / W - 0.5, gx = Math.floor(sgx), gfx = sgx - gx, xa = gx < 0 ? 0 : gx > G.w - 1 ? G.w - 1 : gx, xb = gx + 1 < 0 ? 0 : gx + 1 > G.w - 1 ? G.w - 1 : gx + 1, ya = (gy < 0 ? 0 : gy > G.h - 1 ? G.h - 1 : gy) * G.w, yb = (gy + 1 < 0 ? 0 : gy + 1 > G.h - 1 ? G.h - 1 : gy + 1) * G.w;
          var sh = 1 - k * (1 - ((G.d[ya + xa] * (1 - gfx) + G.d[ya + xb] * gfx) * (1 - gfy) + (G.d[yb + xa] * (1 - gfx) + G.d[yb + xb] * gfx) * gfy));
          cr *= sh; cg *= sh; cb *= sh;
        }
        var al = 255 - mk;
        if (step === 1) { var p = (row + x) * 4; o[p] = cr; o[p + 1] = cg; o[p + 2] = cb; o[p + 3] = al; }
        else for (var by = 0; by < step && y + by < H; by++) for (var bx = 0; bx < step && x + bx < W; bx++) { var p2 = ((y + by) * W + x + bx) * 4; o[p2] = cr; o[p2 + 1] = cg; o[p2 + 2] = cb; o[p2 + 3] = 255 - M[(y + by) * W + x + bx]; }
      }
    }
    var g = layer.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.clearRect(0, 0, layer.width, layer.height);
    g.putImageData(AI.out, S.M, S.M); ctx.drawImage(layer, 0, 0);
  }
  /* a tap on the photo: "more" = this is floor too, "less" = this is not floor (a rug, a chair, a cabinet) */
  function tapAt(s, p, want) {
    if (!AI.room || AI.busy || p[0] < 0 || p[1] < 0 || p[0] >= S.W || p[1] >= S.H) return;
    var run = AI.run, room = AI.room; AI.busy = true; chip(want === "more" ? "Adding that area\u2026" : "Taking that area off\u2026");
    room.at(p[0], p[1], want).then(function (r) {
      AI.busy = false; if (run !== AI.run) return; chip(null);
      var first = !s.ai.found; maskOf(s); scoreInto(s, r.score, want, room); syncMask(s); s.ai.edited = true;
      if (want === "more") s.ai.found = true;
      if (first) camera(s);
      ui(); render();
    }).catch(function () { AI.busy = false; if (run === AI.run) { chip(null); OODS.toast("That did not work. Please try again."); } });
  }

  /* ---------- pointer work on the photo ---------- */
  var drag = -1, painting = false;
  function pos(e) { var r = ov.getBoundingClientRect(); return [(e.clientX - r.left) * ov.width / r.width - S.M, (e.clientY - r.top) * ov.height / r.height - S.M]; }
  function paint(p) {
    var s = cur(); if (!s) return;
    if (!s.mask) { s.mask = document.createElement("canvas"); s.mask.width = S.W; s.mask.height = S.H; }
    var g = s.mask.getContext("2d"); g.globalCompositeOperation = S.tool === "erase" ? "source-over" : "destination-out";
    g.fillStyle = "#000"; g.beginPath(); g.arc(p[0], p[1], S.brush * scale() / 2, 0, 6.3); g.fill();
    s.maskStale = true; s.shadeG = null; if (s.ai) s.ai.edited = true;
  }
  ov.addEventListener("pointerdown", function (e) {
    var s = cur(); if (!s || s.wait) return; var p = pos(e); ov.setPointerCapture(e.pointerId);
    if (s.ai && S.tool !== "erase" && S.tool !== "restore") { tapAt(s, p, S.tool === "less" ? "less" : "more"); return; }
    if (S.tool !== "corners") { painting = true; paint(p); render(true); return; }
    if (s.fixed) return;
    if (s.pts.length < 4) { s.pts.push(clampPt(p)); if (s.pts.length === 4) { s.pts = sortPts(s.pts); s.shadeCv = null; autoFit(s); if (!s.tile) OODS.toast("Now choose a tile"); } ui(); render(); return; }
    var best = 1e9; drag = -1; s.pts.forEach(function (q, i) { var d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < best) { best = d; drag = i; } });
    if (best > 46 * scale()) drag = -1;
  });
  ov.addEventListener("pointermove", function (e) {
    var s = cur(); if (!s) return; var p = pos(e);
    if (painting) { paint(p); render(true); }
    else if (drag >= 0) { s.pts[drag] = clampPt(p); s.shadeCv = null; if (s.guess) { s.guess = false; ui(); } autoFit(s); render(true); }
  });
  function up() { if (painting || drag >= 0) { painting = false; drag = -1; render(); } }
  ov.addEventListener("pointerup", up); ov.addEventListener("pointercancel", up);
  window.addEventListener("resize", function () { if (S.photo) { fit(); overlay(); } });

  /* ---------- side panel ---------- */
  function ui() {
    var s = cur();
    $("surfList").innerHTML = S.surfaces.map(function (x, i) { return '<div class="s' + (i === S.cur ? " on" : "") + '" data-i="' + i + '"><span>' + OODS.esc(x.label) + (x.tile ? " · " + OODS.esc(x.tile.name) : "") + '</span><button type="button" data-del="' + i + '" title="Remove">&times;</button></div>'; }).join("");
    var hand = TOUCH ? "tap" : "click";
    $("help").textContent = !S.photo ? "Start with a photo of your room, or use the sample room." : !s ? "Add a surface." :
      s.wait ? "We are looking for the floor in your photo. The first time takes a little longer." :
      s.ai && !s.ai.found ? "We could not pick out the floor by ourselves. Please " + hand + " on your floor in the photo." :
      s.ai ? (S.tool === "less" ? "Now " + hand + " on anything that should not be tiled, such as a rug or a cabinet." : S.tool === "more" ? "We found your floor and put the tile on it. Pick any tile below to change it. If a part of the floor was missed, " + hand + " on it." : "Paint over the photo with the brush. When you are done, choose \u201cAdd an area\u201d under the photo again.") :
      s.fixed ? "This is our sample room. Tap any tile below to see it on the floor. To see your own room, take or upload a photo." : s.pts.length < 4 ? "Tap the 4 corners of the " + s.type.toLowerCase() + " on the photo (" + s.pts.length + " of 4)." : !s.tile ? "Choose a tile from the list." : s.guess ? "We have put the tile on a first guess of your floor. Drag the 4 dots to the corners of your floor to fit it." : "Drag the corners to fine-tune. A corner can sit outside the photo when the surface runs past the edge of the picture.";
    $("adj").style.display = s && s.pts.length === 4 && !s.wait ? "" : "none";
    var ai = !!(s && s.ai);
    document.querySelectorAll(".ai-only").forEach(function (x) { x.style.display = ai ? "" : "none"; });
    document.querySelectorAll(".man-only").forEach(function (x) { x.style.display = ai ? "none" : ""; });
    if (ai) {
      if (S.tool === "corners") S.tool = "more";
      $("aSize").value = s.ai.size; $("aTurn").value = s.ai.turn; $("aTilt").value = s.ai.tilt;
    } else if (S.tool === "more" || S.tool === "less") S.tool = "corners";
    ov.style.cursor = ai && (S.tool === "more" || S.tool === "less") ? "crosshair" : "";
    if (s) { $("sw").value = s.w; $("sd").value = s.d; $("shade").value = Math.round(s.shade * 100); $("autoP").checked = !!s.auto; $("sd").disabled = !!s.auto; $("ldepth").textContent = s.type === "Wall" ? "Height (m)" : "Length (m)"; }
    document.querySelectorAll("#tools button, #aiTap button").forEach(function (b) { b.classList.toggle("on", b.dataset.t === S.tool); });
    document.querySelectorAll("#tilepick button").forEach(function (b) { var id = mode === "photo" ? (s && s.tile && s.tile.id) : (room[target3d] && room[target3d].id); b.classList.toggle("on", b.dataset.id === id); });
  }
  function picker() {
    var q = $("tq").value.trim().toLowerCase(), list = P.filter(function (p) { return !q || (p.name + " " + p.id + " " + p.col + " " + p.colour).toLowerCase().indexOf(q) >= 0; }).slice(0, 45);
    if (picked && list.indexOf(picked) < 0) list.unshift(picked);
    $("tilepick").innerHTML = list.map(function (p) { return '<button type="button" data-id="' + p.id + '" title="' + OODS.esc(p.name + " " + p.id) + '"><img loading="lazy" src="' + OODS.esc(p.th) + '" alt="' + OODS.esc(p.name) + '"></button>'; }).join("");
    ui();
  }
  function choose(p) {
    picked = p; $("pickedName").textContent = p.name + " (" + p.id + ")";
    if (mode === "photo") { var s = cur(); if (s) { s.tile = p; render(); } }
    else { room[target3d] = p; draw3d(); }
    ui();
  }
  function draw3d() {
    if (!OODSViewer.supported()) { OODSViewer.fail($("room3d")); return; }
    if (!roomView) roomView = OODSViewer.room($("room3d"), room); else roomView.update(room);
    $("roomSum").textContent = ["floor", "wall", "ceiling"].map(function (k) { return k.charAt(0).toUpperCase() + k.slice(1) + ": " + (room[k] ? room[k].name : "plain"); }).join(" · ");
    calc();
  }
  /* ---------- how many tiles for this room ---------- */
  function tileArea(p) { var m = /(\d+)\s*x\s*(\d+)/i.exec(p.size || ""), a = m ? [+m[1], +m[2]] : (p.unit || [1200, 600]); return a[0] * a[1] / 1e6; }
  function waste() { return Math.max(0, Math.min(50, +$("cWaste").value || 0)); }
  function quantities() {
    var open = Math.max(0, +$("cOpen").value || 0), fl = room.L * room.W, wl = Math.max(0, 2 * (room.L + room.W) * room.H - open);
    return [["Floor", fl, room.floor], ["Walls", wl, room.wall], ["Ceiling", fl, room.ceiling]].map(function (r) {
      var p = r[2], bare = p ? Math.ceil(r[1] / tileArea(p) - 1e-9) : 0, n = p ? Math.ceil(r[1] * (1 + waste() / 100) / tileArea(p) - 1e-9) : 0;
      return { name: r[0], area: r[1], p: p, bare: bare, n: n };
    });
  }
  function calc() {
    if (!$("calcOut")) return;
    $("calcOut").innerHTML = '<table class="calc"><tr><th>Surface</th><th>Area</th><th>Tile</th><th>Tiles needed</th></tr>' + quantities().map(function (r) {
      return '<tr><td>' + r.name + '</td><td>' + r.area.toFixed(1) + ' m² <span>(' + Math.round(r.area * 10.7639) + ' sq ft)</span></td><td>' +
        (r.p ? OODS.esc(r.p.name) + ' <span>' + OODS.esc(r.p.size || "") + '</span>' : '<span>no tile chosen</span>') + '</td><td>' +
        (r.p ? '<strong>' + r.n + '</strong> <span>(' + r.bare + ' to cover it + ' + (r.n - r.bare) + ' extra)</span>' : '–') + '</td></tr>';
    }).join("") + '</table>';
  }
  function setMode(m) {
    mode = m; document.querySelectorAll("#modeTabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.m === m); });
    $("photoStage").style.display = m === "photo" ? "" : "none"; $("roomStage").style.display = m === "3d" ? "" : "none";
    document.querySelectorAll(".only-photo").forEach(function (x) { x.style.display = m === "photo" ? "" : "none"; });
    document.querySelectorAll(".only-3d").forEach(function (x) { x.style.display = m === "3d" ? "" : "none"; });
    if (m === "3d") { if (picked && !room.floor) room.floor = picked; draw3d(); } else if (S.photo) { fit(); overlay(); }
    ui();
  }

  $("modeTabs").onclick = function (e) { var b = e.target.closest("button"); if (b) setMode(b.dataset.m); };
  $("fileCam").onchange = $("fileUp").onchange = function () { fromFile(this.files[0]); this.value = ""; };
  $("sample").onclick = function () { var im = new Image(); im.onload = function () { setPhoto(im, SAMPLE); }; im.onerror = function () { OODS.toast("The sample room could not be loaded"); }; im.src = SAMPLE.src; };
  $("addSurf").onclick = function (e) { var b = e.target.closest("button"); if (b) addSurface(b.dataset.type); };
  $("surfList").onclick = function (e) {
    var d = e.target.closest("[data-del]"); if (d) { S.surfaces.splice(+d.dataset.del, 1); S.cur = Math.min(S.cur, S.surfaces.length - 1); ui(); render(); return; }
    var s = e.target.closest(".s"); if (s) { S.cur = +s.dataset.i; ui(); overlay(); }
  };
  $("tq").oninput = picker;
  $("tilepick").onclick = function (e) { var b = e.target.closest("button"); if (b) choose(OODS.byId(b.dataset.id)); };
  $("tools").onclick = $("aiTap").onclick = function (e) { var b = e.target.closest("button"); if (b) { S.tool = b.dataset.t; ui(); overlay(); } };
  $("aiTapLabel").textContent = TOUCH ? "Tap to" : "Click the photo to";
  /* the floor finder is a one-time download: start fetching it the moment a customer reaches for a photo, not before */
  if (AIOK) ["fileCam", "fileUp"].forEach(function (id) { $(id).addEventListener("click", function () { OODSAI.warm(); }); });
  $("brush").oninput = function () { S.brush = +this.value; };
  function num(id, key, lo, hi) { $(id).onchange = function () { var s = cur(); if (!s) return; s[key] = Math.max(lo, Math.min(hi, parseFloat(this.value) || lo)); this.value = s[key]; if (key === "w") autoFit(s); render(); }; }
  num("sw", "w", 0.3, 60); num("sd", "d", 0.2, 60);
  $("autoP").onchange = function () { var s = cur(); if (!s) return; s.auto = this.checked; autoFit(s); ui(); render(); };
  $("space").onclick = function () {
    S.pad = S.pad > 0.2 ? PAD0 : 0.4; this.textContent = S.pad > 0.2 ? "Less space around the photo" : "More space around the photo";
    if (!S.photo) return;
    sizeCanvas(); fit(); S.surfaces.forEach(function (s) { if (!s.fixed) s.pts = s.pts.map(clampPt); s.shadeCv = null; autoFit(s); }); fit(); render();
  };
  $("shade").oninput = function () { var s = cur(); if (s) { s.shade = this.value / 100; s.shadeCv = null; render(true); } };
  $("shade").onchange = function () { render(); };
  $("rot").onclick = function () { var s = cur(); if (s) { s.rot++; render(); } };
  /* the three sliders for a floor that was found automatically: tile size, direction, and how steeply the floor runs away */
  [["aSize", "size"], ["aTurn", "turn"], ["aTilt", "tilt"]].forEach(function (c) {
    $(c[0]).oninput = function () { var s = cur(); if (s && s.ai) { s.ai[c[1]] = +this.value; render(true); } };
    $(c[0]).onchange = function () { render(); };
  });
  $("byHand").onclick = function () {   // set the automatic floor aside and mark it with four corners instead
    var s = cur(); if (!s || !s.ai) return;
    s.ai = null; s.mask = null; s.maskA = null; s.shadeCv = null; s.auto = true; room_(PAD0); s.pts = guess(); s.guess = true; autoFit(s); S.tool = "corners"; ui(); render();
  };
  $("lay").onclick = function () { var s = cur(); if (s) { s.layout = s.layout === "grid" ? "brick" : "grid"; this.textContent = "Layout: " + s.layout; render(); } };
  $("grout").onclick = function () { var s = cur(); if (!s) return; var o = ["#c9c2b6", "#4a4744", null], n = ["light", "dark", "none"], i = (o.indexOf(s.grout) + 1) % 3; s.grout = o[i]; this.textContent = "Grout: " + n[i]; render(); };
  var cmp = $("compare"); function show(b) { S.before = b; render(); }
  cmp.addEventListener("pointerdown", function () { show(true); }); ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) { cmp.addEventListener(ev, function () { if (S.before) show(false); }); });
  $("save").onclick = function () {
    if (!S.photo) return;
    try { var out = document.createElement("canvas"); out.width = S.W; out.height = S.H; out.getContext("2d").drawImage(cv, -S.M, -S.M); out.toBlob(function (b) { var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "my-room-oods-ceramics.jpg"; a.click(); }, "image/jpeg", 0.9); }
    catch (e) { OODS.toast("Saving works once the site is opened from a web address"); }
  };
  $("enq").onclick = function () {
    var ids = (mode === "photo" ? S.surfaces.map(function (s) { return s.tile; }) : [room.floor, room.wall, room.ceiling]).filter(Boolean).map(function (p) { return p.id; });
    if (!ids.length) { OODS.toast("Choose a tile first"); return; } ids.forEach(OODS.addEnq);
    if (mode === "3d") {   /* send the worked-out quantities along with the enquiry */
      var notes = {}; quantities().forEach(function (r) { if (r.p) notes[r.p.id] = (notes[r.p.id] ? notes[r.p.id] + "; " : "") + r.n + " tiles for " + r.name.toLowerCase() + " (" + r.area.toFixed(1) + " m²)"; });
      Object.keys(notes).forEach(function (id) { OODS.setNote(id, notes[id] + ", incl. " + waste() + "% extra"); });
    }
  };
  ["rL", "rW", "rH"].forEach(function (id) { $(id).onchange = function () { room.L = Math.max(1, Math.min(30, +$("rL").value || 4)); room.W = Math.max(1, Math.min(30, +$("rW").value || 4)); room.H = Math.max(2, Math.min(8, +$("rH").value || 2.8)); if (roomView) roomView.inited = false; draw3d(); }; });
  $("cWaste").onchange = $("cOpen").oninput = calc;
  $("targets").onclick = function (e) { var b = e.target.closest("button"); if (!b) return; if (b.dataset.clear) { room[target3d] = null; draw3d(); ui(); return; } target3d = b.dataset.k; this.querySelectorAll("[data-k]").forEach(function (x) { x.classList.toggle("on", x === b); }); ui(); };

  var pre = OODS.byId(OODS.qs("tile")); if (pre && pre.cat === "Tiles") { picked = pre; $("pickedName").textContent = pre.name + " (" + pre.id + ")"; }
  OODS.viz = { S: S, room: room, aspect: aspect, ai: AI, auto: AIOK };   /* handy when checking the page */
  picker(); setMode(OODS.qs("mode") === "3d" ? "3d" : "photo");
})();
