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

  function entryBody(inputs, statusOverride) {
    return {
      title: inputs.title.value.trim(),
      url: inputs.url.value.trim(),
      author: inputs.author.value.trim(),
      psp1000: inputs.psp.value === "null" ? null : inputs.psp.value === "true",
      category: inputs.category.value,
      status: statusOverride || inputs.status.value
    };
  }

  async function changeEntry(entry, inputs, statusOverride, successMessage) {
    try {
      await window.PSP_API.updateEntry(entry.id, entryBody(inputs, statusOverride), moderatorPassword);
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
      const title = createInput(entry.title || entry.url, "text", 200, true);
      const url = createInput(entry.url, "url", 2048, false);
      const author = createInput(entry.author, "text", 120);
      const psp = createSelect(pspOptions, entry.psp1000 === true ? "true" : entry.psp1000 === false ? "false" : "null");
      const category = createSelect(categoryOptions, entry.category);
      const status = createSelect(statusOptions, entry.status);
      fields.append(
        createField("Title", title),
        createField("URL (optional)", url),
        createField("Author", author),
        createField("PSP-1000", psp),
        createField("Category", category),
        createField("Status", status)
      );
      const inputs = { title, url, author, psp, category, status };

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

  function markdownTitle(entry) {
    const label = markdownCell(entry.title || entry.url || "Untitled");
    if (!entry.url) return label;
    const destination = String(entry.url).replace(/\\/g, "%5C").replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\|/g, "%7C").replace(/ /g, "%20");
    return `[${label}](${destination})`;
  }

  function makeMarkdown(includeAdded) {
    const approved = entries.filter((entry) => entry.status === "approved");
    const lines = [];
    CATEGORIES.forEach((category) => {
      lines.push(`### ${category.name}`, "");
      if (category.description) lines.push(category.description, "");
      lines.push(includeAdded
        ? "| Title | Author | PSP-1000 | Added |"
        : "| Title | Author | PSP-1000 |",
        includeAdded ? "|---|---|---|---|" : "|---|---|---|");
      approved.filter((entry) => entry.category === category.id).forEach((entry) => {
        const psp = entry.psp1000 === true ? "✔️" : entry.psp1000 === false ? "❌" : "?";
        const cells = [markdownTitle(entry), markdownCell(entry.author), psp];
        if (includeAdded) cells.push(markdownCell(entry.added));
        lines.push(`| ${cells.join(" | ")} |`);
      });
      lines.push("");
    });
    lines.push("### More resources", "", "- [PSP page on OpenPortsGames](https://openportsgames.com/en/console/playstation-portable/)");
    return lines.join("\n").trim() + "\n";
  }

  async function copyMarkdown(includeAdded) {
    try {
      await navigator.clipboard.writeText(makeMarkdown(includeAdded));
      setMessage("export-message", includeAdded ? "Markdown with Added date copied." : "Reddit Markdown copied to clipboard.", "success");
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
