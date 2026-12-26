(() => {
  "use strict";

  const {
    CATEGORIES, byId, el, options, categoryOptions, categoryName, pspChoice, pspFromChoice,
    displayTitle, clickCount, compareText, isHttpsUrl, screenshot, imagePreview, toast, titleSimilarity
  } = window.PSP;

  const TILE_BATCH_SIZE = 18;
  const FEATURED_CATEGORIES = ["tier1", "tier2", "tier3"];
  const COLLAPSED_CATEGORY = "abandoned";

  // Sort menu: label -> the value an entry is sorted by.
  const SORTS = [
    ["Title", displayTitle],
    ["Author", (entry) => entry.author || ""],
    ["PSP-1000", (entry) => entry.psp1000 === false ? 0 : entry.psp1000 === true ? 1 : 2],
    ["Added", (entry) => dateValue(entry.added, "")],
    ["Clicks", clickCount]
  ];
  const CLICKS_SORT = SORTS.length - 1;

  const categoryTileLists = new Map();
  let searchTileList = null;
  let loadedEntries = [];
  // A category the visitor asked for before its tiles existed.
  let pendingCategory = null;

  const dateValue = (value, fallback = "—") => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;
  const pspMark = (value) => value === true ? "✔️" : value === false ? "❌" : "❔";
  const clickLabel = (count) => `${new Intl.NumberFormat().format(count)} ${count === 1 ? "click" : "clicks"}`;

  // The entry's title, linked (with click tracking) when it has a URL.
  function titleContent(entry, className) {
    if (!entry.url) return displayTitle(entry);
    const link = el("a", {
      className, href: entry.url, target: "_blank", rel: "noopener noreferrer", textContent: displayTitle(entry)
    });
    link.addEventListener("click", (event) => {
      if (event.isTrusted) window.PSP_API.trackClick(entry.id);
    });
    return link;
  }

  // --- Community highlights ---

  // FNV-1a: deterministic across browsers, visitors and page loads.
  function hashForDailyPick(value) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
      hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
    }
    return hash >>> 0;
  }

  // Code-unit order, so that ties break identically for every visitor.
  const compareStable = (a, b) => a < b ? -1 : a > b ? 1 : 0;

  const placeholder = (tag, textContent) => el(tag, { className: "highlight-loading", textContent });

  function renderTopClicks(entries) {
    const top = [...entries]
      .sort((a, b) => clickCount(b) - clickCount(a) || compareStable(displayTitle(a), displayTitle(b)))
      .slice(0, 3);

    const places = top.map((entry, index) => {
      const rank = index + 1;
      return el("li", { className: `top-clicks-place rank-${rank}` },
        el("span", { className: "top-clicks-medal", textContent: rank, "aria-label": `Rank ${rank}` }),
        el("div", { className: "top-clicks-title" }, titleContent(entry, "spotlight-entry-link")),
        el("div", { className: "top-clicks-author", textContent: entry.author || "Unknown author" }),
        el("div", { className: "top-clicks-total", textContent: clickLabel(clickCount(entry)) }));
    });
    byId("top-clicks-list").replaceChildren(...(places.length ? places : [placeholder("li", "No ports to rank yet.")]));
  }

  // One eligible port per UTC day, the same for every visitor.
  function renderFeaturedPort(entries) {
    const container = byId("featured-port-content");
    const today = new Date().toISOString().slice(0, 10);
    const [pick] = entries
      .filter((entry) => FEATURED_CATEGORIES.includes(entry.category))
      .map((entry) => ({ entry, key: String(entry.id), score: hashForDailyPick(`${today}|${entry.id}`) }))
      .sort((a, b) => a.score - b.score || compareStable(a.key, b.key));
    if (!pick) return container.replaceChildren(placeholder("p", "No eligible Tier 1–3 ports are available yet."));

    const { entry } = pick;
    const dateLabel = new Intl.DateTimeFormat(undefined, {
      timeZone: "UTC", month: "long", day: "numeric", year: "numeric"
    }).format(new Date(`${today}T00:00:00Z`));

    container.replaceChildren(el("article", { className: "featured-port-card" },
      el("div", { className: "featured-port-date", textContent: `${dateLabel} · UTC` }),
      el("div", { className: "featured-port-pick-label", textContent: "TODAY'S PICK" }),
      el("h3", { className: "featured-port-title" }, titleContent(entry, "featured-port-link")),
      el("p", {
        className: "featured-port-details",
        textContent: [entry.author, categoryName(entry.category)].filter(Boolean).join("  ·  ")
      }),
      !entry.url && el("span", { className: "featured-port-no-link", textContent: "No public link available" })));
  }

  // Built from the already loaded list. Plain links, so no click tracking requests.
  function renderNewest(entries, listId, categories) {
    const newest = entries
      .filter((entry) => categories.includes(entry.category) && dateValue(entry.added, ""))
      .sort((a, b) => compareStable(b.added, a.added) || Number(b.id) - Number(a.id))
      .slice(0, 3);

    const rows = newest.map((entry) => el("li", {},
      entry.url
        ? el("a", {
          className: "spotlight-entry-link", href: entry.url, target: "_blank", rel: "noopener noreferrer",
          textContent: displayTitle(entry)
        })
        : el("span", { textContent: displayTitle(entry) }),
      el("span", {
        className: "newest-details",
        textContent: [entry.author, categoryName(entry.category), entry.added].filter(Boolean).join(" · ")
      })));
    byId(listId).replaceChildren(...(rows.length ? rows : [placeholder("li", "No ports added yet.")]));
  }

  // --- Public edit dialog ---

  const field = (caption, control, ...extras) =>
    el("label", { className: "field" }, el("span", { textContent: caption }), control, ...extras);
  const wide = (element) => {
    element.classList.add("field-wide");
    return element;
  };
  const hint = (textContent) => el("span", { className: "field-hint", textContent });
  const urlInput = (name, value) =>
    el("input", { type: "url", name, value: value || "", maxLength: 2048, placeholder: "https://…" });

  function createEditDialog(entry) {
    const dialog = el("dialog", { className: "public-edit-dialog", "aria-label": `Edit ${displayTitle(entry)}` });

    const url = urlInput("url", entry.url);
    const imageUrl = urlInput("imageUrl", entry.imageUrl);
    const category = el("select", { name: "category", required: true, value: entry.category }, ...categoryOptions());
    const psp1000 = el("select", { name: "psp1000", value: pspChoice(entry.psp1000) },
      ...options([["null", "Not set"], ["true", "Yes (✔️)"], ["false", "No (❌)"]]));
    const notes = el("textarea", {
      name: "notes", rows: 3, maxLength: 300, value: entry.notes || "", placeholder: "Optional details about the port…"
    });
    const honeypot = el("input", { type: "text", name: "website", tabIndex: -1, autocomplete: "off" });

    const save = el("button", { type: "submit", className: "button primary", textContent: "Save changes" });
    const cancel = el("button", { type: "button", className: "button secondary", textContent: "Cancel" });
    const close = el("button", {
      type: "button", className: "public-edit-dialog-close", "aria-label": "Close edit dialog", textContent: "×"
    });

    const form = el("form", { className: "public-edit-form" },
      el("div", { className: "public-edit-grid" },
        el("label", { className: "field" },
          el("span", { className: "field-inline-label" },
            el("span", { className: "field-label-title", textContent: "URL (optional)" }),
            hint("No copyrighted game assets in linked pages.")),
          url),
        wide(field("Port screenshot image URL (optional)", imageUrl,
          hint("Use a screenshot of this PSP port—not promo art or a screenshot of the original game."),
          imagePreview(imageUrl).element)),
        field("Category", category),
        field("PSP-1000 compatibility", psp1000),
        wide(field("Notes (optional, up to 300 characters)", notes))),
      el("div", { className: "website-field", "aria-hidden": "true" },
        el("label", {}, "Leave this field empty", honeypot)),
      el("div", { className: "public-edit-actions" }, save, cancel));

    dialog.append(el("div", { className: "public-edit-dialog-content" },
      el("div", { className: "public-edit-dialog-header" },
        el("h2", { className: "public-edit-dialog-title", textContent: "Suggest an edit" }),
        close),
      el("p", {
        className: "field-hint public-edit-note",
        textContent: "Title and author cannot be changed. URL, port screenshot, category, PSP-1000 compatibility, and optional notes can be edited. Changes appear immediately and are flagged for moderator re-check."
      }),
      form));

    close.addEventListener("click", () => dialog.close());
    cancel.addEventListener("click", () => dialog.close());
    // Clicking the dimmed backdrop closes the dialog; clicks inside do not.
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      save.disabled = true;
      save.textContent = "Saving…";
      try {
        await window.PSP_API.editEntry(entry.id, {
          url: url.value.trim(),
          imageUrl: imageUrl.value.trim(),
          category: category.value,
          psp1000: pspFromChoice(psp1000.value),
          notes: notes.value,
          website: honeypot.value
        });
        toast("Entry updated. It remains visible and has been flagged for moderator re-check.", "success");
        dialog.close();
        await loadBoard();
      } catch (error) {
        toast(error.message, "error");
      } finally {
        save.disabled = false;
        save.textContent = "Save changes";
      }
    });
    return dialog;
  }

  function editButtonFor(entry) {
    const button = el("button", {
      type: "button", className: "inline-edit-button", textContent: "Edit",
      "aria-haspopup": "dialog", "aria-expanded": "false"
    });
    // Built on first use and kept, so unsaved input survives closing it.
    let dialog;
    button.addEventListener("click", () => {
      if (!dialog) {
        dialog = createEditDialog(entry);
        dialog.addEventListener("close", () => {
          button.setAttribute("aria-expanded", "false");
          dialog.remove();
          if (button.isConnected) button.focus();
        });
      }
      if (dialog.open) return;
      document.body.append(dialog);
      dialog.showModal();
      button.setAttribute("aria-expanded", "true");
    });
    return button;
  }

  // --- Tiles ---

  function tileScreenshot(entry) {
    const src = String(entry.imageUrl || "").trim();
    if (!isHttpsUrl(src)) return null;
    const image = screenshot({ src, alt: `Screenshot of ${entry.title || "this port"} running on PSP` });
    const figure = el("figure", { className: "port-tile-screenshot" }, image);
    image.addEventListener("error", () => figure.remove(), { once: true });
    return figure;
  }

  function createEntryTile(entry, showCategory) {
    const compatibility = entry.psp1000 === true ? "Works on PSP-1000"
      : entry.psp1000 === false ? "Does not work on PSP-1000"
      : "PSP-1000 compatibility unknown";
    const notes = String(entry.notes || "").trim();

    return el("article", { className: "port-tile" },
      el("div", { className: "port-tile-top" },
        el("h3", { className: "port-tile-title" }, titleContent(entry, "url-link")),
        editButtonFor(entry)),
      tileScreenshot(entry),
      el("p", { className: "port-tile-author", textContent: entry.author || "Unknown author" }),
      el("div", { className: "port-tile-meta" },
        el("span", {
          className: "port-tile-chip", textContent: `PSP-1000: ${pspMark(entry.psp1000)}`,
          title: compatibility, "aria-label": compatibility
        }),
        showCategory && el("span", {
          className: "port-tile-category", textContent: categoryName(entry.category) || "Other"
        }),
        el("span", { className: "port-tile-date", textContent: `Added ${dateValue(entry.added)}` })),
      notes && el("p", { className: "port-tile-notes", textContent: notes }),
      el("div", { className: "port-tile-footer" },
        el("span", { className: "port-tile-clicks", textContent: clickLabel(clickCount(entry)) })));
  }

  // A sortable, searchable grid that renders nothing until it nears the
  // viewport, then adds tiles in batches.
  function makeTileList(entries, emptyText, {
    showCategory = false, sortLabel = "Sort this category", gridLabel = "Ports in this category"
  } = {}) {
    const empty = el("p", { className: "tile-empty-state", textContent: emptyText, hidden: entries.length > 0 });
    const element = el("div", { className: "category-tile-list" }, empty);
    if (!entries.length) return { element, activate() {}, setTitleQuery: () => 0 };

    const sortSelect = el("select", { className: "tile-sort-select", "aria-label": sortLabel },
      ...options(SORTS.map(([label], index) => [index, label])));
    const directionButton = el("button", {
      type: "button", className: "tile-sort-direction", "aria-label": "Toggle sort direction"
    });
    const controls = el("div", { className: "tile-sortbar" },
      el("label", { className: "tile-sort-label" }, "Sort by", sortSelect), directionButton);
    const grid = el("div", { className: "port-tile-grid", "aria-live": "polite", "aria-label": gridLabel });
    const status = el("p", {
      className: "tile-load-status", "aria-live": "polite", textContent: "Tiles load as you scroll"
    });
    const loadMore = el("button", {
      type: "button", className: "tile-load-more button secondary small", textContent: "Load more ports", hidden: true
    });
    const sentinel = el("div", { className: "tile-load-sentinel", "aria-hidden": "true", hidden: true });
    const footer = el("div", { className: "tile-list-footer" }, status, loadMore, sentinel);
    element.append(controls, grid, footer);

    let direction = 1;
    let query = "";
    let matches = entries;
    let rendered = 0;
    let activated = false;
    let batchObserver;
    let startObserver;

    function showMatches() {
      matches = query
        ? entries.filter((entry) => String(entry.title || "").toLocaleLowerCase().includes(query))
        : entries;
      empty.textContent = query ? "No titles match your search." : emptyText;
      empty.hidden = matches.length > 0;
      controls.hidden = grid.hidden = footer.hidden = matches.length === 0;
    }

    function showDirection() {
      directionButton.textContent = direction === 1 ? "Ascending ↑" : "Descending ↓";
    }

    function loadNextBatch() {
      const batch = matches.slice(rendered, rendered + TILE_BATCH_SIZE);
      grid.append(...batch.map((entry) => createEntryTile(entry, showCategory)));
      rendered += batch.length;

      const complete = rendered >= matches.length;
      status.textContent = `Showing ${rendered.toLocaleString()} of ${matches.length.toLocaleString()} ports`;
      loadMore.hidden = sentinel.hidden = complete;
      // Re-observing loads another batch if the sentinel is still near the
      // viewport, and pauses once it scrolls farther away.
      batchObserver?.unobserve(sentinel);
      if (!complete) batchObserver?.observe(sentinel);
    }

    function render() {
      activated = true;
      startObserver?.disconnect();
      showMatches();
      const value = SORTS[Number(sortSelect.value)][1];
      // Ties fall back to the title, then to the original order (stable sort).
      matches = [...matches].sort((a, b) =>
        compareText(value(a), value(b)) * direction || compareText(displayTitle(a), displayTitle(b)));
      grid.replaceChildren();
      rendered = 0;
      loadNextBatch();
    }

    showDirection();
    sortSelect.addEventListener("change", () => {
      direction = Number(sortSelect.value) === CLICKS_SORT ? -1 : 1;
      showDirection();
      render();
    });
    directionButton.addEventListener("click", () => {
      direction = -direction;
      showDirection();
      render();
    });
    loadMore.addEventListener("click", loadNextBatch);

    const activate = () => {
      if (!activated) render();
    };

    if ("IntersectionObserver" in window) {
      // Both margins extend only below the viewport. Rendering a section above
      // a navigation target would change its height and move the destination.
      const whenNear = (rootMargin, callback) => new IntersectionObserver((observations) => {
        if (observations.some((observation) => observation.isIntersecting)) callback();
      }, { rootMargin: `0px 0px ${rootMargin}px 0px` });
      batchObserver = whenNear(520, loadNextBatch);
      startObserver = whenNear(700, render);
      startObserver.observe(element);
    } else {
      render();
    }

    return {
      element,
      activate,
      // Returns the number of matching titles.
      setTitleQuery(value) {
        query = value.trim().toLocaleLowerCase();
        if (activated) render();
        else showMatches();
        return matches.length;
      }
    };
  }

  // --- Categories and navigation ---

  function scrollToCategory(id) {
    const section = byId(id);
    if (section.tagName === "DETAILS") section.open = true;

    // Wait two frames so the first tile batch is laid out before measuring.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const top = scrollY + section.getBoundingClientRect().top - 20;
      const root = document.documentElement;
      // Jump instantly: with smooth scrolling the layout can drift mid-way.
      root.style.scrollBehavior = "auto";
      scrollTo({ top: Math.max(0, top), behavior: "auto" });
      requestAnimationFrame(() => { root.style.scrollBehavior = ""; });
    }));
  }

  function setupSections() {
    const nav = byId("category-nav");
    const links = new Map();
    const setActive = (id) => links.forEach((link, linkId) => {
      link.classList.toggle("is-active", linkId === id);
      if (linkId === id) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });

    for (const { id, name, description, icon } of CATEGORIES) {
      const iconElement = el("span", { className: "xmb-category-icon", "aria-hidden": "true" });
      iconElement.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>`;
      const link = el("a", { className: "xmb-category-link", href: `#${id}`, title: name, "aria-label": name },
        iconElement, el("span", { className: "xmb-category-label", textContent: name }));
      // Native anchor jumps are unreliable with lazy tiles: render the
      // destination first, then scroll to it.
      link.addEventListener("click", (event) => {
        event.preventDefault();
        setActive(id);
        byId(id).open = true;
        const tileList = categoryTileLists.get(id);
        if (tileList) {
          tileList.activate();
          scrollToCategory(id);
        } else {
          pendingCategory = id;
        }
        if (location.hash !== `#${id}`) history.pushState(null, "", `#${id}`);
      });
      links.set(id, link);
      nav.append(link);

      const collapsible = id === COLLAPSED_CATEGORY;
      const heading = el("h2", { textContent: name });
      byId("categories").append(el(collapsible ? "details" : "section",
        { id, className: collapsible ? "category-block category-collapsible" : "category-block" },
        collapsible ? el("summary", { className: "category-summary" },
          heading,
          el("span", { className: "category-disclosure-icon", "aria-hidden": "true", textContent: "+" })) : heading,
        description && el("p", { className: "category-description", textContent: description }),
        el("div", { className: "category-tile-holder" })));
    }

    // Highlight the category currently in view.
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver((observations) => {
        const [visible] = observations
          .filter((observation) => observation.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible) setActive(visible.target.id);
      }, { rootMargin: "-18% 0px -66% 0px", threshold: [0, 0.15, 0.35] });
      CATEGORIES.forEach(({ id }) => observer.observe(byId(id)));
    }

    // Submitters must pick a category explicitly; the placeholder stays selected.
    byId("submission-category").append(...categoryOptions());
  }

  // --- Search ---

  function applyTitleSearch() {
    const query = byId("title-search").value.trim();
    const searching = query !== "";
    const total = searchTileList?.setTitleQuery(query) ?? 0;

    // Searching hides everything but the header and the results.
    document.body.classList.toggle("search-active", searching);
    byId("search-results-view").hidden = !searching;
    byId("categories").classList.toggle("is-search-hidden", searching);
    byId("clear-title-search").hidden = !searching;

    const status = byId("title-search-status");
    status.hidden = !searching;
    if (!searching) return;
    searchTileList?.activate();
    status.textContent = total
      ? `${total.toLocaleString()} ${total === 1 ? "title" : "titles"} found`
      : "No titles found.";
  }

  function setupTitleSearch() {
    const input = byId("title-search");
    input.addEventListener("input", applyTitleSearch);
    byId("clear-title-search").addEventListener("click", () => {
      input.value = "";
      applyTitleSearch();
      input.focus();
    });
  }

  // --- Data ---

  function scrollToPendingCategory() {
    if (!pendingCategory) return;
    categoryTileLists.get(pendingCategory)?.activate();
    scrollToCategory(pendingCategory);
    pendingCategory = null;
  }

  // Unverified submissions are shown too; the public API omits the flag.
  function renderBoard(entries) {
    loadedEntries = entries;
    for (const { id } of CATEGORIES) {
      const tileList = makeTileList(
        entries.filter((entry) => entry.category === id), "No entries in this category yet.");
      byId(id).querySelector(".category-tile-holder").replaceChildren(tileList.element);
      categoryTileLists.set(id, tileList);
    }
    searchTileList = makeTileList(entries, "No titles match your search.", {
      showCategory: true, sortLabel: "Sort search results", gridLabel: "All matching ports"
    });
    byId("search-results-holder").replaceChildren(searchTileList.element);

    scrollToPendingCategory();
    renderTopClicks(entries);
    renderFeaturedPort(entries);
    renderNewest(entries, "newest-releases-list", ["tier1", "tier2", "tier3", "tier4", "tier5", "recreations"]);
    renderNewest(entries, "newest-wip-list", ["wip", "wip_recreations"]);
    applyTitleSearch();
  }

  async function loadBoard() {
    const loadError = byId("load-error");
    try {
      renderBoard(await window.PSP_API.getEntries());
      loadError.classList.add("hidden");
    } catch (error) {
      loadError.textContent = error.message;
      loadError.classList.remove("hidden");
      scrollToPendingCategory();
    }
    byId("loading").classList.add("hidden");
  }

  // --- Submission form ---

  // Resolves to true when nothing similar is listed or the visitor adds anyway.
  // Uses the list already on the page, so it makes no extra requests.
  function confirmNotDuplicate(title) {
    const similar = loadedEntries
      .map((entry) => ({ entry, score: titleSimilarity(title, entry.title) }))
      .filter((match) => match.score > 0)
      .sort((a, b) => b.score - a.score || compareText(displayTitle(a.entry), displayTitle(b.entry)));
    if (!similar.length) return Promise.resolve(true);

    byId("similar-ports-list").replaceChildren(...similar.map(({ entry }) => el("li", {},
      // A plain link: checking for duplicates should not count as a click.
      entry.url
        ? el("a", { href: entry.url, target: "_blank", rel: "noopener noreferrer", textContent: displayTitle(entry) })
        : el("strong", { textContent: displayTitle(entry) }),
      el("span", {
        textContent: [entry.author || "Unknown author", categoryName(entry.category)].filter(Boolean).join(" · ")
      }))));

    const dialog = byId("similar-ports");
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "add"), { once: true });
    });
  }

  function setupSubmission() {
    const form = byId("submission-form");
    const controls = form.elements;
    const preview = imagePreview(controls.imageUrl, { label: "Preview" });
    controls.imageUrl.parentElement.append(preview.element);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = form.querySelector('button[type="submit"]');
      if (!await confirmNotDuplicate(controls.title.value)) return;
      submit.disabled = true;
      const dismissPending = toast("Submitting…", "info", 0);
      try {
        await window.PSP_API.submit({
          title: controls.title.value.trim(),
          url: controls.url.value.trim(),
          imageUrl: controls.imageUrl.value.trim(),
          author: controls.author.value.trim(),
          category: controls.category.value,
          psp1000: pspFromChoice(controls.psp1000.value),
          notes: controls.notes.value,
          website: controls.website.value
        });
        form.reset();
        preview.update();
        dismissPending();
        toast("Submitted. It now appears in its category and is awaiting moderator verification.", "success");
        await loadBoard();
      } catch (error) {
        dismissPending();
        toast(error.message, "error");
      } finally {
        submit.disabled = false;
      }
    });
  }

  function setupDatabaseDownload() {
    const url = window.PSP_API.entriesUrl;
    if (!url.startsWith("https://")) return;
    const link = byId("database-download");
    link.href = url;
    link.title = "Download the same public JSON data used to display the directory. Private moderation metadata is excluded.";
  }

  function setupCategoryHelp() {
    const dialog = byId("category-help");
    byId("category-help-button").addEventListener("click", () => dialog.showModal());
    // Clicking the dimmed backdrop closes the dialog; clicks inside do not.
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  setupSections();
  setupCategoryHelp();
  setupSubmission();
  setupTitleSearch();
  setupDatabaseDownload();
  loadBoard();
})();
