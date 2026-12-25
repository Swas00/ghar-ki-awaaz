"use client";

import { useEffect, useState } from "react";
import { profiles, type Profile } from "@/lib/client";
import Room from "./Room";
import Welcome from "./Welcome";

type View = "loading" | "welcome" | "room" | "switch";

export default function App({ joinCode }: { joinCode?: string }) {
  const [view, setView] = useState<View>("loading");
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    // Profiles live in localStorage, which only exists in the browser, so read them after mount.
    /* eslint-disable react-hooks/set-state-in-effect */
    const p = profiles.active();
    // A join link always offers to join, unless this device is already in that family.
    if (joinCode && !profiles.all().some((x) => x.familyCode === joinCode.toUpperCase())) {
      setView("welcome");
      return;
    }
    if (p) {
      setProfile(p);
      setView("room");
    } else setView("welcome");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [joinCode]);

  if (view === "loading") return <main className="flex-1" />;

  if (view === "welcome") {
    return (
      <Welcome
        initialCode={joinCode}
        onDone={(p) => {
          setProfile(p);
          setView("room");
          if (joinCode) history.replaceState(null, "", "/");
        }}
        onCancel={profiles.all().length ? () => { setProfile(profiles.active()); setView("room"); } : undefined}
      />
    );
  }

  if (view === "switch") {
    const list = profiles.all();
    return (
      <main className="flex-1 flex items-center justify-center p-5">
        <div className="w-full max-w-sm rounded-2xl border border-line bg-paper p-5 shadow-sm">
          <h1 className="mb-1 font-display text-2xl font-bold">Who is using the app?</h1>
          <p className="mb-4 text-sm text-muted">Pick a person on this device.</p>
          <div className="space-y-2">
            {list.map((p) => (
              <button
                key={p.memberId}
                onClick={() => { profiles.activate(p.memberId); setProfile(p); setView("room"); }}
                className="flex w-full items-center justify-between rounded-xl border border-line bg-cream px-4 py-3 text-left hover:border-terracotta/50"
              >
                <span>
                  <b className="block">{p.name}</b>
                  <span className="text-xs text-muted">{p.familyName ?? "Family"} · {p.familyCode}</span>
                </span>
                {profile?.memberId === p.memberId && <span className="text-xs font-semibold text-terracotta">current</span>}
              </button>
            ))}
          </div>
          <button onClick={() => setView("welcome")} className="mt-4 w-full rounded-xl border border-dashed border-line py-2.5 text-sm font-semibold text-muted hover:text-ink">
            + Add another person
          </button>
        </div>
      </main>
    );
  }

  return (
    <Room
      key={profile!.memberId}
      profile={profile!}
      onSwitch={() => setView("switch")}
      onAddPerson={() => setView("welcome")}
      onSignedOut={() => {
        profiles.remove(profile!.memberId);
        const next = profiles.active();
        setProfile(next);
        setView(next ? "room" : "welcome");
      }}
    />
  );
}
