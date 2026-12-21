import React, { useEffect, useRef, useState } from "react";
import { request, write } from "./api";
import type { MealDraft } from "./mealTypes";

const active = new Set(["CREATED", "REDEEMED", "ANALYZING"]);
const messages = {
  CREATED: "Scan this code with your phone. It expires in five minutes.",
  REDEEMED: "Phone connected. Take one meal photo.",
  ANALYZING: "Analyzing the photo…",
  READY: "The photo draft is ready to review.",
  EXPIRED: "This code has expired.",
  FAILED: "Photo analysis failed. Try a new code or enter the meal manually.",
  CANCELLED: "This code was cancelled.",
};

type CaptureState = keyof typeof messages;
interface Pair { id: string; url: string }
interface CaptureStatus { state: CaptureState; draft?: MealDraft; analysisJobId?: string; photoAvailable?: boolean }
export function RemoteCapture({ disabled, onDraft, onSessionExpired }: {
  disabled: boolean; onDraft: (draft: MealDraft) => void; onSessionExpired: (message: string) => void;
}) {
  const [pair, setPair] = useState<Pair | null>(null);
  const [status, setStatus] = useState<CaptureStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!pair) return;
    let current = true;
    import("qrcode").then((module) => {
      if (current && canvas.current) return module.default.toCanvas(canvas.current, pair.url, { width: 192 });
    }).catch(() => {
      if (current) setError("The QR image could not render. The phone link is available below.");
    });
    return () => { current = false; };
  }, [pair]);

  useEffect(() => {
    if (!pair) return;
    const currentPair = pair;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const result = await request<CaptureStatus>("/api/v1/capture-sessions/" + currentPair.id, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setStatus(result);
        if (active.has(result.state)) timer = setTimeout(poll, 2000);
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (failure instanceof Error && 'status' in failure && failure.status === 401) onSessionExpired(failure.message);
        else if (failure instanceof Error && 'status' in failure && failure.status === 404) setStatus({ state: "EXPIRED" });
        else timer = setTimeout(poll, 5000);
      }
    }
    let stream: EventSource | undefined;
    if ("EventSource" in window) {
      stream = new EventSource("/api/v1/capture-sessions/" + pair.id + "/events");
      stream.addEventListener("capture", event => {
        const result = JSON.parse(event.data);
        setStatus(result);
        if (!active.has(result.state)) stream?.close();
      });
      stream.onerror = () => {
        stream?.close();
        poll();
      };
    } else poll();
    return () => {
      stream?.close();
      controller.abort();
      clearTimeout(timer);
    };
  }, [pair, onSessionExpired]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (failure) {
      if (failure instanceof Error && 'status' in failure && failure.status === 401) onSessionExpired(failure.message);
      else setError(failure instanceof Error ? failure.message : 'Capture unavailable.');
    } finally {
      setBusy(false);
    }
  }

  function openPair() {
    run(async () => {
      const created = await write<{ id: string; token: string }>("/api/v1/capture-sessions");
      const url = new URL("/", location.origin);
      url.hash = new URLSearchParams({ capture: created.token }).toString();
      setStatus({ state: "CREATED" });
      setPair({ id: created.id, url: url.href });
    });
  }

  function closePair(useDraft: boolean) {
    if (!pair) return;
    run(async () => {
      try {
        await write("/api/v1/capture-sessions/" + pair.id, { method: "DELETE" });
      } catch (failure) {
        if (!(failure instanceof Error && 'status' in failure && failure.status === 404) || useDraft) throw failure;
      }
      if (useDraft && status?.draft) onDraft({...status.draft, analysisJobId:status.analysisJobId, photoAvailable:status.photoAvailable});
      setPair(null);
      setStatus(null);
    });
  }

  return <details className="entry">
    <summary>Use your phone camera</summary>
    <div className="entry">
      {!pair && <button type="button" className="secondary" onClick={openPair} disabled={busy || disabled}>
        Create phone capture code
      </button>}
      {pair && <>
        {status?.state === "CREATED" && <>
          <canvas ref={canvas} aria-label="Scan with your phone" />
          <p><a href={pair.url} target="_blank" rel="noreferrer">Open phone capture link</a></p>
        </>}
        <p role="status">{status && messages[status.state]}</p>
        {status?.state === "READY" && status.photoAvailable && status.analysisJobId && <figure className="phone-photo-preview"><img src={"/api/v1/analyses/"+status.analysisJobId+"/image"} alt="Photo received from your phone"/><figcaption>Review the received photo before logging your meal.</figcaption></figure>}
        {status?.state === "READY" && <button type="button" disabled={busy || disabled} onClick={() => closePair(true)}>
          Review phone photo draft
        </button>}
        <button type="button" className="secondary" disabled={busy} onClick={() => closePair(false)}>
          {status && active.has(status.state) ? "Cancel phone capture" : "Close phone capture"}
        </button>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </details>;
}
