// Data and helpers used by both the public page and the moderation page.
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

  document.documentElement.style.setProperty("--month-color", MONTH_COLORS[new Date().getMonth()]);

  const CATEGORIES = [
    {
      id: "tier1", name: "Tier 1: All-in-one",
      description: "Just copy to your memory stick and play.",
      icon: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3.5v3M20.5 12h-3M12 20.5v-3M3.5 12h3"/>'
    },
    {
      id: "tier2", name: "Tier 2: Drag and Drop",
      description: "Copy the EBOOT and add any required asset folders.",
      icon: '<path d="M3 7.5h18v13H3zM2 7.5l2-4h5l2 4M8 3.5v4M3 12h18"/><path d="M9 15h6"/>'
    },
    {
      id: "tier3", name: "Tier 3: Conversion Required",
      description: "Use a PC or an online tool to repack or convert the original assets.",
      icon: '<path d="M7 7h13l-3-3M17 17H4l3 3"/><path d="M20 7l-3 3M4 17l3-3"/>'
    },
    {
      id: "tier4", name: "Tier 4: Compile It Yourself",
      description: "Requires setting up the pspdev toolchain.",
      icon: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>'
    },
    {
      id: "tier5", name: "Tier 5: Forbidden",
      description: "Cannot be listed here because the release contains game assets. Google is your friend.",
      icon: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>'
    },
    {
      id: "wip", name: "Work in Progress",
      description: "No public release yet.",
      icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'
    },
    {
      id: "recreations", name: "Not Quite Ports (Recreations)",
      description: "Custom engines or fan remakes built from scratch.",
      icon: '<path d="M6.5 9h11a4 4 0 0 1 3.8 5.2l-.8 2.5a2 2 0 0 1-3.2 1l-2.2-1.7h-6.2l-2.2 1.7a2 2 0 0 1-3.2-1l-.8-2.5A4 4 0 0 1 6.5 9Z"/><path d="M8 11.5v4M6 13.5h4M16.5 12.5h.01M18.5 14.5h.01"/>'
    },
    {
      id: "wip_recreations", name: "WIP Recreations",
      description: "",
      icon: '<path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/><path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z"/>'
    },
    {
      id: "abandoned", name: "Abandoned / Dormant",
      description: "No updates in over 2 months and never released, or the repository was deleted.",
      icon: '<path d="M3 7h18v14H3zM2 7l2-4h16l2 4"/><path d="M9 11h6M9 15h6"/>'
    }
  ];

  const byId = (id) => document.getElementById(id);

  // Creates an element. Keys that are DOM properties are assigned, anything
  // else (aria-*, data-*) becomes an attribute. Falsy children are skipped.
  function el(tag, props = {}, ...children) {
    const element = document.createElement(tag);
    element.append(...children.filter(Boolean));
    // Assigned after the children so that <select value> can find its option.
    for (const [key, value] of Object.entries(props)) {
      if (key in element) element[key] = value;
      else element.setAttribute(key, value);
    }
    return element;
  }

  const options = (items) => items.map(([value, textContent]) => el("option", { value, textContent }));
  const categoryOptions = () => options(CATEGORIES.map(({ id, name }) => [id, name]));
  const categoryName = (id) => CATEGORIES.find((category) => category.id === id)?.name;

  // PSP-1000 compatibility is true, false or null; form controls use strings.
  const pspChoice = (value) => typeof value === "boolean" ? String(value) : "null";
  const pspFromChoice = (choice) => choice === "null" ? null : choice === "true";

  const displayTitle = (entry) => String(entry.title || entry.url || "Untitled");
  const clickCount = (entry) => Math.max(0, Number(entry.clicks) || 0);
  const compareText = (left, right) =>
    String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });

  function isHttpsUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
    } catch {
      return false;
    }
  }

  const screenshot = (props) =>
    el("img", { loading: "lazy", decoding: "async", referrerPolicy: "strict-origin-when-cross-origin", ...props });

  // A live preview of the screenshot URL typed into `input`.
  function imagePreview(input, { className = "", label = "Screenshot preview" } = {}) {
    const image = screenshot({ alt: "Port screenshot preview" });
    const caption = el("span", { textContent: label });
    const element = el("span", { className: `image-url-preview ${className}`.trim() }, image, caption);
    const update = () => {
      const url = input.value.trim();
      element.hidden = !isHttpsUrl(url);
      if (element.hidden) return image.removeAttribute("src");
      image.hidden = false;
      image.src = url;
    };
    image.addEventListener("error", () => {
      image.hidden = true;
      caption.textContent = "Image could not be loaded";
    });
    image.addEventListener("load", () => { caption.textContent = label; });
    input.addEventListener("input", update);
    update();
    return { element, update };
  }

  const TOAST_DURATION = { success: 4800, error: 10000, info: 4200 };

  // Shows a notification and returns a function that dismisses it.
  // A duration of 0 keeps it open until dismissed.
  function toast(message, type = "info", duration = TOAST_DURATION[type]) {
    let region = byId("xmb-toast-region");
    if (!region) {
      region = el("div", {
        id: "xmb-toast-region", className: "xmb-toast-region", role: "region",
        "aria-label": "Notifications", "aria-live": "polite", "aria-relevant": "additions"
      });
      document.body.append(region);
    }

    const close = el("button", {
      type: "button", className: "xmb-toast-close", "aria-label": "Dismiss notification", textContent: "×"
    });
    const element = el("div", { className: `xmb-toast xmb-toast-${type}`, role: type === "error" ? "alert" : "status" },
      el("span", { className: "xmb-toast-text", textContent: message }), close);
    region.append(element);

    let timer;
    const dismiss = () => {
      clearTimeout(timer);
      element.classList.remove("is-visible");
      setTimeout(() => element.remove(), 220);
    };
    close.addEventListener("click", dismiss);
    if (duration > 0) timer = setTimeout(dismiss, duration);
    requestAnimationFrame(() => element.classList.add("is-visible"));

    // Keep the notification corner tidy if several requests finish together.
    while (region.children.length > 4) region.firstElementChild.remove();
    return dismiss;
  }

  // --- Similar titles (duplicate warning) ---

  // Words too common to link two titles.
  const FILLER_WORDS = new Set(["the", "a", "an", "of", "and", "for", "to", "in", "on",
    "psp", "port", "portable", "edition", "remake", "demake", "demo", "hd"]);
  // Words that are not enough on their own, but count alongside another word.
  const WEAK_WORDS = new Set(["super", "new", "game", "world", "mini", "legend", "story", "war"]);
  const SHORTHAND = { gta: "grand theft auto", cod: "call of duty", nfs: "need for speed" };
  const ROMAN = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };

  function titleWords(title) {
    return String(title || "")
      .replace(/\([^)]*\)/g, " ")
      .normalize("NFKD").replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .split(/[^\p{L}\p{N}]+/u)
      .flatMap((word) => (SHORTHAND[word] || ROMAN[word] || word).split(" "))
      .filter((word) => word && !FILLER_WORDS.has(word));
  }

  // True when one insertion, deletion or substitution separates the strings.
  function oneTypoApart(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let start = 0;
    while (start < a.length && a[start] === b[start]) start += 1;
    let end = 0;
    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
    return Math.max(a.length, b.length) - start - end <= 1;
  }

  // 0 means unrelated; a higher score means a closer match.
  function titleSimilarity(left, right) {
    const a = [...new Set(titleWords(left))];
    const b = [...new Set(titleWords(right))];
    if (!a.length || !b.length) return 0;
    const [joinedA, joinedB] = [a.join(""), b.join("")];
    if (joinedA === joinedB) return 3;
    // Typos and spacing ("Spelunkey", "Out Run"), but not sequel numbers.
    if (Math.min(joinedA.length, joinedB.length) >= 5 && oneTypoApart(joinedA, joinedB)
      && joinedA.replace(/\D/g, "") === joinedB.replace(/\D/g, "")) return 2;

    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    const isName = (word) => !/^\d+$/.test(word);
    const shared = short.filter((word) => long.includes(word) && isName(word));
    const names = short.filter(isName);
    // Every name word of the shorter title appears in the longer: "Doom" / "Doom RPG".
    const contained = shared.length === names.length
      && shared.some((word) => word.length >= 3 && !WEAK_WORDS.has(word));
    // Two shared words covering at least half: "Mario Kart 64" / "Mario Kart DS".
    const overlapping = shared.length >= 2 && shared.length * 2 >= names.length;
    return contained || overlapping ? 1 + shared.length / long.length : 0;
  }

  window.PSP = {
    titleSimilarity,
    CATEGORIES, byId, el, options, categoryOptions, categoryName, pspChoice, pspFromChoice,
    displayTitle, clickCount, compareText, isHttpsUrl, screenshot, imagePreview, toast
  };
})();
