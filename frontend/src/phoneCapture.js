import { create, write } from "./api";

export async function startPhoneCapture(token) {
  const page = document.getElementById("phone-capture");
  const form = page.querySelector("form");
  const input = form.elements.photo;
  const status = page.querySelector("[role=status]");
  const button = form.querySelector("button");
  page.hidden = false;
  try {
    const { grant } = await create("/api/v1/capture/redeem", { token });
    status.textContent = "Take or choose one JPEG or PNG photo.";
    form.hidden = false;
    form.addEventListener("submit", async (event) => {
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
        await write("/api/v1/capture/upload", { body });
        status.textContent = "Photo sent. Review your draft on the original device.";
      } catch {
        status.textContent = "Upload did not complete. Create a new code on the original device.";
      } finally {
        form.reset();
        form.hidden = true;
      }
    });
  } catch {
    status.textContent = "This link expired or was already used. Create a new code on the original device.";
  }
}
