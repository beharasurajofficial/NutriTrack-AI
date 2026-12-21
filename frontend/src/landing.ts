import { create, request, write } from "./api";
import "./style.css";

const signIn = document.getElementById("sign-in")!;
const registration = document.getElementById("registration")!;
const status = document.getElementById("auth-status")!;
const dashboard = document.getElementById("root")!;
const welcome = document.getElementById("welcome-content")!;
const authColumn = document.getElementById("auth-column")!;
const initialSession = new AbortController();
let unmountDashboard: (()=>void) | undefined;

function showStatus(message: string, error = false) {
  status.textContent = message;
  status.hidden = !message;
  status.setAttribute("role", error ? "alert" : "status");
}

function showSignIn(message = "") {
  unmountDashboard?.();
  unmountDashboard = undefined;
  dashboard.hidden = true;
  document.getElementById("header-contact")!.hidden = false;
  welcome.hidden = false;
  authColumn.hidden = false;
  registration.hidden = true;
  signIn.hidden = false;
  showStatus(message);
}

async function showDashboard() {
  if (unmountDashboard) return;
  signIn.hidden = true;
  registration.hidden = true;
  welcome.hidden = true;
  showStatus("Loading your logs…");
  try {
    const { mountDashboard } = await import("./main");
    dashboard.hidden = false;
    document.getElementById("header-contact")!.hidden = true;
    authColumn.hidden = true;
    unmountDashboard = mountDashboard(dashboard, showSignIn);
    showStatus("");
  } catch {
    showSignIn("The dashboard could not load. Refresh the page and try again.");
  }
}

function handleSubmit(event: SubmitEvent, operation: (data: FormData, form: HTMLFormElement) => Promise<void>) {
  event.preventDefault();
  initialSession.abort();
  const form = event.currentTarget as HTMLFormElement;
  const data = new FormData(form);
  const button = (event.submitter as HTMLButtonElement | null) ?? form.querySelector<HTMLButtonElement>("button:not([type=button])")!;
  button.disabled = true;
  showStatus("");
  return operation(data, form).catch((failure) => {
    showStatus(failure.message, true);
  }).finally(() => {
    const password = form.elements.namedItem('password');
    if (password instanceof HTMLInputElement) { password.value = ''; password.type='password'; const eye=form.querySelector('.password-eye');eye?.setAttribute('aria-label','Show password');eye?.setAttribute('aria-pressed','false'); }
    button.disabled = false;
  });
}


for (const button of document.querySelectorAll<HTMLButtonElement>(".password-eye")) {
  const input=button.parentElement!.querySelector<HTMLInputElement>("input")!;
  button.addEventListener("click",()=>{
    const show=input.type==="password";
    input.type=show?"text":"password";
    button.setAttribute("aria-label",show?"Hide password":"Show password");
    button.setAttribute("aria-pressed",String(show));
  });
}
const signupForm=registration.querySelector("form")!;
for(const input of signupForm.querySelectorAll<HTMLInputElement>("input")){
  input.addEventListener("input",()=>{input.setCustomValidity("");if(status.getAttribute("role")==="alert")showStatus("");});
  input.addEventListener("invalid",()=>{
    let message=input.validationMessage;
    if(input.name==="password")message=input.validity.valueMissing?"Enter a password.":"Password must contain at least 12 characters and no more than 72 UTF-8 bytes.";
    if(input.name==="username")message="Username must contain 3–32 letters, digits or underscores.";
    if(input.name==="email")message="Enter a valid email address.";
    input.setCustomValidity(message);showStatus(message,true);
  });
}

signIn.querySelector("form")!.addEventListener("submit", (event) => handleSubmit(event, async (data) => {
  try { await write("/login", { body: new URLSearchParams(Array.from(data, ([name,value]) => [name,String(value)])) }); } catch(failure) {
    if(failure instanceof Error&&"status" in failure&&failure.status===401)throw new Error("Incorrect username or password, or your email is not verified. Check your details or request a new verification link.");
    throw failure;
  }
  await showDashboard();
}));

registration.querySelector("form")!.addEventListener("submit", (event) => handleSubmit(event, async (data, form) => {
  try {
    const password=String(data.get("password")??"");
    if(password.length<12)throw new Error("Password must contain at least 12 characters.");
    if(new TextEncoder().encode(password).length>72)throw new Error("Password must be no more than 72 UTF-8 bytes.");
    await create("/api/v1/auth/register", Object.fromEntries(data));
  } catch (failure) {
    if (failure instanceof Error && 'status' in failure && failure.status === 400) throw new Error("Check your email, username and password requirements.");
    if (failure instanceof Error && 'status' in failure && failure.status === 409) throw new Error("An account with that email or username already exists. Sign in or reset your password.");
    throw failure;
  }
  form.reset();
  showSignIn("Check your email to verify your account before signing in.");
}));

document.getElementById("show-registration")!.addEventListener("click", () => {
  initialSession.abort();
  signIn.hidden = true;
  registration.hidden = false;
  showStatus("");
  registration.querySelector("input")!.focus();
});

document.getElementById("show-sign-in")!.addEventListener("click", () => {
  showSignIn();
  signIn.querySelector("input")!.focus();
});

let phoneCaptureJob: AbortController | undefined;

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
  welcome.hidden = true;
  authColumn.hidden = true;
  import("./phoneCapture").then(({ startPhoneCapture }) => {
    if (!signal.aborted) return startPhoneCapture(captureToken, signal);
  }).catch(() => {
    if (!signal.aborted) showStatus("Photo capture could not load. Create a new code on the original device.", true);
  });
  return true;
}

window.addEventListener("hashchange", openPhoneCapture);
(document.getElementById("mail-request") as HTMLFormElement).addEventListener("submit", event => {
  const action = (event.submitter as HTMLButtonElement | null)?.value || "forgot";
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
  const section = document.getElementById("email-action")!;
  signIn.hidden = true;
  section.hidden = false;
  const form = section.querySelector("form")!;
  if (action === "verify") {
    (form.elements.namedItem("password") as HTMLInputElement).disabled = true;
    form.querySelector("label")!.hidden = true;
    form.querySelector("button")!.textContent = "Verify email";
  }
  form.addEventListener("submit", event => handleSubmit(event, async data => {
    await create("/api/v1/auth/" + action, { token, ...Object.fromEntries(data) });
    section.hidden = true;
    showSignIn(action === "verify" ? "Email verified. Sign in to continue." : "Password reset. Sign in again.");
  }));
  return true;
}

if (!openMailAction() && !openPhoneCapture()) {
  request<{authenticated: boolean}>("/api/v1/session", { signal: initialSession.signal }).then(({ authenticated }) => {
    if (authenticated && !initialSession.signal.aborted) return showDashboard();
  }).catch((failure) => {
    if (!initialSession.signal.aborted) showStatus(failure.message, true);
  });
}

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
