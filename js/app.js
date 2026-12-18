(() => {
  "use strict";

  const CATEGORIES = [
    { id: "tier1", name: "Tier 1: All-in-one" },
    { id: "tier2", name: "Tier 2: Drag and Drop" },
    { id: "tier3", name: "Tier 3: Conversion Required" },
    { id: "tier4", name: "Tier 4: Compile It Yourself" },
    { id: "tier5", name: "Tier 5: Forbidden" },
    { id: "wip", name: "Work in Progress" },
    { id: "recreations", name: "Not Quite Ports (Recreations)" },
    { id: "wip_recreations", name: "WIP Recreations" },
    { id: "abandoned", name: "Abandoned / Dormant" }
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

  function makeTable(entries, emptyText) {
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    const table = document.createElement("table");
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    ["Title", "Author", "PSP-1000", "Added"].forEach((label) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      headerRow.append(th);
    });
    thead.append(headerRow);
    const tbody = document.createElement("tbody");

    if (!entries.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 4;
      cell.className = "empty-cell";
      cell.textContent = emptyText;
      row.append(cell);
      tbody.append(row);
    } else {
      entries.forEach((entry) => {
        const row = document.createElement("tr");
        const titleCell = document.createElement("td");
        const link = document.createElement("a");
        link.className = "url-link";
        link.href = entry.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = entry.url;
        titleCell.append(link);
        row.append(titleCell);
        row.append(makeCell(entry.author || "—"));
        row.append(makeCell(pspValue(entry.psp1000), "status-cell"));
        row.append(makeCell(dateValue(entry.added), "date-cell"));
        tbody.append(row);
      });
    }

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

      const section = document.createElement("section");
      section.className = "category-block";
      section.id = category.id;
      const heading = document.createElement("h2");
      heading.textContent = category.name;
      const tableHolder = document.createElement("div");
      tableHolder.dataset.categoryTable = category.id;
      section.append(heading, tableHolder);
      content.append(section);
    });
  }

  function renderBoard(data) {
    const rows = Array.isArray(data) ? data : [];
    const approved = rows.filter((entry) => entry.status === "approved");
    const pending = rows.filter((entry) => entry.status === "pending");
    CATEGORIES.forEach((category) => {
      const entries = approved.filter((entry) => entry.category === category.id);
      const holder = document.querySelector(`[data-category-table="${category.id}"]`);
      holder.replaceChildren(makeTable(entries, "No entries in this category yet."));
    });
    byId("queue-count").textContent = `${pending.length} pending`;
    byId("public-queue").replaceChildren(makeTable(pending, "The moderation queue is empty."));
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
        url: form.elements.url.value.trim(),
        author: form.elements.author.value.trim(),
        category: form.elements.category.value,
        psp1000: readRadioValue(form),
        website: form.elements.website.value
      };
      try {
        await window.PSP_API.submit(body);
        form.reset();
        form.elements.category.value = CATEGORIES[0].id;
        setMessage(message, "Submitted. It is now visible in the public moderation queue.", "success");
        await loadBoard();
      } catch (error) {
        setMessage(message, error.message, "error");
      } finally {
        submit.disabled = false;
      }
    });
  }

  function start() {
    setupSections();
    setupSubmission();
    loadBoard();
  }

  start();
})();
