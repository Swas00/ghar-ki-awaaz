"use client";

import { useEffect, useRef, useState } from "react";
import { api, b64ToUrl, playUrl, stopAudio, type Profile } from "@/lib/client";
import Sheet from "./Sheet";
import type { UiStrings } from "@/lib/ui-strings";

type Journal = { title: string; story: string; highlights: string[] };

export default function JournalSheet({ profile, t, onClose }: { profile: Profile; t: UiStrings; onClose: () => void }) {
  const [journal, setJournal] = useState<Journal | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api<{ journal: Journal; audio: { b64: string; mime: string } | null }>("/api/journal", {
      method: "POST",
      body: JSON.stringify({ narrate: true }),
      profile,
    })
      .then((r) => {
        setJournal(r.journal);
        if (r.audio) setAudioUrl(b64ToUrl(r.audio.b64, r.audio.mime));
      })
      .catch((e) => setError(e.message));
    return () => stopAudio();
  }, [profile]);

  function toggle() {
    if (!audioUrl) return;
    if (playing) {
      stopAudio();
      setPlaying(false);
    } else {
      setPlaying(true);
      playUrl(audioUrl, () => setPlaying(false)).catch(() => setPlaying(false));
    }
  }

  return (
    <Sheet title={`📖 ${t.journal}`} onClose={onClose}>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!journal && !error && (
        <div className="space-y-3 py-2" aria-busy>
          <p className="text-sm text-muted">{t.gathering}</p>
          <div className="h-40 animate-pulse rounded-xl bg-line/50" />
        </div>
      )}
      {journal && (
        <article className="space-y-4">
          <div className="rounded-2xl border border-leaf/25 bg-leaf/5 p-5">
            <h3 className="font-display text-2xl font-bold leading-tight text-leaf">{journal.title}</h3>
            <p className="mt-3 text-lg leading-relaxed">{journal.story}</p>
          </div>
          {audioUrl && (
            <button onClick={toggle} className="w-full rounded-xl bg-leaf py-3 font-semibold text-white shadow-md">
              {playing ? `■ ${t.stop}` : `🔊 ${t.listenStory}`}
            </button>
          )}
          {journal.highlights?.length > 0 && (
            <ul className="space-y-1.5">
              {journal.highlights.map((h, i) => (
                <li key={i} className="flex gap-2 text-[15px]">
                  <span aria-hidden className="text-turmeric">✦</span>
                  {h}
                </li>
              ))}
            </ul>
          )}
        </article>
      )}
    </Sheet>
  );
}
