import React, { useEffect, useRef, useState } from "react";
import { request } from "./api";
import type { MealDraft } from "./mealTypes";

interface SpeechResult { results: ArrayLike<ArrayLike<{ transcript: string }>> }
interface Recognition {
  lang: string; onresult: ((event: SpeechResult) => void) | null; onerror: (() => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
interface BarcodeDetectorInstance { detect(bitmap: ImageBitmap): Promise<{rawValue: string}[]> }
interface BarcodeDetectorConstructor {
  new(options: { formats: string[] }): BarcodeDetectorInstance;
  getSupportedFormats(): Promise<string[]>;
}
type CaptureWindow = Window & { SpeechRecognition?: new() => Recognition; webkitSpeechRecognition?: new() => Recognition; BarcodeDetector?: BarcodeDetectorConstructor };
const captureWindow = window as CaptureWindow;
interface Product { name: string; kcalPer100: number | null; proteinPer100: number | null; carbsPer100: number | null; fatPer100: number | null }
export function VoiceDescription({ value, onChange, disabled }: {value: string; onChange: (value:string)=>void; disabled: boolean}) {
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef<Recognition | null>(null);
  const Recognition = captureWindow.SpeechRecognition ?? captureWindow.webkitSpeechRecognition;

  useEffect(() => () => {
    if (active.current) {
      active.current.onresult = null;
      active.current.onerror = null;
      active.current.onend = null;
      active.current.abort();
    }
  }, []);

  function dictate() {
    if (active.current) {
      active.current.stop();
      return;
    }
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = document.documentElement.lang || "en";
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      const description = [value.trim(), transcript.trim()].filter(Boolean).join(" ");
      onChange(description.slice(0, 500));
      if (description.length > 500) setMessage("The description is limited to 500 characters.");
    };
    recognition.onerror = () => setMessage("Dictation was unavailable. You can type your description.");
    recognition.onend = () => {
      active.current = null;
      setListening(false);
    };
    try {
      recognition.start();
      active.current = recognition;
      setMessage("");
      setListening(true);
    } catch {
      setMessage("Dictation was unavailable. You can type your description.");
    }
  }

  return <>
    <label>Describe a meal<textarea name="description" maxLength={500} rows={2} value={value}
      onChange={(event) => onChange(event.target.value)} readOnly={listening} /></label>
    {Recognition && <button type="button" className="secondary" disabled={disabled}
      onClick={dictate}>{listening ? "Stop dictation" : "Dictate meal description"}</button>}
    {message && <p role="status">{message}</p>}
  </>;
}

export function BarcodeLookup({ disabled, onDraft, onSessionExpired }: {disabled: boolean; onDraft: (draft: MealDraft) => void; onSessionExpired: (message: string) => void}) {
  const [code, setCode] = useState("");
  const [product, setProduct] = useState<Product | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef<AbortController | null>(null);
  const canScan = "BarcodeDetector" in window && "createImageBitmap" in window;

  useEffect(() => () => operation.current?.abort(), []);

  function changeCode(value: string) {
    setCode(value);
    setProduct(null);
    setAmount("");
    setError("");
  }

  async function lookup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError("");
    setProduct(null);
    try {
      const result = await request<Product>("/api/v1/foods/barcodes/" + encodeURIComponent(code.trim()),
        { signal: controller.signal });
      if (!controller.signal.aborted) setProduct(result);
      setAmount("");
    } catch (failure) {
      if (controller.signal.aborted) return;
      const status = failure instanceof Error && 'status' in failure ? failure.status : undefined;
      if (status === 401 && failure instanceof Error) onSessionExpired(failure.message);
      else if (status === 404) setError("Product unavailable. You can enter it manually.");
      else if (status === 429) setError("Wait a few seconds before looking up another barcode.");
      else if (status === 503) setError("The food catalog is unavailable. You can enter the food manually.");
      else setError("Check the barcode number and try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function scan(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError("Choose an image smaller than 8 MB or type the barcode below.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const bitmap = await createImageBitmap(file, { resizeWidth: 1600 });
      try {
        const detector = captureWindow.BarcodeDetector;
        if (!detector) throw new Error('Barcode detector unavailable');
        const formats = (await detector.getSupportedFormats())
          .filter((format) => ["ean_8", "ean_13", "upc_a", "itf"].includes(format));
        if (!formats.length) throw new Error("No supported barcode formats");
        const result = await new detector({ formats }).detect(bitmap);
        const found = result.find(({ rawValue }) => /^(?:\d{8}|\d{12,14})$/.test(rawValue));
        if (!found) throw new Error("No barcode detected");
        changeCode(found.rawValue);
      } finally {
        bitmap.close();
      }
    } catch {
      setError("Could not read a barcode from the photo. Type the number below.");
    } finally {
      setBusy(false);
    }
  }

  function useProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product) return;
    const portion = (per100: number | null) => per100 == null ? null : Number((per100 * Number(amount) / 100).toFixed(2));
    onDraft({ name: product.name, kcal: portion(product.kcalPer100), proteinG: portion(product.proteinPer100),
      carbsG: portion(product.carbsPer100), fatG: portion(product.fatPer100),
      notes: "Check the package label and your portion before saving.",
      source: "barcode", sourceRef: "Open Food Facts " + code });
  }

  return <details className="entry">
    <summary>Packaged food barcode</summary>
    <form className="entry" onSubmit={lookup}>
      {canScan && <label>Barcode photo<input type="file" accept="image/*" capture="environment"
        disabled={busy || disabled} onChange={scan} /></label>}
      <label>Barcode number<input inputMode="numeric" pattern="([0-9]{8}|[0-9]{12,14})" maxLength={14}
        required disabled={busy || disabled} value={code} onChange={(event) => changeCode(event.target.value)} /></label>
      <button className="secondary" disabled={busy || disabled}>Look up barcode</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {product && <form className="entry" onSubmit={useProduct}>
      <strong>{product.name}</strong>
      <p>Per 100 g or 100 mL as listed · {product.kcalPer100 ?? "—"} kcal · {product.proteinPer100 ?? "—"} g protein ·
        {" "}{product.carbsPer100 ?? "—"} g carbs · {product.fatPer100 ?? "—"} g fat</p>
      <p>Source: <a href={"https://world.openfoodfacts.org/product/" + code}>Open Food Facts</a>. Check which unit your label uses.</p>
      <label>Portion in the label’s unit (g or mL)<input type="number" min="0.01" max="9999" step="0.01"
        required value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <button className="secondary" disabled={disabled}>Use product in meal draft</button>
    </form>}
  </details>;
}

