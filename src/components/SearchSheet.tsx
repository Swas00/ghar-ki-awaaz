"use client";

import { useState } from "react";
import Sheet from "./Sheet";
import { api, type Profile } from "@/lib/client";
import type { UiStrings } from "@/lib/ui-strings";

type Props = {
  profile: Profile;
  t: UiStrings;
  onClose: () => void;
  describe: (id: string) => { who: string; text: string; when: string } | null;
  onPick: (id: string) => void;
};

export default function SearchSheet({ profile, t, onClose, describe, onPick }: Props) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [ids, setIds] = useState<string[] | null>(null);
  const [error, setError] = useState("");

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ matches: { id: string }[] }>("/api/search", { method: "POST", body: JSON.stringify({ query }), profile });
      setIds(r.matches.map((m) => m.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't search");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={t.findMemory} onClose={onClose}>
      <form onSubmit={run} className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={200} aria-label={t.findMemory} className="min-w-0 flex-1 rounded-xl border border-line bg-cream px-3 py-2.5 outline-none focus:border-terracotta" />
        <button disabled={busy || !query.trim()} className="rounded-xl bg-ink px-4 font-semibold text-cream disabled:opacity-30">{t.search}</button>
      </form>
      <p className="mt-2 text-xs text-muted">{t.searchHint}</p>
      {busy && <p className="mt-3 animate-pulse text-muted">{t.searching}</p>}
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      {!busy && ids && ids.length === 0 && <p className="mt-3 text-muted">{t.noMatch}</p>}
      <ul className="mt-3 space-y-2">
        {!busy &&
          ids?.map((id) => {
            const d = describe(id);
            return d ? (
              <li key={id}>
                <button onClick={() => onPick(id)} className="block w-full rounded-xl border border-line bg-cream px-3 py-2 text-left">
                  <span className="text-xs text-muted"><b className="text-ink">{d.who}</b> · {d.when}</span>
                  <span className="block">{d.text}</span>
                </button>
              </li>
            ) : null;
          })}
      </ul>
      {ids && <p className="mt-3 text-xs text-muted">Sarvam Token Factory · EmbeddingGemma 2</p>}
    </Sheet>
  );
}
