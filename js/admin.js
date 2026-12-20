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
    const element = byId(id);
    element.textContent = message;
    element.className = `form-message${type ? ` ${type}` : ""}`;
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

  const categoryOptions = CATEGORIES.map((item) => ({ value: item.id, label: item.name }));
  const pspOptions = [
    { value: "null", label: "Not set (—)" },
    { value: "true", label: "Yes (✔️)" },
    { value: "false", label: "No (❌)" }
  ];
  let entryFilter = "unverified";

  function showAdminNotice(message, type) {
    const notice = byId("admin-message");
    notice.textContent = message;
    notice.className = `notice${type === "error" ? " error" : ""}`;
    notice.classList.remove("hidden");
  }

  function entryBody(inputs, verifiedOverride, entry) {
    return {
      title: inputs.title.value.trim(),
      url: inputs.url.value.trim(),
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
      const date = document.createElement("span");
      date.className = "admin-entry-date";
      date.textContent = `Added ${entry.added || "—"}`;
      top.append(state, date);

      const fields = document.createElement("div");
      fields.className = "admin-entry-fields";
      const title = createInput(entry.title || entry.url, "text", 200, true);
      const url = createInput(entry.url, "url", 2048, false);
      const author = createInput(entry.author, "text", 120, true);
      const psp = createSelect(pspOptions, entry.psp1000 === true ? "true" : entry.psp1000 === false ? "false" : "null");
      const category = createSelect(categoryOptions, entry.category);
      const notes = createTextarea(entry.notes, 300);
      const notesField = createField("Notes (optional, up to 300 characters)", notes);
      notesField.classList.add("admin-notes-field");
      fields.append(
        createField("Title", title),
        createField("URL (optional)", url),
        createField("Author", author),
        createField("PSP-1000", psp),
        createField("Category", category),
        notesField
      );
      const inputs = { title, url, author, psp, category, notes };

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
      card.append(top, fields, actions);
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
    setMessage("login-message", "Checking password…");
    try {
      await window.PSP_API.login(password);
      moderatorPassword = password;
      entries = await window.PSP_API.adminEntries(moderatorPassword);
      byId("admin-password").value = "";
      byId("login-panel").classList.add("hidden");
      byId("admin-panel").classList.remove("hidden");
      renderEntries();
    } catch (error) {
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
