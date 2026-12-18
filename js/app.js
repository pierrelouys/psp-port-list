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
  let boardEntries = [];

  const pspValue = (value) => value === true ? "✔️" : value === false ? "❌" : "—";
  const markdownPspValue = (value) => value === true ? "✔️" : value === false ? "❌" : "?";
  const dateValue = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "—";

  function makeCell(text, className) {
    const cell = document.createElement("td");
    cell.textContent = text;
    if (className) cell.className = className;
    return cell;
  }

  function sortValue(entry, columnIndex) {
    switch (columnIndex) {
      case 0: return String(entry.title || entry.url || "Untitled");
      case 1: return String(entry.author || "");
      case 2: return entry.psp1000 === false ? "0 No" : entry.psp1000 === true ? "1 Yes" : "2 Not set";
      case 3: return dateValue(entry.added) === "—" ? "" : dateValue(entry.added);
      default: return "";
    }
  }

  function compareSortValues(left, right) {
    return String(left).localeCompare(String(right), undefined, {
      numeric: true,
      sensitivity: "base"
    });
  }

  function makeTable(entries, emptyText) {
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    const table = document.createElement("table");
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    const tbody = document.createElement("tbody");
    const headers = ["Title", "Author", "PSP-1000", "Added"];
    const sortStates = headers.map(() => 0);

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

        const rows = Array.from(tbody.querySelectorAll("tr[data-sort-values]"));
        rows.sort((a, b) => {
          const aValues = JSON.parse(a.dataset.sortValues);
          const bValues = JSON.parse(b.dataset.sortValues);
          const compared = compareSortValues(aValues[columnIndex], bValues[columnIndex]);
          return compared === 0
            ? Number(a.dataset.originalIndex) - Number(b.dataset.originalIndex)
            : compared * direction;
        });
        rows.forEach((row) => tbody.append(row));
      });
      th.append(button);
      headerRow.append(th);
    });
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
        const title = String(entry.title || entry.url || "Untitled");
        if (entry.url) {
          const link = document.createElement("a");
          link.className = "url-link";
          link.href = entry.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = title;
          titleCell.append(link);
        } else {
          titleCell.textContent = title;
        }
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
      section.append(heading);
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

  function escapeMarkdownCell(value) {
    return String(value ?? "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  }

  function markdownTitle(entry) {
    const title = escapeMarkdownCell(entry.title || entry.url || "Untitled");
    if (!entry.url) return title;
    const destination = String(entry.url).replace(/\\/g, "%5C").replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\|/g, "%7C").replace(/ /g, "%20");
    return `[${title}](${destination})`;
  }

  function makeMarkdown(includeAdded) {
    const approved = boardEntries.filter((entry) => entry.status === "approved");
    const lines = [];
    CATEGORIES.forEach((category) => {
      lines.push(`### ${category.name}`, "");
      if (category.description) lines.push(category.description, "");
      lines.push(includeAdded
        ? "| Title | Author | PSP-1000 | Added |"
        : "| Title | Author | PSP-1000 |",
        includeAdded ? "|---|---|---|---|" : "|---|---|---|");
      approved.filter((entry) => entry.category === category.id).forEach((entry) => {
        const cells = [markdownTitle(entry), escapeMarkdownCell(entry.author), markdownPspValue(entry.psp1000)];
        if (includeAdded) cells.push(escapeMarkdownCell(entry.added));
        lines.push(`| ${cells.join(" | ")} |`);
      });
      lines.push("");
    });
    lines.push("### More resources", "", "- [PSP page on OpenPortsGames](https://openportsgames.com/en/console/playstation-portable/)");
    return lines.join("\n").trim() + "\n";
  }

  async function copyMarkdown(includeAdded) {
    const message = byId("public-export-message");
    try {
      await navigator.clipboard.writeText(makeMarkdown(includeAdded));
      message.textContent = includeAdded ? "Markdown with Added date copied." : "Reddit Markdown copied to clipboard.";
      message.className = "form-message header-export-message success";
    } catch (error) {
      message.textContent = `Could not copy Markdown: ${error.message}`;
      message.className = "form-message header-export-message error";
    }
  }

  function renderBoard(data) {
    const rows = Array.isArray(data) ? data : [];
    boardEntries = rows;
    byId("copy-public-markdown").disabled = false;
    byId("copy-public-markdown-date").disabled = false;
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
        title: form.elements.title.value.trim(),
        url: form.elements.url.value.trim(),
        author: form.elements.author.value.trim(),
        category: form.elements.category.value,
        psp1000: readRadioValue(form),
        website: form.elements.website.value
      };
      try {
        await window.PSP_API.submit(body);
        form.reset();
        form.elements.category.value = "";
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
    byId("copy-public-markdown").addEventListener("click", () => copyMarkdown(false));
    byId("copy-public-markdown-date").addEventListener("click", () => copyMarkdown(true));
    loadBoard();
  }

  start();
})();
