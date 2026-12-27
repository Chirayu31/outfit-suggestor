// motion and playful extras; everything is skipped when the device asks for reduced motion
const Fun = (() => {
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const layer = (className) => {
    const e = document.createElement("div");
    e.className = className;
    e.setAttribute("aria-hidden", "true");
    document.body.append(e);
    return e;
  };
  let timer = 0;
  return {
    // replay the entrance animations once, not on every save
    enter() {
      document.body.classList.remove("entering");
      void document.body.offsetWidth;
      document.body.classList.add("entering");
      clearTimeout(timer);
      timer = setTimeout(() => document.body.classList.remove("entering"), 900);
    },
    confetti() {
      if (calm()) return;
      const box = layer("burst");
      for (let i = 0; i < 70; i++) {
        const bit = document.createElement("i");
        bit.style.cssText = `--x:${(Math.random() - 0.5) * 100}vw;--y:${-20 - Math.random() * 55}vh;--r:${Math.random() * 900 - 450}deg;`
          + `--d:${Math.random() * 0.15}s;background:${["#e8483f", "var(--ink)", "#d9a441", "#4a6f9c"][i % 4]}`;
        box.append(bit);
      }
      setTimeout(() => box.remove(), 1700);
    },
    washer() {
      if (calm()) return;
      const box = layer("washer");
      box.innerHTML = '<div class="drum"><b></b><b></b><b></b></div><p>Washing…</p>';
      setTimeout(() => box.remove(), 1500);
    },
    // flickers across the choices before landing on one
    spin(buttons, landOn, done) {
      if (calm()) return done();
      let n = 0;
      const total = buttons.length * 2 + landOn + 1;
      const tick = () => {
        buttons.forEach((b, i) => b.setAttribute("aria-pressed", i === n % buttons.length));
        if (++n < total) setTimeout(tick, 45 + (n / total) ** 3 * 200);
        else setTimeout(done, 350);
      };
      tick();
    },
    // consecutive days with a logged outfit, ending today or yesterday
    streak(log, today, addDays) {
      const days = new Set(log.map((w) => w.date));
      let d = days.has(today) ? today : addDays(today, -1), n = 0;
      while (days.has(d)) { n++; d = addDays(d, -1); }
      return n;
    },
  };
})();
