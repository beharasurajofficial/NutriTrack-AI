export async function request(path, options = {}) {
  const response = await fetch(path, { ...options, cache: "no-store" });
  if (!response.ok) {
    const messages = {
      400: "Check the fields and try again.",
      401: "Sign in to continue.",
      409: "This entry has already been submitted with different values.",
      413: "Choose a photo smaller than 8 MB.",
      429: "The service is busy or you reached today’s request limit.",
      503: "AI is unavailable. You can still log a meal manually.",
    };
    throw Object.assign(new Error(messages[response.status] || "The request could not be completed."), {
      status: response.status,
    });
  }
  return response.status === 204 ? undefined : response.json();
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
