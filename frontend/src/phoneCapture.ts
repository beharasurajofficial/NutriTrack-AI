import { write } from "./api";

export async function startPhoneCapture(token: string, signal: AbortSignal) {
  const page = document.getElementById("phone-capture")!;
  const form = page.querySelector("form")!;
  const input = form.elements.namedItem("photo") as HTMLInputElement;
  const status = page.querySelector<HTMLElement>("[role=status]")!;
  const button = form.querySelector("button")!;
  page.hidden = false;
  form.hidden = true;
  form.reset();
  form.onsubmit = null;
  button.disabled = false;
  status.textContent = "Connecting to the original device…";
  try {
    const { grant } = await write<{grant: string}>("/api/v1/capture/redeem", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      signal,
    });
    if (signal.aborted) return;
    status.textContent = "Take or choose one JPEG or PNG photo.";
    form.hidden = false;
    form.onsubmit = async (event) => {
      event.preventDefault();
      const photo = input.files?.[0];
      if (!photo || photo.size > 8 * 1024 * 1024) {
        status.textContent = "Choose a photo smaller than 8 MB.";
        return;
      }
      button.disabled = true;
      status.textContent = "Sending meal photo…";
      const body = new FormData();
      body.append("grant", grant);
      body.append("photo", photo);
      try {
        await write("/api/v1/capture/upload", { body, signal });
        if (!signal.aborted) status.textContent = "Photo sent. Review your draft on the original device.";
      } catch {
        if (!signal.aborted) status.textContent = "Upload did not complete. Create a new code on the original device.";
      } finally {
        if (!signal.aborted) {
          form.reset();
          form.hidden = true;
        }
      }
    };
  } catch {
    if (!signal.aborted) status.textContent = "This link expired or was already used. Create a new code on the original device.";
  }
}
