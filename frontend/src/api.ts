type SessionStatus = { authenticated: boolean };
type CsrfToken = { headerName: string; token: string };
let refreshing: Promise<void> | undefined;
async function refresh(): Promise<void> {
  const operation = async () => {
    const current = await request<SessionStatus>("/api/v1/session", {}, false);
    if (!current.authenticated) await write("/api/v1/auth/refresh");
  };
  if (!refreshing) {
    refreshing = (async () => { if (navigator.locks) await navigator.locks.request("nt-refresh", operation); else await operation(); })()
      .finally(() => { refreshing = undefined; });
  }
  return refreshing;
}

export async function request<T = unknown>(path: string, options: RequestInit = {}, retry = true): Promise<T> {
  const response = await fetch(path, { ...options, cache: "no-store" });
  if (retry && path === "/api/v1/session" && response.ok && !(await response.clone().json()).authenticated
      && response.headers.get("X-Refresh") === "available") {
    try {
      await refresh();
      return request<T>(path, options, false);
    } catch {
      return { authenticated: false } as T;
    }
  }
  if (retry && response.status === 401 && path.startsWith("/api/v1/") && !path.startsWith("/api/v1/auth/")
      && path !== "/api/v1/csrf") {
    await refresh();
    return request<T>(path, options, false);
  }
  if (!response.ok) {
    const messages: Record<number, string> = {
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
  return (body ? JSON.parse(body) : undefined) as T;
}

export async function write<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await request<CsrfToken>("/api/v1/csrf");
  const headers = new Headers(options.headers);
  headers.set(token.headerName, token.token);
  return request<T>(path, { method: "POST", ...options, headers });
}

export function create<T = unknown>(path: string, body: unknown): Promise<T> {
  return write<T>(path, { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
