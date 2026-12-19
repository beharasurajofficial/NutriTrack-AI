import { create, request, write } from "./api";
import "./style.css";

const signIn = document.getElementById("sign-in");
const registration = document.getElementById("registration");
const status = document.getElementById("auth-status");
const dashboard = document.getElementById("root");
const initialSession = new AbortController();
let unmountDashboard;

function showStatus(message, error = false) {
  status.textContent = message;
  status.hidden = !message;
  status.setAttribute("role", error ? "alert" : "status");
}

function showSignIn(message = "") {
  unmountDashboard?.();
  unmountDashboard = undefined;
  dashboard.hidden = true;
  registration.hidden = true;
  signIn.hidden = false;
  showStatus(message);
}

async function showDashboard() {
  if (unmountDashboard) return;
  signIn.hidden = true;
  registration.hidden = true;
  showStatus("Loading your logs…");
  try {
    const { mountDashboard } = await import("./main.jsx");
    dashboard.hidden = false;
    unmountDashboard = mountDashboard(dashboard, showSignIn);
    showStatus("");
  } catch {
    showSignIn("The dashboard could not load. Refresh the page and try again.");
  }
}

function handleSubmit(event, operation) {
  event.preventDefault();
  initialSession.abort();
  const form = event.currentTarget;
  const data = new FormData(form);
  const button = event.submitter ?? form.querySelector("button");
  button.disabled = true;
  showStatus("");
  return operation(data, form).catch((failure) => {
    showStatus(failure.message, true);
  }).finally(() => {
    if (form.elements.password) form.elements.password.value = "";
    button.disabled = false;
  });
}

signIn.querySelector("form").addEventListener("submit", (event) => handleSubmit(event, async (data) => {
  await write("/login", { body: new URLSearchParams(data) });
  await showDashboard();
}));

registration.querySelector("form").addEventListener("submit", (event) => handleSubmit(event, async (data, form) => {
  try {
    await create("/api/v1/auth/register", Object.fromEntries(data));
  } catch (failure) {
    if (failure.status === 400) throw new Error("Check the invitation code and password requirements.");
    if (failure.status === 409) throw new Error("This email already has a pilot account.");
    throw failure;
  }
  form.reset();
  showSignIn("Check your email to verify your account before signing in.");
}));

document.getElementById("show-registration").addEventListener("click", () => {
  initialSession.abort();
  signIn.hidden = true;
  registration.hidden = false;
  showStatus("");
  registration.querySelector("input").focus();
});

document.getElementById("show-sign-in").addEventListener("click", () => {
  showSignIn();
  signIn.querySelector("input").focus();
});

let phoneCaptureJob;

function openPhoneCapture() {
  const captureToken = new URLSearchParams(location.hash.slice(1)).get("capture");
  if (captureToken === null) return false;
  initialSession.abort();
  phoneCaptureJob?.abort();
  phoneCaptureJob = new AbortController();
  const { signal } = phoneCaptureJob;
  history.replaceState(null, "", location.pathname + location.search);
  showSignIn();
  signIn.hidden = true;
  import("./phoneCapture").then(({ startPhoneCapture }) => {
    if (!signal.aborted) return startPhoneCapture(captureToken, signal);
  }).catch(() => {
    if (!signal.aborted) showStatus("Photo capture could not load. Create a new code on the original device.", true);
  });
  return true;
}

window.addEventListener("hashchange", openPhoneCapture);
document.getElementById("mail-request").addEventListener("submit", event => {
  const action = event.submitter?.value || "forgot";
  handleSubmit(event, async data => {
    await create("/api/v1/auth/" + action, Object.fromEntries(data));
    showStatus("If the account is eligible, check your email for a link.");
  });
});

function openMailAction() {
  const params = new URLSearchParams(location.hash.slice(1));
  const action = params.has("verify") ? "verify" : "reset";
  const token = params.get(action);
  if (!token) return false;
  history.replaceState(null, "", location.pathname);
  const section = document.getElementById("email-action");
  signIn.hidden = true;
  section.hidden = false;
  const form = section.querySelector("form");
  if (action === "verify") {
    form.elements.password.disabled = true;
    form.querySelector("label").hidden = true;
    form.querySelector("button").textContent = "Verify email";
  }
  form.addEventListener("submit", event => handleSubmit(event, async data => {
    await create("/api/v1/auth/" + action, { token, ...Object.fromEntries(data) });
    section.hidden = true;
    showSignIn(action === "verify" ? "Email verified. Sign in to continue." : "Password reset. Sign in again.");
  }));
  return true;
}

if (!openMailAction() && !openPhoneCapture()) {
  request("/api/v1/session", { signal: initialSession.signal }).then(({ authenticated }) => {
    if (authenticated && !initialSession.signal.aborted) return showDashboard();
  }).catch((failure) => {
    if (!initialSession.signal.aborted) showStatus(failure.message, true);
  });
}

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
