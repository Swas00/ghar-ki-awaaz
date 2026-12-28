"use client";

import { useEffect, useRef, useState } from "react";
import Sheet from "./Sheet";
import { api, type Profile } from "@/lib/client";
import { langNative } from "@/lib/langs";
import type { UiStrings } from "@/lib/ui-strings";

type Props = { profile: Profile; t: UiStrings; others: { id: string; name: string; language_code: string }[]; onClose: () => void };

/** A short video greeting, dubbed by Sarvam Content Studio into the listener's language. */
export default function WishSheet({ profile, t, others, onClose }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [forMember, setForMember] = useState(others[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function make() {
    if (!file || !forMember) return;
    setBusy(true);
    setUrl("");
    setError("");
    try {
      const form = new FormData();
      form.append("video", file);
      form.append("forMember", forMember);
      const { jobId } = await api<{ jobId: string }>("/api/dub", { method: "POST", body: form, profile });
      for (let i = 0; i < 120 && alive.current; i++) {
        await new Promise((r) => setTimeout(r, 5000));
        const r = await api<{ done: boolean; url: string | null }>(`/api/dub?job=${encodeURIComponent(jobId)}`, { profile });
        if (r.done && r.url) return setUrl(r.url);
      }
      throw new Error("Dubbing is taking too long. Please try again.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't dub that video");
    } finally {
      setBusy(false);
    }
  }

  if (!others.length)
    return (
      <Sheet title={t.videoWish} onClose={onClose}>
        <p className="text-muted">{t.noOtherLang}</p>
      </Sheet>
    );

  return (
    <Sheet title={t.videoWish} onClose={onClose}>
      <label className="block cursor-pointer rounded-2xl border border-dashed border-terracotta/50 bg-cream p-4 text-center font-semibold">
        🎬 {file ? file.name : t.chooseVideo}
        <input type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <div className="mt-3 text-sm font-semibold">{t.forWhom}</div>
      <div className="mt-1 flex flex-wrap gap-2">
        {others.map((m) => (
          <button key={m.id} disabled={busy} onClick={() => setForMember(m.id)} className={`rounded-full border px-3 py-1.5 text-sm ${forMember === m.id ? "border-terracotta bg-terracotta text-white" : "border-line bg-cream"}`}>
            {m.name} · {langNative(m.language_code)}
          </button>
        ))}
      </div>
      <button onClick={make} disabled={!file || busy} className="mt-4 w-full rounded-xl bg-ink py-3 font-semibold text-cream disabled:opacity-30">{t.makeWish}</button>
      {busy && <p className="mt-3 animate-pulse text-center text-muted">{t.dubbing}</p>}
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      {url && (
        <div className="mt-4">
          <video src={url} controls playsInline className="w-full rounded-xl" />
          <a href={url} target="_blank" rel="noreferrer" className="mt-2 inline-block font-semibold text-terracotta-dark underline">{t.download}</a>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">Sarvam Content Studio · Dubbing</p>
    </Sheet>
  );
}
