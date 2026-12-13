/* OODS Ceramics — "See it in my room": lay tiles on a photo, or build a 3D room from measurements */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var P = OODS.products.filter(function (p) { return p.cat === "Tiles"; });
  var DEF = { Floor: [4, 4], Wall: [4, 2.7], Ceiling: [4, 4], Counter: [2.4, 0.6] };
  var PAD0 = (window.innerWidth || 1000) < 700 ? 0.06 : 0.1, TOUCH = !!(window.matchMedia && window.matchMedia("(pointer:coarse)").matches);
  var S = { photo: null, W: 0, H: 0, M: 0, pad: PAD0, surfaces: [], cur: -1, tool: "corners", brush: 40, before: false, gray: null };
  var cv = $("cv"), ov = $("ov"), ctx = cv.getContext("2d"), octx = ov.getContext("2d");
  var layer = document.createElement("canvas"), imgCache = {}, picked = null, mode = "photo", room = { L: 4.8, W: 3.6, H: 2.8, floor: null, wall: null, ceiling: null }, roomView = null, target3d = "floor";

  function tileImg(p) {
    if (imgCache[p.id]) return imgCache[p.id];
    return imgCache[p.id] = new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej; im.src = p.img; });
  }
  function cur() { return S.surfaces[S.cur] || null; }

  /* ---------- photo loading ---------- */
  /* the canvases are a little larger than the photo, so a corner can sit outside the picture and still be picked up */
  function sizeCanvas() { S.M = Math.round(Math.max(S.W, S.H) * S.pad); [cv, ov, layer].forEach(function (x) { x.width = S.W + 2 * S.M; x.height = S.H + 2 * S.M; }); }
  function scale() { return ov.width / (cv.clientWidth || ov.width); }
  function clampPt(p) { var m = Math.max(0, S.M - (TOUCH ? 14 : 12) * scale()); return [Math.max(-m, Math.min(S.W + m, p[0])), Math.max(-m, Math.min(S.H + m, p[1]))]; }
  function setPhoto(img) {
    var max = 1500, sc = Math.min(1, max / Math.max(img.width, img.height));
    S.W = Math.round(img.width * sc); S.H = Math.round(img.height * sc);
    var c = document.createElement("canvas"); c.width = S.W; c.height = S.H; c.getContext("2d").drawImage(img, 0, 0, S.W, S.H); S.photo = c;
    sizeCanvas();
    try { var d = c.getContext("2d").getImageData(0, 0, S.W, S.H).data, g = new Uint8Array(S.W * S.H); for (var i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; S.gray = g; } catch (e) { S.gray = null; }
    S.surfaces = []; S.cur = -1; $("empty").style.display = "none"; cv.style.display = ov.style.display = "block";
    fit(); addSurface("Floor"); render();
  }
  function fit() { ov.style.width = cv.clientWidth + "px"; ov.style.height = cv.clientHeight + "px"; ov.style.left = cv.offsetLeft + "px"; ov.style.top = cv.offsetTop + "px"; }
  function fromFile(f) { if (!f) return; var u = URL.createObjectURL(f), im = new Image(); im.onload = function () { setPhoto(im); URL.revokeObjectURL(u); }; im.src = u; }

  /* ---------- surfaces ---------- */
  function addSurface(type) {
    if (!S.photo) { OODS.toast("Add a photo of your room first"); return; }
    var n = S.surfaces.filter(function (s) { return s.type === type; }).length + 1;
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
    var ppm = Math.min(1800 / s.w, 1800 / s.d, 380), pw = Math.max(8, Math.round(s.w * ppm)), ph = Math.max(8, Math.round(s.d * ppm));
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
    g.putImageData(id, 0, 0); return { c: c, x: x0, y: y0 };
  }
  function drawSurface(s, img, N) {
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
    var todo = S.before ? [] : S.surfaces.filter(function (s) { return s.pts.length === 4 && s.tile; });
    Promise.all(todo.map(function (s) { return tileImg(s.tile); })).then(function (imgs) {
      if (my !== token) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(S.photo, S.M, S.M);
      todo.forEach(function (s, i) { drawSurface(s, imgs[i], fast ? 10 : 26); });
      overlay();
    }).catch(function () { OODS.toast("That tile image could not be loaded"); });
  }
  function overlay() {
    octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, ov.width, ov.height); if (S.before) return;
    var sc = scale(); octx.setTransform(1, 0, 0, 1, S.M, S.M);
    octx.lineWidth = sc; octx.strokeStyle = "rgba(255,255,255,.3)"; octx.setLineDash([6 * sc, 6 * sc]); octx.strokeRect(0, 0, S.W, S.H); octx.setLineDash([]);
    S.surfaces.forEach(function (s, i) {
      if (!s.pts.length) return; var on = i === S.cur;
      octx.lineWidth = (on ? 2.5 : 1.2) * sc; octx.strokeStyle = on ? "#ffd27a" : "rgba(255,255,255,.6)";
      octx.beginPath(); s.pts.forEach(function (p, k) { k ? octx.lineTo(p[0], p[1]) : octx.moveTo(p[0], p[1]); }); if (s.pts.length === 4) octx.closePath(); octx.stroke();
      if (on && S.tool === "corners") s.pts.forEach(function (p) { octx.beginPath(); octx.arc(p[0], p[1], (TOUCH ? 12 : 9) * sc, 0, 6.3); octx.fillStyle = "#a67e45"; octx.fill(); octx.lineWidth = 2 * sc; octx.strokeStyle = "#fff"; octx.stroke(); });
    });
  }

  /* ---------- pointer work on the photo ---------- */
  var drag = -1, painting = false;
  function pos(e) { var r = ov.getBoundingClientRect(); return [(e.clientX - r.left) * ov.width / r.width - S.M, (e.clientY - r.top) * ov.height / r.height - S.M]; }
  function paint(p) {
    var s = cur(); if (!s) return;
    if (!s.mask) { s.mask = document.createElement("canvas"); s.mask.width = S.W; s.mask.height = S.H; }
    var g = s.mask.getContext("2d"); g.globalCompositeOperation = S.tool === "erase" ? "source-over" : "destination-out";
    g.fillStyle = "#000"; g.beginPath(); g.arc(p[0], p[1], S.brush * scale() / 2, 0, 6.3); g.fill();
  }
  ov.addEventListener("pointerdown", function (e) {
    var s = cur(); if (!s) return; var p = pos(e); ov.setPointerCapture(e.pointerId);
    if (S.tool !== "corners") { painting = true; paint(p); render(true); return; }
    if (s.pts.length < 4) { s.pts.push(clampPt(p)); if (s.pts.length === 4) { s.pts = sortPts(s.pts); s.shadeCv = null; autoFit(s); if (!s.tile) OODS.toast("Now choose a tile"); } ui(); render(); return; }
    var best = 1e9; drag = -1; s.pts.forEach(function (q, i) { var d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < best) { best = d; drag = i; } });
    if (best > 46 * scale()) drag = -1;
  });
  ov.addEventListener("pointermove", function (e) {
    var s = cur(); if (!s) return; var p = pos(e);
    if (painting) { paint(p); render(true); }
    else if (drag >= 0) { s.pts[drag] = clampPt(p); s.shadeCv = null; autoFit(s); render(true); }
  });
  function up() { if (painting || drag >= 0) { painting = false; drag = -1; render(); } }
  ov.addEventListener("pointerup", up); ov.addEventListener("pointercancel", up);
  window.addEventListener("resize", function () { if (S.photo) { fit(); overlay(); } });

  /* ---------- side panel ---------- */
  function ui() {
    var s = cur();
    $("surfList").innerHTML = S.surfaces.map(function (x, i) { return '<div class="s' + (i === S.cur ? " on" : "") + '" data-i="' + i + '"><span>' + OODS.esc(x.label) + (x.tile ? " · " + OODS.esc(x.tile.name) : "") + '</span><button type="button" data-del="' + i + '" title="Remove">&times;</button></div>'; }).join("");
    $("help").textContent = !S.photo ? "Start with a photo of your room." : !s ? "Add a surface." : s.pts.length < 4 ? "Tap the 4 corners of the " + s.type.toLowerCase() + " on the photo (" + s.pts.length + " of 4)." : !s.tile ? "Choose a tile from the list." : "Drag the corners to fine-tune. A corner can sit outside the photo when the surface runs past the edge of the picture.";
    $("adj").style.display = s && s.pts.length === 4 ? "" : "none";
    if (s) { $("sw").value = s.w; $("sd").value = s.d; $("shade").value = Math.round(s.shade * 100); $("autoP").checked = !!s.auto; $("sd").disabled = !!s.auto; $("ldepth").textContent = s.type === "Wall" ? "Height (m)" : "Length (m)"; }
    document.querySelectorAll("#tools button").forEach(function (b) { b.classList.toggle("on", b.dataset.t === S.tool); });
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
  $("sample").onclick = function () { var r = OODS.products.filter(function (p) { return p.room; })[3]; if (!r) return; var im = new Image(); im.onload = function () { setPhoto(im); }; im.src = r.room; };
  $("addSurf").onclick = function (e) { var b = e.target.closest("button"); if (b) addSurface(b.dataset.type); };
  $("surfList").onclick = function (e) {
    var d = e.target.closest("[data-del]"); if (d) { S.surfaces.splice(+d.dataset.del, 1); S.cur = Math.min(S.cur, S.surfaces.length - 1); ui(); render(); return; }
    var s = e.target.closest(".s"); if (s) { S.cur = +s.dataset.i; ui(); overlay(); }
  };
  $("tq").oninput = picker;
  $("tilepick").onclick = function (e) { var b = e.target.closest("button"); if (b) choose(OODS.byId(b.dataset.id)); };
  $("tools").onclick = function (e) { var b = e.target.closest("button"); if (b) { S.tool = b.dataset.t; ui(); overlay(); } };
  $("brush").oninput = function () { S.brush = +this.value; };
  function num(id, key, lo, hi) { $(id).onchange = function () { var s = cur(); if (!s) return; s[key] = Math.max(lo, Math.min(hi, parseFloat(this.value) || lo)); this.value = s[key]; if (key === "w") autoFit(s); render(); }; }
  num("sw", "w", 0.3, 60); num("sd", "d", 0.2, 60);
  $("autoP").onchange = function () { var s = cur(); if (!s) return; s.auto = this.checked; autoFit(s); ui(); render(); };
  $("space").onclick = function () {
    S.pad = S.pad > 0.2 ? PAD0 : 0.4; this.textContent = S.pad > 0.2 ? "Less space around the photo" : "More space around the photo";
    if (!S.photo) return;
    sizeCanvas(); fit(); S.surfaces.forEach(function (s) { s.pts = s.pts.map(clampPt); s.shadeCv = null; autoFit(s); }); fit(); render();
  };
  $("shade").oninput = function () { var s = cur(); if (s) { s.shade = this.value / 100; s.shadeCv = null; render(true); } };
  $("shade").onchange = function () { render(); };
  $("rot").onclick = function () { var s = cur(); if (s) { s.rot++; render(); } };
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
  OODS.viz = { S: S, room: room, aspect: aspect };   /* handy when checking the page */
  picker(); setMode(OODS.qs("mode") === "3d" ? "3d" : "photo");
})();
