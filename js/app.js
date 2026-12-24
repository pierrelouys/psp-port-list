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
  const pspValue = (value) => value === true ? "✔️" : value === false ? "❌" : "—";
  const dateValue = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "—";

  function makeCell(text, className) {
    const cell = document.createElement("td");
    cell.textContent = text;
    if (className) cell.className = className;
    return cell;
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

  function createEditRow(entry, columnCount) {
    const editRow = document.createElement("tr");
    editRow.className = "entry-edit-row hidden";
    const cell = document.createElement("td");
    cell.colSpan = columnCount;
    const panel = document.createElement("div");
    panel.className = "public-edit-panel";

    const heading = document.createElement("strong");
    heading.textContent = "Edit entry";
    const note = document.createElement("p");
    note.className = "field-hint public-edit-note";
    note.textContent = "Title and author cannot be changed. URL, category, PSP-1000 compatibility, and optional notes can be edited. Changes appear immediately and are flagged for moderator re-check.";

    const form = document.createElement("form");
    form.className = "public-edit-form";
    const grid = document.createElement("div");
    grid.className = "public-edit-grid";

    const urlLabel = document.createElement("label");
    urlLabel.className = "field";
    const urlCaption = document.createElement("span");
    urlCaption.textContent = "URL (optional)";
    const urlInput = document.createElement("input");
    urlInput.type = "url";
    urlInput.name = "url";
    urlInput.maxLength = 2048;
    urlInput.value = entry.url || "";
    urlInput.placeholder = "https://…";
    const urlHint = document.createElement("span");
    urlHint.className = "field-hint";
    urlHint.textContent = "Do not link pages or repositories containing copyrighted game assets; leave blank instead.";
    urlLabel.append(urlCaption, urlInput, urlHint);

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
    notesInput.rows = 2;
    notesInput.maxLength = 300;
    notesInput.value = entry.notes || "";
    notesInput.placeholder = "Optional details about the port…";
    notesLabel.append(notesCaption, notesInput);

    grid.append(urlLabel, categoryLabel, pspLabel, notesLabel);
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
    save.className = "button primary small";
    save.textContent = "Save changes";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "button secondary small";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => editRow.classList.add("hidden"));
    actions.append(save, cancel);

    form.append(grid, honeypot, actions);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      save.disabled = true;
      save.textContent = "Saving…";
      try {
        const pspValue = pspSelect.value;
        await window.PSP_API.editEntry(entry.id, {
          url: urlInput.value.trim(),
          category: categorySelect.value,
          psp1000: pspValue === "null" ? null : pspValue === "true",
          notes: notesInput.value,
          website: honeypotInput.value
        });
        setMessage(byId("public-edit-message"), "Entry updated. It remains visible and has been flagged for moderator re-check.", "success");
        await loadBoard();
      } catch (error) {
        setMessage(byId("public-edit-message"), error.message, "error");
      } finally {
        save.disabled = false;
        save.textContent = "Save changes";
      }
    });

    panel.append(heading, note, form);
    cell.append(panel);
    editRow.append(cell);
    return editRow;
  }

  function makeNotesRow(notes, columnCount) {
    const text = typeof notes === "string" ? notes.trim() : "";
    if (!text) return null;
    const row = document.createElement("tr");
    row.className = "entry-notes-row";
    const cell = document.createElement("td");
    cell.colSpan = columnCount;
    const label = document.createElement("strong");
    label.className = "entry-notes-label";
    label.textContent = "Notes: ";
    const content = document.createElement("span");
    content.className = "entry-notes-content";
    content.textContent = text;
    cell.append(label, content);
    row.append(cell);
    return row;
  }

  function reorderRows(tbody, compareRows) {
    const pairs = Array.from(tbody.querySelectorAll("tr[data-sort-values]")).map((row) => {
      let next = row.nextElementSibling;
      const editor = next?.classList.contains("entry-edit-row") ? next : null;
      if (editor) next = editor.nextElementSibling;
      const notes = next?.classList.contains("entry-notes-row") ? next : null;
      return { row, editor, notes };
    });
    pairs.sort(compareRows);
    pairs.forEach(({ row, editor, notes }) => {
      tbody.append(row);
      if (editor) tbody.append(editor);
      if (notes) tbody.append(notes);
    });
  }

  function makeTable(entries, emptyText) {
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    const table = document.createElement("table");
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    const tbody = document.createElement("tbody");
    const headers = ["Title", "Author", "PSP-1000", "Added", "Clicks"];
    // Every table starts sorted by Title (A–Z). Header clicks can change the sort afterwards.
    const sortStates = headers.map(() => 0);
    sortStates[0] = 1;

    headers.forEach((label, columnIndex) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.setAttribute("aria-sort", "none");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sort-button";
      button.setAttribute("aria-label", `Sort by ${label}`);
      const caption = document.createElement("span");
      caption.textContent = label;
      const indicator = document.createElement("span");
      indicator.className = "sort-indicator";
      indicator.setAttribute("aria-hidden", "true");
      indicator.textContent = "↕";
      button.append(caption, indicator);
      button.addEventListener("click", () => {
        const direction = sortStates[columnIndex] === 1 ? -1 : 1;
        sortStates.fill(0);
        sortStates[columnIndex] = direction;

        Array.from(thead.querySelectorAll("th")).forEach((header, index) => {
          const active = index === columnIndex;
          header.setAttribute("aria-sort", active
            ? (direction === 1 ? "ascending" : "descending")
            : "none");
          const mark = header.querySelector(".sort-indicator");
          if (mark) mark.textContent = active ? (direction === 1 ? "↑" : "↓") : "↕";
        });

        reorderRows(tbody, (a, b) => {
          const aValues = JSON.parse(a.row.dataset.sortValues);
          const bValues = JSON.parse(b.row.dataset.sortValues);
          const compared = compareSortValues(aValues[columnIndex], bValues[columnIndex]);
          return compared === 0
            ? Number(a.row.dataset.originalIndex) - Number(b.row.dataset.originalIndex)
            : compared * direction;
        });
      });
      th.append(button);
      headerRow.append(th);
    });
    // Reflect the default Title A–Z sort in the headers immediately.
    const titleHeader = headerRow.querySelector("th");
    titleHeader.setAttribute("aria-sort", "ascending");
    titleHeader.querySelector(".sort-indicator").textContent = "↑";
    thead.append(headerRow);

    if (!entries.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = headers.length;
      cell.className = "empty-cell";
      cell.textContent = emptyText;
      row.append(cell);
      tbody.append(row);
    } else {
      entries.forEach((entry, originalIndex) => {
        const row = document.createElement("tr");
        row.dataset.originalIndex = String(originalIndex);
        row.dataset.sortValues = JSON.stringify(headers.map((_, index) => sortValue(entry, index)));
        const titleCell = document.createElement("td");
        const titleWrap = document.createElement("div");
        titleWrap.className = "entry-title-wrap";
        const title = String(entry.title || entry.url || "Untitled");
        if (entry.url) {
          const link = document.createElement("a");
          link.className = "url-link";
          link.href = entry.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = title;
          link.addEventListener("click", (event) => {
            if (event.isTrusted) window.PSP_API.trackClick(entry.id);
          });
          titleWrap.append(link);
        } else {
          const titleText = document.createElement("span");
          titleText.textContent = title;
          titleWrap.append(titleText);
        }
        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.className = "inline-edit-button";
        editButton.textContent = "Edit";
        const editorRow = createEditRow(entry, headers.length);
        editButton.setAttribute("aria-expanded", "false");
        editButton.addEventListener("click", () => {
          const willOpen = editorRow.classList.contains("hidden");
          editorRow.classList.toggle("hidden", !willOpen);
          editButton.setAttribute("aria-expanded", String(willOpen));
          editButton.textContent = willOpen ? "Close" : "Edit";
        });
        titleWrap.append(editButton);
        titleCell.append(titleWrap);
        row.append(titleCell);
        row.append(makeCell(entry.author || "—"));
        row.append(makeCell(pspValue(entry.psp1000), "status-cell"));
        row.append(makeCell(dateValue(entry.added), "date-cell"));
        row.append(makeCell(new Intl.NumberFormat().format(Math.max(0, Number(entry.clicks) || 0)), "click-count-cell"));
        const notesRow = makeNotesRow(entry.notes, headers.length);
        tbody.append(row, editorRow);
        if (notesRow) tbody.append(notesRow);
      });
    }

    // Sort rows by the displayed Title value on every initial render/load.
    reorderRows(tbody, (a, b) => {
      const aTitle = JSON.parse(a.row.dataset.sortValues)[0];
      const bTitle = JSON.parse(b.row.dataset.sortValues)[0];
      const compared = compareSortValues(aTitle, bTitle);
      return compared === 0
        ? Number(a.row.dataset.originalIndex) - Number(b.row.dataset.originalIndex)
        : compared;
    });

    table.append(thead, tbody);
    wrap.append(table);
    return wrap;
  }

  function setupSections() {
    const nav = byId("category-nav");
    const select = byId("submission-category");
    const content = byId("categories");
    CATEGORIES.forEach((category) => {
      const anchor = document.createElement("a");
      anchor.href = `#${category.id}`;
      anchor.textContent = category.name;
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
      if (isCollapsedCategory) {
        const summary = document.createElement("summary");
        summary.className = "category-summary";
        const indicator = document.createElement("span");
        indicator.className = "category-disclosure-icon";
        indicator.setAttribute("aria-hidden", "true");
        indicator.textContent = "+";
        summary.append(heading, indicator);
        section.append(summary);
        anchor.addEventListener("click", () => { section.open = true; });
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
    // Never preselect a category: submitters must make an explicit choice.
    select.value = "";
  }

  function renderBoard(data) {
    const rows = Array.isArray(data) ? data : [];
    CATEGORIES.forEach((category) => {
      // Unverified submissions are intentionally shown in the public category
      // table. Their verification flag is never rendered or exposed in the UI.
      const entries = rows.filter((entry) => entry.category === category.id);
      const holder = document.querySelector(`[data-category-table="${category.id}"]`);
      holder.replaceChildren(makeTable(entries, "No entries in this category yet."));
    });
    renderCommunityHighlights(rows);
    byId("loading").classList.add("hidden");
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
    }
  }

  function setMessage(element, message, type) {
    element.textContent = message;
    element.className = `form-message${type ? ` ${type}` : ""}`;
  }

  function readRadioValue(form) {
    const selected = form.querySelector('input[name="psp1000"]:checked');
    if (!selected || selected.value === "null") return null;
    return selected.value === "true";
  }

  function setupSubmission() {
    const form = byId("submission-form");
    const message = byId("submission-message");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      setMessage(message, "Submitting…", "");
      const body = {
        title: form.elements.title.value.trim(),
        url: form.elements.url.value.trim(),
        author: form.elements.author.value.trim(),
        category: form.elements.category.value,
        psp1000: readRadioValue(form),
        notes: form.elements.notes.value,
        website: form.elements.website.value
      };
      try {
        await window.PSP_API.submit(body);
        form.reset();
        form.elements.category.value = "";
        setMessage(message, "Submitted. It now appears in its category and is awaiting moderator verification.", "success");
        await loadBoard();
      } catch (error) {
        setMessage(message, error.message, "error");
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
    setupDatabaseDownload();
    loadBoard();
  }

  start();
})();
