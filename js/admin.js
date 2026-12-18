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

  function createInput(value, type = "text", maxLength = 120) {
    const input = document.createElement("input");
    input.type = type;
    input.value = value || "";
    input.maxLength = maxLength;
    if (type === "url") input.required = true;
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

  const categoryOptions = CATEGORIES.map((item) => ({ value: item.id, label: item.name }));
  const pspOptions = [
    { value: "null", label: "Not set (—)" },
    { value: "true", label: "Yes (✔️)" },
    { value: "false", label: "No (❌)" }
  ];
  const statusOptions = [
    { value: "pending", label: "Pending" },
    { value: "approved", label: "Approved" }
  ];

  function showAdminNotice(message, type) {
    const notice = byId("admin-message");
    notice.textContent = message;
    notice.className = `notice${type === "error" ? " error" : ""}`;
    notice.classList.remove("hidden");
  }

  function entryBody(entry, inputs, statusOverride) {
    return {
      url: inputs.url.value.trim(),
      author: inputs.author.value.trim(),
      psp1000: inputs.psp.value === "null" ? null : inputs.psp.value === "true",
      category: inputs.category.value,
      status: statusOverride || inputs.status.value
    };
  }

  async function changeEntry(entry, inputs, statusOverride, successMessage) {
    try {
      await window.PSP_API.updateEntry(entry.id, entryBody(entry, inputs, statusOverride), moderatorPassword);
      await loadEntries();
      showAdminNotice(successMessage, "success");
    } catch (error) {
      showAdminNotice(error.message, "error");
    }
  }

  function renderEntries() {
    const container = byId("admin-entries");
    container.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "empty-admin";
      empty.textContent = "There are no submissions or approved entries yet.";
      container.append(empty);
      return;
    }

    entries.forEach((entry) => {
      const card = document.createElement("article");
      card.className = "admin-entry";
      const top = document.createElement("div");
      top.className = "admin-entry-top";
      const state = document.createElement("strong");
      state.textContent = entry.status === "pending" ? "Pending submission" : "Approved entry";
      const date = document.createElement("span");
      date.className = "admin-entry-date";
      date.textContent = `Added ${entry.added || "—"}`;
      top.append(state, date);

      const fields = document.createElement("div");
      fields.className = "admin-entry-fields";
      const url = createInput(entry.url, "url", 2048);
      const author = createInput(entry.author, "text", 120);
      const psp = createSelect(pspOptions, entry.psp1000 === true ? "true" : entry.psp1000 === false ? "false" : "null");
      const category = createSelect(categoryOptions, entry.category);
      const status = createSelect(statusOptions, entry.status);
      fields.append(
        createField("Title / URL", url),
        createField("Author", author),
        createField("PSP-1000", psp),
        createField("Category", category),
        createField("Status", status)
      );
      const inputs = { url, author, psp, category, status };

      const actions = document.createElement("div");
      actions.className = "admin-entry-actions";
      const save = document.createElement("button");
      save.type = "button";
      save.className = "button primary small";
      save.textContent = "Save changes";
      save.addEventListener("click", async () => {
        save.disabled = true;
        await changeEntry(entry, inputs, null, "Entry updated. Its original Added date was preserved.");
        save.disabled = false;
      });

      const quickStatus = document.createElement("button");
      quickStatus.type = "button";
      quickStatus.className = "button secondary small";
      quickStatus.textContent = entry.status === "pending" ? "Approve" : "Move to queue";
      quickStatus.addEventListener("click", async () => {
        quickStatus.disabled = true;
        const next = entry.status === "pending" ? "approved" : "pending";
        await changeEntry(entry, inputs, next, next === "approved" ? "Entry approved." : "Entry moved back to the public queue.");
        quickStatus.disabled = false;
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

      actions.append(save, quickStatus, remove);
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

  function markdownLink(url) {
    const label = markdownCell(url);
    const destination = String(url).replace(/[()\\]/g, "");
    return `[${label}](${destination})`;
  }

  function makeMarkdown(includeAdded) {
    const approved = entries.filter((entry) => entry.status === "approved");
    const lines = [];
    CATEGORIES.forEach((category) => {
      lines.push(`## ${category.name}`, "");
      lines.push(includeAdded
        ? "| Title | Author | PSP-1000 | Added |"
        : "| Title | Author | PSP-1000 |");
      lines.push(includeAdded ? "|---|---|---|---|" : "|---|---|---|");
      const rows = approved
        .filter((entry) => entry.category === category.id)
        .sort((a, b) => String(a.added).localeCompare(String(b.added)) || String(a.url).localeCompare(String(b.url)));
      rows.forEach((entry) => {
        const psp = entry.psp1000 === true ? "✔️" : entry.psp1000 === false ? "❌" : "—";
        const cells = [markdownLink(entry.url), markdownCell(entry.author), psp];
        if (includeAdded) cells.push(markdownCell(entry.added));
        lines.push(`| ${cells.join(" | ")} |`);
      });
      lines.push("");
    });
    return lines.join("\n").trim() + "\n";
  }

  async function copyMarkdown(includeAdded) {
    try {
      await navigator.clipboard.writeText(makeMarkdown(includeAdded));
      setMessage("export-message", includeAdded ? "Markdown with Added date copied." : "Reddit Markdown copied.", "success");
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
  byId("copy-reddit").addEventListener("click", () => copyMarkdown(false));
  byId("copy-with-date").addEventListener("click", () => copyMarkdown(true));
})();
