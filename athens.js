/* Athens: small motions shared by every page. All of them stay still when the system asks for reduced motion.
   - the header slims down and casts a shadow once the page scrolls
   - big buttons (Simulate, the main button on a page) lean toward the mouse and spring back
   - sections rise into place as they scroll into view (pages that mark them with data-reveal)
   - a round button brings you back to the top of a long page
   - the sun/moon button in the header switches light and dark, and remembers the choice */
(function () {
  "use strict";
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mouse = matchMedia("(hover: hover) and (pointer: fine)").matches;

  function ready(fn) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn); else fn(); }

  ready(() => {
    const bar = document.querySelector(".appbar");

    // light / dark switch
    const nav = document.querySelector(".appnav");
    if (nav) {
      const root = document.documentElement;
      const sw = document.createElement("button");
      sw.type = "button"; sw.className = "theme-btn";
      sw.innerHTML = '<svg class="moon" viewBox="0 0 20 20" aria-hidden="true"><path d="M16.5 12.6A7 7 0 0 1 7.4 3.5a7 7 0 1 0 9.1 9.1z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>'
        + '<svg class="sun" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3.6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10 1.8v2.1M10 16.1v2.1M1.8 10h2.1M16.1 10h2.1M4.2 4.2l1.5 1.5M14.3 14.3l1.5 1.5M4.2 15.8l1.5-1.5M14.3 5.7l1.5-1.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
      const label = () => {
        const dark = root.dataset.theme === "dark";
        sw.setAttribute("aria-pressed", String(dark));
        sw.setAttribute("aria-label", "Dark mode");
        sw.title = dark ? "Switch to light mode" : "Switch to dark mode";
      };
      label();
      sw.addEventListener("click", () => {
        const dark = root.dataset.theme !== "dark";
        if (!still) { root.classList.add("theme-fade"); setTimeout(() => root.classList.remove("theme-fade"), 400); }
        if (dark) root.dataset.theme = "dark"; else delete root.dataset.theme;
        try { localStorage.setItem("athens-theme", dark ? "dark" : "light"); } catch (e) { /* private mode: just this page */ }
        label();
      });
      nav.appendChild(sw);
    }

    // header and back-to-top both follow the scroll
    const top = document.createElement("button");
    top.type = "button"; top.className = "to-top"; top.setAttribute("aria-label", "Back to the top");
    top.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M4.5 9.5 10 4l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    top.addEventListener("click", () => { scrollTo({ top: 0, behavior: still ? "auto" : "smooth" }); });
    document.body.appendChild(top);
    // sit above the design page's status bar
    const dock = document.querySelector(".dock");
    const lift = () => { if (dock) document.documentElement.style.setProperty("--to-top-lift", dock.offsetHeight + "px"); };
    lift();
    if (dock && window.ResizeObserver) new ResizeObserver(lift).observe(dock);

    let ticking = false;
    const onScroll = () => {
      ticking = false;
      const y = scrollY;
      if (bar) bar.classList.toggle("slim", y > 12);
      top.classList.toggle("show", y > Math.min(400, innerHeight * 0.5));
    };
    addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
    onScroll();

    // magnetic buttons: follows the pointer by a quarter of the distance, at most 6 px, and springs back on leave
    if (mouse && !still) {
      const SEL = ".btn.primary, .btn.fly";
      let cur = null;
      const release = () => { if (!cur) return; cur.style.transform = ""; const el = cur; setTimeout(() => el.classList.remove("magnet"), 50); cur = null; };
      document.addEventListener("pointermove", (e) => {
        const el = e.target instanceof Element ? e.target.closest(SEL) : null;
        if (el !== cur) release();
        if (!el || el.disabled) return;
        const r = el.getBoundingClientRect();
        const dx = Math.max(-6, Math.min(6, (e.clientX - (r.left + r.width / 2)) * 0.25));
        const dy = Math.max(-4, Math.min(4, (e.clientY - (r.top + r.height / 2)) * 0.3));
        if (cur !== el) { cur = el; el.classList.add("magnet"); }
        el.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      }, { passive: true });
      document.addEventListener("pointerleave", release);
      addEventListener("blur", release);
    }

    // scroll reveal: [data-reveal] items, or the children of [data-reveal-children], a little apart
    const items = [];
    document.querySelectorAll("[data-reveal]").forEach((el) => items.push([el, 0]));
    document.querySelectorAll("[data-reveal-children]").forEach((box) => [...box.children].forEach((el, i) => items.push([el, Math.min(i, 6) * 0.06])));
    if (still || !("IntersectionObserver" in window) || !items.length) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
    }, { threshold: 0.1 });
    for (const [el, d] of items) {
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) continue; // already on screen: no need to animate it in
      el.classList.add("rv");
      if (d) el.style.setProperty("--rv-delay", d + "s");
      io.observe(el);
    }
  });
})();
