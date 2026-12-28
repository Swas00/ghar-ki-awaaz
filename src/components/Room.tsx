"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, playAudioId, profiles, stopAudio, type Profile } from "@/lib/client";
import { LANGS, langNative } from "@/lib/langs";
import Recorder from "./Recorder";
import { useUi } from "@/lib/use-ui";
import NudgeSheet from "./NudgeSheet";
import JournalSheet from "./JournalSheet";
import DictateButton from "./DictateButton";
import LetterSheet from "./LetterSheet";
import SearchSheet from "./SearchSheet";
import WishSheet from "./WishSheet";
import TalkButton from "./TalkButton";

type Member = { id: string; name: string; relation: string | null; language_code: string; voice_gender: "female" | "male" };
type Family = { id: string; code: string; name: string; members: Member[] };
type Message = {
  id: string;
  sender_id: string;
  kind: "voice" | "text";
  original_text: string;
  original_lang: string;
  audio_id: string | null;
  translations: Record<string, string>;
  insight?: { concern: number; topic: string; urgency: number } | null;
  created_at: string;
};

const CONCERN = 0.6;
const DAY_MS = 24 * 60 * 60 * 1000;

const COLORS = ["#c4552d", "#3f7d5a", "#7b4fa3", "#2f6ea3", "#b07d12", "#a33f6b", "#4b6b2f"];
const colorFor = (id: string, members: Member[]) => COLORS[Math.max(0, members.findIndex((m) => m.id === id)) % COLORS.length];

type Props = { profile: Profile; onSwitch: () => void; onAddPerson: () => void; onSignedOut: () => void };

