class PcmRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(2048);
    this.used = 0;
    this.total = 0;
    this.finished = false;
    this.port.onmessage = event => {
      if (event.data === "stop") this.finish();
    };
  }

  flush() {
    if (!this.used) return;
    const bytes = new ArrayBuffer(this.used * 2);
    const view = new DataView(bytes);
    for (let i = 0; i < this.used; i++) view.setInt16(i * 2, this.buffer[i], true);
    this.port.postMessage(bytes, [bytes]);
    this.used = 0;
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    this.flush();
    this.port.postMessage("done");
  }

  process(inputs) {
    if (this.finished) return false;
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      if (this.total >= sampleRate * 15) {
        this.finish();
        return false;
      }
      this.buffer[this.used++] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
      this.total++;
      if (this.used === this.buffer.length) this.flush();
    }
    return true;
  }
}

registerProcessor("pcm-recorder", PcmRecorder);
