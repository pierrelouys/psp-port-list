(() => {
  "use strict";

  async function request(path, options = {}) {
    const base = String(window.PSP_API_BASE || "").replace(/\/+$/, "");
    if (!base || base.includes("REPLACE-WITH-YOUR-WORKER")) {
      throw new Error("The API URL has not been configured in js/config.js yet.");
    }

    const headers = { Accept: "application/json" };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.adminPassword) headers.Authorization = `Bearer ${options.adminPassword}`;

    let response;
    try {
      response = await fetch(`${base}${path}`, {
        method: options.method || "GET",
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        cache: "no-store"
      });
    } catch (error) {
      throw new Error(`Could not reach the API. Check the Worker URL and deployment. ${error.message}`);
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
    return payload;
  }

  window.PSP_API = {
    getEntries: () => request("/api/entries"),
    submit: (body) => request("/api/submissions", { method: "POST", body }),
    editEntry: (id, body) => request(`/api/entries/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    login: (password) => request("/api/admin/login", { method: "POST", body: { password } }),
    adminEntries: (password) => request("/api/admin/entries", { adminPassword: password }),
    updateEntry: (id, body, password) => request(`/api/admin/entries/${encodeURIComponent(id)}`, {
      method: "PATCH", body, adminPassword: password
    }),
    deleteEntry: (id, password) => request(`/api/admin/entries/${encodeURIComponent(id)}`, {
      method: "DELETE", adminPassword: password
    })
  };
})();
