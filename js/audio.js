// Thin wrapper around MediaRecorder for voice notes.
export class AudioRecorder {
  constructor() {
    this.mediaRecorder = null;
    this.chunks = [];
    this.stream = null;
  }

  isSupported() {
    return !!(navigator.mediaDevices && window.MediaRecorder);
  }

  async start() {
    if (!this.isSupported()) throw new Error("Gravação de áudio não suportada neste navegador.");
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
    ].find((t) => window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(t)) || "";

    this.chunks = [];
    this.mediaRecorder = mime
      ? new MediaRecorder(this.stream, { mimeType: mime })
      : new MediaRecorder(this.stream);

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };

    this.mediaRecorder.start();
  }

  stop() {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder) return reject(new Error("Nenhuma gravação em curso."));
      this.mediaRecorder.onstop = () => {
        const mime = this.mediaRecorder.mimeType || "audio/webm";
        const blob = new Blob(this.chunks, { type: mime });
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
        this.mediaRecorder = null;
        resolve({ blob, mime });
      };
      this.mediaRecorder.stop();
    });
  }
}
