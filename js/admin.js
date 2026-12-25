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
  let moderatorPassword = "";
  let entries = [];

  function setMessage(id, message, type = "") {
    if (!message) return;
    if (window.XMB_TOAST?.show) {
      window.XMB_TOAST.show(message, type || "info");
      return;
    }
    const element = byId(id);
    if (element) {
      element.textContent = message;
      element.className = `form-message${type ? ` ${type}` : ""}`;
    }
  }

  function createField(labelText, control) {
    const label = document.createElement("label");
    label.className = "field";
    const labelSpan = document.createElement("span");
    labelSpan.textContent = labelText;
    label.append(labelSpan, control);
    return label;
  }

  function createInput(value, type = "text", maxLength = 200, required = false) {
    const input = document.createElement("input");
    input.type = type;
    input.value = value || "";
    input.maxLength = maxLength;
    input.required = required;
    return input;
  }

  function createSelect(options, value) {
    const select = document.createElement("select");
    options.forEach((optionData) => {
      const option = document.createElement("option");
      option.value = optionData.value;
      option.textContent = optionData.label;
      select.append(option);
    });
    select.value = value;
    return select;
  }

  function createTextarea(value, maxLength = 300) {
    const textarea = document.createElement("textarea");
    textarea.value = value || "";
    textarea.maxLength = maxLength;
    textarea.rows = 2;
    return textarea;
  }

  function getHttpsImageUrl(value) {
    const raw = String(value || "").trim();
    let parsed = null;
    try { parsed = new URL(raw); } catch { /* Invalid URL. */ }
    if (!parsed || parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) return null;
    return raw;
  }

  function createImageUrlPreview(input) {
    const preview = document.createElement("span");
    preview.className = "image-url-preview admin-image-url-preview";
    preview.hidden = true;
    const image = document.createElement("img");
    image.alt = "Port screenshot preview";
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "strict-origin-when-cross-origin";
    const caption = document.createElement("span");
    caption.textContent = "Screenshot preview";
    preview.append(image, caption);
    const update = () => {
      const imageUrl = getHttpsImageUrl(input.value);
      if (!imageUrl) {
        image.removeAttribute("src");
        preview.hidden = true;
        return;
      }
      preview.hidden = false;
      image.hidden = false;
      image.src = imageUrl;
    };
    image.addEventListener("error", () => { image.hidden = true; caption.textContent = "Image could not be loaded"; });
    image.addEventListener("load", () => { caption.textContent = "Screenshot preview"; });
    input.addEventListener("input", update);
    update();
    return preview;
  }

  const categoryOptions = CATEGORIES.map((item) => ({ value: item.id, label: item.name }));
  const pspOptions = [
    { value: "null", label: "Not set (—)" },
    { value: "true", label: "Yes (✔️)" },
    { value: "false", label: "No (❌)" }
  ];
  let entryFilter = "unverified";

  function showAdminNotice(message, type) {
    if (window.XMB_TOAST?.show) {
      window.XMB_TOAST.show(message, type === "error" ? "error" : "success");
      return;
    }
    setMessage("admin-message", message, type === "error" ? "error" : "success");
  }

  function entryBody(inputs, verifiedOverride, entry) {
    return {
      title: inputs.title.value.trim(),
      url: inputs.url.value.trim(),
      imageUrl: inputs.imageUrl.value.trim(),
      author: inputs.author.value.trim(),
      psp1000: inputs.psp.value === "null" ? null : inputs.psp.value === "true",
      category: inputs.category.value,
      notes: inputs.notes.value,
      verified: verifiedOverride === null ? entry.verified === true : verifiedOverride
    };
  }

  async function changeEntry(entry, inputs, verifiedOverride, successMessage) {
    try {
      await window.PSP_API.updateEntry(entry.id, entryBody(inputs, verifiedOverride, entry), moderatorPassword);
      await loadEntries();
      showAdminNotice(successMessage, "success");
    } catch (error) {
      showAdminNotice(error.message, "error");
    }
  }

  const HISTORY_FIELDS = [
    ["title", "Title"],
    ["url", "URL"],
    ["author", "Author"],
    ["category", "Category"],
    ["psp1000", "PSP-1000 compatibility"],
    ["notes", "Notes"],
    ["imageUrl", "Port screenshot image URL"]
  ];

  function normalizedHistoryValue(field, value) {
    if (field === "psp1000") {
      if (value === null || value === undefined) return null;
      return value === true || value === 1 || value === "true";
    }
    return String(value ?? "");
  }

  function formatHistoryValue(field, value) {
    if (field === "psp1000") {
      const normalized = normalizedHistoryValue(field, value);
      return normalized === null ? "Not set" : normalized ? "Yes" : "No";
    }
    if (field === "category") {
      return CATEGORIES.find((item) => item.id === value)?.name || String(value || "—");
    }
    const text = String(value ?? "").trim();
    return text || "—";
  }

  function renderHistoryEvent(historyItem) {
    const changedFields = HISTORY_FIELDS.filter(([field]) =>
      normalizedHistoryValue(field, historyItem.before?.[field]) !==
      normalizedHistoryValue(field, historyItem.after?.[field])
    );
    if (!changedFields.length) return null;

    const event = document.createElement("section");
    event.className = "edit-history-event";

    const heading = document.createElement("p");
    heading.className = "edit-history-meta";
    const editorLabel = historyItem.editor === "moderator" ? "Moderator edit" : "Visitor edit";
    const timestamp = new Date(historyItem.changedAt);
    const dateLabel = Number.isNaN(timestamp.getTime())
      ? String(historyItem.changedAt || "Date unavailable")
      : timestamp.toLocaleString();
    heading.textContent = `${editorLabel} · ${dateLabel}`;
    event.append(heading);

    changedFields.forEach(([field, label]) => {
      const row = document.createElement("div");
      row.className = "edit-diff-row";

      const fieldLabel = document.createElement("strong");
      fieldLabel.className = "edit-diff-label";
      fieldLabel.textContent = label;

      const values = document.createElement("div");
      values.className = "edit-diff-values";

      const before = document.createElement("div");
      before.className = "edit-diff-side edit-diff-before";
      const beforeLabel = document.createElement("span");
      beforeLabel.textContent = "BEFORE";
      const beforeValue = document.createElement("span");
      beforeValue.textContent = formatHistoryValue(field, historyItem.before?.[field]);
      before.append(beforeLabel, beforeValue);

      const arrow = document.createElement("span");
      arrow.className = "edit-diff-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "→";

      const after = document.createElement("div");
      after.className = "edit-diff-side edit-diff-after";
      const afterLabel = document.createElement("span");
      afterLabel.textContent = "AFTER";
      const afterValue = document.createElement("span");
      afterValue.textContent = formatHistoryValue(field, historyItem.after?.[field]);
      after.append(afterLabel, afterValue);

      values.append(before, arrow, after);
      row.append(fieldLabel, values);
      event.append(row);
    });

    return event;
  }

  function renderEditHistory(entry) {
    const history = Array.isArray(entry.editHistory) ? entry.editHistory : [];
    if (!history.length) return null;

    const details = document.createElement("details");
    details.className = "edit-history";
    details.open = entry.verified !== true && history[0]?.editor === "visitor";

    const summary = document.createElement("summary");
    summary.textContent = `Before → after · ${history.length} recorded edit${history.length === 1 ? "" : "s"}`;
    details.append(summary);

    history.forEach((item) => {
      const rendered = renderHistoryEvent(item);
      if (rendered) details.append(rendered);
    });
    return details;
  }

  function renderEntries() {
    const container = byId("admin-entries");
    container.replaceChildren();
    const unverifiedCount = entries.filter((entry) => entry.verified !== true).length;
    byId("filter-unverified").textContent = `Needs verification (${unverifiedCount})`;
    byId("filter-unverified").classList.toggle("active", entryFilter === "unverified");
    byId("filter-all").classList.toggle("active", entryFilter === "all");
    byId("filter-unverified").setAttribute("aria-pressed", String(entryFilter === "unverified"));
    byId("filter-all").setAttribute("aria-pressed", String(entryFilter === "all"));

    const visibleEntries = (entryFilter === "unverified"
      ? entries.filter((entry) => entry.verified !== true)
      : entries).slice();

    if (!visibleEntries.length) {
      const empty = document.createElement("div");
      empty.className = "empty-admin";
      empty.textContent = entryFilter === "unverified"
        ? "Nothing is waiting for verification. New submissions will appear here."
        : "There are no entries yet.";
      container.append(empty);
      return;
    }

    visibleEntries.forEach((entry) => {
      const card = document.createElement("article");
      card.className = "admin-entry";
      const top = document.createElement("div");
      top.className = "admin-entry-top";
      const state = document.createElement("strong");
      state.textContent = entry.verified === true ? "Verified" : "Needs verification";
      state.className = entry.verified === true ? "verified-state" : "unverified-state";
      const meta = document.createElement("div");
      meta.className = "admin-entry-meta";
      const date = document.createElement("span");
      date.className = "admin-entry-date";
      date.textContent = `Added ${entry.added || "—"}`;
      const clicks = document.createElement("span");
      clicks.className = "admin-entry-clicks";
      clicks.textContent = `${new Intl.NumberFormat().format(Math.max(0, Number(entry.clicks) || 0))} title clicks`;
      meta.append(date, clicks);
      top.append(state, meta);

      const fields = document.createElement("div");
      fields.className = "admin-entry-fields";
      const title = createInput(entry.title || entry.url, "text", 200, true);
      const url = createInput(entry.url, "url", 2048, false);
      const imageUrl = createInput(entry.imageUrl, "url", 2048, false);
      const imageUrlField = createField("Port screenshot image URL (optional)", imageUrl);
      const imageUrlHint = document.createElement("span");
      imageUrlHint.className = "field-hint";
      imageUrlHint.textContent = "Use a screenshot of this PSP port—not promo art or a screenshot of the original game.";
      imageUrlField.append(imageUrlHint, createImageUrlPreview(imageUrl));
      const author = createInput(entry.author, "text", 120, true);
      const psp = createSelect(pspOptions, entry.psp1000 === true ? "true" : entry.psp1000 === false ? "false" : "null");
      const category = createSelect(categoryOptions, entry.category);
      const notes = createTextarea(entry.notes, 300);
      const notesField = createField("Notes (optional, up to 300 characters)", notes);
      notesField.classList.add("admin-notes-field");
      fields.append(
        createField("Title", title),
        createField("URL (optional)", url),
        imageUrlField,
        createField("Author", author),
        createField("PSP-1000", psp),
        createField("Category", category),
        notesField
      );
      const inputs = { title, url, imageUrl, author, psp, category, notes };

      const actions = document.createElement("div");
      actions.className = "admin-entry-actions";
      const save = document.createElement("button");
      save.type = "button";
      save.className = "button primary small";
      save.textContent = "Save changes";
      save.addEventListener("click", async () => {
        save.disabled = true;
        await changeEntry(entry, inputs, null, "Entry updated. Its original Added date and verification state were preserved.");
        save.disabled = false;
      });

      const verify = document.createElement("button");
      verify.type = "button";
      verify.className = "button secondary small";
      verify.textContent = entry.verified === true ? "Mark unverified" : "Mark verified";
      verify.addEventListener("click", async () => {
        verify.disabled = true;
        const next = entry.verified !== true;
        await changeEntry(entry, inputs, next, next ? "Entry verified and included in the Reddit export." : "Entry marked as unverified.");
        verify.disabled = false;
      });

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "button danger small";
      remove.textContent = "Delete";
      remove.addEventListener("click", async () => {
        if (!window.confirm("Permanently delete this entry? This cannot be undone.")) return;
        remove.disabled = true;
        try {
          await window.PSP_API.deleteEntry(entry.id, moderatorPassword);
          await loadEntries();
          showAdminNotice("Entry permanently deleted.", "success");
        } catch (error) {
          showAdminNotice(error.message, "error");
        } finally {
          remove.disabled = false;
        }
      });

      actions.append(save, verify, remove);
      card.append(top);
      const editHistory = renderEditHistory(entry);
      if (editHistory) card.append(editHistory);
      card.append(fields, actions);
      container.append(card);
    });
  }

  async function loadEntries() {
    entries = await window.PSP_API.adminEntries(moderatorPassword);
    renderEntries();
  }

  function markdownCell(value) {
    return String(value ?? "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  }

  function markdownTitle(entry) {
    const label = markdownCell(entry.title || entry.url || "Untitled");
    if (!entry.url) return label;
    const destination = String(entry.url).replace(/\\/g, "%5C").replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\|/g, "%7C").replace(/ /g, "%20");
    return `[${label}](${destination})`;
  }

  function makeMarkdown() {
    const approved = entries.filter((entry) => entry.verified === true);
    const lines = [];
    CATEGORIES.forEach((category) => {
      lines.push(`### ${category.name}`, "");
      if (category.description) lines.push(category.description, "");
      lines.push("| Title | Author | PSP-1000 |", "|---|---|---|");
      approved
        .filter((entry) => entry.category === category.id)
        .sort((a, b) => String(a.title || a.url || "Untitled").localeCompare(
          String(b.title || b.url || "Untitled"),
          undefined,
          { numeric: true, sensitivity: "base" }
        ))
        .forEach((entry) => {
        const psp = entry.psp1000 === true ? "✔️" : entry.psp1000 === false ? "❌" : "?";
        const cells = [markdownTitle(entry), markdownCell(entry.author), psp];
        lines.push(`| ${cells.join(" | ")} |`);
      });
      lines.push("");
    });
    lines.push("### More resources", "", "- [PSP page on OpenPortsGames](https://openportsgames.com/en/console/playstation-portable/)");
    return lines.join("\n").trim() + "\n";
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(makeMarkdown());
      setMessage("export-message", "Reddit Markdown copied to clipboard.", "success");
    } catch (error) {
      setMessage("export-message", `Could not copy to clipboard: ${error.message}`, "error");
    }
  }

  byId("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type='submit']");
    const password = byId("admin-password").value;
    button.disabled = true;
    const checkingToast = window.XMB_TOAST?.show("Checking password…", "info", 0);
    try {
      await window.PSP_API.login(password);
      moderatorPassword = password;
      entries = await window.PSP_API.adminEntries(moderatorPassword);
      checkingToast?.();
      window.XMB_TOAST?.show("Logged in.", "success");
      byId("admin-password").value = "";
      byId("login-panel").classList.add("hidden");
      byId("admin-panel").classList.remove("hidden");
      renderEntries();
    } catch (error) {
      checkingToast?.();
      moderatorPassword = "";
      setMessage("login-message", error.message, "error");
    } finally {
      button.disabled = false;
    }
  });

  byId("filter-unverified").addEventListener("click", () => {
    entryFilter = "unverified";
    renderEntries();
  });
  byId("filter-all").addEventListener("click", () => {
    entryFilter = "all";
    renderEntries();
  });

  byId("logout-button").addEventListener("click", () => {
    moderatorPassword = "";
    entries = [];
    byId("admin-panel").classList.add("hidden");
    byId("login-panel").classList.remove("hidden");
    setMessage("login-message", "Logged out.", "success");
  });
  byId("refresh-button").addEventListener("click", async () => {
    try {
      await loadEntries();
      showAdminNotice("Entries refreshed.", "success");
    } catch (error) {
      showAdminNotice(error.message, "error");
    }
  });
  byId("copy-reddit").addEventListener("click", copyMarkdown);
})();
