"use client";

import { useEffect, useRef, useState } from "react";
import Sheet from "./Sheet";
import { api, b64ToUrl, playUrl, stopAudio, type Profile } from "@/lib/client";
import type { UiStrings } from "@/lib/ui-strings";

type Result = { done: boolean; text?: string };
type Props = { profile: Profile; t: UiStrings; lang: string; onClose: () => void; onSent: () => void };

/** Shrink a phone photo so it uploads quickly; PDFs go as they are. */
async function prepare(file: File): Promise<Blob> {
  if (file.type === "application/pdf") return file;
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't open that photo"))), "image/jpeg", 0.85));
}

export default function LetterSheet({ profile, t, lang, onClose, onSent }: Props) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopAudio();
    };
  }, []);

  async function read(file: File) {
    setBusy(true);
    setText("");
    setError("");
    try {
      const form = new FormData();
      form.append("photo", await prepare(file), "letter");
      const { jobId } = await api<{ jobId: string }>("/api/letter", { method: "POST", body: form, profile });
      for (let i = 0; i < 40 && alive.current; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const r = await api<Result>(`/api/letter?job=${encodeURIComponent(jobId)}`, { profile });
        if (r.done) return setText(r.text ?? "");
      }
      throw new Error("Reading is taking too long. Please try again.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that");
    } finally {
      setBusy(false);
    }
  }

  async function hear() {
    try {
      const a = await api<{ b64: string; mime: string }>("/api/speak", {
        method: "POST",
        body: JSON.stringify({ text: text.slice(0, 400), lang }),
        profile,
      });
      await playUrl(b64ToUrl(a.b64, a.mime));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't play");
    }
  }

  async function share() {
    setSending(true);
    try {
      await api("/api/messages/text", { method: "POST", body: JSON.stringify({ text: `📄 ${text}`.slice(0, 1000) }), profile });
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send");
      setSending(false);
    }
  }

  return (
    <Sheet title={t.readLetter} onClose={onClose}>
      <label className="block cursor-pointer rounded-2xl border border-dashed border-terracotta/50 bg-cream p-5 text-center font-semibold">
        📷 {t.choosePhoto}
        <input
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) read(f);
            e.target.value = "";
          }}
        />
      </label>
      {busy && <p className="mt-3 animate-pulse text-center text-muted">{t.readingLetter}</p>}
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      {text && (
        <div className="mt-4">
          <p className="whitespace-pre-wrap text-lg leading-snug">{text}</p>
          <p className="mt-3 rounded-lg bg-turmeric/15 px-3 py-2 text-xs">{t.letterNote}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={hear} className="rounded-xl bg-terracotta px-4 py-2 font-semibold text-white">🔊 {t.listen}</button>
            <button onClick={share} disabled={sending} className="rounded-xl border border-line px-4 py-2 font-semibold disabled:opacity-50">{t.shareFamily}</button>
          </div>
          <p className="mt-3 text-xs text-muted">Sarvam Document AI · Mayura · Bulbul</p>
        </div>
      )}
    </Sheet>
  );
}
