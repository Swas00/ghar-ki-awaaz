"use client";

import { useEffect, useRef, useState } from "react";
import type { UiStrings } from "@/lib/ui-strings";

const MAX_SECONDS = 29; // Saaras REST accepts clips up to 30 seconds

function pickMime(): string {
  const options = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  if (typeof MediaRecorder === "undefined") return "";
  return options.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
}

type Props = { disabled?: boolean; big?: boolean; onRecorded: (blob: Blob) => void; labels: UiStrings };

/** Tap once to start, tap again to send. Easier for elders than press-and-hold. */
export default function Recorder({ disabled, big, onRecorded, labels }: Props) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAt = useRef(0);

  useEffect(() => () => stopTracks(), []);

  function stopTracks() {
    if (timer.current) clearInterval(timer.current);
    recRef.current?.stream.getTracks().forEach((t) => t.stop());
  }

  async function start() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = pickMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = () => {
        stopTracks();
        const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
        const tooShort = Date.now() - startedAt.current < 700;
        setRecording(false);
        setSeconds(0);
        if (tooShort || blob.size < 1500) setError(labels.tooShort);
        else onRecorded(blob);
      };
      recRef.current = rec;
      startedAt.current = Date.now();
      rec.start();
      setRecording(true);
      timer.current = setInterval(() => {
        const s = Math.floor((Date.now() - startedAt.current) / 1000);
        setSeconds(s);
        if (s >= MAX_SECONDS && rec.state === "recording") rec.stop();
      }, 250);
    } catch {
      setError(labels.micDenied);
    }
  }

  function stop() {
    if (recRef.current?.state === "recording") recRef.current.stop();
  }

  const size = big ? "h-24 w-24" : "h-16 w-16";
  const progress = Math.min(seconds / MAX_SECONDS, 1);

  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        disabled={disabled}
        onClick={recording ? stop : start}
        aria-label={recording ? "Stop and send voice note" : "Record a voice note"}
        className={`relative grid ${size} place-items-center rounded-full text-white shadow-lg transition disabled:opacity-50 ${
          recording ? "bg-terracotta-dark recording-pulse" : "bg-terracotta hover:bg-terracotta-dark shadow-terracotta/30"
        }`}
        style={
          recording
            ? { backgroundImage: `conic-gradient(rgba(255,255,255,.35) ${progress * 360}deg, transparent 0)` }
            : undefined
        }
      >
        {recording ? (
          <span className={`${big ? "h-8 w-8" : "h-5 w-5"} rounded-md bg-white`} aria-hidden />
        ) : (
          <svg viewBox="0 0 24 24" className={big ? "h-11 w-11" : "h-7 w-7"} fill="currentColor" aria-hidden>
            <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" />
          </svg>
        )}
      </button>
      <span className={`mt-1.5 max-w-[6.5rem] text-center text-xs font-medium leading-tight ${recording ? "text-terracotta-dark" : "text-muted"}`}>
        {recording ? `0:${String(seconds).padStart(2, "0")} · ${labels.tapToSend}` : labels.tapToSpeak}
      </span>
      {error && <span className="mt-1 max-w-[14rem] text-center text-xs text-red-700">{error}</span>}
    </div>
  );
}
