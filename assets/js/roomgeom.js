/* OODS Ceramics — reading a room photo's perspective.
   Plain geometry, no outside code: finds the straight edges in the picture (walls, cabinets, door frames, existing
   joints), works out which way the camera was pointing from the way those edges converge, and from that where a flat
   floor lies in the picture. Used by "See it in my room" so that tile joints run true to the room.
   Works in a browser (window.OODSGeom) and under Node (module.exports), so it can be checked outside a page. */
(function (root) {
  "use strict";
  var G = {}, PI = Math.PI, RAD = PI / 180;

  /* ---------- 1. straight edges ----------
     gray: Uint8Array of w*h brightness values (a small copy of the photo, long side about 640).
     Returns segments {x1,y1,x2,y2,len} in that small copy's pixels.
     Method: neighbouring pixels whose edge runs the same way are gathered into a strip; long, thin, straight strips are kept. */
  G.segments = function (gray, w, h, opt) {
    opt = opt || {};
    var n = w * h, minLen = opt.minLen || Math.max(14, 0.035 * Math.max(w, h)), TAU = (opt.tol || 22.5) * RAD, RHO = opt.rho || 5.2;
    var i, x, y, b = new Float32Array(n), t = new Float32Array(n);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = y * w + x; t[i] = (gray[y * w + (x > 0 ? x - 1 : 0)] + 2 * gray[i] + gray[y * w + (x < w - 1 ? x + 1 : x)]) * 0.25; }   // a light blur, across
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = y * w + x; b[i] = (t[(y > 0 ? y - 1 : 0) * w + x] + 2 * t[i] + t[(y < h - 1 ? y + 1 : y) * w + x]) * 0.25; }                 // and down
    var mag = new Float32Array(n), ang = new Float32Array(n), order = [];
    for (y = 0; y < h - 1; y++) for (x = 0; x < w - 1; x++) {
      i = y * w + x;
      var a = b[i], c = b[i + 1], d = b[i + w], e = b[i + w + 1], gx = (c + e - a - d) * 0.5, gy = (d + e - a - c) * 0.5, m = Math.sqrt(gx * gx + gy * gy);
      mag[i] = m; if (m > RHO) { ang[i] = Math.atan2(gx, -gy); order.push(i); }
    }
    order.sort(function (p, q) { return mag[q] - mag[p]; });   // strongest edges seed first
    var used = new Uint8Array(n), stack = new Int32Array(n), reg = new Int32Array(n), out = [], NB = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
    for (var s = 0; s < order.length; s++) {
      var seed = order[s]; if (used[seed]) continue;
      var cnt = 0, sp = 0, sx = Math.cos(ang[seed]), sy = Math.sin(ang[seed]), ra = ang[seed];
      used[seed] = 1; stack[sp++] = seed; reg[cnt++] = seed;
      while (sp) {
        var p = stack[--sp], px = p % w;
        for (var k = 0; k < 8; k++) {
          var q = p + NB[k]; if (q < 0 || q >= n || used[q] || mag[q] <= RHO) continue;
          var qx = q % w; if (qx - px > 1 || px - qx > 1) continue;
          var df = ang[q] - ra; if (df > PI) df -= 2 * PI; else if (df < -PI) df += 2 * PI; if (df > TAU || df < -TAU) continue;
          used[q] = 1; stack[sp++] = q; reg[cnt++] = q; sx += Math.cos(ang[q]); sy += Math.sin(ang[q]); ra = Math.atan2(sy, sx);
        }
      }
      if (cnt < minLen * 0.8) continue;
      var sm = 0, cx = 0, cy = 0, j, pi_, wt;
      for (j = 0; j < cnt; j++) { pi_ = reg[j]; wt = mag[pi_]; sm += wt; cx += wt * (pi_ % w); cy += wt * ((pi_ / w) | 0); }
      cx /= sm; cy /= sm;
      var ixx = 0, iyy = 0, ixy = 0, ddx, ddy;
      for (j = 0; j < cnt; j++) { pi_ = reg[j]; wt = mag[pi_]; ddx = (pi_ % w) - cx; ddy = ((pi_ / w) | 0) - cy; ixx += wt * ddy * ddy; iyy += wt * ddx * ddx; ixy -= wt * ddx * ddy; }
      ixx /= sm; iyy /= sm; ixy /= sm;
      var lam = 0.5 * (ixx + iyy - Math.sqrt((ixx - iyy) * (ixx - iyy) + 4 * ixy * ixy));   // spread across the strip (smallest), squared
      var th = Math.abs(ixx) > Math.abs(iyy) ? Math.atan2(lam - ixx, ixy) : Math.atan2(ixy, lam - iyy), ux = Math.cos(th), uy = Math.sin(th);
      var lo = 1e9, hi = -1e9, wlo = 1e9, whi = -1e9, l, ww;
      for (j = 0; j < cnt; j++) { pi_ = reg[j]; ddx = (pi_ % w) - cx; ddy = ((pi_ / w) | 0) - cy; l = ddx * ux + ddy * uy; ww = -ddx * uy + ddy * ux; if (l < lo) lo = l; if (l > hi) hi = l; if (ww < wlo) wlo = ww; if (ww > whi) whi = ww; }
      var len = hi - lo, wid = whi - wlo + 1;
      if (len < minLen || lam > 2.2 || wid > 4 + 0.02 * len || cnt < 0.55 * len) continue;       // too short, bent, fat or broken
      out.push({ x1: cx + lo * ux + 0.5, y1: cy + lo * uy + 0.5, x2: cx + hi * ux + 0.5, y2: cy + hi * uy + 0.5, len: len });
    }
    return out;
  };

  /* ---------- 2. which way the camera points ----------
     Rooms are built of three sets of parallel edges: upright ones and two level ones at right angles. In a photo each set
     heads for its own vanishing point, and the three points together fix the camera's tilt, lean, turn and zoom.
     We try camera settings over a grid and keep the one that the most edge length agrees with, then polish it.
     Angles in degrees: pitch = tilted down, roll = leaning, yaw = turned (0..90, a room looks the same every quarter turn);
     f = focal length as a share of the picture's long side (an ordinary phone camera is about 0.75).
     opt.floor: points [[x, y], ...] known to be floor (the top edge of the floor found in the picture). A floor can only be
     seen below the horizon, so any camera that would put those points on or above it is ruled out. */
  function axes(pitch, roll, yaw) {
    var cp = Math.cos(pitch * RAD), sp = Math.sin(pitch * RAD), cr = Math.cos(roll * RAD), sr = Math.sin(roll * RAD), cy = Math.cos(yaw * RAD), sy = Math.sin(yaw * RAD);
    /* camera = Rz(roll) * Rx(pitch) * Ry(yaw) * world; world: x right, y down, z ahead */
    var a = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];                                    // Ry
    var bM = [[1, 0, 0], [0, cp, -sp], [0, sp, cp]], cM = [[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]];
    function mul(A, B) { var R = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) R[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]; return R; }
    return mul(cM, mul(bM, a));
  }
  G.axes = axes;

  G.frame = function (segs, w, h, opt) {
    opt = opt || {};
    var D = Math.max(w, h), cx = w / 2, cy = h / 2, N = Math.min(segs.length, opt.maxSegs || 320), i, k;
    var S = segs.slice().sort(function (a, b) { return b.len - a.len; }).slice(0, N);
    var mx = new Float64Array(N), my = new Float64Array(N), ux = new Float64Array(N), uy = new Float64Array(N), L = new Float64Array(N), total = 0;
    for (i = 0; i < N; i++) {
      var s = S[i], dx = s.x2 - s.x1, dy = s.y2 - s.y1, l = Math.hypot(dx, dy) || 1;
      mx[i] = (s.x1 + s.x2) / 2 - cx; my[i] = (s.y1 + s.y2) / 2 - cy; ux[i] = dx / l; uy[i] = dy / l; L[i] = Math.min(l, 0.35 * D); total += L[i];
    }
    var TOL = Math.sin((opt.tol || 2.5) * RAD), f0 = opt.f0 || 0.75, fKnown = !!opt.fKnown;
    /* how much edge length points at one vanishing point (x, y, z = homogeneous, centred on the picture) */
    function support(vx, vy, vz, into) {
      var sum = 0;
      for (var i = 0; i < N; i++) {
        var ax = vx - mx[i] * vz, ay = vy - my[i] * vz, n = Math.sqrt(ax * ax + ay * ay), sn = n > 1e-9 ? Math.abs(ux[i] * ay - uy[i] * ax) / n : 1, v = sn < TOL ? L[i] * (1 - sn / TOL) : 0;
        if (into) into[i] = v; sum += v;
      }
      return sum;
    }
    var wv = new Float64Array(N), w1 = new Float64Array(N), w2 = new Float64Array(N), FL = opt.floor || [], LOW = Math.sin(2.5 * RAD);
    function floorOk(pitch, roll, fr) {      // are the known floor points below the horizon, with a little to spare?
      if (!FL.length) return true;
      var R = axes(pitch, roll, 0), f = fr * D, bad = 0;
      for (var i = 0; i < FL.length; i++) { var a = (FL[i][0] - cx) / f, b = (FL[i][1] - cy) / f, down = R[0][1] * a + R[1][1] * b + R[2][1]; if (down / Math.sqrt(a * a + b * b + 1) < LOW) bad++; }
      return bad <= 0.08 * FL.length;
    }
    function score(pitch, roll, yaw, fr, detail) {
      var R = axes(pitch, roll, yaw), f = fr * D;
      support(f * R[0][1], f * R[1][1], R[2][1], wv); support(f * R[0][0], f * R[1][0], R[2][0], w1); support(f * R[0][2], f * R[1][2], R[2][2], w2);
      var sv = 0, s1 = 0, s2 = 0;
      for (var i = 0; i < N; i++) { var a = wv[i], b = w1[i], c = w2[i]; if (a >= b && a >= c) sv += a; else if (b >= c) s1 += b; else s2 += c; }
      /* gentle preferences when the edges alone cannot decide: a level camera, an ordinary lens */
      var prior = Math.exp(-roll * roll / (2 * 36)) * Math.exp(-Math.pow(Math.log(fr / f0), 2) / (2 * (fKnown ? 0.0025 : 0.16)));
      var val = (sv + s1 + s2 + 0.6 * Math.min(sv, s1 + s2)) * (0.75 + 0.25 * prior);   // upright edges and level edges should both be explained
      return detail ? { val: val, sv: sv, s1: s1, s2: s2 } : val;
    }
    var best = { val: -1 }, fs = fKnown ? [f0] : [0.5, 0.62, 0.75, 0.9, 1.1, 1.35], rolls = [-6, -3, 0, 3, 6], p, r, yv, fi, v;
    for (fi = 0; fi < fs.length; fi++) for (r = 0; r < rolls.length; r++) for (p = -12; p <= 84; p += 3) {
      if (!floorOk(p, rolls[r], fs[fi])) continue;
      for (yv = 0; yv < 90; yv += 3) { v = score(p, rolls[r], yv, fs[fi]); if (v > best.val) best = { val: v, pitch: p, roll: rolls[r], yaw: yv, f: fs[fi] }; }
    }
    if (best.val < 0) return null;                                                          // no camera fits the floor that was found
    var step = [1.5, 1.5, 1.5, 1.08];
    for (var it = 0; it < 28; it++) {                                                       // polish: try a small move each way, keep what helps
      var moved = false, cand = [[step[0], 0, 0, 1], [-step[0], 0, 0, 1], [0, step[1], 0, 1], [0, -step[1], 0, 1], [0, 0, step[2], 1], [0, 0, -step[2], 1]];
      if (!fKnown) cand.push([0, 0, 0, step[3]], [0, 0, 0, 1 / step[3]]);
      for (k = 0; k < cand.length; k++) {
        var c = cand[k], np = Math.max(-20, Math.min(88, best.pitch + c[0])), nr = Math.max(-12, Math.min(12, best.roll + c[1])), ny = best.yaw + c[2], nf = Math.max(0.35, Math.min(2, best.f * c[3]));
        if (!floorOk(np, nr, nf)) continue;
        v = score(np, nr, ny, nf); if (v > best.val * 1.0005) { best = { val: v, pitch: np, roll: nr, yaw: ny, f: nf }; moved = true; }
      }
      if (!moved) { step[0] /= 2; step[1] /= 2; step[2] /= 2; step[3] = 1 + (step[3] - 1) / 2; if (step[0] < 0.1) break; }
    }
    best.yaw = ((best.yaw % 90) + 90) % 90;
    var d = score(best.pitch, best.roll, best.yaw, best.f, true);
    best.up = d.sv / (total || 1); best.level = (d.s1 + d.s2) / (total || 1); best.level1 = d.s1 / (total || 1); best.level2 = d.s2 / (total || 1);
    best.used = N; best.length = total / D;
    /* trust: enough edges overall, and the level edges (the ones that matter for a floor) well explained */
    best.sure = N >= 12 && best.length > 2.5 && best.level > 0.16 && (best.up > 0.05 || best.level1 > 0.08 && best.level2 > 0.08);
    return best;
  };

  /* ---------- 3. from camera to floor ----------
     A camera: {pitch, roll, yaw, f} for a picture W x H, held `height` metres above the floor.
     toPhoto(cam)(X, Z) -> [x, y, depth] for the floor point X metres to the right and Z metres ahead of the spot under the
     camera, measured along the room's own directions when `turned` is true, along the camera's when false. */
  G.camera = function (fr, W, H, height) {
    var D = Math.max(W, H), f = fr.f * D, cx = W / 2, cy = H / 2, hgt = height || 1.5;
    var R = axes(fr.pitch, fr.roll, 0), Rt = axes(fr.pitch, fr.roll, fr.yaw);
    function proj(R_, X, Z) { var x = R_[0][0] * X + R_[0][1] * hgt + R_[0][2] * Z, y = R_[1][0] * X + R_[1][1] * hgt + R_[1][2] * Z, z = R_[2][0] * X + R_[2][1] * hgt + R_[2][2] * Z; return [cx + f * x / z, cy + f * y / z, z]; }
    return {
      f: f, height: hgt,
      toPhoto: function (X, Z, turned) { return proj(turned ? Rt : R, X, Z); },
      /* the floor point seen at photo pixel (x, y), in camera-aligned metres; null above the horizon */
      toFloor: function (x, y) {
        var a = (x - cx) / f, b = (y - cy) / f, dx = R[0][0] * a + R[1][0] * b + R[2][0], dy = R[0][1] * a + R[1][1] * b + R[2][1], dz = R[0][2] * a + R[1][2] * b + R[2][2];
        if (dy < 1e-6) return null; var t = hgt / dy; return [t * dx, t * dz];
      },
      horizonY: function (x) { var a = proj(R, -1e6, 1e7), b = proj(R, 1e6, 1e7); return a[1] + (b[1] - a[1]) * ((x - a[0]) / ((b[0] - a[0]) || 1)); }
    };
  };

  /* The floor as the tile engine wants it: a rectangle lying on the floor, squared up to the camera, big enough to cover every
     floor pixel, with its four corners in the photo (top-left, top-right, bottom-right, bottom-left; the near ones usually fall
     outside the picture), its real size in metres, and how far the room's own directions are turned inside it.
     inFloor(x, y) says whether photo pixel (x, y) is floor. */
  G.floorQuad = function (fr, W, H, inFloor, height, far) {
    var cam = G.camera(fr, W, H, height), FAR = far || 14, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, n = 0, step = Math.max(4, Math.round(Math.max(W, H) / 110));
    for (var y = 0; y < H; y += step) for (var x = 0; x < W; x += step) {
      if (!inFloor(x, y)) continue;
      var p = cam.toFloor(x, y); if (!p) continue;
      var dist = Math.hypot(p[0], p[1]); if (dist > FAR) { p[0] *= FAR / dist; p[1] *= FAR / dist; }   // floor near the horizon would stretch for ever
      if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; n++;
    }
    if (n < 6 || !(x1 - x0 > 0.05) || !(z1 - z0 > 0.05)) return null;
    var padX = 0.04 * (x1 - x0) + 0.1, padZ = 0.04 * (z1 - z0) + 0.1; x0 -= padX; x1 += padX; z0 -= padZ; z1 += padZ;
    /* every corner must be in front of the camera for the picture of the rectangle to make sense */
    var zmin = -cam.height * Math.tan(Math.min(89, Math.max(0, fr.pitch)) * RAD) + 0.15;
    function ok(X, Z) { return cam.toPhoto(X, Z, false)[2] > 0.12; }
    for (var guard = 0; guard < 60 && !(ok(x0, z0) && ok(x1, z0)); guard++) z0 += 0.05 * Math.max(1, Math.abs(z0));
    if (z0 < zmin && fr.roll === 0) z0 = zmin;
    if (!(z1 - z0 > 0.05)) return null;
    var c = [cam.toPhoto(x0, z1, false), cam.toPhoto(x1, z1, false), cam.toPhoto(x1, z0, false), cam.toPhoto(x0, z0, false)];
    return { pts: c.map(function (q) { return [q[0], q[1]]; }), w: x1 - x0, d: z1 - z0, turn: fr.yaw, x0: x0, z0: z0, x1: x1, z1: z1, cam: cam };
  };

  /* a sensible camera when the edges tell too little: level, ordinary lens, tilted down just enough for the floor seen.
     floorTop = how far down the picture the highest floor is (pixels). */
  G.fallback = function (W, H, floorTop) {
    var D = Math.max(W, H), f = 0.75, top = floorTop == null ? 0.55 * H : floorTop;
    /* put the horizon a little above the highest floor seen, and never below the middle of the picture */
    var hor = Math.min(top - 0.12 * H, 0.5 * H), pitch = Math.atan((H / 2 - hor) / (f * D)) / RAD;
    return { pitch: Math.max(0, Math.min(80, pitch)), roll: 0, yaw: 0, f: f, sure: false, guessed: true };
  };

  if (typeof module !== "undefined" && module.exports) module.exports = G; else root.OODSGeom = G;
})(typeof window !== "undefined" ? window : this);
