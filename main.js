(() => {
  // ---------- the library ----------
  // Each book: pages/<id>/{lg,sm}/01.webp = cover, title.webp = first page, 02..NN = spreads.
  const BOOKS = [
    {
      id: "rajasthan",
      title: "Rajastan 2026",
      sub: "Jaipur · Jodhpur",
      spreads: 25,
      board: "#b80000",
      endpaper: "#b80000",
      back: { top: "Jaipur<br>Jodhpur", date: "November 2026" },
      sections: [["Cover", 0, 0], ["Jaipur", 2, 14], ["Jodhpur", 15, 24]],
    },
    {
      id: "uttarakhand",
      title: "Uttarakhand 2024",
      sub: "Har Ki Doon",
      spreads: 13,
      board: "#776f00",
      endpaper: "#776f00",
      back: { top: "Har Ki Doon", date: "Mitali &amp; Papa" },
      sections: [["Cover", 0, 0]],
    },
  ];
  const VER = 9; // bump whenever page images change, so browsers fetch the new ones
  const DUR = 900;

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pad = (n) => String(n).padStart(2, "0");

  // ---------- shared chrome ----------
  const body = document.body;
  const stage = document.getElementById("stage");
  const shelf = document.getElementById("shelf");
  const prevBtn = document.getElementById("prev");
  const nextBtn = document.getElementById("next");
  const backBtn = document.getElementById("back");
  const mark = document.getElementById("mark");
  const sectionsNav = document.getElementById("sections");
  const hint = document.getElementById("hint");

  let mode = "shelf"; // "shelf" | "reading"
  let active = null;

  // ---------- page-turn sound, synthesized (no audio files) ----------
  const Sound = (() => {
    let ctx = null, noise = null, out = null, on = true;
    try { on = localStorage.getItem("mag-sound") !== "off"; } catch {}

    const init = () => {
      if (ctx) return ctx;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      // master: quiet, and a gentle lowpass so nothing ever sounds hissy
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.value = 1800; lp.Q.value = 0.3;
      out = ctx.createGain(); out.gain.value = 0.55;
      out.connect(lp).connect(ctx.destination);
      // 2s of soft, slightly brown noise
      const len = ctx.sampleRate * 2;
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noise.getChannelData(0);
      let b = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b = 0.9 * b + 0.1 * w;
        d[i] = w * 0.55 + b * 1.6;
      }
      return ctx;
    };

    // filtered noise burst with a sweeping band
    const burst = (t, dur, f0, f1, q, peak, attack, type = "bandpass") => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const f = ctx.createBiquadFilter();
      f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(g).connect(out);
      src.start(t, Math.random() * 1.5, dur + 0.05);
    };

    const thud = (t, vol) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(90, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.2);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.14 * vol, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(out);
      o.start(t); o.stop(t + 0.4);
      burst(t, 0.2, 500, 200, 0.5, 0.07 * vol, 0.02, "lowpass");
    };

    // kind: "paper" | "board"; dur in ms (how long the leaf takes to land)
    const flip = (kind = "paper", dur = DUR, vol = 1) => {
      if (!on || reduce) return;
      if (!init()) return;
      if (ctx.state === "suspended") ctx.resume();
      const t = ctx.currentTime + 0.01;
      const s = dur / 1000;
      const j = 0.9 + Math.random() * 0.2; // small variation so turns don't sound looped
      if (kind === "board") {
        burst(t, s * 0.75, 250 * j, 600 * j, 0.4, 0.06 * vol, s * 0.4);
        thud(t + s * 0.78, vol);
      } else {
        // one soft, airy brush: slow fade in, slow fade out, no sharp edges
        burst(t, s * 0.8, 450 * j, 1100 * j, 0.35, 0.07 * vol, s * 0.4);
        burst(t + s * 0.72, 0.28, 600 * j, 250, 0.4, 0.025 * vol, 0.04, "lowpass"); // settles
      }
    };

    const toggle = () => {
      on = !on;
      try { localStorage.setItem("mag-sound", on ? "on" : "off"); } catch {}
      if (on) { init(); ctx && ctx.resume(); }
      return on;
    };
    return { flip, toggle, get on() { return on; } };
  })();

  const soundBtn = document.getElementById("sound");
  const syncSoundBtn = () => {
    soundBtn.textContent = Sound.on ? "Mute" : "Sound";
    soundBtn.setAttribute("aria-pressed", String(Sound.on));
  };
  soundBtn.addEventListener("click", () => { Sound.toggle(); syncSoundBtn(); });
  syncSoundBtn();

  // ---------- one book ----------
  function createBook(cfg) {
    const SPREADS = cfg.spreads;
    let size = "lg";
    const img = (n) =>
      `pages/${cfg.id}/${size}/${typeof n === "number" ? pad(n) : n}.webp?v=${VER}`;

    // faces in reading order; leaves pair consecutive faces (front, back)
    const face = (cls, html = "", src = null) => ({ cls, html, src });
    const half = (n, side) => face(`half-${side}`, "", n);
    const leaves = [];
    leaves.push({
      type: "board",
      front: face("cover-img", "", 1),
      back: face("", `<div class="endpaper" style="--end:${cfg.endpaper}"></div>`),
    });
    leaves.push({ type: "paper", front: face("full", "", "title"), back: half(2, "l") });
    for (let n = 2; n < SPREADS; n++) {
      leaves.push({ type: "paper", front: half(n, "r"), back: half(n + 1, "l") });
    }
    leaves.push({ type: "paper", front: half(SPREADS, "r"), back: face("") });
    leaves.push({
      type: "board",
      front: face("", `<div class="endpaper" style="--end:#ffffff"></div>`),
      back: face("back-cover",
        `<div>${cfg.back.top}</div><div><div class="big">${cfg.title}</div><div>${cfg.back.date}</div></div>`),
    });
    const N = leaves.length;
    const PAPER = leaves.filter((l) => l.type === "paper").length;

    // DOM
    const slot = document.createElement("div");
    slot.className = "slot";
    slot.dataset.id = cfg.id;
    slot.style.setProperty("--board", cfg.board);
    slot.innerHTML = `
      <div class="scaler">
        <div class="tilt">
          <div class="book">
            <div class="shadow"></div>
            <div class="edge edge-l"></div>
            <div class="edge edge-r"></div>
          </div>
          <div class="caption">
            <span class="name">${cfg.title}<small>${cfg.sub}</small></span>
            <span class="count"></span>
          </div>
        </div>
      </div>
      <button class="open-hit" aria-label="Open ${cfg.title}"></button>`;
    shelf.appendChild(slot);
    const tilt = slot.querySelector(".tilt");
    const book = slot.querySelector(".book");
    const caption = slot.querySelector(".caption");
    const count = slot.querySelector(".count");
    const edgeL = slot.querySelector(".edge-l");
    const edgeR = slot.querySelector(".edge-r");

    const makeFace = (f, side) => {
      const el = document.createElement("div");
      el.className = `face ${side} ${f.cls}`.trim();
      el.innerHTML = f.html + `<div class="shade"></div>`;
      f.el = el;
      return el;
    };
    leaves.forEach((l) => {
      const el = document.createElement("div");
      el.className = `leaf ${l.type}`;
      const front = makeFace(l.front, "front");
      const back = makeFace(l.back, "back");
      el.append(front, back);
      book.appendChild(el);
      l.el = el;
      l.shadeF = front.querySelector(".shade");
      l.shadeB = back.querySelector(".shade");
      l.angle = 0;
    });

    const loadFace = (f) => {
      if (f.src == null || f.loaded === size) return;
      f.el.style.backgroundImage = `url(${img(f.src)})`;
      f.loaded = size;
    };
    // only pages near the open spread, so visits stay light
    const loadAround = (center) => {
      for (let i = Math.max(0, center - 3); i <= Math.min(N - 1, center + 4); i++) {
        loadFace(leaves[i].front);
        loadFace(leaves[i].back);
      }
    };
    let allLoaded = false;
    const loadAll = () => {
      if (allLoaded) return;
      allLoaded = true;
      for (let i = 0; i < N; i += 6) loadAround(i + 3);
    };
    // pick lg/sm from the reading size (offsetWidth ignores the shelf scale)
    const pickSize = () => ((book.offsetWidth / 2) * (devicePixelRatio || 1) > 700 ? "lg" : "sm");

    // state
    let k = 0;
    let animating = 0;
    const isActive = () => mode === "reading" && active === api;

    const setAngle = (l, a) => {
      l.angle = a;
      l.el.style.transform = `rotateY(${a}deg)`;
      const t = Math.abs(a) / 180;
      // front darkens as it lifts away; back brightens as it lands
      l.shadeF.style.opacity = t < 0.5 ? (t * 0.45).toFixed(3) : 0;
      l.shadeB.style.opacity = t > 0.5 ? ((1 - t) * 0.45).toFixed(3) : 0;
    };
    // Only the top page on each side (plus the one under it, revealed while turning) is
    // ever visible. Everything else is taken out of rendering: every 3D page is its own
    // GPU layer, and keeping ~80 of them alive is what made phones lag.
    const show = (l, on) => {
      if (l.shown === on) return;
      l.shown = on;
      l.el.style.display = on ? "" : "none";
    };
    const restZ = () => {
      leaves.forEach((l, i) => {
        // the two hardcover boards always stay: they're the coloured rim around the open book
        show(l, i === 0 || i === N - 1 || l.busy || l.pending || l.hold || (i >= k - 2 && i <= k + 1));
        if (l.busy || l.pending) return; // waiting pages keep their place in the stack
        l.el.style.zIndex = i < k ? 10 + i : 10 + (N - i);
      });
    };
    const bookState = () => (k === 0 ? "front" : k === N ? "back" : "open");

    const updateChrome = () => {
      const s = bookState();
      if (isActive()) {
        loadAround(k);
        if (k >= N - 4) loadAll();
      }
      book.dataset.state = s;
      tilt.dataset.state = s;
      book.style.transform =
        s === "front" ? "translateX(-25%)" : s === "back" ? "translateX(25%)" : "none";

      // page-block thickness on each side
      const leftPaper = Math.max(0, Math.min(PAPER, k - 1));
      const px = (c) => `${Math.min(6, 0.3 + c * 0.28).toFixed(2)}px`;
      edgeL.style.width = px(leftPaper);
      edgeR.style.width = px(PAPER - leftPaper);

      count.textContent =
        k === 0 ? "Cover" : k === N ? "Back cover" : k === N - 1 ? "" :
        `${pad(Math.max(1, k))} / ${SPREADS}`;

      if (isActive()) syncChrome();
    };

    const tween = (l, to, dur, z) => {
      const from = l.angle;
      l.busy = true;
      l.pending = false;
      show(l, true);
      l.el.style.zIndex = z;
      animating++;
      const t0 = performance.now();
      dur = reduce ? 1 : dur * (Math.abs(to - from) / 180 || 0.3);
      const step = (now) => {
        const t = Math.min(1, (now - t0) / dur);
        setAngle(l, from + (to - from) * ease(t));
        if (t < 1) requestAnimationFrame(step);
        else {
          l.busy = false;
          animating--;
          if (!animating) leaves.forEach((x) => (x.hold = false));
          if (!animating && k === N) scheduleRewind();
          restZ();
        }
      };
      requestAnimationFrame(step);
    };

    // after the back cover closes, riffle back through every page to the cover
    let rewindTimer = null;
    const scheduleRewind = () => {
      clearTimeout(rewindTimer);
      rewindTimer = setTimeout(rewind, 700);
    };
    const rewind = () => {
      if (k !== N || animating) return;
      if (reduce) {
        k = 0;
        leaves.forEach((l) => setAngle(l, 0));
        updateChrome(); restZ();
        return;
      }
      loadAll();
      // the back cover opens slowly, pages fly, the front cover closes slowly
      let t = 0;
      for (let i = N - 1, j = 0; i >= 0; i--, j++) {
        const l = leaves[i];
        const first = i === N - 1, last = i === 0;
        const dur = first || last ? 850 : 620;
        setTimeout(() => {
          k = i;
          // bring in just the next two pages of the left stack, ready to fly
          for (const n of [i - 1, i - 2]) if (n >= 0 && !leaves[n].busy) { leaves[n].pending = true; show(leaves[n], true); }
          updateChrome();
          if (l.type === "board") Sound.flip("board", dur, 0.6);
          else if (j % 3 === 1) Sound.flip("paper", 480, 0.4);
          tween(l, 0, dur, 1000 + j);
        }, t);
        t += first ? 380 : i === 1 ? 260 : Math.max(55, 140 - j * 12);
      }
    };

    const next = () => {
      if (k >= N || animating) return;
      const l = leaves[k];
      k++;
      updateChrome();
      Sound.flip(l.type, DUR);
      tween(l, -180, DUR, 1000);
      dismissHint();
    };
    const prev = () => {
      if (k <= 0 || animating) return;
      k--;
      const l = leaves[k];
      updateChrome();
      Sound.flip(l.type, DUR);
      tween(l, 0, DUR, 1000);
      dismissHint();
    };
    // riffle through several leaves to jump somewhere
    const goto = (target) => {
      if (animating || target === k) return;
      const fwd = target > k;
      // pages showing now stay on screen until the riffle has covered them
      leaves.forEach((l, i) => { if (i >= k - 2 && i <= k + 1) l.hold = true; });
      const list = [];
      if (fwd) for (let i = k; i < target; i++) list.push(i);
      else for (let i = k - 1; i >= target; i--) list.push(i);
      k = target;
      updateChrome();
      list.forEach((i) => { loadAround(i); leaves[i].pending = true; show(leaves[i], true); });
      restZ(); // also brings in the pages around where the riffle lands
      list.forEach((i, j) => {
        setTimeout(() => {
          if (j % 2 === 0 || j === list.length - 1) Sound.flip(leaves[i].type, 520, 0.55);
          tween(leaves[i], fwd ? -180 : 0, 650, 1000 + j);
        }, j * 70);
      });
      dismissHint();
    };

    // drag / click on the open book
    let drag = null;
    book.addEventListener("pointerdown", (e) => {
      if (!isActive() || animating || e.button !== 0) return;
      const r = book.getBoundingClientRect();
      const side = e.clientX >= r.left + r.width / 2 ? "r" : "l";
      if (side === "r" && k >= N) return;
      if (side === "l" && k <= 0) return;
      drag = { side, x0: e.clientX, moved: false, pw: r.width / 2, id: e.pointerId };
    });
    addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x0;
      if (!drag.moved) {
        if (Math.abs(dx) < 6) return;
        drag.moved = true;
        book.classList.add("dragging");
        book.setPointerCapture?.(drag.id);
        drag.leaf = leaves[drag.side === "r" ? k : k - 1];
        drag.leaf.busy = true;
        drag.leaf.el.style.zIndex = 1000;
        if (drag.side === "r" && k === 0) book.style.transform = "none";
        if (drag.side === "l" && k === N) book.style.transform = "none";
      }
      let p = (drag.side === "r" ? -dx : dx) / (drag.pw * 1.3);
      p = Math.max(0, Math.min(1, p));
      drag.p = p;
      drag.v = dx - (drag.lastDx ?? dx);
      drag.lastDx = dx;
      setAngle(drag.leaf, drag.side === "r" ? -180 * p : -180 + 180 * p);
    });
    const endDrag = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      const d = drag;
      drag = null;
      book.classList.remove("dragging");
      if (!d.moved) { d.side === "r" ? next() : prev(); return; }
      const flick = d.side === "r" ? d.v < -8 : d.v > 8;
      const commit = d.p > 0.4 || flick;
      d.leaf.busy = false;
      if (commit) Sound.flip(d.leaf.type, DUR * 0.8 * (1 - d.p * 0.6), 0.85);
      if (d.side === "r") {
        if (commit) k++;
        updateChrome();
        tween(d.leaf, commit ? -180 : 0, DUR * 0.8, 1000);
      } else {
        if (commit) k--;
        updateChrome();
        tween(d.leaf, commit ? 0 : -180, DUR * 0.8, 1000);
      }
      dismissHint();
    };
    addEventListener("pointerup", endDrag);
    addEventListener("pointercancel", endDrag);

    slot.querySelector(".open-hit").addEventListener("click", () => onCoverClick(api));

    // init
    leaves.forEach((l) => setAngle(l, 0));
    restZ();
    updateChrome();
    loadFace(leaves[0].front); // cover shows on the shelf

    const api = {
      cfg, slot, tilt, book, caption,
      next, prev, goto,
      get k() { return k; },
      get N() { return N; },
      get busy() { return animating > 0 || !!drag; },
      activate() {
        const s = pickSize();
        if (s !== size && (s === "lg" || !allLoaded)) size = s;
        loadAround(k);
        updateChrome();
      },
      upgrade() {
        if (pickSize() === "lg" && size === "sm") { size = "lg"; loadAround(k); }
      },
      updateChrome,
    };
    return api;
  }

  // ---------- library / reading modes ----------
  const books = BOOKS.map(createBook);

  // carousel sizing: one big cover in the middle, neighbours ~60% of it
  let focusIdx = 0;
  // library view: "carousel" (one big, neighbours small) or "grid" (all side by side, same size)
  let view = "carousel";
  try { if (localStorage.getItem("library-view") === "grid") view = "grid"; } catch {}
  let geo = { pw: 0, focus: 0.75, side: 0.45, gap: 60 };
  const fitShelf = () => {
    const pw = books[0].book.offsetWidth / 2;
    const ph = books[0].book.offsetHeight;
    const byH = (innerHeight - 220) / (ph + 70);
    const byW = (innerWidth * 0.62) / pw; // leave room for the neighbour to peek in
    const focus = Math.max(0.3, Math.min(0.92, byH, byW));
    const side = focus * 0.6;
    const gap = Math.max(28, Math.min(90, innerWidth * 0.06));
    geo = { pw, focus, side, gap };
    // grid: every cover the same size, all fitting across the screen
    const gridW = (innerWidth - 48 - gap * (books.length - 1)) / (books.length * pw);
    const grid = Math.max(0.2, Math.min(0.62, gridW, byH));
    const root = document.documentElement.style;
    root.setProperty("--grid-s", grid.toFixed(4));
    root.setProperty("--focus-s", focus.toFixed(4));
    root.setProperty("--side-s", side.toFixed(4));
    root.setProperty("--shelf-gap", `${gap}px`);
    layoutShelf();
  };
  // slide the row so the focused cover sits in the middle of the screen
  function layoutShelf() {
    books.forEach((b, i) => b.slot.classList.toggle("focus", i === focusIdx));
    if (mode !== "shelf" || view === "grid") { shelf.style.transform = ""; return; }
    // each slot takes (cover width + gap) in the row, thanks to the negative margins
    const w = books.map((_, i) => geo.pw * (i === focusIdx ? geo.focus : geo.side) + geo.gap);
    const total = w.reduce((a, b) => a + b, 0);
    const before = w.slice(0, focusIdx).reduce((a, b) => a + b, 0);
    shelf.style.transform = `translateX(${(total / 2 - (before + w[focusIdx] / 2)).toFixed(1)}px)`;
  }
  function focusBook(i) {
    i = Math.max(0, Math.min(books.length - 1, i));
    if (i === focusIdx) return;
    focusIdx = i;
    books.forEach((b) => (b.tilt.style.transform = ""));
    Sound.flip("board", 500, 0.25);
    syncChrome();
  }

  function syncChrome() {
    const reading = mode === "reading" && active;
    body.dataset.mode = mode;
    mark.textContent = reading ? active.cfg.title : "Digital Copies";
    backBtn.hidden = !reading;
    books.forEach((b) => {
      const away = reading && b !== active;
      // a book coming back from hidden needs a frame on screen before it can animate in
      if (!away && b.slot.style.display === "none") { b.slot.style.display = ""; b.slot.offsetWidth; }
      b.slot.classList.toggle("active", reading && b === active);
      b.slot.classList.toggle("away", away);
      clearTimeout(b.hideTimer);
      // once faded out, stop rendering it entirely
      if (away) b.hideTimer = setTimeout(() => { if (b.slot.classList.contains("away")) b.slot.style.display = "none"; }, 850);
    });
    if (reading) {
      prevBtn.disabled = active.k === 0;
      nextBtn.disabled = active.k === active.N;
      const k = active.k;
      const secs = active.cfg.sections;
      if (sectionsNav.dataset.book !== active.cfg.id) {
        sectionsNav.dataset.book = active.cfg.id;
        sectionsNav.innerHTML = secs.length > 1
          ? secs.map(([name, from], i) => `<button class="link" data-i="${i}">${name}</button>`).join("")
          : "";
      }
      sectionsNav.querySelectorAll("button").forEach((b) => {
        const [, from, to] = secs[+b.dataset.i];
        b.classList.toggle("on", k >= from && k <= to);
      });
    } else {
      const grid = view === "grid";
      prevBtn.disabled = grid || focusIdx === 0;
      nextBtn.disabled = grid || focusIdx === books.length - 1;
      if (sectionsNav.dataset.book !== "__views") {
        sectionsNav.dataset.book = "__views";
        sectionsNav.innerHTML =
          `<button class="link" data-view="carousel">Carousel</button>` +
          `<button class="link" data-view="grid">Grid</button>`;
      }
      sectionsNav.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
    }
    body.dataset.view = view;
    layoutShelf();
  }
  sectionsNav.addEventListener("click", (e) => {
    const v = e.target.closest("button[data-view]");
    if (v) {
      view = v.dataset.view;
      try { localStorage.setItem("library-view", view); } catch {}
      books.forEach((b) => (b.tilt.style.transform = ""));
      syncChrome();
      return;
    }
    const b = e.target.closest("button[data-i]");
    if (!b || !active) return;
    active.goto(active.cfg.sections[+b.dataset.i][1]);
  });

  // on the carousel: the big book opens, a smaller one slides into the middle
  function onCoverClick(b) {
    if (performance.now() - swipedAt < 400) return; // that was a swipe, not a tap
    const i = books.indexOf(b);
    if (view === "grid" || i === focusIdx) { focusIdx = i; openBook(b); }
    else focusBook(i);
  }

  function openBook(b, { instant = false } = {}) {
    if (mode === "reading" && active === b) return;
    mode = "reading";
    active = b;
    if (location.hash !== `#${b.cfg.id}`) history.pushState(null, "", `#${b.cfg.id}`);
    if (instant) noTransitions();
    syncChrome();
    b.activate();
    showHint();
  }

  // close the open book back to its cover, then return to the shelf
  function toShelf({ push = true } = {}) {
    if (mode === "shelf") return;
    const b = active;
    const finish = () => {
      focusIdx = books.indexOf(b);
      mode = "shelf";
      active = null;
      if (push && location.hash) history.pushState(null, "", location.pathname + location.search);
      syncChrome();
      books.forEach((x) => (x.tilt.style.transform = ""));
    };
    const waitIdle = (cb) => (b.busy ? requestAnimationFrame(() => waitIdle(cb)) : cb());
    waitIdle(() => {
      if (b.k === 0) return finish();
      b.goto(0);
      waitIdle(() => setTimeout(finish, 120));
    });
  }

  backBtn.addEventListener("click", () => toShelf());
  addEventListener("popstate", () => {
    const b = books.find((x) => `#${x.cfg.id}` === location.hash);
    if (b) openBook(b);
    else toShelf({ push: false });
  });

  nextBtn.addEventListener("click", () => (mode === "shelf" ? focusBook(focusIdx + 1) : active && active.next()));
  prevBtn.addEventListener("click", () => (mode === "shelf" ? focusBook(focusIdx - 1) : active && active.prev()));
  addEventListener("keydown", (e) => {
    if (mode === "shelf") {
      if (view === "carousel" && e.key === "ArrowRight") focusBook(focusIdx + 1);
      if (view === "carousel" && e.key === "ArrowLeft") focusBook(focusIdx - 1);
      if (e.key === "Enter" && e.target === document.body) openBook(books[focusIdx]);
      return;
    }
    if (!active) return;
    if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); active.next(); }
    if (e.key === "ArrowLeft") { e.preventDefault(); active.prev(); }
    if (e.key === "Escape") toShelf();
  });

  // ---------- gentle 3D tilt following the cursor ----------
  if (matchMedia("(hover: hover)").matches && !reduce) {
    stage.addEventListener("pointermove", (e) => {
      if (mode === "reading") {
        if (!active || active.busy) return;
        const x = e.clientX / innerWidth - 0.5;
        const y = e.clientY / innerHeight - 0.5;
        active.tilt.style.transform = `rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 8).toFixed(2)}deg)`;
      } else {
        // on the shelf, the book under the cursor leans toward it
        books.forEach((b) => {
          const r = b.slot.getBoundingClientRect();
          const inside = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
          if (!inside) { b.tilt.style.transform = ""; return; }
          const x = (e.clientX - (r.left + r.width / 2)) / r.width;
          const y = (e.clientY - (r.top + r.height / 2)) / r.height;
          b.tilt.style.transform = `translateY(-10px) rotateX(${(-y * 10).toFixed(2)}deg) rotateY(${(x * 14).toFixed(2)}deg)`;
        });
      }
    });
    stage.addEventListener("pointerleave", () => books.forEach((b) => (b.tilt.style.transform = "")));
  }

  // swipe the carousel on touch screens
  let swipe = null;
  stage.addEventListener("pointerdown", (e) => { if (mode === "shelf" && view === "carousel") swipe = { x: e.clientX, y: e.clientY }; });
  addEventListener("pointerup", (e) => {
    if (!swipe || mode !== "shelf") return;
    const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      swipedAt = performance.now();
      focusBook(focusIdx + (dx < 0 ? 1 : -1));
    }
  });
  let swipedAt = 0;

  // ---------- hint ----------
  let hintShown = false, hintTimer = null;
  function showHint() {
    if (hintShown) return;
    hintShown = true;
    hint.classList.remove("gone");
    hintTimer = setTimeout(dismissHint, 7000);
  }
  function dismissHint() {
    clearTimeout(hintTimer);
    hint.classList.add("gone");
  }

  function noTransitions() {
    body.classList.add("no-anim");
    requestAnimationFrame(() => requestAnimationFrame(() => body.classList.remove("no-anim")));
  }

  // ---------- init ----------
  fitShelf();
  addEventListener("resize", () => { fitShelf(); books.forEach((b) => b.upgrade()); });
  noTransitions();
  const start = books.find((x) => `#${x.cfg.id}` === location.hash);
  if (start) openBook(start, { instant: true });
  else syncChrome();
})();
