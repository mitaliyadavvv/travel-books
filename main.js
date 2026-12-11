(() => {
  const TITLE = "Rajastan 2026";
  const SPREADS = 25; // pages/*/01.webp is the cover, 02–25 are spreads
  const JAIPUR_END = 14, JODHPUR_END = 24; // last spread of each section
  // two sizes: lg (1400px per page, retina laptops) and sm (720px, phones)
  let size = "lg";
  const pickSize = () => {
    const pagePx = (book.getBoundingClientRect().width / 2) * (devicePixelRatio || 1);
    return pagePx > 700 ? "lg" : "sm"; // sm pages are 720px wide
  };
  const VER = 5; // bump whenever page images change, so browsers fetch the new ones
  const img = (n) => `pages/${size}/${typeof n === "number" ? String(n).padStart(2, "0") : n}.webp?v=${VER}`;

  // ---------- build the face list (in reading order) ----------
  // A face is {cls, html, style}. Leaves pair consecutive faces (front, back).
  const face = (cls, html = "", src = null) => ({ cls, html, src });
  const half = (n, side) => face(`half-${side}`, "", n);

  const leaves = [];
  // 0 — front board: cover / inside front endpaper
  leaves.push({
    type: "board", board: "#b80000",
    front: face("cover-img", "", 1),
    back: face("", `<div class="endpaper" style="--end:#b80000"></div>`),
  });
  // 1 — flyleaf / first left page
  leaves.push({
    type: "paper",
    front: face("full", "", "title"),
    back: half(2, "l"),
  });
  // 2..19 — right half of spread n / left half of spread n+1
  for (let n = 2; n < SPREADS; n++) {
    leaves.push({ type: "paper", front: half(n, "r"), back: half(n + 1, "l") });
  }
  // 20 — last right page / closing flyleaf
  leaves.push({
    type: "paper",
    front: half(SPREADS, "r"),
    back: face(""),
  });
  // 21 — back board: inside back endpaper / back cover
  leaves.push({
    type: "board", board: "#b80000",
    front: face("", `<div class="endpaper" style="--end:#ffffff"></div>`),
    back: face("back-cover", `<div>Jaipur<br>Jodhpur</div><div><div class="big">${TITLE}</div><div>November 2026</div></div>`),
  });

  const N = leaves.length; // 22
  const PAPER = leaves.filter((l) => l.type === "paper").length;

  // ---------- DOM ----------
  const book = document.getElementById("book");
  const tilt = document.getElementById("tilt");
  const stage = document.getElementById("stage");
  const prevBtn = document.getElementById("prev");
  const nextBtn = document.getElementById("next");
  const capR = document.getElementById("capR");
  const edgeL = document.getElementById("edgeL");
  const edgeR = document.getElementById("edgeR");
  const hint = document.getElementById("hint");

  const makeFace = (f, side) => {
    const el = document.createElement("div");
    el.className = `face ${side} ${f.cls}`.trim();
    el.innerHTML = f.html + `<div class="shade"></div>`;
    f.el = el;
    return el;
  };

  leaves.forEach((l, i) => {
    const el = document.createElement("div");
    el.className = `leaf ${l.type}`;
    if (l.board) el.style.setProperty("--board", l.board);
    const front = makeFace(l.front, "front");
    const back = makeFace(l.back, "back");
    el.append(front, back);
    book.appendChild(el);
    l.el = el;
    l.shadeF = front.querySelector(".shade");
    l.shadeB = back.querySelector(".shade");
    l.angle = 0;
  });

  // load images only for leaves near the open spread, so the first visit stays light
  const loadAround = (center) => {
    for (let i = Math.max(0, center - 3); i <= Math.min(N - 1, center + 4); i++) {
      for (const f of [leaves[i].front, leaves[i].back]) {
        if (f.src == null || f.loaded === size) continue;
        f.el.style.backgroundImage = `url(${img(f.src)})`;
        f.loaded = size;
      }
    }
  };

  // ---------- state ----------
  let k = 0; // number of turned leaves
  let animating = 0;

  const setAngle = (l, a) => {
    l.angle = a;
    l.el.style.transform = `rotateY(${a}deg)`;
    const t = Math.abs(a) / 180; // 0 → resting right, 1 → resting left
    // front darkens as it lifts away; back brightens as it lands
    l.shadeF.style.opacity = t < 0.5 ? (t * 0.45).toFixed(3) : 0;
    l.shadeB.style.opacity = t > 0.5 ? ((1 - t) * 0.45).toFixed(3) : 0;
  };

  const restZ = () => {
    leaves.forEach((l, i) => {
      if (l.busy) return;
      l.el.style.zIndex = i < k ? 10 + i : 10 + (N - i);
    });
  };

  const bookState = () => (k === 0 ? "front" : k === N ? "back" : "open");

  const updateChrome = () => {
    const s = bookState();
    loadAround(k);
    if (k >= N - 4) loadAll();
    book.dataset.state = s;
    tilt.dataset.state = s;
    book.style.transform =
      s === "front" ? "translateX(-25%)" : s === "back" ? "translateX(25%)" : "none";

    // page-block thickness on each side
    const leftPaper = Math.max(0, Math.min(PAPER, k - 1));
    const rightPaper = PAPER - leftPaper;
    const px = (c) => `${Math.min(6, 0.3 + c * 0.28).toFixed(2)}px`;
    edgeL.style.width = px(leftPaper);
    edgeR.style.width = px(rightPaper);

    prevBtn.disabled = k === 0;
    nextBtn.disabled = k === N;

    capR.textContent =
      k === 0 ? "Cover" : k === N ? "Back cover" : k === N - 1 ? "" :
      `${String(Math.max(1, k)).padStart(2, "0")} / ${SPREADS}`;

    document.querySelectorAll("[data-goto]").forEach((b) => {
      const g = +b.dataset.goto;
      const on = g === 0 ? k === 0 : g === 2 ? k >= 2 && k <= JAIPUR_END : k > JAIPUR_END && k <= JODHPUR_END;
      b.classList.toggle("on", on);
    });
  };

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const tween = (l, to, dur, z, done) => {
    const from = l.angle;
    l.busy = true;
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
        done && done();
        if (!animating && k === N) scheduleTurnOver();
        restZ();
      }
    };
    requestAnimationFrame(step);
  };

  const DUR = 900;

  // ---------- after the back cover closes, riffle back through every page to the cover ----------
  let turnTimer = null;
  const scheduleTurnOver = () => {
    clearTimeout(turnTimer);
    turnTimer = setTimeout(rewind, 700);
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
    // start times: the back cover opens slowly, pages fly, the front cover closes slowly
    let t = 0;
    for (let i = N - 1, j = 0; i >= 0; i--, j++) {
      const l = leaves[i];
      const first = i === N - 1, last = i === 0;
      const dur = first || last ? 850 : 620;
      setTimeout(() => {
        k = i;
        updateChrome();
        if (l.type === "board") Sound.flip("board", dur, 0.6);
        else if (j % 3 === 1) Sound.flip("paper", 480, 0.4);
        tween(l, 0, dur, 1000 + j);
      }, t);
      // gaps: ease in from the back cover, fast through the middle, a beat before the cover
      t += first ? 380 : i === 1 ? 260 : Math.max(55, 140 - j * 12);
    }
  };
  let allLoaded = false;
  const loadAll = () => {
    if (allLoaded) return;
    allLoaded = true;
    for (let i = 0; i < N; i += 6) loadAround(i + 3);
  };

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
      // 2s of soft, slightly brown noise = paper texture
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

  // riffle through several leaves to jump to a section
  const goto = (target) => {
    if (animating || target === k) return;
    const fwd = target > k;
    const list = [];
    if (fwd) for (let i = k; i < target; i++) list.push(i);
    else for (let i = k - 1; i >= target; i--) list.push(i);
    k = target;
    updateChrome();
    list.forEach((i) => loadAround(i));
    list.forEach((i, j) => {
      setTimeout(() => {
        // riffle: quieter, shorter flicks (and skip some so it doesn't machine-gun)
        if (j % 2 === 0 || j === list.length - 1) Sound.flip(leaves[i].type, 520, 0.55);
        tween(leaves[i], fwd ? -180 : 0, 650, 1000 + j);
      }, j * 70);
    });
    dismissHint();
  };

  nextBtn.addEventListener("click", next);
  prevBtn.addEventListener("click", prev);
  document.querySelectorAll("[data-goto]").forEach((b) =>
    b.addEventListener("click", () => goto(+b.dataset.goto))
  );
  addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); next(); }
    if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
  });

  // ---------- drag / click on the book ----------
  let drag = null;
  book.addEventListener("pointerdown", (e) => {
    if (animating || e.button !== 0) return;
    const r = book.getBoundingClientRect();
    const spine = r.left + r.width / 2;
    const side = e.clientX >= spine ? "r" : "l";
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
    const span = drag.pw * 1.3;
    let p = drag.side === "r" ? -dx / span : dx / span;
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
    if (!d.moved) {
      d.side === "r" ? next() : prev();
      return;
    }
    const flick = d.side === "r" ? d.v < -8 : d.v > 8;
    const commit = d.p > 0.4 || flick;
    d.leaf.busy = false;
    // after a drag the leaf only travels the rest of the way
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

  // ---------- gentle 3D tilt following the cursor ----------
  if (matchMedia("(hover: hover)").matches && !reduce) {
    stage.addEventListener("pointermove", (e) => {
      if (drag && drag.moved) return;
      const x = e.clientX / innerWidth - 0.5;
      const y = e.clientY / innerHeight - 0.5;
      tilt.style.transform = `rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 8).toFixed(2)}deg)`;
    });
    stage.addEventListener("pointerleave", () => (tilt.style.transform = ""));
  }

  let hintTimer = setTimeout(dismissHint, 7000);
  function dismissHint() {
    clearTimeout(hintTimer);
    hint.classList.add("gone");
  }

  // ---------- init ----------
  size = pickSize();
  addEventListener("resize", () => {
    const s = pickSize();
    if (s === "lg" && size === "sm") { size = s; loadAround(k); } // only ever upgrade
  });
  leaves.forEach((l) => setAngle(l, 0));
  restZ();
  // place the closed book without animating it in on first load
  book.style.transition = tilt.querySelector(".caption").style.transition = "none";
  updateChrome();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    book.style.transition = tilt.querySelector(".caption").style.transition = "";
  }));
})();
