let audioCtx: AudioContext | null = null;

export function playScanSound(type: "success" | "error" = "success") {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextClass) return;

    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
      void audioCtx.resume();
    }

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (type === "success") {
      // Tiếng "Bíp" gọn chuẩn máy quét siêu thị
      osc.type = "sine";
      osc.frequency.setValueAtTime(1480, now);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.08);
    } else {
      // Tiếng "Tít-tít" trầm cảnh báo lỗi / hết hàng
      osc.type = "triangle";
      osc.frequency.setValueAtTime(340, now);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.22);
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn AudioContext
  }
}
