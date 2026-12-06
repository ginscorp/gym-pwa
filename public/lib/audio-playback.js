// Transient cues mix with music. On iOS they respect the silent switch.
// Playback bypasses that switch but takes exclusive audio focus.
export function signalAudioMode(value) {
  return value === "playback" ? "playback" : "transient";
}

export function acquireSignalSession(mode, navigatorObject = globalThis.navigator) {
  let session;
  let previousType;
  const type = signalAudioMode(mode);
  try {
    session = navigatorObject?.audioSession;
    if (!session) return () => {};
    previousType = session.type;
    session.type = type;
  } catch {
    return () => {};
  }
  return () => {
    try {
      if (session.type === type) session.type = previousType || "auto";
    } catch {
      // Unsupported Audio Session implementations must not break the timer.
    }
  };
}

// A running context alone does not confirm playback: iOS can interrupt it
// between scheduling and rendering. Keep the cue pending unless both tones end.
export function playTwoToneSignal(context, { timeoutMs = 2000 } = {}) {
  if (!context || context.state !== "running") return Promise.resolve(false);
  return new Promise((resolve) => {
    const nodes = [];
    let settled = false;
    let ended = 0;
    const finish = (played) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      context.removeEventListener("statechange", onStateChange);
      for (const { oscillator, gain } of nodes) {
        oscillator.onended = null;
        try { oscillator.stop(); } catch { /* Already ended. */ }
        oscillator.disconnect();
        gain.disconnect();
      }
      resolve(played);
    };
    const onStateChange = () => {
      if (context.state !== "running") finish(false);
    };
    const timeout = setTimeout(() => finish(false), timeoutMs);
    context.addEventListener("statechange", onStateChange);
    try {
      const baseTime = context.currentTime + 0.03;
      [0, 0.24].forEach((delay, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        nodes.push({ oscillator, gain });
        const start = baseTime + delay;
        oscillator.type = "sine";
        oscillator.frequency.value = index === 0 ? 740 : 880;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(1, start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.19);
        oscillator.connect(gain).connect(context.destination);
        oscillator.onended = () => {
          ended += 1;
          if (ended === 2) finish(context.state === "running");
        };
        oscillator.start(start);
        oscillator.stop(start + 0.2);
      });
    } catch {
      finish(false);
    }
  });
}
