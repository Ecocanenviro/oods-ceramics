/* OODS Ceramics — shared site code. Products come from data/products.js, settings from data/site-config.js */
(function () {
  var C = window.OODS_CONFIG || {};
  var ALL = window.OODS_PRODUCTS || [];
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var O = window.OODS = {
    cfg: C, all: ALL, esc: esc,
    products: ALL.filter(function (p) { return !p.hidden; }),
    byId: function (id) { for (var i = 0; i < ALL.length; i++) if (ALL[i].id === id) return ALL[i]; return null; },
    qs: function (k) { return new URLSearchParams(location.search).get(k); },
    uniq: function (key) { var s = {}; O.products.forEach(function (p) { if (p[key]) s[p[key]] = (s[p[key]] || 0) + 1; }); return Object.keys(s).sort().map(function (k) { return [k, s[k]]; }); },
    // enquiry list (kept in this browser only)
    enq: function () { try { return JSON.parse(localStorage.getItem("oods_enquiry") || "[]"); } catch (e) { return []; } },
    setEnq: function (a) { try { localStorage.setItem("oods_enquiry", JSON.stringify(a)); } catch (e) { } O.badge(); },
    addEnq: function (id) { var a = O.enq(); if (a.indexOf(id) < 0) a.push(id); O.setEnq(a); O.toast("Added to your enquiry list"); },
    delEnq: function (id) { O.setEnq(O.enq().filter(function (x) { return x !== id; })); O.setNote(id, ""); },
    notes: function () { try { return JSON.parse(localStorage.getItem("oods_enquiry_notes") || "{}"); } catch (e) { return {}; } },
    setNote: function (id, t) { var n = O.notes(); if (t) n[id] = t; else delete n[id]; try { localStorage.setItem("oods_enquiry_notes", JSON.stringify(n)); } catch (e) { } },
    badge: function () { var n = O.enq().length, el = document.getElementById("enqCount"); if (el) { el.textContent = n; el.style.display = n ? "" : "none"; } },
    toast: function (msg) { var t = document.getElementById("toast"); if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; document.body.appendChild(t); } t.textContent = msg; t.classList.add("on"); clearTimeout(O._tt); O._tt = setTimeout(function () { t.classList.remove("on"); }, 2200); },
    card: function (p) {
      return '<a class="card" href="product.html?id=' + encodeURIComponent(p.id) + '"><img class="ph" loading="lazy" src="' + esc(p.th || p.img) + '" alt="' + esc(p.name) + '" style="object-fit:' + (p.cat === "Tiles" ? "cover" : "contain;background:#fff") + ';width:100%">' +
        '<div class="bd"><h3>' + esc(p.name) + '</h3><div class="meta"><span>' + esc(p.id) + '</span><span>' + esc(p.col || p.cat) + '</span><span>' + esc(p.size || "") + '</span></div></div></a>';
    },
    specs: function (p) {
      var rows = [["Product code", p.id], ["Category", p.cat], ["Collection", p.col], ["Size", p.size ? p.size + (p.size === "600 x 1200 mm" ? ' (24" x 48")' : p.size === "1200 x 1800 mm" ? ' (48" x 72")' : "") : ""],
      ["Thickness", p.thick], ["Surface finish", p.finish], ["Material", p.material || (p.cat === "Tiles" ? "Glazed vitrified tile" : "")],
      ["Design variations", p.faces ? p.faces + (p.faces > 1 ? " different faces" : " face") : ""], ["Colour family", p.colour],
      ["Suitable for", p.use || (p.cat === "Tiles" ? "Floors and walls" : "")], ["Laying pattern", p.col === "Bookmatch" ? "Laid in mirrored pairs so the veins meet" : (/Endless/.test(p.col || "") ? "Veins continue from tile to tile" : "")]];
      if (p.specs) Object.keys(p.specs).forEach(function (k) { rows.push([k, p.specs[k]]); });
      return rows.filter(function (r) { return r[1] !== undefined && r[1] !== null && r[1] !== ""; });
    },
    logo: function (h, light) {
      var ink = light ? "#f3efe8" : "#272727";
      return '<svg viewBox="0 0 421 150" height="' + (h || 44) + '" role="img" aria-label="OODS Ceramics"><g fill="none" stroke-width="15.5">' +
        '<rect x="7.75" y="7.75" width="81.5" height="81.5" rx="21" stroke="#a67e45"/><rect x="115.75" y="7.75" width="81.5" height="81.5" rx="21" stroke="#a67e45"/>' +
        '<path d="M223.75 7.75H278a27.5 27.5 0 0 1 27.5 27.5v26.5A27.5 27.5 0 0 1 278 89.25h-54.25z" stroke="' + ink + '"/>' +
        '<path d="M413.25 7.75H352a20.4 20.4 0 0 0 0 40.75h41a20.4 20.4 0 0 1 0 40.75h-68.5" stroke="' + ink + '"/></g>' +
        '<text x="0" y="143" font-family="Poppins,Segoe UI,Arial,sans-serif" font-weight="300" font-size="36" textLength="421" lengthAdjust="spacing" fill="' + ink + '">CERAMICS</text></svg>';
    },
    waLink: function (text) { var n = (C.whatsapp || "").replace(/\D/g, ""); return n ? "https://wa.me/" + n + "?text=" + encodeURIComponent(text) : ""; },
    /* ---------- the customer's own details ----------
       Asked for before an enquiry can be sent, in the WhatsApp panel and on the contact page. They are kept in this browser
       only, so they are typed once, and they are written into the message that goes to the sales team.
       enquiryNeeds in data/site-config.js says which of them must be filled in for WhatsApp and for "Send by email";
       company and city are always optional. */
    kinds: ["Home owner", "Architect or designer", "Builder or contractor", "Dealer", "Other"],
    needs: function (channel) {   // channel: "whatsapp" or "email"; on WhatsApp the email address is optional unless the settings say otherwise
      var n = C.enquiryNeeds;
      if (Array.isArray(n)) return n;                                  // one list for both ways of sending
      if (n && Array.isArray(n[channel])) return n[channel];
      return channel === "email" ? ["name", "phone", "email", "kind"] : ["name", "phone", "kind"];
    },
    who: function () { try { var w = JSON.parse(localStorage.getItem("oods_customer") || "{}"); return w && typeof w === "object" ? w : {}; } catch (e) { return {}; } },
    setWho: function (w) { try { localStorage.setItem("oods_customer", JSON.stringify(w)); } catch (e) { } },
    /* the first thing still missing or wrong, as [box, what to tell the customer]; null when the enquiry may be sent */
    whoGap: function (w, channel) {
      var need = O.needs(channel || "whatsapp"), v = function (k) { return String(w[k] == null ? "" : w[k]).trim(); };
      var d = v("phone").replace(/\D/g, "").length, phoneOk = d >= 8 && d <= 15, mailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v("email"));
      if (need.indexOf("name") >= 0 && v("name").length < 2) return ["name", "Please add your name"];
      if (v("phone") ? !phoneOk : need.indexOf("phone") >= 0) return ["phone", v("phone") ? "Please check your phone number" : "Please add your phone number"];
      if (v("email") ? !mailOk : need.indexOf("email") >= 0) return ["email", v("email") ? "Please check your email address" : "Please add your email address"];
      if (need.indexOf("kind") >= 0 && !v("kind")) return ["kind", "Please choose one under \u201cI am a\u201d"];
      return null;
    },
    /* the details as lines of the message; the labels stay the same everywhere so an enquiry reads the same on WhatsApp and by email */
    whoLines: function (w) {
      var L = [], add = function (label, k) { var x = String(w[k] == null ? "" : w[k]).trim(); if (x) L.push(label + ": " + x); };
      add("Name", "name"); add("Phone", "phone"); add("Email", "email"); add("I am a", "kind"); add("Company", "company"); add("City", "city");
      return L;
    },
    /* ---------- a copy for the sales team ----------
       When an enquiry is sent, on WhatsApp or by email, a copy goes straight to the sales team's own system too, so it is
       on record even if the message never leaves the customer's phone. It goes once per press, in the background, and never
       gets in the way: if it cannot be delivered, WhatsApp and email work exactly as before.
       "desk" in data/site-config.js is the address it goes to; with that left "" nothing is sent.
       w: the customer's details; message: what they wrote; codes: the products they asked about; channel: "whatsapp" or "email" */
    recording: function () { return /^https:\/\//i.test(String(C.desk || "").trim()); },
    enquiryBody: function (w, message, codes, channel) {
      var s = function (v, max) { return String(v == null ? "" : v).trim().slice(0, max); }, seen = {};
      var list = (codes || []).filter(function (c) { if (!c || seen[c]) return false; seen[c] = 1; return true; }).slice(0, 60);
      return JSON.stringify({ name: s(w.name, 120), phone: s(w.phone, 40), email: s(w.email, 160), kind: s(w.kind, 40), company: s(w.company, 120), city: s(w.city, 80),
        message: s(message, 3500), products: list.join(", "), channel: channel === "email" ? "email" : "whatsapp",
        page: s((location.pathname.split("/").pop() || "index.html") + location.search, 120) });
    },
    record: function (w, message, codes, channel) {
      if (!O.recording()) return false;
      var url = String(C.desk).trim(), body = O.enquiryBody(w, message, codes, channel);
      /* sent as plain text so the browser sends it at once, without asking the other side first; "keepalive" lets it finish
         even though WhatsApp is opening over the page */
      try { fetch(url, { method: "POST", mode: "cors", credentials: "omit", keepalive: true, headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: body }).catch(function () { }); return true; }
      catch (e) { /* an old browser: try the other way */ }
      try { return !!(navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: "text/plain;charset=UTF-8" }))); } catch (e2) { return false; }
    },
    /* The same hand-over, but waited for. "Send by email" on the contact page sends the enquiry this way and no other, so
       the customer is told whether it arrived. Always answers, never throws: {ok: true}, or {ok: false, why, fix} where
       "why" is in plain words ("" when there is nothing useful to say) and "fix" means the customer can put it right. */
    send: function (w, message, codes, channel) {
      if (!O.recording()) return Promise.resolve({ ok: false, why: "" });
      var ctl = window.AbortController ? new AbortController() : null, timer = ctl ? setTimeout(function () { ctl.abort(); }, 20000) : 0, done = function (r) { clearTimeout(timer); return r; };
      try {
        return fetch(String(C.desk).trim(), { method: "POST", mode: "cors", credentials: "omit", headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: O.enquiryBody(w, message, codes, channel), signal: ctl ? ctl.signal : undefined })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, said: j && typeof j.error === "string" ? j.error : "", ok: !!(j && j.ok) }; }); })
          .then(function (x) {
            if (x.status === 200 && x.ok) return { ok: true };
            if (x.status === 400 && x.said) return { ok: false, fix: true, why: x.said };   // the sales system's own plain words about something to put right, such as a phone number that does not look right
            if (x.status === 429) return { ok: false, why: "Too many enquiries have been sent from here in the last few minutes." };
            return { ok: false, why: "" };
          })
          .catch(function () { return { ok: false, why: "" }; }).then(done);
      } catch (e) { return Promise.resolve(done({ ok: false, why: "" })); }
    },
    layout: function (active) {
      var links = [["products.html", "Products"], ["visualizer.html", "See it in my room"], ["gallery.html", "Gallery"], ["about.html", "About us"]];
      var h = document.getElementById("head");
      if (h) h.innerHTML = '<header class="site-head"><div class="wrap"><a class="logo" href="index.html">' + O.logo(44) + '</a><button class="burger" aria-label="Menu" onclick="document.getElementById(\'nav\').classList.toggle(\'open\')">&#9776;</button><nav class="nav" id="nav">' +
        links.map(function (l) { return '<a href="' + l[0] + '"' + (active === l[0] ? ' class="on"' : "") + '>' + l[1] + '</a>'; }).join("") +
        '<a class="pill" href="contact.html">Contact sales<span class="count" id="enqCount" style="display:none">0</span></a></nav></div></header>';
      var f = document.getElementById("foot");
      if (f) {
        var contact = [C.phone ? '<li>Phone: <a href="tel:' + esc(C.phone) + '">' + esc(C.phone) + '</a></li>' : "", C.whatsapp ? '<li><a href="contact.html#f" id="waFoot">WhatsApp us</a></li>' : "", C.email ? '<li><a href="mailto:' + esc(C.email) + '">' + esc(C.email) + '</a></li>' : "", C.address ? '<li>' + esc(C.address) + '</li>' : ""].join("");
        f.innerHTML = '<footer class="site-foot"><div class="wrap"><div class="fgrid"><div>' + O.logo(64, true) + '<p style="margin-top:16px;max-width:300px">' + esc(C.tagline || "Luxury tiles for floors and walls.") + '</p></div>' +
          '<div><h4>Explore</h4><ul><li><a href="products.html">All products</a></li><li><a href="visualizer.html">See it in my room</a></li><li><a href="gallery.html">Gallery</a></li></ul></div>' +
          '<div><h4>Company</h4><ul><li><a href="about.html">About us</a></li><li><a href="contact.html">Contact sales</a></li></ul></div>' +
          '<div><h4>Contact</h4><ul>' + (contact || '<li><a href="contact.html">Send us an enquiry</a></li>') + '</ul></div></div>' +
          '<div class="copy">&copy; ' + new Date().getFullYear() + ' ' + esc(C.company || "OODS Ceramics") + '. Colours on screen can differ slightly from the actual tile; please ask for a sample.</div></div></footer>';
      }
      O.badge();
      O.chat();
    },
    /* Floating "Chat on WhatsApp" button with a small panel. layout() adds it to every page except the contact page,
       and only when data/site-config.js has a whatsapp number, so there is never a button that leads nowhere.
       The customer gives their details first; only then does "Open WhatsApp" lead to WhatsApp. */
    chat: function () {
      var n = (C.whatsapp || "").replace(/\D/g, "");
      if (!n || document.getElementById("waFab")) return;
      if (/(^|\/)contact\.html$/i.test(location.pathname)) return;   // the contact page has its own "Send on WhatsApp" button; a second one would sit on top of it
      var p = /(^|\/)product\.html$/i.test(location.pathname) ? O.byId(O.qs("id")) : null;
      if (p && p.hidden) p = null;
      var who = "Hello " + (C.company || "OODS Ceramics") + ", ", item = p ? p.name + " (" + p.id + (p.size ? ", " + p.size : "") + ")" : "";
      var topics = p ? [
        ["About this tile", who + "I would like to know more about " + item + "."],
        ["Ask for a sample", who + "I would like to ask for a sample of " + item + "."],
        ["Get a quotation", who + "I would like a quotation for " + item + ". Area to cover: "]
      ] : [
        ["Help me choose", who + "please help me choose a tile. It is for: "],
        ["Ask for a sample", who + "I would like to ask for a sample of: "],
        ["Get a quotation", who + "I would like a quotation. Tiles and area to cover: "]
      ];
      var bubble = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M5 4.5h14A2.5 2.5 0 0 1 21.5 7v8a2.5 2.5 0 0 1-2.5 2.5h-8.6L6 21v-3.5H5A2.5 2.5 0 0 1 2.5 15V7A2.5 2.5 0 0 1 5 4.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="8.3" cy="11" r="1.15" fill="currentColor"/><circle cx="12" cy="11" r="1.15" fill="currentColor"/><circle cx="15.7" cy="11" r="1.15" fill="currentColor"/></svg>';
      var need = O.needs("whatsapp"), opt = function (k) { return need.indexOf(k) < 0 ? " <em>(optional)</em>" : ""; };
      var holder = document.createElement("div");
      holder.innerHTML =
        '<button type="button" class="wa-fab" id="waFab" aria-expanded="false" aria-controls="waBox">' + bubble + '<span class="l">Chat on WhatsApp</span><span class="s">WhatsApp</span></button>' +
        '<div class="wa-box" id="waBox" role="dialog" aria-labelledby="waTitle" tabindex="-1" hidden>' +
        '<div class="wa-top"><div><strong id="waTitle">' + esc(C.company || "OODS Ceramics") + '</strong><span>Chat with our sales team on WhatsApp</span></div><button type="button" id="waClose" aria-label="Close">&times;</button></div>' +
        '<div class="wa-body"><p class="wa-hi">Hello! How can we help with your tiles?</p>' +
        '<div class="chips" id="waTopics">' + topics.map(function (t, i) { return '<button type="button" data-i="' + i + '"' + (i ? "" : ' class="on"') + '>' + esc(t[0]) + '</button>'; }).join("") + '</div>' +
        '<label class="sr" for="waMsg">Your message</label><textarea id="waMsg" rows="3"></textarea>' +
        '<label class="chk" id="waListRow" style="display:none"><input type="checkbox" id="waList" checked><span>Add my enquiry list (<span id="waListN"></span>)</span></label>' +
        '<div class="wa-who" id="waWho"><p class="wa-h">Your details, so we can reply</p>' +
        '<label class="wa-f" id="waFname"><span>Name' + opt("name") + '</span><input id="waName" autocomplete="name"></label>' +
        '<label class="wa-f" id="waFphone"><span>Phone or WhatsApp' + opt("phone") + '</span><input id="waPhone" type="tel" autocomplete="tel" inputmode="tel"></label>' +
        '<label class="wa-f wide" id="waFemail"><span>Email' + opt("email") + '</span><input id="waEmail" type="email" autocomplete="email" inputmode="email"></label>' +
        '<label class="wa-f" id="waFkind"><span>I am a' + opt("kind") + '</span><select id="waKind"><option value="">Choose one</option>' + O.kinds.map(function (k) { return "<option>" + esc(k) + "</option>"; }).join("") + '</select></label>' +
        '<label class="wa-f" id="waFcompany"><span>Company <em>(optional)</em></span><input id="waCo" autocomplete="organization"></label></div>' +
        '<p class="wa-as" id="waAs" hidden><span>Sending as <strong id="waAsWho"></strong></span><button type="button" id="waEdit">Change</button></p></div>' +
        '<div class="wa-foot"><p class="wa-err" id="waErr" role="alert"></p>' +
        '<a class="btn wa-go off" id="waGo" href="#" target="_blank" rel="noopener">Open WhatsApp</a>' +
        '<p class="wa-small" id="waSmall"></p></div></div>';
      var fab = holder.firstChild, box = fab.nextSibling;
      document.body.appendChild(fab); document.body.appendChild(box); document.body.classList.add("has-wa");
      var $ = function (id) { return document.getElementById(id); }, msg = $("waMsg"), go = $("waGo");
      var F = { name: $("waName"), phone: $("waPhone"), email: $("waEmail"), kind: $("waKind"), company: $("waCo") }, keys = Object.keys(F);
      var saved = O.who(), editing = true;   // details typed on an earlier visit, or on the contact page, are filled in again
      keys.forEach(function (k) { if (saved[k]) F[k].value = saved[k]; });
      msg.value = topics[0][1];
      function read() { var w = { city: saved.city || "" }; keys.forEach(function (k) { w[k] = F[k].value.trim(); }); return w; }
      function mark(gap) { keys.forEach(function (k) { $("waF" + k).classList.toggle("bad", !!gap && gap[0] === k); }); }
      var body = box.querySelector(".wa-body");
      function more() { box.classList.toggle("more", body.scrollHeight - body.scrollTop - body.clientHeight > 6); }   // a soft shadow over the button while boxes are still hidden below
      function view() {   // the boxes show until the details are complete; after that they fold into one line with a "Change" button
        var w = read(); $("waWho").hidden = !editing; $("waAs").hidden = editing;
        $("waAsWho").textContent = w.name + (w.phone ? ", " + w.phone : "");
        more();
      }
      function sync() {   // keeps the link in step with the message, the details and the enquiry list; there is no WhatsApp link until the details are in
        var a = O.enq().map(O.byId).filter(function (x) { return x && !x.hidden; }), t = msg.value.replace(/\s+$/, ""), w = read(), gap = O.whoGap(w, "whatsapp"), who = O.whoLines(w);
        $("waListRow").style.display = a.length ? "" : "none";
        $("waListN").textContent = a.length + (a.length === 1 ? " product" : " products");
        if (who.length) t += (t ? "\n\n" : "") + who.join("\n");
        if (a.length && $("waList").checked) t += (t ? "\n\n" : "") + "My enquiry list:\n" + a.slice(0, 25).map(function (x) { return "- " + x.id + " " + x.name + (x.size ? " (" + x.size + ")" : ""); }).join("\n") + (a.length > 25 ? "\nand " + (a.length - 25) + " more" : "");
        go.href = gap ? "#" : O.waLink(t);
        go.classList.toggle("off", !!gap);   // looks switched off, but still answers a press by saying what is missing
        $("waSmall").textContent = gap ? "Add your details above to send your message." : "Opens WhatsApp with this message ready to send." + (O.recording() ? " Your details also go to our sales team, so we can follow up." : "");
        if (!gap) { $("waErr").textContent = ""; mark(null); }
        more();
        return gap;
      }
      function open(yes) {
        box.hidden = !yes; fab.setAttribute("aria-expanded", yes ? "true" : "false");
        if (yes) { editing = !!O.whoGap(read(), "whatsapp"); view(); sync(); more(); box.focus(); } else fab.focus();
      }
      body.addEventListener("scroll", more); window.addEventListener("resize", function () { if (!box.hidden) more(); });
      go.onclick = function (e) {
        var gap = sync();
        if (gap) { e.preventDefault(); editing = true; view(); $("waErr").textContent = gap[1]; mark(gap); F[gap[0]].focus(); return; }
        var w = read(); Object.keys(w).forEach(function (k) { saved[k] = w[k]; }); O.setWho(saved);
        var listed = $("waList").checked ? O.enq().map(O.byId).filter(function (x) { return x && !x.hidden; }).map(function (x) { return x.id; }) : [];
        O.record(w, msg.value, (p ? [p.id] : []).concat(listed), "whatsapp");   // a copy for the sales team (see record above)
        setTimeout(function () { editing = false; view(); }, 600);
      };
      keys.forEach(function (k) { F[k].oninput = F[k].onchange = sync; });
      $("waEdit").onclick = function () { editing = true; view(); F.name.focus(); };
      fab.onclick = function () { open(box.hidden); };
      $("waClose").onclick = function () { open(false); };
      var foot = document.getElementById("waFoot");   // "WhatsApp us" in the footer opens the same panel, so nobody skips the details
      if (foot) foot.onclick = function (e) { e.preventDefault(); open(true); };
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !box.hidden) open(false); });
      $("waTopics").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        Array.prototype.forEach.call(this.querySelectorAll("button"), function (x) { x.classList.toggle("on", x === b); });
        msg.value = topics[+b.dataset.i][1]; sync();
        if (/:\s$/.test(msg.value)) { msg.focus(); try { msg.setSelectionRange(msg.value.length, msg.value.length); } catch (err) { } }   // these ones wait for the customer to finish the sentence
      };
      msg.oninput = sync; $("waList").onchange = sync;
      go.addEventListener("pointerdown", sync); go.addEventListener("focus", sync);
      sync();
    }
  };
})();
