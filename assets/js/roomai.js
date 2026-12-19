/* OODS Ceramics — the floor finder.
   Given a room photo it says which pixels are floor, and answers "what did the customer just tap on?".
   The model (in assets/ai/) runs inside the customer's own browser: there is no service behind it, so it costs nothing
   to run however many people use it, and a customer's photo never leaves their device.
   Where the browser cannot run it (very old browsers, or the site opened as a file) OODSAI.supported() is false and the
   page falls back to marking the floor by hand. */
(function () {
  "use strict";
  var here = (document.currentScript && document.currentScript.src) || "", BASE = here.replace(/js\/[^\/]*$/, "ai/");
  var MEAN = [123.675, 116.28, 103.53];
  /* file sizes, used only to show how far the one-time download has got */
  var BYTES = { "ort-wasm-simd-threaded.wasm": 14848852, "sam-enc.bin.txt": 9291704, "sam-dec.bin.txt": 5429932, "enc512.onnx.txt": 529756, "dec512.onnx.txt": 415208 };
  var workers = {}, seq = 0, waiting = {}, listeners = [], got = {}, broken = null;

  function supported() {
    return !broken && /^https?:/.test(location.protocol) && typeof Worker !== "undefined" && typeof WebAssembly === "object" && !!window.fetch && !!window.Float32Array;
  }
  /* one engine per picture size, so the quick one stays free to answer taps while the sharper one is still working */
  function start(size) {
    if (workers[size]) return workers[size];
    var worker = workers[size] = new Worker(BASE + "worker.js");
    worker.onmessage = function (e) {
      var d = e.data;
      if (d.progress) { if (size !== 512) return; got[d.progress.file] = d.progress.got; var a = 0, b = 0; Object.keys(BYTES).forEach(function (k) { b += BYTES[k]; a += Math.min(BYTES[k], got[k] || 0); }); listeners.forEach(function (f) { f(Math.min(1, a / b)); }); return; }
      var w = waiting[d.id]; if (!w) return; delete waiting[d.id];
      if (d.error) w.rej(new Error(d.error)); else w.res(d);
    };
    worker.onerror = function (e) {   // the engine could not start at all: tell everyone waiting on it, and stop offering it
      if (size === 512) broken = (e && e.message) || "the floor finder could not start";
      Object.keys(waiting).forEach(function (k) { if (waiting[k].size === size) { waiting[k].rej(new Error((e && e.message) || "the floor finder could not start")); delete waiting[k]; } });
    };
    return worker;
  }
  function ask(msg, move) {
    var worker = start(msg.size);
    return new Promise(function (res, rej) { var id = ++seq; waiting[id] = { res: res, rej: rej, size: msg.size }; msg.id = id; worker.postMessage(msg, move || []); });
  }

  /* the photo as the model wants it: long side S, red/green/blue planes, padded with the model's mean colour */
  function prepare(photo, S) {
    var W = photo.width, H = photo.height, k = S / Math.max(W, H), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    var c = document.createElement("canvas"); c.width = w; c.height = h;
    var g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(photo, 0, 0, w, h);
    var px = g.getImageData(0, 0, w, h).data, n = S * S, out = new Float32Array(3 * n), x, y, i, j;
    for (i = 0; i < n; i++) { out[i] = MEAN[0]; out[n + i] = MEAN[1]; out[2 * n + i] = MEAN[2]; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = y * S + x; j = (y * w + x) * 4; out[i] = px[j]; out[n + i] = px[j + 1]; out[2 * n + i] = px[j + 2]; }
    return { data: out, k: k, w: w, h: h };
  }

  /* Look at a photo (a canvas). Resolves to a "room" that can find the floor and answer taps.
     status(text, share) is called as things move along; share is 0..1 during the one-time download, else null. */
  function look(photo, status, size) {
    var S = size || 512, W = photo.width, H = photo.height, t0 = Date.now(), room = { W: W, H: H, S: S, ms: {} };
    status = status || function () { };
    var onProgress = function (p) { if (p < 1) status("download", p); };
    listeners.push(onProgress);
    function done() { var i = listeners.indexOf(onProgress); if (i >= 0) listeners.splice(i, 1); }
    status("start", null);
    return ask({ op: "load", size: S }).then(function (r) {
      room.ms.load = Date.now() - t0; room.threads = r.threads; status("looking", null);
      var p = prepare(photo, S); room.k = p.k; room.w = p.w; room.h = p.h;
      return ask({ op: "encode", size: S, image: p.data }, [p.data.buffer]);
    }).then(function (r) {
      room.ms.encode = r.ms; done();
      /* masks come back at a quarter of the model's size; (mw, mh) is the part of that which is the photo, not padding */
      room.m = S / 4; room.mw = Math.max(1, Math.round(room.w / 4)); room.mh = Math.max(1, Math.round(room.h / 4));
      room.decode = function (prompts) {   // prompts: [[ [x, y, label], ... ], ...] in photo pixels
        var B = prompts.length, N = 1, i, j; for (i = 0; i < B; i++) N = Math.max(N, prompts[i].length + 1);
        var co = new Float32Array(B * N * 2), la = new Float32Array(B * N); for (i = 0; i < la.length; i++) la[i] = -1;
        for (i = 0; i < B; i++) for (j = 0; j < prompts[i].length; j++) { co[(i * N + j) * 2] = prompts[i][j][0] * room.k; co[(i * N + j) * 2 + 1] = prompts[i][j][1] * room.k; la[i * N + j] = prompts[i][j][2]; }
        return ask({ op: "decode", size: S, coords: co, labels: la, B: B, N: N }, [co.buffer, la.buffer]);
      };
      /* one mask out of a decode result, cut down to the photo's part: Float32Array mw*mh of scores (>0 = inside) */
      room.cut = function (res, b, j) {
        var m = res.m, o = new Float32Array(room.mw * room.mh), src = (b * 4 + j) * m * m;
        for (var y = 0; y < room.mh; y++) o.set(res.masks.subarray(src + y * m, src + y * m + room.mw), y * room.mw);
        return o;
      };
      room.floor = function () { return findFloor(room); };
      room.at = function (x, y, want) { return tap(room, x, y, want); };
      return room;
    }, function (err) { done(); throw err; });
  }

  /* drop specks: small separate patches of a region (a glint on a cabinet, a scrap of wall) are not worth tiling */
  function tidy(score, mw, mh) {
    var n = mw * mh, lab = new Int32Array(n), stack = new Int32Array(n), sizes = [0], cur = 0, i, p, sp, biggest = 0;
    for (i = 0; i < n; i++) {
      if (score[i] <= 0 || lab[i]) continue;
      cur++; sp = 0; stack[sp++] = i; lab[i] = cur; var c = 0;
      while (sp) {
        p = stack[--sp]; c++; var x = p % mw;
        if (x > 0 && score[p - 1] > 0 && !lab[p - 1]) { lab[p - 1] = cur; stack[sp++] = p - 1; }
        if (x < mw - 1 && score[p + 1] > 0 && !lab[p + 1]) { lab[p + 1] = cur; stack[sp++] = p + 1; }
        if (p >= mw && score[p - mw] > 0 && !lab[p - mw]) { lab[p - mw] = cur; stack[sp++] = p - mw; }
        if (p < n - mw && score[p + mw] > 0 && !lab[p + mw]) { lab[p + mw] = cur; stack[sp++] = p + mw; }
      }
      sizes.push(c); if (c > biggest) biggest = c;
    }
    var least = Math.max(4, Math.min(0.02 * biggest, 0.003 * n));
    for (i = 0; i < n; i++) if (lab[i] && sizes[lab[i]] < least) score[i] = -6;
    return score;
  }

  /* Which part of the picture is the floor? Ask the model about a spread of points low in the picture; the floor is the
     large region that most of them agree on, that reaches the bottom edge and stays clear of the top. */
  function findFloor(room) {
    var W = room.W, H = room.H, pts = [], rows = [[0.60, [0.25, 0.5, 0.75]], [0.76, [0.12, 0.37, 0.63, 0.88]], [0.92, [0.1, 0.3, 0.5, 0.7, 0.9]]];
    rows.forEach(function (r) { r[1].forEach(function (fx) { pts.push([fx * W, r[0] * H]); }); });
    return room.decode(pts.map(function (p) { return [[p[0], p[1], 1]]; })).then(function (res) {
      var mw = room.mw, mh = room.mh, m = res.m, n = pts.length, best = null, cand = [], b, j, x, y, i;
      var py = pts.map(function (p) { return Math.min(mh - 1, Math.floor(p[1] / H * mh)); }), px = pts.map(function (p) { return Math.min(mw - 1, Math.floor(p[0] / W * mw)); });
      var y0 = Math.floor(mh * 0.96), y1 = Math.max(1, Math.floor(mh * 0.1));
      for (b = 0; b < n; b++) for (j = 1; j < 4; j++) {            // row 0 is for several points at once; 1..3 = small, medium, large
        var src = (b * 4 + j) * m * m, area = 0, bottom = 0, top = 0, votes = 0;
        for (y = 0; y < mh; y++) { var row = src + y * m, c = 0; for (x = 0; x < mw; x++) if (res.masks[row + x] > 0) c++; area += c; if (y >= y0) bottom += c; if (y < y1) top += c; }
        for (i = 0; i < n; i++) if (res.masks[src + py[i] * m + px[i]] > 0) votes++;
        area /= mw * mh; bottom /= mw * (mh - y0); top /= mw * y1;
        var q = res.iou[b * 4 + j], sc = q * (0.4 + 0.6 * votes / n) * (0.3 + 0.7 * bottom) * (1 - top) * Math.min(1, area / 0.12);
        var one = { b: b, j: j, score: sc, conf: q, area: area, votes: votes, bottom: bottom, top: top };
        cand.push(one); if (!best || sc > best.score) best = one;
      }
      var out = { conf: best.conf, area: best.area, votes: best.votes, share: best.votes / n, point: pts[best.b], ms: res.ms };
      /* how many of the other answers describe the same region: a second opinion on how far to trust it */
      var main = room.cut(res, best.b, best.j), used = 1, seen = {};
      seen[best.b] = 1;
      cand.sort(function (a, c) { return c.score - a.score; });
      for (i = 0; i < cand.length; i++) {
        var cnd = cand[i]; if (seen[cnd.b] || cnd.conf < 0.8) continue;
        var other = room.cut(res, cnd.b, cnd.j), inter = 0, uni = 0;
        for (x = 0; x < other.length; x++) { var a1 = main[x] > 0, a2 = other[x] > 0; if (a1 && a2) inter++; if (a1 || a2) uni++; }
        if (uni && inter / uni >= 0.8) used++; seen[cnd.b] = 1;
      }
      out.score = tidy(main, mw, mh); out.agree = used;
      /* is this believable as a floor? a clear answer, a decent size, reaching the bottom of the picture */
      out.sure = best.conf >= 0.82 && best.area >= 0.05 && best.area <= 0.97 && out.share >= 0.25 && best.bottom > 0.15;
      return out;
    });
  }

  /* What did the customer tap on? want = "more" (a part of the floor we missed) or "less" (a thing that is not floor). */
  function tap(room, x, y, want) {
    return room.decode([[[x, y, 1]]]).then(function (res) {
      var mw = room.mw, mh = room.mh, m = res.m, best = -1, bj = 1, j, k, areas = [0, 0, 0, 0];
      for (j = 1; j < 4; j++) { var src = j * m * m, a = 0; for (var yy = 0; yy < mh; yy++) for (var xx = 0; xx < mw; xx++) if (res.masks[src + yy * m + xx] > 0) a++; areas[j] = a / (mw * mh); }
      for (j = 1; j < 4; j++) {
        k = res.iou[j];
        if (want === "less" && areas[j] > 0.45) k -= 0.25;      // taking away half the picture is rarely what a tap on a chair means
        if (want === "more" && areas[j] < 0.004) k -= 0.2;      // nor is adding a speck
        if (k > best) { best = k; bj = j; }
      }
      var sc = room.cut(res, 0, bj);
      return { score: want === "more" ? tidy(sc, mw, mh) : sc, conf: res.iou[bj], area: areas[bj], ms: res.ms };
    });
  }

  /* fetch and start the engine ahead of the first photo; harmless to call again */
  function warm() { if (supported()) ask({ op: "load", size: 512 }).catch(function () { }); }

  window.OODSAI = { supported: supported, look: look, warm: warm, tidy: tidy, base: BASE, why: function () { return broken; } };
})();
