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
    layout: function (active) {
      var links = [["products.html", "Products"], ["visualizer.html", "See it in my room"], ["gallery.html", "Gallery"], ["about.html", "About us"]];
      var h = document.getElementById("head");
      if (h) h.innerHTML = '<header class="site-head"><div class="wrap"><a class="logo" href="index.html">' + O.logo(44) + '</a><button class="burger" aria-label="Menu" onclick="document.getElementById(\'nav\').classList.toggle(\'open\')">&#9776;</button><nav class="nav" id="nav">' +
        links.map(function (l) { return '<a href="' + l[0] + '"' + (active === l[0] ? ' class="on"' : "") + '>' + l[1] + '</a>'; }).join("") +
        '<a class="pill" href="contact.html">Contact sales<span class="count" id="enqCount" style="display:none">0</span></a></nav></div></header>';
      var f = document.getElementById("foot");
      if (f) {
        var contact = [C.phone ? '<li>Phone: <a href="tel:' + esc(C.phone) + '">' + esc(C.phone) + '</a></li>' : "", C.whatsapp ? '<li><a href="' + esc(O.waLink("Hello OODS Ceramics")) + '">WhatsApp us</a></li>' : "", C.email ? '<li><a href="mailto:' + esc(C.email) + '">' + esc(C.email) + '</a></li>' : "", C.address ? '<li>' + esc(C.address) + '</li>' : ""].join("");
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
       and only when data/site-config.js has a whatsapp number, so there is never a button that leads nowhere. */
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
      var holder = document.createElement("div");
      holder.innerHTML =
        '<button type="button" class="wa-fab" id="waFab" aria-expanded="false" aria-controls="waBox">' + bubble + '<span class="l">Chat on WhatsApp</span><span class="s">WhatsApp</span></button>' +
        '<div class="wa-box" id="waBox" role="dialog" aria-labelledby="waTitle" tabindex="-1" hidden>' +
        '<div class="wa-top"><div><strong id="waTitle">' + esc(C.company || "OODS Ceramics") + '</strong><span>Chat with our sales team on WhatsApp</span></div><button type="button" id="waClose" aria-label="Close">&times;</button></div>' +
        '<div class="wa-body"><p class="wa-hi">Hello! How can we help with your tiles?</p>' +
        '<div class="chips" id="waTopics">' + topics.map(function (t, i) { return '<button type="button" data-i="' + i + '"' + (i ? "" : ' class="on"') + '>' + esc(t[0]) + '</button>'; }).join("") + '</div>' +
        '<label class="sr" for="waMsg">Your message</label><textarea id="waMsg" rows="4"></textarea>' +
        '<label class="chk" id="waListRow" style="display:none"><input type="checkbox" id="waList" checked><span>Add my enquiry list (<span id="waListN"></span>)</span></label>' +
        '<a class="btn wa-go" id="waGo" target="_blank" rel="noopener">Open WhatsApp</a>' +
        '<p class="wa-small">Opens WhatsApp with this message ready to send.</p></div></div>';
      var fab = holder.firstChild, box = fab.nextSibling;
      document.body.appendChild(fab); document.body.appendChild(box); document.body.classList.add("has-wa");
      var $ = function (id) { return document.getElementById(id); }, msg = $("waMsg"), go = $("waGo");
      msg.value = topics[0][1];
      function sync() {   // keeps the link in step with the message and the enquiry list
        var a = O.enq().map(O.byId).filter(function (x) { return x && !x.hidden; }), t = msg.value.replace(/\s+$/, "");
        $("waListRow").style.display = a.length ? "" : "none";
        $("waListN").textContent = a.length + (a.length === 1 ? " product" : " products");
        if (a.length && $("waList").checked) t += (t ? "\n\n" : "") + "My enquiry list:\n" + a.slice(0, 25).map(function (x) { return "- " + x.id + " " + x.name + (x.size ? " (" + x.size + ")" : ""); }).join("\n") + (a.length > 25 ? "\nand " + (a.length - 25) + " more" : "");
        go.href = O.waLink(t);
      }
      function open(yes) {
        box.hidden = !yes; fab.setAttribute("aria-expanded", yes ? "true" : "false");
        if (yes) { sync(); box.focus(); } else fab.focus();
      }
      fab.onclick = function () { open(box.hidden); };
      $("waClose").onclick = function () { open(false); };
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
