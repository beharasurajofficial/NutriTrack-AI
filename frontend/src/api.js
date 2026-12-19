let refreshing;
async function refresh() {
  const operation = async () => {
    const current = await request("/api/v1/session", {}, false);
    if (!current.authenticated) await write("/api/v1/auth/refresh");
  };
  if (!refreshing) {
    refreshing = (navigator.locks ? navigator.locks.request("nt-refresh", operation) : operation())
      .finally(() => { refreshing = undefined; });
  }
  return refreshing;
}

export async function request(path, options = {}, retry = true) {
  const response = await fetch(path, { ...options, cache: "no-store" });
  if (retry && path === "/api/v1/session" && response.ok && !(await response.clone().json()).authenticated
      && response.headers.get("X-Refresh") === "available") {
    try {
      await refresh();
      return request(path, options, false);
    } catch {
      return { authenticated: false };
    }
  }
  if (retry && response.status === 401 && path.startsWith("/api/v1/") && !path.startsWith("/api/v1/auth/")
      && path !== "/api/v1/csrf") {
    await refresh();
    return request(path, options, false);
  }
  if (!response.ok) {
    const messages = {
      400: "Check the fields and try again.",
      401: "Sign in to continue.",
      409: "This entry has already been submitted with different values.",
      413: "Choose a photo smaller than 8 MB.",
      429: "The service is busy or you reached today’s request limit.",
      503: "AI is unavailable. You can still log a meal manually.",
    };
    if (path.startsWith("/api/v1/auth/")) {
      messages[400] = "Check your details or request a fresh email link.";
      messages[503] = "Email delivery is unavailable. Please try again later.";
    }
    throw Object.assign(new Error(messages[response.status] || "The request could not be completed."), {
      status: response.status,
    });
  }
  const body = await response.text();
  return body ? JSON.parse(body) : undefined;
}

export async function write(path, options = {}) {
  const token = await request("/api/v1/csrf");
  return request(path, { method: "POST", ...options, headers: {
    ...options.headers, [token.headerName]: token.token,
  } });
}

export function create(path, body) {
  return write(path, { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