export default function Room({ profile, onSwitch, onAddPerson, onSignedOut }: Props) {
  const [family, setFamily] = useState<Family | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [sending, setSending] = useState<null | "voice" | "text">(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [playing, setPlaying] = useState<string | null>(null); // `${msgId}:orig|tts`
  const [loadingTts, setLoadingTts] = useState<string | null>(null);
  const [bigMode, setBigMode] = useState(false);
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState<null | "nudge" | "journal" | "letter" | "search" | "wish">(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(0); // refreshed on every poll, used for "recent" checks
  const listRef = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string> | null>(null);
  const queue = useRef<string[]>([]);
  const draining = useRef(false);
  const bigModeRef = useRef(false);
  const messagesRef = useRef<Message[]>([]);
  const drainRef = useRef<() => void>(() => {});

  const me = family?.members.find((m) => m.id === profile.memberId);
  const myLang = me?.language_code ?? "en-IN";
  const t = useUi(myLang);
  const byId = useMemo(() => new Map(family?.members.map((m) => [m.id, m]) ?? []), [family]);

  /* ---------- polling ---------- */
  const load = useCallback(async () => {
    try {
      const r = await api<{ family: Family; messages: Message[] }>("/api/family/me", { profile });
      setFamily(r.family);
      setMessages(r.messages);
      setNow(Date.now());
      if (!seen.current) seen.current = new Set(r.messages.map((m) => m.id));
      else {
        const fresh = r.messages.filter((m) => !seen.current!.has(m.id));
        fresh.forEach((m) => seen.current!.add(m.id));
        const incoming = fresh.filter((m) => m.sender_id !== profile.memberId).map((m) => m.id);
        if (incoming.length && bigModeRef.current) {
          queue.current.push(...incoming);
          drainRef.current();
        }
      }
      if (r.family.name && profile.familyName !== r.family.name) profiles.save({ ...profile, familyName: r.family.name });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onSignedOut();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  useEffect(() => {
    bigModeRef.current = bigMode;
  }, [bigMode]);

  useEffect(() => {
    seen.current = null;
    // Initial fetch of an external system (our API); polling continues below.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const t = setInterval(load, 4000);
    return () => {
      clearInterval(t);
      stopAudio();
    };
  }, [load]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, sending]);

  /* ---------- audio ---------- */
  async function hearInMyLanguage(m: Message, auto = false) {
    const key = `${m.id}:tts`;
    if (!auto && playing === key) {
      stopAudio();
      setPlaying(null);
      return;
    }
    setLoadingTts(m.id);
    try {
      const { audioId } = await api<{ audioId: string }>("/api/tts", {
        method: "POST",
        body: JSON.stringify({ messageId: m.id }),
        profile,
      });
      setPlaying(key);
      await new Promise<void>((resolve) => {
        playAudioId(audioId, profile, () => {
          setPlaying((p) => (p === key ? null : p));
          resolve();
        }).catch(() => resolve());
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't play");
    } finally {
      setLoadingTts(null);
    }
  }

  async function playOriginal(m: Message) {
    const key = `${m.id}:orig`;
    if (playing === key) {
      stopAudio();
      setPlaying(null);
      return;
    }
    if (!m.audio_id) return;
    setPlaying(key);
    try {
      await playAudioId(m.audio_id, profile, () => setPlaying((p) => (p === key ? null : p)));
    } catch {
      setPlaying(null);
    }
  }

  async function drain() {
    if (draining.current) return;
    draining.current = true;
    while (queue.current.length) {
      const id = queue.current.shift()!;
      const m = messagesRef.current.find((x) => x.id === id);
      if (m) await hearInMyLanguage(m, true);
    }
    draining.current = false;
  }
  useEffect(() => {
    drainRef.current = drain;
  });
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  /* ---------- sending ---------- */
  async function sendVoice(blob: Blob) {
    setError("");
    setSending("voice");
    try {
      const form = new FormData();
      form.append("audio", blob, "note");
      const res = await fetch("/api/messages/voice", {
        method: "POST",
        body: form,
        headers: { "x-member-id": profile.memberId, "x-member-token": profile.token },
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't send the voice note");
      const { id } = await res.json();
      seen.current?.add(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send");
    } finally {
      setSending(null);
    }
  }

  async function sendText(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setError("");
    setSending("text");
    setText("");
    try {
      const { id } = await api<{ id: string }>("/api/messages/text", { method: "POST", body: JSON.stringify({ text: t }), profile });
      seen.current?.add(id);
      await load();
    } catch (err) {
      setText(t);
      setError(err instanceof Error ? err.message : "Couldn't send");
    } finally {
      setSending(null);
    }
  }

  async function changeLang(lang: string) {
    setMenu(false);
    await api("/api/family/me", { method: "PATCH", body: JSON.stringify({ lang }), profile });
    await load();
  }

  async function share() {
    if (!family) return;
    const url = `${location.origin}/join/${family.code}`;
    const msg = `Join our family "${family.name}" on Ghar Ki Awaaz. Speak in your language, hear everyone in yours. Code: ${family.code}\n${url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Ghar Ki Awaaz", text: msg, url });
        return;
      } catch {}
    }
    await navigator.clipboard?.writeText(msg);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  if (!family || !me) {
    return (
      <main className="flex-1 grid place-items-center text-muted">
        <span className="animate-pulse">{t.opening}</span>
      </main>
    );
  }

  const others = family.members.filter((m) => m.id !== me.id);
  // Sarvam Prism flagged a recent message from someone else as a possible concern.
  const alert = [...messages]
    .reverse()
    .find(
      (m) =>
        m.sender_id !== me.id &&
        (m.insight?.concern ?? 0) >= CONCERN &&
        now - new Date(m.created_at).getTime() < 2 * DAY_MS,
    );
  const alertFrom = alert ? byId.get(alert.sender_id) : undefined;
  const T = bigMode ? "text-xl" : "text-[15px]";

  return (
    <main className="mx-auto flex h-dvh w-full max-w-2xl flex-col">
      {/* ---------- header ---------- */}
      <header className="relative z-20 border-b border-line bg-paper/95 px-4 pb-3 pt-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-terracotta text-xl text-white">🏡</div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-display text-xl font-bold leading-tight">{family.name}</h1>
            <p className="truncate text-xs text-muted">
              <b className="text-ink">{me.name}</b> · <b className="text-ink">{langNative(myLang)}</b>
            </p>
          </div>
          <button onClick={share} className="rounded-lg border border-line bg-cream px-2.5 py-1.5 text-left leading-none hover:border-terracotta/50">
            <span className="block text-[10px] uppercase tracking-wider text-muted">{copied ? t.copied : t.invite}</span>
            <span className="font-mono text-sm font-bold tracking-widest">{family.code}</span>
          </button>
          <button
            onClick={() => setBigMode((v) => !v)}
            aria-pressed={bigMode}
            aria-label={t.bigMode}
            title={t.bigMode}
            className={`grid h-12 w-12 shrink-0 place-items-center rounded-lg border text-lg font-bold ${bigMode ? "border-terracotta bg-terracotta text-white" : "border-line bg-cream"}`}
          >
            A+
          </button>
          <button aria-label="Menu" onClick={() => setMenu((v) => !v)} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-line/60">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
              <circle cx="12" cy="5" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="12" cy="19" r="2" />
            </svg>
          </button>
        </div>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5">
          {family.members.map((m) => (
            <span key={m.id} className="flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-cream py-1 pl-1 pr-2.5 text-xs">
              <span className="grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: colorFor(m.id, family.members) }}>
                {m.name[0]?.toUpperCase()}
              </span>
              <span className="font-medium">{m.id === me.id ? t.you : m.name}</span>
              <span className="text-muted">{langNative(m.language_code)}</span>
            </span>
          ))}
        </div>

        {menu && (
          <div className="absolute right-3 top-14 w-64 rounded-xl border border-line bg-paper p-2 text-sm shadow-xl rise">
            <button onClick={() => { setBigMode((v) => !v); setMenu(false); }} className="menu-item">
              {bigMode ? "✓ " : ""}{t.bigMode}
              <span className="block text-xs text-muted">{t.bigModeSub}</span>
            </button>
            <div className="px-3 pb-1 pt-2 text-xs font-semibold text-muted">{t.myLanguage}</div>
            <div className="grid grid-cols-3 gap-1 px-2 pb-2">
              {LANGS.map((l) => (
                <button key={l.code} onClick={() => changeLang(l.code)} className={`rounded-md px-1 py-1 text-xs ${l.code === myLang ? "bg-terracotta text-white" : "hover:bg-line/60"}`}>
                  {l.native}
                </button>
              ))}
            </div>
            <hr className="my-1 border-line" />
            {profiles.all().length > 1 && (
              <button onClick={() => { setMenu(false); onSwitch(); }} className="menu-item">{t.switchPerson}</button>
            )}
            <button onClick={() => { setMenu(false); onAddPerson(); }} className="menu-item">{t.addPerson}</button>
          </div>
        )}
      </header>

      {/* ---------- Sarvam Prism alert ---------- */}
      {alert && alertFrom && (
        <button
          onClick={() => setSheet("nudge")}
          className="mx-4 mt-3 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-left rise"
        >
          <span className="text-2xl" aria-hidden>💛</span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block text-sm font-semibold text-red-900">{t.mayNeedYou}</span>
            <span className="mt-0.5 block break-words text-base leading-snug text-red-900/90">
              <b>{alertFrom.name}</b>: {alert.translations[myLang] ?? alert.original_text}
            </span>
            <span className="mt-2 flex min-h-12 items-center justify-center rounded-lg bg-red-700 px-3 text-base font-semibold text-white">
              📞 {t.callNow}
            </span>
            <span className="mt-1 block text-[11px] text-red-700/70">Sarvam Prism</span>
          </span>
        </button>
      )}

      {/* ---------- AI helpers ---------- */}
      <div className="flex gap-2 px-4 pt-3">
        <button onClick={() => setSheet("nudge")} className="flex flex-1 items-center gap-2 rounded-xl border border-turmeric/40 bg-turmeric/15 px-3 py-2.5 text-left transition hover:bg-turmeric/25">
          <span className="text-2xl" aria-hidden>📞</span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold">{t.whoCall}</span>
            <span className="block text-xs text-muted">{t.whoCallSub} · Sarvam 105B</span>
          </span>
        </button>
        <button onClick={() => setSheet("journal")} className="flex flex-1 items-center gap-2 rounded-xl border border-leaf/30 bg-leaf/10 px-3 py-2.5 text-left transition hover:bg-leaf/20">
          <span className="text-2xl" aria-hidden>📖</span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold">{t.journal}</span>
            <span className="block text-xs text-muted">{t.journalSub}</span>
          </span>
        </button>
      </div>

      <div className="flex gap-2 px-4 pt-2">
        {(
          [
            ["letter", "📄", t.readLetter, t.readLetterSub],
            ["search", "🔍", t.findMemory, t.findMemorySub],
            ["wish", "🎬", t.videoWish, t.videoWishSub],
          ] as const
        ).map(([key, icon, title, sub]) => (
          <button key={key} onClick={() => setSheet(key)} title={sub} className="flex flex-1 items-center min-h-12 justify-center gap-1.5 rounded-xl border border-line bg-paper px-2 py-2 text-sm font-semibold leading-tight hover:border-terracotta/50">
            <span aria-hidden>{icon}</span>
            {title}
          </button>
        ))}
      </div>

      <TalkButton profile={profile} t={t} onError={setError} />

      {/* ---------- messages ---------- */}
      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="mx-auto mt-6 max-w-sm rounded-2xl border border-dashed border-line bg-paper/70 p-6 text-center">
            <p className="font-display text-lg font-semibold">{t.emptyTitle} 🙏</p>
            <p className="mt-1 text-sm text-muted">{t.emptyBody}</p>
            {!others.length && (
              <p className="mt-2 text-sm text-muted">
                {t.emptyInvite} <b className="font-mono tracking-widest text-ink">{family.code}</b>
              </p>
            )}
          </div>
        )}

        {messages.map((m) => {
          const sender = byId.get(m.sender_id);
          const mine = m.sender_id === me.id;
          const shown = m.translations[myLang] ?? m.original_text;
          const translated = m.original_lang !== myLang;
          return (
            <article key={m.id} id={`m-${m.id}`} className={`flex rise ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 shadow-sm ${mine ? "rounded-br-md bg-mine" : "rounded-bl-md border border-line bg-paper"}`}>
                <div className="mb-0.5 flex items-center gap-1.5 text-xs">
                  <b style={{ color: sender ? colorFor(sender.id, family.members) : undefined }}>{mine ? t.you : sender?.name ?? "…"}</b>
                  {sender?.relation && !mine && <span className="text-muted">· {sender.relation}</span>}
                  <span className="text-muted">· {new Date(m.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                </div>
                <p className={`${T} leading-snug whitespace-pre-wrap`}>{shown}</p>
                {!mine && (m.insight?.concern ?? 0) >= CONCERN && (
                  <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">
                    💛 {t.needsAttention}
                  </p>
                )}
                {translated && (
                  <details className="mt-1 text-xs text-muted">
                    <summary className="cursor-pointer select-none">
                      {t.original} · {langNative(m.original_lang)}
                    </summary>
                    <p className="mt-1 text-sm text-ink/80">{m.original_text}</p>
                  </details>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.audio_id && (
                    <button onClick={() => playOriginal(m)} className="chip">
                      {playing === `${m.id}:orig` ? `■ ${t.stop}` : `▶ ${mine ? t.myVoice : t.theirVoice}`}
                    </button>
                  )}
                  {(!mine || translated) && (
                    <button onClick={() => hearInMyLanguage(m)} disabled={loadingTts === m.id} className="chip chip-accent">
                      {loadingTts === m.id ? "…" : playing === `${m.id}:tts` ? `■ ${t.stop}` : `🔊 ${t.listen}`}
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}

        {sending && (
          <div className="flex justify-end">
            <div className="rounded-2xl rounded-br-md bg-mine/70 px-3.5 py-2.5 text-sm text-muted animate-pulse">
              {sending === "voice" ? t.sendingVoice : t.sendingText}
            </div>
          </div>
        )}
      </div>

      {/* ---------- composer ---------- */}
      <footer className="border-t border-line bg-paper/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur">
        {error && (
          <p className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-700" role="alert">
            {error} <button className="underline" onClick={() => setError("")}>{t.ok}</button>
          </p>
        )}
        <div className="flex items-end gap-3">
          <form onSubmit={sendText} className="flex flex-1 items-end gap-2">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  (e.currentTarget.form as HTMLFormElement).requestSubmit();
                }
              }}
              rows={1}
              maxLength={1000}
              placeholder={t.typeHere}
              aria-label="Type a message"
              className={`max-h-32 min-h-[48px] flex-1 resize-none rounded-2xl border border-line bg-cream px-4 py-3 outline-none focus:border-terracotta ${bigMode ? "text-lg" : ""}`}
            />
            <DictateButton
              profile={profile}
              t={t}
              disabled={!!sending}
              onText={(words) => setText((v) => (v ? `${v} ${words}` : words).slice(0, 1000))}
              onError={setError}
            />
            <button disabled={!text.trim() || !!sending} className="h-12 rounded-2xl bg-ink px-4 font-semibold text-cream disabled:opacity-30" aria-label="Send message">
              {t.send}
            </button>
          </form>
          <Recorder big={bigMode} disabled={!!sending} onRecorded={sendVoice} labels={t} />
        </div>
      </footer>

      {sheet === "nudge" && <NudgeSheet profile={profile} t={t} onClose={() => setSheet(null)} />}
      {sheet === "journal" && <JournalSheet profile={profile} t={t} onClose={() => setSheet(null)} />}
      {sheet === "letter" && (
        <LetterSheet profile={profile} t={t} lang={myLang} onClose={() => setSheet(null)} onSent={() => { setSheet(null); load(); }} />
      )}
      {sheet === "search" && (
        <SearchSheet
          profile={profile}
          t={t}
          onClose={() => setSheet(null)}
          describe={(id) => {
            const m = messages.find((x) => x.id === id);
            if (!m) return null;
            return {
              who: m.sender_id === me.id ? t.you : (byId.get(m.sender_id)?.name ?? "…"),
              text: m.translations[myLang] ?? m.original_text,
              when: new Date(m.created_at).toLocaleDateString([], { day: "numeric", month: "short" }),
            };
          }}
          onPick={(id) => {
            setSheet(null);
            setTimeout(() => document.getElementById(`m-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
          }}
        />
      )}
      {sheet === "wish" && <WishSheet profile={profile} t={t} others={others.filter((m) => m.language_code !== myLang)} onClose={() => setSheet(null)} />}

      <style>{`
        .chip{border-radius:999px;border:1px solid var(--line);background:var(--cream);padding:.3rem .7rem;font-size:.78rem;font-weight:600;color:var(--ink)}
        .chip:hover{border-color:rgba(196,85,45,.5)}
        .chip-accent{background:#fff;color:var(--terracotta-dark);border-color:rgba(196,85,45,.35)}
        .menu-item{display:block;width:100%;text-align:left;border-radius:.5rem;padding:.55rem .75rem}
        .menu-item:hover{background:rgba(234,217,198,.6)}
      `}</style>
    </main>
  );
}
