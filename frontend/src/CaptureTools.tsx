import React, { useEffect, useRef, useState } from "react";
import { request, write } from "./api";
import type { MealDraft } from "./mealTypes";

interface BarcodeDetectorInstance { detect(bitmap: ImageBitmap): Promise<{rawValue: string}[]> }
interface BarcodeDetectorConstructor {
  new(options: { formats: string[] }): BarcodeDetectorInstance;
  getSupportedFormats(): Promise<string[]>;
}
type CaptureWindow = Window & { BarcodeDetector?: BarcodeDetectorConstructor };
const captureWindow = window as CaptureWindow;
interface Product { name: string; kcalPer100: number | null; proteinPer100: number | null; carbsPer100: number | null; fatPer100: number | null }
type VoiceRecording = {
  context: AudioContext;
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  recorder: AudioWorkletNode;
  chunks: ArrayBuffer[];
  timeout: ReturnType<typeof setTimeout>;
};

export function VoiceDescription({ value, onChange, disabled, onBusyChange }: {value: string; onChange: (value:string)=>void; disabled: boolean; onBusyChange:(busy:boolean)=>void}) {
  const [state, setState] = useState<"idle"|"starting"|"recording"|"transcribing">("idle");
  const [message, setMessage] = useState("");
  const active = useRef<VoiceRecording | null>(null);
  const operation = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const latestValue = useRef(value);
  latestValue.current = value;
  useEffect(() => {
    onBusyChange(state!=="idle");
    return () => onBusyChange(false);
  }, [state,onBusyChange]);

  function release(recording: VoiceRecording) {
    clearTimeout(recording.timeout);
    recording.recorder.port.onmessage = null;
    recording.source.disconnect();
    recording.recorder.disconnect();
    recording.stream.getTracks().forEach(track => track.stop());
    void recording.context.close().catch(() => {});
    if (active.current === recording) active.current = null;
  }

  useEffect(() => () => {
    generation.current++;
    operation.current?.abort();
    if (active.current) release(active.current);
  }, []);

  async function finish(recording: VoiceRecording) {
    if (active.current !== recording) return;
    const sampleRate = recording.context.sampleRate;
    const chunks = recording.chunks;
    release(recording);
    if (!chunks.length) {
      setMessage("No audio was captured. Try speaking again or type your description.");
      setState("idle");
      return;
    }
    const controller = new AbortController();
    operation.current = controller;
    setState("transcribing");
    setMessage("Transcribing your recording…");
    try {
      const data = new FormData();
      data.append("audio", new Blob(chunks, {type:"application/octet-stream"}), "meal.pcm");
      data.append("sampleRate", String(sampleRate));
      const result = await write<{text:string}>("/api/v1/dictation", {body:data,signal:controller.signal});
      if (controller.signal.aborted) return;
      if (!result.text.trim()) {
        setMessage("No speech was recognized. Speak clearly and try again.");
        return;
      }
      const description = [latestValue.current.trim(), result.text.trim()].filter(Boolean).join(" ");
      onChange(description.slice(0,500));
      setMessage(description.length>500 ? "Description limited to 500 characters." : "Transcription ready. Review before estimating.");
    } catch (failure) {
      if (!controller.signal.aborted) {
        setMessage((failure as {status?:number}).status===429 ? "Today's AI limit is reached. You can type your description." :
          "Transcription could not finish. Try again or type your description.");
      }
    } finally {
      if (!controller.signal.aborted) setState("idle");
      if (operation.current===controller) operation.current=null;
    }
  }

  async function start() {
    const attempt = ++generation.current;
    setState("starting");
    setMessage("");
    let context: AudioContext | undefined;
    let stream: MediaStream | undefined;
    try {
      try { context = new AudioContext({sampleRate:16000}); }
      catch { context = new AudioContext(); }
      await context.resume();
      stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true},video:false});
      if (generation.current!==attempt) throw new Error("Cancelled");
      await context.audioWorklet.addModule("/pcm-recorder.js");
      if (generation.current!==attempt) throw new Error("Cancelled");
      const source = context.createMediaStreamSource(stream);
      const recorder = new AudioWorkletNode(context,"pcm-recorder", {channelCount:1,channelCountMode:"explicit"});
      const recording: VoiceRecording = {context,stream,source,recorder,chunks:[],timeout:setTimeout(()=>recorder.port.postMessage("stop"),15000)};
      active.current = recording;
      recorder.port.onmessage = event => {
        if (active.current!==recording) return;
        if (event.data==="done") void finish(recording);
        else if (event.data instanceof ArrayBuffer) recording.chunks.push(event.data);
      };
      recorder.onprocessorerror = () => {
        if (active.current!==recording) return;
        release(recording);
        setState("idle");
        setMessage("Audio recording stopped unexpectedly. Retry or type your description.");
      };
      source.connect(recorder);
      recorder.connect(context.destination); // Processor emits silence; keeps the audio graph running.
      setState("recording");
      setMessage("Speak now. Recording stops automatically after 15 seconds.");
    } catch (failure) {
      if (active.current && active.current.context===context) release(active.current);
      else { stream?.getTracks().forEach(track=>track.stop()); if (context) void context.close().catch(()=>{}); }
      if (generation.current===attempt) {
        setState("idle");
        setMessage((failure as DOMException).name==="NotAllowedError" ? "Microphone permission was denied. Allow microphone access and try again." :
          "Microphone unavailable. Check browser permissions or type your description.");
      }
    }
  }

  return <>
    <label>Describe a meal<textarea name="description" maxLength={500} rows={2} value={value}
      onChange={(event) => onChange(event.target.value)} readOnly={state!=="idle"} /></label>
    {typeof navigator.mediaDevices?.getUserMedia==="function" && typeof AudioContext!=="undefined" && <button type="button" className="secondary"
      disabled={disabled || state==="starting" || state==="transcribing"}
      onClick={()=>state==="recording" ? active.current?.recorder.port.postMessage("stop") : void start()}>{state==="recording" ? "Stop dictation" : state==="transcribing" ? "Transcribing…" : state==="starting" ? "Opening microphone…" : "Dictate meal description"}</button>}
    <small className="muted">Short recordings are sent to AWS speech-to-text. Review the text before saving.</small>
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
