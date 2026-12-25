"use client";

import { useState } from "react";
import { api, profiles, type Profile } from "@/lib/client";
import { LANGS } from "@/lib/langs";

type Props = { initialCode?: string; onDone: (p: Profile) => void; onCancel?: () => void };

export default function Welcome({ initialCode, onDone, onCancel }: Props) {
  const [mode, setMode] = useState<"create" | "join">(initialCode ? "join" : "create");
  const [familyName, setFamilyName] = useState("");
  const [code, setCode] = useState(initialCode ?? "");
  const [name, setName] = useState("");
  const [relation, setRelation] = useState("");
  const [lang, setLang] = useState("");
  const [gender, setGender] = useState<"female" | "male">("female");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!lang) return setError("Choose the language you speak most comfortably.");
    setBusy(true);
    try {
      const body =
        mode === "create"
          ? { familyName, name, relation, lang, gender }
          : { code: code.toUpperCase(), name, relation, lang, gender };
      const r = await api<{ memberId: string; token: string; code: string }>(`/api/family/${mode}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      const p: Profile = { memberId: r.memberId, token: r.token, name, familyCode: r.code, familyName: familyName || undefined };
      profiles.save(p);
      onDone(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex-1 flex flex-col items-center px-5 py-10">
      <div className="w-full max-w-md">
        <header className="text-center mb-8">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-terracotta text-3xl text-white shadow-lg shadow-terracotta/30">
            <span aria-hidden>🏡</span>
          </div>
          <h1 className="font-display text-4xl font-bold tracking-tight text-ink">Ghar Ki Awaaz</h1>
          <p className="mt-2 text-lg text-muted">
            Everyone speaks in their own language.
            <br />
            Everyone hears it in theirs.
          </p>
        </header>

        <div className="mb-5 grid grid-cols-2 rounded-xl bg-line/60 p-1 text-sm font-semibold">
          {(["create", "join"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-lg py-2.5 transition ${mode === m ? "bg-paper text-ink shadow-sm" : "text-muted hover:text-ink"}`}
            >
              {m === "create" ? "Start a family" : "Join with a code"}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-line bg-paper p-5 shadow-sm">
          {mode === "create" ? (
            <Field label="Family name" hint="e.g. Sahu Parivar">
              <input required maxLength={60} value={familyName} onChange={(e) => setFamilyName(e.target.value)} className="input" placeholder="Sahu Parivar" />
            </Field>
          ) : (
            <Field label="Family code" hint="6 letters, shared by your family">
              <input
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="input font-mono text-xl tracking-[0.3em] uppercase"
                placeholder="ABC234"
              />
            </Field>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Your name">
              <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className="input" placeholder="Swastik" />
            </Field>
            <Field label="You are…" hint="optional">
              <input maxLength={40} value={relation} onChange={(e) => setRelation(e.target.value)} className="input" placeholder="Grandson" />
            </Field>
          </div>

          <Field label="Your language">
            <div className="grid grid-cols-3 gap-2">
              {LANGS.map((l) => (
                <button
                  type="button"
                  key={l.code}
                  onClick={() => setLang(l.code)}
                  aria-pressed={lang === l.code}
                  className={`rounded-xl border px-2 py-2 text-center transition ${
                    lang === l.code ? "border-terracotta bg-terracotta text-white" : "border-line bg-cream hover:border-terracotta/50"
                  }`}
                >
                  <span className="block text-base leading-tight">{l.native}</span>
                  <span className={`block text-[11px] ${lang === l.code ? "text-white/80" : "text-muted"}`}>{l.name}</span>
                </button>
              ))}
            </div>
          </Field>

          <Field label="Voice for reading your messages aloud">
            <div className="grid grid-cols-2 gap-2">
              {(["female", "male"] as const).map((g) => (
                <button
                  type="button"
                  key={g}
                  onClick={() => setGender(g)}
                  aria-pressed={gender === g}
                  className={`rounded-xl border py-2.5 text-sm font-medium transition ${
                    gender === g ? "border-terracotta bg-mine text-terracotta-dark" : "border-line bg-cream text-muted"
                  }`}
                >
                  {g === "female" ? "Female voice" : "Male voice"}
                </button>
              ))}
            </div>
          </Field>

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

          <button disabled={busy} className="w-full rounded-xl bg-terracotta py-3.5 text-lg font-semibold text-white shadow-md shadow-terracotta/25 transition hover:bg-terracotta-dark disabled:opacity-60">
            {busy ? "Please wait…" : mode === "create" ? "Create our family" : "Join family"}
          </button>
          {onCancel && (
            <button type="button" onClick={onCancel} className="w-full py-1 text-sm text-muted hover:text-ink">
              Back
            </button>
          )}
        </form>

        <p className="mt-6 text-center text-xs text-muted">
          Powered by Sarvam AI · Saaras · Mayura · Bulbul · Sarvam 105B
        </p>
      </div>
      <style>{`.input{width:100%;border-radius:.75rem;border:1px solid var(--line);background:var(--cream);padding:.7rem .85rem;font-size:1rem;outline:none}.input:focus{border-color:var(--terracotta);box-shadow:0 0 0 3px rgba(196,85,45,.15)}`}</style>
    </main>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="block" role="group" aria-label={label}>
      <span className="mb-1.5 flex items-baseline justify-between text-sm font-semibold text-ink">
        {label}
        {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
      </span>
      {children}
    </div>
  );
}
