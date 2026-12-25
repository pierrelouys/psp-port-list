(() => {
  "use strict";

  const {
    CATEGORIES, byId, el, options, categoryOptions, categoryName, pspChoice, pspFromChoice,
    displayTitle, clickCount, compareText, imagePreview, toast
  } = window.PSP;

  let password = "";
  let entries = [];
  let filter = "unverified";

  const isUnverified = (entry) => entry.verified !== true;

  async function loadEntries() {
    entries = await window.PSP_API.adminEntries(password);
    renderEntries();
  }

  // Runs a moderation action, then reloads and reports the outcome.
  async function perform(action, successMessage) {
    try {
      await action();
      await loadEntries();
      toast(successMessage, "success");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  // --- Edit history ---

  const HISTORY_FIELDS = [
    ["title", "Title"],
    ["url", "URL"],
    ["author", "Author"],
    ["category", "Category"],
    ["psp1000", "PSP-1000 compatibility"],
    ["notes", "Notes"],
    ["imageUrl", "Port screenshot image URL"]
  ];

  function formatHistoryValue(field, value) {
    // Snapshots store compatibility as 1, 0 or null.
    if (field === "psp1000") return value === null || value === undefined ? "Not set" : Number(value) ? "Yes" : "No";
    const text = String(value ?? "").trim();
    return (field === "category" && categoryName(text)) || text || "—";
  }

  function diffSide(kind, value) {
    return el("div", { className: `edit-diff-side edit-diff-${kind}` },
      el("span", { textContent: kind.toUpperCase() }),
      el("span", { textContent: value }));
  }

  function renderHistoryEvent({ editor, changedAt, before, after }) {
    const rows = HISTORY_FIELDS
      .map(([field, label]) => ({
        label,
        before: formatHistoryValue(field, before[field]),
        after: formatHistoryValue(field, after[field])
      }))
      .filter((row) => row.before !== row.after)
      .map((row) => el("div", { className: "edit-diff-row" },
        el("strong", { className: "edit-diff-label", textContent: row.label }),
        el("div", { className: "edit-diff-values" },
          diffSide("before", row.before),
          el("span", { className: "edit-diff-arrow", "aria-hidden": "true", textContent: "→" }),
          diffSide("after", row.after))));
    if (!rows.length) return null;

    const who = editor === "moderator" ? "Moderator edit" : "Visitor edit";
    return el("section", { className: "edit-history-event" },
      el("p", { className: "edit-history-meta", textContent: `${who} · ${new Date(changedAt).toLocaleString()}` }),
      ...rows);
  }

  function renderEditHistory(entry) {
    const history = entry.editHistory || [];
    if (!history.length) return null;
    return el("details",
      { className: "edit-history", open: isUnverified(entry) && history[0].editor === "visitor" },
      el("summary", {
        textContent: `Before → after · ${history.length} recorded edit${history.length === 1 ? "" : "s"}`
      }),
      ...history.map(renderHistoryEvent));
  }

  // --- Entry cards ---

  const field = (caption, control, ...extras) =>
    el("label", { className: "field" }, el("span", { textContent: caption }), control, ...extras);

  const textInput = (value, maxLength, extra = {}) =>
    el("input", { type: "text", value: value || "", maxLength, ...extra });

  function actionButton(textContent, variant, action) {
    const button = el("button", { type: "button", className: `button ${variant} small`, textContent });
    button.addEventListener("click", async () => {
      button.disabled = true;
      await action();
      button.disabled = false;
    });
    return button;
  }

  function createEntryCard(entry) {
    const verified = !isUnverified(entry);

    const title = textInput(entry.title, 200, { required: true });
    const url = textInput(entry.url, 2048, { type: "url" });
    const imageUrl = textInput(entry.imageUrl, 2048, { type: "url" });
    const author = textInput(entry.author, 120, { required: true });
    const psp1000 = el("select", { value: pspChoice(entry.psp1000) },
      ...options([["null", "Not set (—)"], ["true", "Yes (✔️)"], ["false", "No (❌)"]]));
    const category = el("select", { value: entry.category }, ...categoryOptions());
    const notes = el("textarea", { value: entry.notes || "", maxLength: 300, rows: 2 });

    const update = (nextVerified, successMessage) => perform(
      () => window.PSP_API.updateEntry(entry.id, {
        title: title.value.trim(),
        url: url.value.trim(),
        imageUrl: imageUrl.value.trim(),
        author: author.value.trim(),
        psp1000: pspFromChoice(psp1000.value),
        category: category.value,
        notes: notes.value,
        verified: nextVerified
      }, password),
      successMessage);

    const notesField = field("Notes (optional, up to 300 characters)", notes);
    notesField.classList.add("admin-notes-field");

    return el("article", { className: "admin-entry" },
      el("div", { className: "admin-entry-top" },
        el("strong", {
          className: verified ? "verified-state" : "unverified-state",
          textContent: verified ? "Verified" : "Needs verification"
        }),
        el("div", { className: "admin-entry-meta" },
          el("span", { className: "admin-entry-date", textContent: `Added ${entry.added || "—"}` }),
          el("span", {
            className: "admin-entry-clicks",
            textContent: `${new Intl.NumberFormat().format(clickCount(entry))} title clicks`
          }))),
      renderEditHistory(entry),
      el("div", { className: "admin-entry-fields" },
        field("Title", title),
        field("URL (optional)", url),
        field("Port screenshot image URL (optional)", imageUrl,
          el("span", {
            className: "field-hint",
            textContent: "Use a screenshot of this PSP port—not promo art or a screenshot of the original game."
          }),
          imagePreview(imageUrl, { className: "admin-image-url-preview" }).element),
        field("Author", author),
        field("PSP-1000", psp1000),
        field("Category", category),
        notesField),
      el("div", { className: "admin-entry-actions" },
        actionButton("Save changes", "primary",
          () => update(verified, "Entry updated. Its original Added date and verification state were preserved.")),
        actionButton(verified ? "Mark unverified" : "Mark verified", "secondary",
          () => update(!verified, verified ? "Entry marked as unverified." : "Entry verified and included in the Reddit export.")),
        actionButton("Delete", "danger", async () => {
          if (!confirm("Permanently delete this entry? This cannot be undone.")) return;
          await perform(() => window.PSP_API.deleteEntry(entry.id, password), "Entry permanently deleted.");
        })));
  }

  function renderEntries() {
    const unverified = entries.filter(isUnverified);
    byId("filter-unverified").textContent = `Needs verification (${unverified.length})`;
    for (const name of ["unverified", "all"]) {
      const button = byId(`filter-${name}`);
      button.classList.toggle("active", filter === name);
      button.setAttribute("aria-pressed", String(filter === name));
    }

    const visible = filter === "unverified" ? unverified : entries;
    const emptyText = filter === "unverified"
      ? "Nothing is waiting for verification. New submissions will appear here."
      : "There are no entries yet.";
    byId("admin-entries").replaceChildren(...(visible.length
      ? visible.map(createEntryCard)
      : [el("div", { className: "empty-admin", textContent: emptyText })]));
  }

  // --- Reddit export ---

  const markdownCell = (value) =>
    String(value ?? "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");

  function markdownTitle(entry) {
    const label = markdownCell(displayTitle(entry));
    if (!entry.url) return label;
    const destination = entry.url.replace(/[\\()| ]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    return `[${label}](${destination})`;
  }

  function makeMarkdown() {
    const verified = entries.filter((entry) => !isUnverified(entry));
    const sections = CATEGORIES.flatMap(({ id, name, description }) => [
      `### ${name}`, "",
      ...(description ? [description, ""] : []),
      "| Title | Author | PSP-1000 |", "|---|---|---|",
      ...verified
        .filter((entry) => entry.category === id)
        .sort((a, b) => compareText(displayTitle(a), displayTitle(b)))
        .map((entry) => {
          const psp = entry.psp1000 === true ? "✔️" : entry.psp1000 === false ? "❌" : "?";
          return `| ${markdownTitle(entry)} | ${markdownCell(entry.author)} | ${psp} |`;
        }),
      ""
    ]);
    return [
      ...sections,
      "### More resources", "",
      "- [PSP page on OpenPortsGames](https://openportsgames.com/en/console/playstation-portable/)", ""
    ].join("\n");
  }

  // --- Controls ---

  function showPanel(loggedIn) {
    byId("login-panel").classList.toggle("hidden", loggedIn);
    byId("admin-panel").classList.toggle("hidden", !loggedIn);
  }

  byId("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type='submit']");
    const input = byId("admin-password");
    button.disabled = true;
    const dismissChecking = toast("Checking password…", "info", 0);
    try {
      await window.PSP_API.login(input.value);
      password = input.value;
      await loadEntries();
      toast("Logged in.", "success");
      input.value = "";
      showPanel(true);
    } catch (error) {
      password = "";
      toast(error.message, "error");
    } finally {
      dismissChecking();
      button.disabled = false;
    }
  });

  for (const name of ["unverified", "all"]) {
    byId(`filter-${name}`).addEventListener("click", () => {
      filter = name;
      renderEntries();
    });
  }

  byId("logout-button").addEventListener("click", () => {
    password = "";
    entries = [];
    showPanel(false);
    toast("Logged out.", "success");
  });

  byId("refresh-button").addEventListener("click", () => perform(() => {}, "Entries refreshed."));

  byId("copy-reddit").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(makeMarkdown());
      toast("Reddit Markdown copied to clipboard.", "success");
    } catch (error) {
      toast(`Could not copy to clipboard: ${error.message}`, "error");
    }
  });
})();
