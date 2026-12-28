"use client";

import { useEffect, useRef, useState } from "react";
import { api, type Profile } from "@/lib/client";
import type { UiStrings } from "@/lib/ui-strings";

type Props = { profile: Profile; t: UiStrings; disabled?: boolean; onText: (text: string) => void; onError: (msg: string) => void };

/** Speak into the message box: Sarvam Dictate writes it out, you check it, then send. */
export default function DictateButton({ profile, t, disabled, onText, onError }: Props) {
  const [state, setState] = useState<"idle" | "recording" | "writing">("idle");
  const rec = useRef<MediaRecorder | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (stopTimer.current) clearTimeout(stopTimer.current);
      if (rec.current) rec.current.onstop = null;
      rec.current?.stream.getTracks().forEach((x) => x.stop());
    },
    [],
  );

  async function toggle() {
    if (state === "recording") return rec.current?.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = async () => {
        if (stopTimer.current) clearTimeout(stopTimer.current);
        stream.getTracks().forEach((x) => x.stop());
        setState("writing");
        try {
          const form = new FormData();
          form.append("audio", new Blob(chunks, { type: r.mimeType || "audio/webm" }), "dictation");
          const { text } = await api<{ text: string }>("/api/dictate", { method: "POST", body: form, profile });
          onText(text);
        } catch (e) {
          onError(e instanceof Error ? e.message : "Couldn't write that down");
        } finally {
          setState("idle");
        }
      };
      rec.current = r;
      r.start();
      setState("recording");
      stopTimer.current = setTimeout(() => r.state === "recording" && r.stop(), 29_000);
    } catch {
      onError(t.micDenied);
    }
  }

  const label = state === "recording" ? t.dictateStop : state === "writing" ? t.writing : t.dictateStart;
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={disabled || state === "writing"}
      aria-label={label}
      title={label}
      className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl border text-lg disabled:opacity-40 ${
        state === "recording" ? "border-terracotta bg-terracotta text-white animate-pulse" : "border-line bg-cream"
      }`}
    >
      {state === "writing" ? "…" : state === "recording" ? "■" : "✍️"}
    </button>
  );
}
