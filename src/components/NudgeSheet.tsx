"use client";

import { useEffect, useState } from "react";
import { api, b64ToUrl, playUrl, type Profile } from "@/lib/client";
import { langNative } from "@/lib/langs";
import Sheet from "./Sheet";
import type { UiStrings } from "@/lib/ui-strings";

type Nudge = {
  headline: string;
  call_today: { member_name: string; reason: string };
  ask_about: { member_name: string; question: string }[];
  opener: { in_their_language: string; meaning: string };
};

export default function NudgeSheet({ profile, t, onClose }: { profile: Profile; t: UiStrings; onClose: () => void }) {
  const [data, setData] = useState<{ nudge: Nudge; calleeLang: string | null } | null>(null);
  const [error, setError] = useState("");
  const [saying, setSaying] = useState(false);

  useEffect(() => {
    api<{ nudge: Nudge; calleeLang: string | null }>("/api/nudge", { method: "POST", body: "{}", profile })
      .then(setData)
      .catch((e) => setError(e.message));
  }, [profile]);

  async function sayOpener() {
    if (!data?.calleeLang) return;
    setSaying(true);
    try {
      const a = await api<{ b64: string; mime: string }>("/api/speak", {
        method: "POST",
        body: JSON.stringify({ text: data.nudge.opener.in_their_language, lang: data.calleeLang }),
        profile,
      });
      await playUrl(b64ToUrl(a.b64, a.mime), () => setSaying(false));
    } catch (e) {
      setSaying(false);
      setError(e instanceof Error ? e.message : "Couldn't play");
    }
  }

  return (
    <Sheet title={`📞 ${t.whoCall}`} onClose={onClose}>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!data && !error && (
        <div className="space-y-3 py-2" aria-busy>
          <p className="text-sm text-muted">{t.readingNotes}</p>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-xl bg-line/50" />
          ))}
        </div>
      )}
      {data && (
        <div className="space-y-4">
          <p className="text-lg leading-snug">{data.nudge.headline}</p>

          <div className="rounded-2xl bg-terracotta p-4 text-white shadow-md">
            <p className="text-xs uppercase tracking-wider text-white/75">{t.callToday}</p>
            <p className="font-display text-2xl font-bold">{data.nudge.call_today?.member_name}</p>
            <p className="mt-1 text-white/90">{data.nudge.call_today?.reason}</p>
          </div>

          {data.nudge.ask_about?.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-semibold text-muted">{t.thingsToAsk}</p>
              <ul className="space-y-2">
                {data.nudge.ask_about.map((q, i) => (
                  <li key={i} className="rounded-xl border border-line bg-cream px-3 py-2.5">
                    <b className="text-sm">{q.member_name}</b>
                    <p className="leading-snug">{q.question}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.nudge.opener?.in_their_language && (
            <div className="rounded-2xl border border-turmeric/50 bg-turmeric/15 p-4">
              <p className="text-sm font-semibold text-muted">
                {t.startCallWith}{data.calleeLang ? ` · ${langNative(data.calleeLang)}` : ""}
              </p>
              <p className="mt-1 text-xl leading-snug">“{data.nudge.opener.in_their_language}”</p>
              {data.nudge.opener.meaning !== data.nudge.opener.in_their_language && (
                <p className="mt-1 text-sm text-muted">{data.nudge.opener.meaning}</p>
              )}
              {data.calleeLang && (
                <button onClick={sayOpener} disabled={saying} className="mt-3 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-terracotta-dark shadow-sm disabled:opacity-60">
                  {saying ? t.playing : `🔊 ${t.hearHow}`}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
