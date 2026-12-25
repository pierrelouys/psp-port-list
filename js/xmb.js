(() => {
  "use strict";

  // PSP XMB's familiar monthly colour cycle, using the supplied approximate values.
  const MONTH_COLORS = [
    "#CBCBCB", // January — Grey
    "#D8BF1A", // February — Yellow
    "#6DB217", // March — Light Green
    "#E17E9A", // April — Pink
    "#178816", // May — Dark Green
    "#9A61C8", // June — Blue-ish Purple
    "#02CDC7", // July — Cyan
    "#0C76C0", // August — Dark Blue
    "#B444C0", // September — Purple
    "#E5A708", // October — Orange
    "#875B1E", // November — Brown
    "#E3412A"  // December — Red
  ];

  const NAV_ICONS = {
    tier1: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3.5v3M20.5 12h-3M12 20.5v-3M3.5 12h3"/>',
    tier2: '<path d="M3 7.5h18v13H3zM2 7.5l2-4h5l2 4M8 3.5v4M3 12h18"/><path d="M9 15h6"/>',
    tier3: '<path d="M7 7h13l-3-3M17 17H4l3 3"/><path d="M20 7l-3 3M4 17l3-3"/>',
    tier4: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
    tier5: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    wip: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    recreations: '<path d="M6.5 9h11a4 4 0 0 1 3.8 5.2l-.8 2.5a2 2 0 0 1-3.2 1l-2.2-1.7h-6.2l-2.2 1.7a2 2 0 0 1-3.2-1l-.8-2.5A4 4 0 0 1 6.5 9Z"/><path d="M8 11.5v4M6 13.5h4M16.5 12.5h.01M18.5 14.5h.01"/>',
    wip_recreations: '<path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/><path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z"/>',
    abandoned: '<path d="M3 7h18v14H3zM2 7l2-4h16l2 4"/><path d="M9 11h6M9 15h6"/>'
  };

  function ensureToastRegion() {
    let region = document.getElementById("xmb-toast-region");
    if (region) return region;
    region = document.createElement("div");
    region.id = "xmb-toast-region";
    region.className = "xmb-toast-region";
    region.setAttribute("role", "region");
    region.setAttribute("aria-label", "Notifications");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-relevant", "additions");
    document.body.append(region);
    return region;
  }

  function showToast(message, type = "info", durationMs) {
    const text = String(message || "").trim();
    if (!text) return () => {};
    const region = ensureToastRegion();
    const normalizedType = ["success", "error", "info"].includes(type) ? type : "info";
    const duration = Number.isFinite(durationMs)
      ? Math.max(0, durationMs)
      : normalizedType === "error" ? 10000 : normalizedType === "success" ? 4800 : 4200;

    const toast = document.createElement("div");
    toast.className = `xmb-toast xmb-toast-${normalizedType}`;
    toast.setAttribute("role", normalizedType === "error" ? "alert" : "status");

    const content = document.createElement("span");
    content.className = "xmb-toast-text";
    content.textContent = text;

    const close = document.createElement("button");
    close.type = "button";
    close.className = "xmb-toast-close";
    close.setAttribute("aria-label", "Dismiss notification");
    close.textContent = "×";
    toast.append(content, close);
    region.append(toast);

    let dismissed = false;
    let timer = null;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      if (timer !== null) window.clearTimeout(timer);
      toast.classList.remove("is-visible");
      window.setTimeout(() => toast.remove(), 220);
    };
    close.addEventListener("click", dismiss);
    if (duration > 0) timer = window.setTimeout(dismiss, duration);
    window.requestAnimationFrame(() => toast.classList.add("is-visible"));

    // Keep the notification corner tidy if several requests finish together.
    while (region.children.length > 4) region.firstElementChild?.remove();
    return dismiss;
  }

  window.XMB_TOAST = Object.freeze({ show: showToast });

  function applyMonthTheme() {
    const now = new Date();
    const color = MONTH_COLORS[now.getMonth()];
    document.documentElement.style.setProperty("--month-color", color);
    document.documentElement.dataset.xmbMonth = String(now.getMonth() + 1);
  }


  function enhanceCategoryNav() {
    const nav = document.getElementById("category-nav");
    if (!nav) return;

    const links = Array.from(nav.querySelectorAll("a[href^='#']"));
    const setActive = (activeLink) => {
      links.forEach((link) => {
        const active = link === activeLink;
        link.classList.toggle("is-active", active);
        if (active) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    };

    links.forEach((link) => {
      const id = link.getAttribute("href").slice(1);
      const label = link.textContent.trim();
      const icon = document.createElement("span");
      icon.className = "xmb-category-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${NAV_ICONS[id] || NAV_ICONS.tier1}</svg>`;

      const text = document.createElement("span");
      text.className = "xmb-category-label";
      text.textContent = label;

      link.replaceChildren(icon, text);
      link.classList.add("xmb-category-link");
      link.setAttribute("aria-label", label);
      link.title = label;
      link.addEventListener("click", () => setActive(link));
    });

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver((entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        const active = links.find((link) => link.getAttribute("href") === `#${visible.target.id}`);
        if (active) setActive(active);
      }, { rootMargin: "-18% 0px -66% 0px", threshold: [0, 0.15, 0.35] });

      links.forEach((link) => {
        const section = document.getElementById(link.getAttribute("href").slice(1));
        if (section) observer.observe(section);
      });
    }
  }

  applyMonthTheme();
  enhanceCategoryNav();
})();
