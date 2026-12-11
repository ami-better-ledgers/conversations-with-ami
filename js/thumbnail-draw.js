// Thumbnail drawing, shared by the Thumbnail Studio page and the connector's server-side renderer,
// so both draw exactly the same thing. Edit the look HERE, nowhere else.
// draw(canvas, fmt, d, st): d = episode details (+ amiCustom image), st = { guestImg, guestHasAlpha, amiHasAlpha, adj }.
// Returns the clickable boxes of the two people ({guest, ami}).
(function (root) {
  var imgCache = {};
  var THEMES = {
    peer:     {bg:"#21409a", pat:"dark",  circle:"#ff7a59", text:"#ffffff", accent:"#ffc93c", pill:"#ffc93c", pillText:"#162c6c", logo:"white", mark:"white", label:"Peer story"},
    literacy: {bg:"#162c6c", pat:"dark",  circle:"#ffc93c", text:"#ffffff", accent:"#8bc6e7", pill:"#ff7a59", pillText:"#162c6c", logo:"white", mark:"blue",  label:"Nuanced literacy"},
    planning: {bg:"#ffc93c", pat:"light", circle:"#21409a", text:"#162c6c", accent:"#21409a", pill:"#162c6c", pillText:"#ffffff", logo:"blue",  mark:"white", label:"Future planning"},
    nottodo:  {bg:"#ff7a59", pat:"light", circle:"#162c6c", text:"#162c6c", accent:"#ffffff", pill:"#162c6c", pillText:"#ffffff", logo:"blue",  mark:"white", label:"What not to do"},
    skills:   {bg:"#fff4e6", pat:"light", circle:"#21409a", text:"#162c6c", accent:"#d41b1f", pill:"#21409a", pillText:"#ffffff", logo:"blue",  mark:"white", label:"Core skills"}
  };
  var PILLAR_KEY = {"peer story":"peer","nuanced literacy":"literacy","future planning":"planning","what not to do":"nottodo","core skills":"skills"};
  function loadImg(src) {
    if (imgCache[src]) return imgCache[src];
    imgCache[src] = new Promise(function (res, rej) {
      var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { rej(new Error("Could not load " + src)); }; i.src = src;
    });
    return imgCache[src];
  }

  // ---------- text helpers (letter-spacing with a fallback for browsers without ctx.letterSpacing) ----------
  function mk(ctx) {
    var native = "letterSpacing" in ctx;
    return {
      width: function (t, sp) {
        if (native) { ctx.letterSpacing = sp + "px"; return ctx.measureText(t).width; }
        return ctx.measureText(t).width + sp * t.length;
      },
      draw: function (t, x, y, sp) {
        if (native) { ctx.letterSpacing = sp + "px"; ctx.fillText(t, x, y); return; }
        var cx = x; for (var k = 0; k < t.length; k++) { ctx.fillText(t[k], cx, y); cx += ctx.measureText(t[k]).width + sp; }
      },
      reset: function () { if (native) ctx.letterSpacing = "0px"; }
    };
  }
  function wrap(tx, text, maxW, sp) {
    var words = String(text).split(/\s+/).filter(Boolean), lines = [], cur = "";
    words.forEach(function (w) {
      var t = cur ? cur + " " + w : w;
      if (tx.width(t, sp) <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  var LAYOUT = {
    wide: {
      W: 1280, H: 720,
      circle: {cx: 960, cy: 390, r: 320},
      guest: {x: 620, w: 400}, sil: {x: 650, w: 380}, ami: {x: 900, w: 380},
      framed: {cx: 820, cy: 470, r: 185},
      p1: {x: 64, y: 60, padX: 24, padY: 12, size: 26},
      p2: {x: 64, y: 128, padX: 20, padY: 9, size: 20},
      hook: {x: 64, y: 206, w: 570, size: function (n) { return n<=22?100:n<=30?86:n<=40?72:n<=60?62:52; }},
      name: {x: 64, bottom: 150, size: 34, w: 560}, co: {x: 64, bottom: 106, size: 28, w: 560},
      logo: {x: 64, bottom: 40, h: 58}
    },
    square: {
      W: 1080, H: 1080,
      circle: {cx: 600, cy: 990, r: 380},
      guest: {x: 60, w: 540}, sil: {x: 110, w: 460}, ami: {x: 540, w: 520},
      framed: {cx: 330, cy: 800, r: 250},
      p1: {x: 70, y: 64, padX: 28, padY: 14, size: 30},
      p2: {x: 70, y: 140, padX: 22, padY: 10, size: 22},
      hook: {x: 70, y: 226, w: 940, size: function (n) { return n<=22?130:n<=34?96:n<=52?82:70; }},
      name: {x: 70, top: 512, size: 32, w: 400}, co: {x: 70, top: 604, size: 28, w: 400},
      logo: {right: 70, y: 56, h: 52}
    },
    short: {
      W: 1080, H: 1920,
      circle: {cx: 540, cy: 1530, r: 430},
      guest: {x: -20, w: 600}, sil: {x: 20, w: 520}, ami: {x: 500, w: 600},
      framed: {cx: 280, cy: 1540, r: 220},
      p1: {x: 70, y: 240, padX: 30, padY: 15, size: 32},
      p2: {x: 70, y: 322, padX: 24, padY: 11, size: 24},
      hook: {x: 70, y: 420, w: 940, size: function (n) { return n<=22?150:n<=34?120:n<=52?100:84; }},
      name: {x: 70, top: 930, size: 38, w: 940}, co: {x: 70, top: 990, size: 32, w: 940},
      logo: {x: 70, y: 130, h: 60}
    }
  };

  async function draw(canvas, fmt, d, st) {
    var L = LAYOUT[fmt], T = THEMES[d.kind] || THEMES.peer, ctx = canvas.getContext("2d");
    canvas.width = L.W; canvas.height = L.H;
    var tx = mk(ctx);
    var imgs = await Promise.all([
      loadImg("/assets/brand-public/pattern-" + (T.pat === "dark" ? "dark" : "light") + "-tile.svg"),
      loadImg("/assets/logos/Logo_" + T.logo + ".svg"),
      Promise.resolve(d.amiCustom || null),
      loadImg("/assets/brand-public/mark-" + T.mark + ".svg")
    ]);
    var pat = imgs[0], logo = imgs[1], ami = imgs[2], mark = imgs[3];

    // background + quiet pattern
    ctx.fillStyle = T.bg; ctx.fillRect(0, 0, L.W, L.H);
    var tile = document.createElement("canvas"); tile.width = tile.height = 230;
    tile.getContext("2d").drawImage(pat, 0, 0, 230, 230);
    ctx.fillStyle = ctx.createPattern(tile, "repeat"); ctx.fillRect(0, 0, L.W, L.H);
    ctx.globalAlpha = 0.933; ctx.fillStyle = T.bg; ctx.fillRect(0, 0, L.W, L.H); ctx.globalAlpha = 1;

    // circle
    ctx.fillStyle = T.circle; ctx.beginPath(); ctx.arc(L.circle.cx, L.circle.cy, L.circle.r, 0, Math.PI * 2); ctx.fill();

    // guest and Ami (each can be moved and resized per format)
    var AG = st.adj[fmt].guest, AA = st.adj[fmt].ami, hit = {};
    if (st.guestImg && st.guestHasAlpha) {
      var gw = L.guest.w * AG.s, gh = gw * st.guestImg.naturalHeight / st.guestImg.naturalWidth, gx = L.guest.x + (L.guest.w - gw) / 2 + AG.dx, gy = L.H - gh + AG.dy;
      ctx.drawImage(st.guestImg, gx, gy, gw, gh); hit.guest = {x: gx, y: gy, w: gw, h: gh};
    } else if (st.guestImg) {
      var f = L.framed, fr = f.r * AG.s, fcx = f.cx + AG.dx, fcy = f.cy + AG.dy, s = Math.max((fr * 2) / st.guestImg.naturalWidth, (fr * 2) / st.guestImg.naturalHeight);
      ctx.save(); ctx.beginPath(); ctx.arc(fcx, fcy, fr, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(st.guestImg, fcx - st.guestImg.naturalWidth * s / 2, fcy - st.guestImg.naturalHeight * s / 2, st.guestImg.naturalWidth * s, st.guestImg.naturalHeight * s);
      ctx.restore();
      ctx.lineWidth = 8; ctx.strokeStyle = "#ffffff"; ctx.beginPath(); ctx.arc(fcx, fcy, fr, 0, Math.PI * 2); ctx.stroke();
      hit.guest = {x: fcx - fr, y: fcy - fr, w: fr * 2, h: fr * 2};
    } else {
      var sw = L.sil.w * AG.s, sx = L.sil.x + (L.sil.w - sw) / 2 + AG.dx, sy = L.H - sw + AG.dy;
      ctx.drawImage(mark, sx, sy, sw, sw); hit.guest = {x: sx, y: sy, w: sw, h: sw};
    }
    if (!ami) {
      var asw = L.ami.w * 0.85 * AA.s, asx = L.ami.x + (L.ami.w - asw) / 2 + AA.dx, asy = L.H - asw + AA.dy;
      ctx.drawImage(mark, asx, asy, asw, asw); hit.ami = {x: asx, y: asy, w: asw, h: asw};
    } else if (!st.amiHasAlpha) {
      var f2 = L.framed, r2 = f2.r * AA.s, cx2 = L.ami.x + L.ami.w / 2 + AA.dx, cy2 = f2.cy + AA.dy, s2 = Math.max((r2 * 2) / ami.naturalWidth, (r2 * 2) / ami.naturalHeight);
      ctx.save(); ctx.beginPath(); ctx.arc(cx2, cy2, r2, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(ami, cx2 - ami.naturalWidth * s2 / 2, cy2 - ami.naturalHeight * s2 / 2, ami.naturalWidth * s2, ami.naturalHeight * s2);
      ctx.restore();
      ctx.lineWidth = 8; ctx.strokeStyle = "#ffffff"; ctx.beginPath(); ctx.arc(cx2, cy2, r2, 0, Math.PI * 2); ctx.stroke();
      hit.ami = {x: cx2 - r2, y: cy2 - r2, w: r2 * 2, h: r2 * 2};
    } else {
      var aw = L.ami.w * AA.s, ah = aw * ami.naturalHeight / ami.naturalWidth, ax = L.ami.x + (L.ami.w - aw) / 2 + AA.dx, ay = L.H - ah + AA.dy;
      ctx.drawImage(ami, ax, ay, aw, ah); hit.ami = {x: ax, y: ay, w: aw, h: ah};
    }

    ctx.textBaseline = "alphabetic";
    // pills
    function pill(p, text, filled, color, textColor, border) {
      ctx.font = "800 " + p.size + "px Archivo, Arial, sans-serif";
      var tw = tx.width(text, p.size * 0.14), h = p.size * 1.088 + p.padY * 2 + (border ? 6 : 0), w = tw + p.padX * 2 + (border ? 6 : 0);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(p.x, p.y, w, h, h / 2); else ctx.rect(p.x, p.y, w, h);
      if (filled) { ctx.fillStyle = color; ctx.fill(); }
      if (border) { ctx.lineWidth = 3; ctx.strokeStyle = textColor; ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(p.x + 1.5, p.y + 1.5, w - 3, h - 3, (h - 3) / 2); else ctx.rect(p.x + 1.5, p.y + 1.5, w - 3, h - 3); ctx.stroke(); }
      ctx.fillStyle = textColor;
      tx.draw(text, p.x + p.padX + (border ? 3 : 0), p.y + p.padY + (border ? 3 : 0) + p.size * 0.878, p.size * 0.14);
    }
    pill(L.p1, ("Episode " + d.ep).toUpperCase(), true, T.pill, T.pillText, false);
    pill(L.p2, (d.kindLabel || T.label).toUpperCase(), false, null, T.text, true);

    // hook
    var htxt = fmt === "short" ? (d.shortHook || d.hook) : d.hook;
    var hs = L.hook.size(htxt.length), hsp = -0.02 * hs;
    ctx.font = "800 " + hs + "px Fraunces, Georgia, serif"; ctx.fillStyle = T.text;
    wrap(tx, htxt, L.hook.w, hsp).forEach(function (line, k) { tx.draw(line, L.hook.x, L.hook.y + k * hs + hs * 0.86, hsp); });

    // guest name + company
    function block(cfg, text, weight, color, upper, spacingEm) {
      var size = cfg.size; ctx.font = weight + " " + size + "px Archivo, Arial, sans-serif"; ctx.fillStyle = color;
      var t = upper ? text.toUpperCase() : text, sp = size * spacingEm, lines = wrap(tx, t, cfg.w, sp), lh = size * 1.088;
      var top = cfg.top != null ? cfg.top : (L.H - cfg.bottom - lh * lines.length);
      lines.forEach(function (line, k) { tx.draw(line, cfg.x, top + k * lh + size * 0.878, sp); });
    }
    if (d.guest) block(L.name, d.guest, 800, T.accent, true, 0.1);
    if (d.company) block(L.co, d.company, 700, T.text, false, 0);
    tx.reset();

    // logo
    var lh2 = L.logo.h, lw2 = lh2 * logo.naturalWidth / logo.naturalHeight;
    var lx = L.logo.right != null ? L.W - L.logo.right - lw2 : L.logo.x;
    var ly = L.logo.y != null ? L.logo.y : L.H - L.logo.bottom - lh2;
    ctx.drawImage(logo, lx, ly, lw2, lh2);
    return hit;
  }

  // Does the picture have see-through corners (a cut-out person)? Same test everywhere.
  function hasAlpha(img) {
    var c = document.createElement("canvas"); c.width = 40; c.height = 40;
    var cx = c.getContext("2d"); cx.drawImage(img, 0, 0, 40, 40);
    return [[1, 1], [38, 1], [1, 38], [38, 38], [20, 1]].some(function (p) { return cx.getImageData(p[0], p[1], 1, 1).data[3] < 200; });
  }

  root.CWAThumb = { hasAlpha: hasAlpha, THEMES: THEMES, PILLAR_KEY: PILLAR_KEY, LAYOUT: LAYOUT, draw: draw, loadImg: loadImg };
})(typeof window !== "undefined" ? window : globalThis);