export function LiveCamera({ disabled, onPhoto, facingMode = "environment" }: {disabled: boolean; onPhoto: (photo: File | null) => void; facingMode?: "user" | "environment"}) {
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");

  function stop() {
    generation.current++;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setOpen(false);
  }

  useEffect(() => () => {
    generation.current++;
    stream.current?.getTracks().forEach(track => track.stop());
  }, []);

  async function start() {
    stop();
    const attempt = generation.current;
    setMessage("");
    onPhoto(null);
    try {
      const camera = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode } }, audio: false,
      });
      if (generation.current !== attempt) {
        camera.getTracks().forEach(track => track.stop());
        return;
      }
      if (!video.current) { camera.getTracks().forEach(track => track.stop()); return; }
      stream.current = camera;
      video.current.srcObject = camera;
      setOpen(true);
      await video.current.play();
    } catch {
      stop();
      setMessage("Camera unavailable. Use the photo picker instead.");
    }
  }

  function take() {
    if (!video.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.current.videoWidth;
    canvas.height = video.current.videoHeight;
    if (!canvas.width || !canvas.height) return;
    const current = generation.current;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(video.current, 0, 0);
    canvas.toBlob(blob => {
      if (generation.current !== current || !blob) return;
      onPhoto(new File([blob], "meal-camera.jpg", { type: "image/jpeg" }));
      stop();
      setMessage("Photo ready. Estimate the meal or retake.");
    }, "image/jpeg", 0.85);
  }

  if (!navigator.mediaDevices?.getUserMedia) return null;
  return <div className="entry">
    <video ref={video} hidden={!open} playsInline muted className="camera-preview" />
    {!open && <button type="button" className="secondary" disabled={disabled} onClick={start}>Open live camera / retake</button>}
    {open && <>
      <button type="button" disabled={disabled} onClick={take}>Take photo</button>
      <button type="button" className="secondary" onClick={stop}>Close camera</button>
    </>}
    {message && <p role="status">{message}</p>}
  </div>;
}
