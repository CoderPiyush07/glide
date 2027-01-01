// Glide landing page — minimal enhancement only.
// The page works fully without JavaScript.
(function () {
  "use strict";
  document.documentElement.classList.add("js");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Scroll progress bar
  var bar = document.createElement("div");
  bar.className = "scroll-progress";
  document.body.appendChild(bar);
  function onScroll() {
    var max = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.width = (max > 0 ? (window.scrollY / max) * 100 : 0) + "%";
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  // Reveal on scroll, staggered inside each group
  var groups = [".features .feature", ".steps .step-card", ".faq details"];
  var singles = ".section .label, .section h2, .section-sub, .cta, footer";
  var revealEls = [];
  groups.forEach(function (sel) {
    document.querySelectorAll(sel).forEach(function (el, i) {
      el.style.transitionDelay = (i * 0.12) + "s";
      revealEls.push(el);
    });
  });
  document.querySelectorAll(singles).forEach(function (el) { revealEls.push(el); });
  revealEls.forEach(function (el) { el.classList.add("reveal"); });
  if (reduce || !("IntersectionObserver" in window)) {
    revealEls.forEach(function (el) { el.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.15, rootMargin: "0px 0px -40px 0px" });
    revealEls.forEach(function (el) { io.observe(el); });
  }
  // Close other FAQ items when one opens (accordion behaviour).
  var items = document.querySelectorAll(".faq details");
  items.forEach(function (item) {
    item.addEventListener("toggle", function () {
      if (!item.open) return;
      items.forEach(function (other) {
        if (other !== item) other.open = false;
      });
    });
  });
})();
