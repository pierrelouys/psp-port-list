(() => {
  "use strict";

  const base = String(window.PSP_API_BASE || "").replace(/\/+$/, "");
  const configured = base !== "" && !base.includes("REPLACE-WITH-YOUR-WORKER");

  async function request(path, { method = "GET", body, password } = {}) {
    if (!configured) throw new Error("The API URL has not been configured in js/config.js yet.");

    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (password) headers.Authorization = `Bearer ${password}`;

    let response;
    try {
      response = await fetch(`${base}${path}`, { method, headers, body: JSON.stringify(body), cache: "no-store" });
    } catch (error) {
      throw new Error(`Could not reach the API. Check the Worker URL and deployment. ${error.message}`);
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
    return payload;
  }

  // Tracking must never block or break navigation.
  function trackClick(id) {
    if (!configured) return;
    const endpoint = `${base}/api/entries/${id}/click`;
    try {
      if (navigator.sendBeacon?.(endpoint)) return;
    } catch {
      // Fall through to a keepalive fetch.
    }
    fetch(endpoint, { method: "POST", credentials: "omit", keepalive: true }).catch(() => {});
  }

  window.PSP_API = {
    entriesUrl: configured ? `${base}/api/entries` : "",
    trackClick,
    // No body or custom headers, so the browser sends no CORS preflight:
    // one vote is exactly one Worker request.
    vote: (id, direction) => request(`/api/entries/${id}/vote/${direction}`, { method: "POST" }),
    getEntries: () => request("/api/entries"),
    submit: (body) => request("/api/submissions", { method: "POST", body }),
    editEntry: (id, body) => request(`/api/entries/${id}`, { method: "PATCH", body }),
    login: (password) => request("/api/admin/login", { method: "POST", body: { password } }),
    adminEntries: (password) => request("/api/admin/entries", { password }),
    updateEntry: (id, body, password) => request(`/api/admin/entries/${id}`, { method: "PATCH", body, password }),
    deleteEntry: (id, password) => request(`/api/admin/entries/${id}`, { method: "DELETE", password })
  };
})();
