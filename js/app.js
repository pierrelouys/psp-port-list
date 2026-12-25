(() => {
  "use strict";

  const CATEGORIES = [
    { id: "tier1", name: "Tier 1: All-in-one", description: "Just copy to your memory stick and play." },
    { id: "tier2", name: "Tier 2: Drag and Drop", description: "Copy the EBOOT and add any required asset folders." },
    { id: "tier3", name: "Tier 3: Conversion Required", description: "Requires a PC to repack or convert original assets." },
    { id: "tier4", name: "Tier 4: Compile It Yourself", description: "Requires setting up the pspdev toolchain." },
    { id: "tier5", name: "Tier 5: Forbidden", description: "Cannot be listed here because the release contains game assets. Google is your friend." },
    { id: "wip", name: "Work in Progress", description: "No public release yet." },
    { id: "recreations", name: "Not Quite Ports (Recreations)", description: "Custom engines or fan remakes built from scratch." },
    { id: "wip_recreations", name: "WIP Recreations", description: "" },
    { id: "abandoned", name: "Abandoned / Dormant", description: "No updates in a long time without a release, or the repo was deleted." }
  ];

  const byId = (id) => document.getElementById(id);
  const pspValue = (value) => value === true ? "✔️" : value === false ? "❌" : "❔";
  const categoryTileLists = new Map();
  let pendingCategoryNavigation = null;
  let pendingCategoryScroll = null;

  function getHttpsImageUrl(value) {
    const raw = String(value || "").trim();
    let parsed = null;
    try { parsed = new URL(raw); } catch { /* Invalid URL. */ }
    if (!parsed || parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) return null;
    return raw;
  }
  const dateValue = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "—";

  function makeImageUrlPreview(initialUrl = "") {
    const preview = document.createElement("span");
    preview.className = "image-url-preview";
    preview.hidden = true;
    const image = document.createElement("img");
    image.alt = "Port screenshot preview";
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "strict-origin-when-cross-origin";
    const caption = document.createElement("span");
    caption.textContent = "Screenshot preview";
    preview.append(image, caption);

    function update(value) {
      const raw = String(value || "").trim();
      const imageUrl = getHttpsImageUrl(raw);
      if (!imageUrl) {
        image.removeAttribute("src");
        preview.hidden = true;
        return;
      }
      preview.hidden = false;
      image.hidden = false;
      image.src = imageUrl;
    }

    image.addEventListener("error", () => {
      image.hidden = true;
      caption.textContent = "Image could not be loaded";
    });
    image.addEventListener("load", () => {
      caption.textContent = "Screenshot preview";
    });
    update(initialUrl);
    return { element: preview, update };
  }

  function appendScreenshot(card, entry) {
    const raw = String(entry.imageUrl || "").trim();
    if (!raw) return;
    const imageUrl = getHttpsImageUrl(raw);
    if (!imageUrl) return;
    const figure = document.createElement("figure");
    figure.className = "port-tile-screenshot";
    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = `Screenshot of ${String(entry.title || "this port")} running on PSP`;
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "strict-origin-when-cross-origin";
    image.addEventListener("error", () => figure.remove(), { once: true });
    figure.append(image);
    card.append(figure);
  }

  function makeTrackedEntryLink(entry, className) {
    const link = document.createElement("a");
    link.href = entry.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = String(entry.title || entry.url || "Untitled");
    if (className) link.className = className;
    link.addEventListener("click", (event) => {
      if (event.isTrusted && entry.id !== undefined && entry.id !== null) {
        window.PSP_API.trackClick(entry.id);
      }
    });
    return link;
  }

  function compareStableText(left, right) {
    const a = String(left ?? "");
    const b = String(right ?? "");
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function hashForDailyPick(value) {
    // FNV-1a: deterministic across browsers, visitors and page loads.
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }

  function renderCommunityHighlights(entries) {
    const topList = byId("top-clicks-list");
    const featuredContent = byId("featured-port-content");
    if (!topList || !featuredContent) return;

    const ranked = [...entries].sort((left, right) => {
      const clickDifference = (Number(right.clicks) || 0) - (Number(left.clicks) || 0);
      if (clickDifference) return clickDifference;
      return compareStableText(left.title || left.url, right.title || right.url);
    }).slice(0, 3);

    topList.replaceChildren();
    if (!ranked.length) {
      const empty = document.createElement("li");
      empty.className = "highlight-loading";
      empty.textContent = "No ports to rank yet.";
      topList.append(empty);
    } else {
      ranked.forEach((entry, index) => {
        const rank = index + 1;
        const item = document.createElement("li");
        item.className = `top-clicks-place rank-${rank}`;

        const medal = document.createElement("span");
        medal.className = "top-clicks-medal";
        medal.textContent = ["1", "2", "3"][index];
        medal.setAttribute("aria-label", `Rank ${rank}`);

        const title = document.createElement("div");
        title.className = "top-clicks-title";
        if (entry.url) {
          title.append(makeTrackedEntryLink(entry, "spotlight-entry-link"));
        } else {
          title.textContent = String(entry.title || "Untitled");
        }

        const author = document.createElement("div");
        author.className = "top-clicks-author";
        author.textContent = entry.author ? String(entry.author) : "Unknown author";

        const total = document.createElement("div");
        total.className = "top-clicks-total";
        const count = Math.max(0, Number(entry.clicks) || 0);
        total.textContent = `${new Intl.NumberFormat().format(count)} ${count === 1 ? "click" : "clicks"}`;

        item.append(medal, title, author, total);
        topList.append(item);
      });
    }

    const eligible = entries.filter((entry) =>
      ["tier1", "tier2", "tier3"].includes(String(entry.category || ""))
    );
    featuredContent.replaceChildren();

    if (!eligible.length) {
      const empty = document.createElement("p");
      empty.className = "highlight-loading";
      empty.textContent = "No eligible Tier 1–3 ports are available yet.";
      featuredContent.append(empty);
      return;
    }

    // A UTC date seed makes the choice identical for all visitors using the
    // same public directory data. Sorting keys removes dependence on API order.
    const utcDay = new Date().toISOString().slice(0, 10);
    const selected = eligible
      .map((entry) => {
        const stableKey = String(entry.id ?? entry.url ?? entry.title ?? "");
        return { entry, stableKey, score: hashForDailyPick(`${utcDay}|${stableKey}`) };
      })
      .sort((left, right) => left.score - right.score || compareStableText(left.stableKey, right.stableKey))[0].entry;

    const category = CATEGORIES.find((item) => item.id === selected.category);
    const categoryName = category ? category.name : "Tier 1–3";
    const dateLabel = new Intl.DateTimeFormat(undefined, {
      timeZone: "UTC", month: "long", day: "numeric", year: "numeric"
    }).format(new Date(`${utcDay}T00:00:00Z`));

    const card = document.createElement("article");
    card.className = "featured-port-card";

    const date = document.createElement("div");
    date.className = "featured-port-date";
    date.textContent = `${dateLabel} · UTC`;

    const pickLabel = document.createElement("div");
    pickLabel.className = "featured-port-pick-label";
    pickLabel.textContent = "TODAY'S PICK";

    const title = document.createElement("h3");
    title.className = "featured-port-title";
    if (selected.url) {
      title.append(makeTrackedEntryLink(selected, "featured-port-link"));
    } else {
      title.textContent = String(selected.title || "Untitled");
    }

    const details = document.createElement("p");
    details.className = "featured-port-details";
    details.textContent = `${selected.author ? `${selected.author}  ·  ` : ""}${categoryName}`;

    card.append(date, pickLabel, title, details);
    if (!selected.url) {
      const noLink = document.createElement("span");
      noLink.className = "featured-port-no-link";
      noLink.textContent = "No public link available";
      card.append(noLink);
    }
    featuredContent.append(card);
  }

  function sortValue(entry, columnIndex) {
    switch (columnIndex) {
      case 0: return String(entry.title || entry.url || "Untitled");
      case 1: return String(entry.author || "");
      case 2: return entry.psp1000 === false ? "0 No" : entry.psp1000 === true ? "1 Yes" : "2 Not set";
      case 3: return dateValue(entry.added) === "—" ? "" : dateValue(entry.added);
      case 4: return Math.max(0, Number(entry.clicks) || 0);
      default: return "";
    }
  }

  function compareSortValues(left, right) {
    return String(left).localeCompare(String(right), undefined, {
      numeric: true,
      sensitivity: "base"
    });
  }

  function createEditDialog(entry) {
    const dialog = document.createElement("dialog");
    dialog.className = "public-edit-dialog";
    dialog.setAttribute("aria-label", `Edit ${String(entry.title || "entry")}`);

    const content = document.createElement("div");
    content.className = "public-edit-dialog-content";

    const header = document.createElement("div");
    header.className = "public-edit-dialog-header";
    const heading = document.createElement("h2");
    heading.className = "public-edit-dialog-title";
    heading.textContent = "Suggest an edit";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "public-edit-dialog-close";
    close.setAttribute("aria-label", "Close edit dialog");
    close.textContent = "×";
    close.addEventListener("click", () => dialog.close());
    header.append(heading, close);

    const note = document.createElement("p");
    note.className = "field-hint public-edit-note";
    note.textContent = "Title and author cannot be changed. URL, port screenshot, category, PSP-1000 compatibility, and optional notes can be edited. Changes appear immediately and are flagged for moderator re-check.";

    const form = document.createElement("form");
    form.className = "public-edit-form";
    const grid = document.createElement("div");
    grid.className = "public-edit-grid";

    const urlLabel = document.createElement("label");
    urlLabel.className = "field";
    const urlLabelRow = document.createElement("span");
    urlLabelRow.className = "field-inline-label";
    const urlCaption = document.createElement("span");
    urlCaption.className = "field-label-title";
    urlCaption.textContent = "URL (optional)";
    const urlHint = document.createElement("span");
    urlHint.className = "field-hint";
    urlHint.textContent = "No copyrighted game assets in linked pages.";
    urlLabelRow.append(urlCaption, urlHint);
    const urlInput = document.createElement("input");
    urlInput.type = "url";
    urlInput.name = "url";
    urlInput.maxLength = 2048;
    urlInput.value = entry.url || "";
    urlInput.placeholder = "https://…";
    urlLabel.append(urlLabelRow, urlInput);

    const imageUrlLabel = document.createElement("label");
    imageUrlLabel.className = "field field-wide";
    const imageUrlCaption = document.createElement("span");
    imageUrlCaption.textContent = "Port screenshot image URL (optional)";
    const imageUrlInput = document.createElement("input");
    imageUrlInput.type = "url";
    imageUrlInput.name = "imageUrl";
    imageUrlInput.maxLength = 2048;
    imageUrlInput.value = entry.imageUrl || "";
    imageUrlInput.placeholder = "https://…";
    const imageUrlHint = document.createElement("span");
    imageUrlHint.className = "field-hint";
    imageUrlHint.textContent = "Use a screenshot of this PSP port—not promo art or a screenshot of the original game.";
    const imagePreview = makeImageUrlPreview(imageUrlInput.value);
    imageUrlInput.addEventListener("input", () => imagePreview.update(imageUrlInput.value));
    imageUrlLabel.append(imageUrlCaption, imageUrlInput, imageUrlHint, imagePreview.element);

    const categoryLabel = document.createElement("label");
    categoryLabel.className = "field";
    const categoryCaption = document.createElement("span");
    categoryCaption.textContent = "Category";
    const categorySelect = document.createElement("select");
    categorySelect.name = "category";
    categorySelect.required = true;
    CATEGORIES.forEach((item) => {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = item.name;
      categorySelect.append(option);
    });
    categorySelect.value = entry.category;
    categoryLabel.append(categoryCaption, categorySelect);

    const pspLabel = document.createElement("label");
    pspLabel.className = "field";
    const pspCaption = document.createElement("span");
    pspCaption.textContent = "PSP-1000 compatibility";
    const pspSelect = document.createElement("select");
    pspSelect.name = "psp1000";
    [
      { value: "null", label: "Not set" },
      { value: "true", label: "Yes (✔️)" },
      { value: "false", label: "No (❌)" }
    ].forEach((item) => {
      const option = document.createElement("option");
      option.value = item.value;
      option.textContent = item.label;
      pspSelect.append(option);
    });
    pspSelect.value = entry.psp1000 === true ? "true" : entry.psp1000 === false ? "false" : "null";
    pspLabel.append(pspCaption, pspSelect);

    const notesLabel = document.createElement("label");
    notesLabel.className = "field field-wide";
    const notesCaption = document.createElement("span");
    notesCaption.textContent = "Notes (optional, up to 300 characters)";
    const notesInput = document.createElement("textarea");
    notesInput.name = "notes";
    notesInput.rows = 3;
    notesInput.maxLength = 300;
    notesInput.value = entry.notes || "";
    notesInput.placeholder = "Optional details about the port…";
    notesLabel.append(notesCaption, notesInput);

    grid.append(urlLabel, imageUrlLabel, categoryLabel, pspLabel, notesLabel);
    const honeypot = document.createElement("div");
    honeypot.className = "website-field";
    honeypot.setAttribute("aria-hidden", "true");
    const honeypotLabel = document.createElement("label");
    honeypotLabel.textContent = "Leave this field empty";
    const honeypotInput = document.createElement("input");
    honeypotInput.name = "website";
    honeypotInput.type = "text";
    honeypotInput.tabIndex = -1;
    honeypotInput.autocomplete = "off";
    honeypotLabel.append(honeypotInput);
    honeypot.append(honeypotLabel);

    const actions = document.createElement("div");
    actions.className = "public-edit-actions";
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "button primary";
    save.textContent = "Save changes";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "button secondary";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => dialog.close());
    actions.append(save, cancel);

    form.append(grid, honeypot, actions);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      save.disabled = true;
      save.textContent = "Saving…";
      try {
        const psp = pspSelect.value;
        await window.PSP_API.editEntry(entry.id, {
          url: urlInput.value.trim(),
          imageUrl: imageUrlInput.value.trim(),
          category: categorySelect.value,
          psp1000: psp === "null" ? null : psp === "true",
          notes: notesInput.value,
          website: honeypotInput.value
        });
        setMessage(null, "Entry updated. It remains visible and has been flagged for moderator re-check.", "success");
        dialog.close();
        await loadBoard();
      } catch (error) {
        setMessage(null, error.message, "error");
      } finally {
        save.disabled = false;
        save.textContent = "Save changes";
      }
    });

    content.append(header, note, form);
    dialog.append(content);
    return dialog;
  }

  const TILE_BATCH_SIZE = 18;

  function createEntryTile(entry, options = {}) {
    const card = document.createElement("article");
    card.className = "port-tile";

    const top = document.createElement("div");
    top.className = "port-tile-top";
    const title = document.createElement("h3");
    title.className = "port-tile-title";
    if (entry.url) {
      title.append(makeTrackedEntryLink(entry, "url-link"));
    } else {
      title.textContent = String(entry.title || "Untitled");
    }

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "inline-edit-button";
    editButton.textContent = "Edit";
    editButton.setAttribute("aria-expanded", "false");
    const editDialog = createEditDialog(entry);
    editDialog.addEventListener("close", () => {
      editButton.setAttribute("aria-expanded", "false");
      editDialog.remove();
      if (editButton.isConnected) editButton.focus();
    });
    editDialog.addEventListener("click", (event) => {
      // Clicking the dimmed backdrop closes the dialog; clicks inside the card do not.
      if (event.target === editDialog) editDialog.close();
    });
    editButton.setAttribute("aria-haspopup", "dialog");
    editButton.setAttribute("aria-expanded", "false");
    editButton.addEventListener("click", () => {
      if (editDialog.open) return;
      if (!editDialog.isConnected) document.body.append(editDialog);
      editDialog.showModal();
      editButton.setAttribute("aria-expanded", "true");
    });
    top.append(title, editButton);

    const author = document.createElement("p");
    author.className = "port-tile-author";
    author.textContent = entry.author ? String(entry.author) : "Unknown author";

    const meta = document.createElement("div");
    meta.className = "port-tile-meta";
    const compatibility = document.createElement("span");
    compatibility.className = "port-tile-chip compatibility-chip";
    compatibility.textContent = `PSP-1000: ${pspValue(entry.psp1000)}`;
    compatibility.title = entry.psp1000 === true
      ? "Works on PSP-1000"
      : entry.psp1000 === false
        ? "Does not work on PSP-1000"
        : "PSP-1000 compatibility unknown";
    compatibility.setAttribute("aria-label", compatibility.title);
    meta.append(compatibility);

    if (options.showCategory) {
      const categoryChip = document.createElement("span");
      categoryChip.className = "port-tile-category";
      categoryChip.textContent = CATEGORIES.find((category) => category.id === entry.category)?.name || "Other";
      meta.append(categoryChip);
    }

    const added = document.createElement("span");
    added.className = "port-tile-date";
    added.textContent = `Added ${dateValue(entry.added)}`;
    meta.append(added);

    const footer = document.createElement("div");
    footer.className = "port-tile-footer";
    const clicks = Math.max(0, Number(entry.clicks) || 0);
    const clickCount = document.createElement("span");
    clickCount.className = "port-tile-clicks";
    clickCount.textContent = `${new Intl.NumberFormat().format(clicks)} ${clicks === 1 ? "click" : "clicks"}`;
    footer.append(clickCount);

    card.append(top);
    appendScreenshot(card, entry);
    card.append(author, meta);
    if (typeof entry.notes === "string" && entry.notes.trim()) {
      const notes = document.createElement("p");
      notes.className = "port-tile-notes";
      notes.textContent = entry.notes.trim();
      card.append(notes);
    }
    card.append(footer);
    return card;
  }

  function makeCategoryTiles(entries, emptyText, options = {}) {
    const wrap = document.createElement("div");
    wrap.className = "category-tile-list";

    const empty = document.createElement("p");
    empty.className = "tile-empty-state";
    empty.textContent = emptyText;
    empty.hidden = true;
    wrap.append(empty);

    if (!entries.length) {
      empty.hidden = false;
      return wrap;
    }

    const controls = document.createElement("div");
    controls.className = "tile-sortbar";
    const sortLabel = document.createElement("label");
    sortLabel.className = "tile-sort-label";
    sortLabel.textContent = "Sort by";
    const sortSelect = document.createElement("select");
    sortSelect.className = "tile-sort-select";
    sortSelect.setAttribute("aria-label", options.sortLabel || "Sort this category");
    ["Title", "Author", "PSP-1000", "Added", "Clicks"].forEach((label, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = label;
      sortSelect.append(option);
    });
    sortLabel.append(sortSelect);

    const directionButton = document.createElement("button");
    directionButton.type = "button";
    directionButton.className = "tile-sort-direction";
    directionButton.textContent = "Ascending ↑";
    directionButton.setAttribute("aria-label", "Toggle sort direction");
    controls.append(sortLabel, directionButton);

    const grid = document.createElement("div");
    grid.className = "port-tile-grid";
    grid.setAttribute("aria-live", "polite");
    grid.setAttribute("aria-label", options.gridLabel || "Ports in this category");

    const loadMore = document.createElement("button");
    loadMore.type = "button";
    loadMore.className = "tile-load-more button secondary small";
    loadMore.textContent = "Load more ports";

    const status = document.createElement("p");
    status.className = "tile-load-status";
    status.setAttribute("aria-live", "polite");

    const sentinel = document.createElement("div");
    sentinel.className = "tile-load-sentinel";
    sentinel.setAttribute("aria-hidden", "true");

    const footer = document.createElement("div");
    footer.className = "tile-list-footer";
    footer.append(status, loadMore, sentinel);

    let sortColumn = 0;
    let direction = 1;
    let titleQuery = "";
    let renderedCount = 0;
    let sortedEntries = [];
    let observer = null;
    let startObserver = null;
    let initialized = false;

    function updateStatus() {
      status.textContent = initialized
        ? `Showing ${Math.min(renderedCount, sortedEntries.length).toLocaleString()} of ${sortedEntries.length.toLocaleString()} ports`
        : `Tiles load as you scroll`;

      const complete = renderedCount >= sortedEntries.length;
      loadMore.hidden = !initialized || complete;
      sentinel.hidden = !initialized || complete;
      if (complete) observer?.disconnect();
    }

    function loadNextBatch() {
      if (!initialized) return;
      const end = Math.min(renderedCount + TILE_BATCH_SIZE, sortedEntries.length);
      if (renderedCount >= end) {
        updateStatus();
        return;
      }
      const fragment = document.createDocumentFragment();
      for (let index = renderedCount; index < end; index += 1) {
        fragment.append(createEntryTile(sortedEntries[index].entry, options));
      }
      grid.append(fragment);
      renderedCount = end;
      updateStatus();
      // Re-observing lets the next batch load automatically while the sentinel
      // remains close to the viewport, then pauses once it scrolls farther away.
      if (observer && renderedCount < sortedEntries.length) {
        observer.unobserve(sentinel);
        observer.observe(sentinel);
      }
    }

    function refreshSortedTiles() {
      initialized = true;
      startObserver?.disconnect();
      const normalizedQuery = titleQuery.trim().toLocaleLowerCase();
      const matchingEntries = entries.filter((entry) =>
        !normalizedQuery || String(entry.title || "").toLocaleLowerCase().includes(normalizedQuery)
      );
      empty.textContent = normalizedQuery ? "No titles match your search." : emptyText;
      empty.hidden = matchingEntries.length > 0;
      controls.hidden = matchingEntries.length === 0;
      grid.hidden = matchingEntries.length === 0;
      footer.hidden = matchingEntries.length === 0;
      sortedEntries = matchingEntries.map((entry, originalIndex) => ({ entry, originalIndex }));
      sortedEntries.sort((left, right) => {
        const primary = compareSortValues(
          sortValue(left.entry, sortColumn),
          sortValue(right.entry, sortColumn)
        );
        if (primary) return primary * direction;
        const titleCompare = compareSortValues(
          sortValue(left.entry, 0),
          sortValue(right.entry, 0)
        );
        return titleCompare || left.originalIndex - right.originalIndex;
      });
      observer?.disconnect();
      grid.replaceChildren();
      renderedCount = 0;
      loadNextBatch();
      if (observer && renderedCount < sortedEntries.length) {
        observer.observe(sentinel);
      }
    }

    sortSelect.addEventListener("change", () => {
      sortColumn = Number(sortSelect.value) || 0;
      direction = sortColumn === 4 ? -1 : 1;
      directionButton.textContent = direction === 1 ? "Ascending ↑" : "Descending ↓";
      refreshSortedTiles();
    });
    directionButton.addEventListener("click", () => {
      direction *= -1;
      directionButton.textContent = direction === 1 ? "Ascending ↑" : "Descending ↓";
      refreshSortedTiles();
    });
    loadMore.addEventListener("click", loadNextBatch);

    function setTitleQuery(value) {
      titleQuery = String(value || "").trim();
      const normalizedQuery = titleQuery.toLocaleLowerCase();
      const matchCount = entries.filter((entry) =>
        !normalizedQuery || String(entry.title || "").toLocaleLowerCase().includes(normalizedQuery)
      ).length;
      if (initialized) {
        refreshSortedTiles();
      } else if (matchCount === 0) {
        empty.textContent = normalizedQuery ? "No titles match your search." : emptyText;
        empty.hidden = false;
        controls.hidden = true;
        grid.hidden = true;
        footer.hidden = true;
      } else {
        empty.hidden = true;
        controls.hidden = false;
        grid.hidden = false;
        footer.hidden = false;
      }
      return matchCount;
    }

    wrap.setTitleQuery = setTitleQuery;
    wrap.activate = () => {
      if (!initialized) refreshSortedTiles();
    };
    wrap.append(controls, grid, footer);
    updateStatus();

    if ("IntersectionObserver" in window) {
      observer = new IntersectionObserver((observations) => {
        if (observations.some((observation) => observation.isIntersecting)) {
          loadNextBatch();
        }
      }, {
        // Preload the next batch below the viewport, never above it. Loading a
        // previous category's sentinel above a jump target would append cards
        // before that target and shift its position after navigation.
        rootMargin: "0px 0px 520px 0px"
      });
      startObserver = new IntersectionObserver((observations) => {
        if (observations.some((observation) => observation.isIntersecting)) {
          refreshSortedTiles();
        }
      }, {
        // Prefetch only below the viewport. A symmetric margin can load
        // previously-uninitialized sections above a navigation target; their
        // new tile grids change document height and move the destination.
        // Upward scrolling still loads a section as it enters the viewport.
        rootMargin: "0px 0px 700px 0px"
      });
      startObserver.observe(wrap);
    } else {
      refreshSortedTiles();
    }
    return wrap;
  }

  function scrollToCategorySection(categoryId) {
    const section = byId(categoryId);
    if (!section) return;
    if (section.tagName === "DETAILS") section.open = true;

    // Wait until the category's first tile batch and the current frame's layout
    // have been applied, then measure the destination at its final position.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const top = window.scrollY + section.getBoundingClientRect().top - 20;
        const root = document.documentElement;
        const previousScrollBehavior = root.style.scrollBehavior;
        // style.css enables smooth scrolling globally; override it for this
        // one navigation jump so layout cannot drift during the animation.
        root.style.scrollBehavior = "auto";
        window.scrollTo({ top: Math.max(0, top), behavior: "auto" });
        window.requestAnimationFrame(() => {
          root.style.scrollBehavior = previousScrollBehavior;
        });
      });
    });
  }

  function setupSections() {
    const nav = byId("category-nav");
    const select = byId("submission-category");
    const content = byId("categories");
    CATEGORIES.forEach((category) => {
      const anchor = document.createElement("a");
      anchor.href = `#${category.id}`;
      anchor.textContent = category.name;
      anchor.dataset.categoryLink = category.id;
      nav.append(anchor);

      const option = document.createElement("option");
      option.value = category.id;
      option.textContent = category.name;
      select.append(option);

      const isCollapsedCategory = category.id === "abandoned";
      const section = document.createElement(isCollapsedCategory ? "details" : "section");
      section.className = isCollapsedCategory
        ? "category-block category-collapsible"
        : "category-block";
      section.id = category.id;
      const heading = document.createElement("h2");
      heading.textContent = category.name;
      const tableHolder = document.createElement("div");
      tableHolder.dataset.categoryTable = category.id;
      tableHolder.className = "category-tile-holder";
      if (isCollapsedCategory) {
        const summary = document.createElement("summary");
        summary.className = "category-summary";
        const indicator = document.createElement("span");
        indicator.className = "category-disclosure-icon";
        indicator.setAttribute("aria-hidden", "true");
        indicator.textContent = "+";
        summary.append(heading, indicator);
        section.append(summary);
      } else {
        section.append(heading);
      }
      if (category.description) {
        const description = document.createElement("p");
        description.className = "category-description";
        description.textContent = category.description;
        section.append(description);
      }
      section.append(tableHolder);
      content.append(section);
    });

    // Category navigation must not rely on native anchor timing: with lazy
    // tiles, the destination may still be unrendered when the browser jumps.
    // Activate that category first, then scroll to its stable section heading.
    nav.addEventListener("click", (event) => {
      const anchor = event.target.closest("a[data-category-link]");
      if (!anchor || !nav.contains(anchor)) return;
      const categoryId = anchor.dataset.categoryLink;
      const section = byId(categoryId);
      if (!section) return;

      event.preventDefault();
      if (section.tagName === "DETAILS") section.open = true;

      const tileList = categoryTileLists.get(categoryId);
      if (!tileList) {
        // Do not jump using the short, pre-data layout. renderBoard creates the
        // category holders and first tile batch; scroll only after that layout
        // exists, otherwise the sections above the target move underneath us.
        pendingCategoryNavigation = categoryId;
        pendingCategoryScroll = categoryId;
      } else {
        tileList.activate();
        scrollToCategorySection(categoryId);
      }

      const nextHash = `#${categoryId}`;
      if (window.location.hash !== nextHash) {
        window.history.pushState(null, "", nextHash);
      }
    });

    // Never preselect a category: submitters must make an explicit choice.
    select.value = "";
  }

  let searchTileList = null;

  function applyTitleSearch() {
    const input = byId("title-search");
    const status = byId("title-search-status");
    const clearButton = byId("clear-title-search");
    const resultsView = byId("search-results-view");
    const categoriesView = byId("categories");
    const categoryNav = byId("category-nav");
    if (!input || !status) return;

    const query = input.value.trim();
    const searching = query.length > 0;
    const totalMatches = searchTileList?.setTitleQuery ? searchTileList.setTitleQuery(query) : 0;

    // Keep search focused: retain the site identity and search box, but remove
    // the submission, highlights, category shelf and footer while results show.
    document.body.classList.toggle("search-active", searching);
    if (resultsView) resultsView.hidden = !searching;
    categoriesView?.classList.toggle("is-search-hidden", searching);
    categoryNav?.classList.toggle("is-search-hidden", searching);

    if (searching) searchTileList?.activate?.();
    if (clearButton) clearButton.hidden = !searching;
    status.hidden = !searching;
    if (searching) {
      status.textContent = totalMatches === 0
        ? "No titles found."
        : `${totalMatches.toLocaleString()} ${totalMatches === 1 ? "title" : "titles"} found`;
    }
  }

  function setupTitleSearch() {
    const input = byId("title-search");
    const clearButton = byId("clear-title-search");
    if (!input) return;
    input.addEventListener("input", applyTitleSearch);
    clearButton?.addEventListener("click", () => {
      input.value = "";
      applyTitleSearch();
      input.focus();
    });
  }

  function renderBoard(data) {
    const rows = Array.isArray(data) ? data : [];
    categoryTileLists.clear();
    CATEGORIES.forEach((category) => {
      // Unverified submissions remain visible in the public category tiles.
      // Their verification flag is never rendered or exposed in the UI.
      const entries = rows.filter((entry) => entry.category === category.id);
      const holder = document.querySelector(`[data-category-table="${category.id}"]`);
      const tileList = makeCategoryTiles(entries, "No entries in this category yet.");
      holder.replaceChildren(tileList);
      categoryTileLists.set(category.id, tileList);
    });

    const resultsHolder = byId("search-results-holder");
    searchTileList = makeCategoryTiles(rows, "No titles match your search.", {
      showCategory: true,
      sortLabel: "Sort search results",
      gridLabel: "All matching ports"
    });
    resultsHolder?.replaceChildren(searchTileList);

    if (pendingCategoryNavigation) {
      categoryTileLists.get(pendingCategoryNavigation)?.activate();
      pendingCategoryNavigation = null;
    }
    if (pendingCategoryScroll) {
      const categoryId = pendingCategoryScroll;
      pendingCategoryScroll = null;
      categoryTileLists.get(categoryId)?.activate();
      scrollToCategorySection(categoryId);
    }

    renderCommunityHighlights(rows);
    byId("loading").classList.add("hidden");
    applyTitleSearch();
  }

  async function loadBoard() {
    try {
      const rows = await window.PSP_API.getEntries();
      renderBoard(rows);
      byId("load-error").classList.add("hidden");
    } catch (error) {
      byId("loading").classList.add("hidden");
      byId("load-error").textContent = error.message;
      byId("load-error").classList.remove("hidden");
      if (pendingCategoryScroll) {
        const categoryId = pendingCategoryScroll;
        pendingCategoryScroll = null;
        pendingCategoryNavigation = null;
        scrollToCategorySection(categoryId);
      }
    }
  }

  function setMessage(element, message, type) {
    if (!message) return;
    if (window.XMB_TOAST?.show) {
      window.XMB_TOAST.show(message, type || "info");
      if (element) element.textContent = "";
      return;
    }
    if (element) {
      element.textContent = message;
      element.className = `form-message${type ? ` ${type}` : ""}`;
    }
  }

  function readRadioValue(form) {
    const selected = form.querySelector('input[name="psp1000"]:checked');
    if (!selected || selected.value === "null") return null;
    return selected.value === "true";
  }

  function setupSubmission() {
    const form = byId("submission-form");
    const imagePreview = form.querySelector(".image-url-preview");
    const imagePreviewImage = imagePreview?.querySelector("img");
    const imagePreviewCaption = imagePreview?.querySelector("span");
    const updateSubmissionImagePreview = () => {
      const raw = String(form.elements.imageUrl.value || "").trim();
      let parsed = null;
      try { parsed = new URL(raw); } catch { /* Invalid or empty URL. */ }
      if (!parsed || parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
        if (imagePreview) imagePreview.hidden = true;
        imagePreviewImage?.removeAttribute("src");
        return;
      }
      if (imagePreview) imagePreview.hidden = false;
      if (imagePreviewImage) {
        imagePreviewImage.hidden = false;
        imagePreviewImage.src = parsed.href;
      }
    };
    form.elements.imageUrl.addEventListener("input", updateSubmissionImagePreview);
    imagePreviewImage?.addEventListener("error", () => {
      imagePreviewImage.hidden = true;
      if (imagePreviewCaption) imagePreviewCaption.textContent = "Image could not be loaded";
    });
    imagePreviewImage?.addEventListener("load", () => {
      if (imagePreviewCaption) imagePreviewCaption.textContent = "Preview";
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      const pendingToast = window.XMB_TOAST?.show("Submitting…", "info", 0);
      const body = {
        title: form.elements.title.value.trim(),
        url: form.elements.url.value.trim(),
        imageUrl: form.elements.imageUrl.value.trim(),
        author: form.elements.author.value.trim(),
        category: form.elements.category.value,
        psp1000: readRadioValue(form),
        notes: form.elements.notes.value,
        website: form.elements.website.value
      };
      try {
        await window.PSP_API.submit(body);
        form.reset();
        updateSubmissionImagePreview();
        if (imagePreviewCaption) imagePreviewCaption.textContent = "Preview";
        form.elements.category.value = "";
        pendingToast?.();
        setMessage(null, "Submitted. It now appears in its category and is awaiting moderator verification.", "success");
        await loadBoard();
      } catch (error) {
        pendingToast?.();
        setMessage(null, error.message, "error");
      } finally {
        submit.disabled = false;
      }
    });
  }

  function setupDatabaseDownload() {
    const link = byId("database-download");
    const apiBase = String(window.PSP_API_BASE || "").replace(/\/+$/, "");
    if (!link || !/^https:\/\//i.test(apiBase)) return;
    link.href = `${apiBase}/api/entries`;
    link.title = "Download the same public JSON data used to display the directory. Private moderation metadata is excluded.";
  }

  function start() {
    setupSections();
    setupSubmission();
    setupTitleSearch();
    setupDatabaseDownload();
    loadBoard();
  }

  start();
})();
