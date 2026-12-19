/* OODS Ceramics — the floor finder's engine room.
   Runs in a worker, so the page stays responsive while the model works. Nothing is sent anywhere: the photo is read and
   worked on inside this browser only.
   Model: MobileSAM run by ONNX Runtime Web. Licences and credits: NOTICE.txt in this folder. */
importScripts("ort.wasm.min.js");
(function () {
  "use strict";
  var base = self.location.href.replace(/[^\/]*$/, "");
  var M = {}, wasmReady = null, bins = {};   // M[size] = { enc, dec, emb }; bins = the weights files, fetched once

  function say(o) { self.postMessage(o); }
  /* download one file, telling the page how far along it is */
  function grab(file) {
    return fetch(base + file).then(function (r) {
      if (!r.ok) throw new Error("could not load " + file + " (" + r.status + ")");
      if (!r.body || !r.body.getReader) return r.arrayBuffer().then(function (b) { say({ progress: { file: file, got: b.byteLength, done: true } }); return new Uint8Array(b); });
      var rd = r.body.getReader(), parts = [], got = 0, last = 0;
      function pump() {
        return rd.read().then(function (x) {
          if (x.done) { var out = new Uint8Array(got), o = 0; for (var i = 0; i < parts.length; i++) { out.set(parts[i], o); o += parts[i].length; } say({ progress: { file: file, got: got, done: true } }); return out; }
          parts.push(x.value); got += x.value.length;
          if (got - last > 262144) { last = got; say({ progress: { file: file, got: got } }); }
          return pump();
        });
      }
      return pump();
    });
  }
  /* The model's files are kept as base64 text (.txt), a kind of file every web host will serve. This turns one back into bytes. */
  var B64 = new Uint8Array(256);
  (function () { var abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"; for (var i = 0; i < 64; i++) B64[abc.charCodeAt(i)] = i; })();
  function unpack(t) {
    var n = t.length; while (n > 0 && (t[n - 1] === 61 || t[n - 1] === 10 || t[n - 1] === 13)) n--;      // "=" padding and line ends
    var out = new Uint8Array(Math.floor(n * 3 / 4)), o = 0, i = 0;
    for (; i + 3 < n; i += 4) { var v = B64[t[i]] << 18 | B64[t[i + 1]] << 12 | B64[t[i + 2]] << 6 | B64[t[i + 3]]; out[o++] = v >> 16; out[o++] = v >> 8 & 255; out[o++] = v & 255; }
    if (n - i === 3) { v = B64[t[i]] << 18 | B64[t[i + 1]] << 12 | B64[t[i + 2]] << 6; out[o++] = v >> 16; out[o++] = v >> 8 & 255; }
    else if (n - i === 2) { v = B64[t[i]] << 18 | B64[t[i + 1]] << 12; out[o++] = v >> 16; }
    return out;
  }
  function model(file) { return grab(file + ".txt").then(unpack); }
  function wasm() {
    if (!wasmReady) wasmReady = grab("ort-wasm-simd-threaded.wasm").then(function (bin) {
      ort.env.wasm.wasmPaths = base;
      ort.env.wasm.wasmBinary = bin;
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
    });
    return wasmReady;
  }
  /* each part of the model is a small wiring file (one per picture size) plus a weights file that every size shares */
  function weights(name) { return bins[name] || (bins[name] = model(name)); }
  function session(wiring, name, data) { return ort.InferenceSession.create(wiring, { executionProviders: ["wasm"], graphOptimizationLevel: "all", externalData: [{ path: name, data: data }] }); }
  function load(size) {
    if (M[size]) return M[size].ready;
    var m = M[size] = {};
    m.ready = wasm().then(function () { return Promise.all([model("enc" + size + ".onnx"), weights("sam-enc.bin"), model("dec" + size + ".onnx"), weights("sam-dec.bin")]); })
      .then(function (f) { return session(f[0], "sam-enc.bin", f[1]).then(function (e) { m.enc = e; return session(f[2], "sam-dec.bin", f[3]); }); })
      .then(function (d) { m.dec = d; return m; });
    m.ready.catch(function () { delete M[size]; });
    return m.ready;
  }

  var ops = {
    load: function (q) { var t = Date.now(); return load(q.size).then(function () { return { ms: Date.now() - t, threads: ort.env.wasm.numThreads }; }); },
    /* image: Float32Array, 3 x size x size, red-green-blue planes, 0..255, padded with the model's mean colour */
    encode: function (q) {
      return load(q.size).then(function (m) {
        var t = Date.now();
        return m.enc.run({ image: new ort.Tensor("float32", q.image, [1, 3, q.size, q.size]) }).then(function (r) { m.emb = r.embeddings; return { ms: Date.now() - t }; });
      });
    },
    /* coords: B x N x 2 in the model's own pixels; labels: B x N (1 = this, 0 = not this, -1 = unused) */
    decode: function (q) {
      var m = M[q.size]; if (!m || !m.emb) return Promise.reject(new Error("no picture has been read yet"));
      var t = Date.now();
      return m.dec.run({ embeddings: m.emb, point_coords: new ort.Tensor("float32", q.coords, [q.B, q.N, 2]), point_labels: new ort.Tensor("float32", q.labels, [q.B, q.N]) }).then(function (r) {
        var masks = new Float32Array(r.masks.data), iou = new Float32Array(r.iou.data);
        return { ms: Date.now() - t, masks: masks, iou: iou, m: r.masks.dims[2], _move: [masks.buffer, iou.buffer] };
      });
    },
    forget: function (q) { if (M[q.size]) M[q.size].emb = null; return Promise.resolve({}); }
  };

  self.onmessage = function (e) {
    var q = e.data, id = q.id, op = ops[q.op];
    if (!op) { say({ id: id, error: "unknown request" }); return; }
    op(q).then(function (r) { var mv = r._move || []; delete r._move; r.id = id; self.postMessage(r, mv); })
      .catch(function (err) { say({ id: id, error: String(err && err.message || err) }); });
  };
})();
