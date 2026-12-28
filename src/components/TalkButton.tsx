"use client";

import { useEffect, useRef, useState } from "react";
import { api, stopAudio, type Profile } from "@/lib/client";
import type { UiStrings } from "@/lib/ui-strings";

type Config = {
  enabled: boolean;
  org_id: string;
  workspace_id: string;
  app_id: string;
  language: string;
  variables: Record<string, string>;
};

/** Talk out loud with Ghar Sakhi, a Sarvam Voice Agent that knows the family's news. */
export default function TalkButton({ profile, t, onError }: { profile: Profile; t: UiStrings; onError: (m: string) => void }) {
  const [enabled, setEnabled] = useState(false);
  const [state, setState] = useState<"idle" | "connecting" | "live">("idle");
  const agent = useRef<{ stop: () => Promise<void> } | null>(null);

  useEffect(() => {
    let on = true;
    api<Config>("/api/voice-agent/config", { profile })
      .then((c) => on && setEnabled(c.enabled))
      .catch(() => {});
    return () => {
      on = false;
      agent.current?.stop().catch(() => {});
      agent.current = null;
    };
  }, [profile]);

  async function toggle() {
    if (state !== "idle") {
      await agent.current?.stop().catch(() => {});
      agent.current = null;
      return setState("idle");
    }
    setState("connecting");
    stopAudio();
    try {
      const c = await api<Config>("/api/voice-agent/config", { profile });
      const { ConversationAgent, BrowserAudioInterface, InteractionType } = await import("@sarvam/voice-agents-sdk/browser");
      const a = new ConversationAgent({
        apiKey: "", // added by our server proxy, never in the browser
        baseUrl: `${location.origin}/api/voice-agent/`,
        customHeaders: { "x-member-id": profile.memberId, "x-member-token": profile.token },
        config: {
          org_id: c.org_id,
          workspace_id: c.workspace_id,
          app_id: c.app_id,
          user_identifier: profile.memberId,
          user_identifier_type: "custom",
          interaction_type: InteractionType.CALL,
          input_sample_rate: 16000,
          output_sample_rate: 16000,
          agent_variables: c.variables,
          initial_language_name: c.language as never,
        },
        audioInterface: new BrowserAudioInterface(),
      });
      agent.current = a;
      await a.start();
      if (!(await a.waitForConnect(10))) throw new Error("Couldn't connect. Please try again.");
      setState("live");
    } catch (e) {
      await agent.current?.stop().catch(() => {});
      agent.current = null;
      setState("idle");
      onError(e instanceof Error ? e.message : "Couldn't connect");
    }
  }

  if (!enabled) return null;
  return (
    <div className="mx-4 mt-2">
      <button onClick={toggle} className={`w-full rounded-xl border px-3 py-2 text-sm font-semibold ${state === "live" ? "border-terracotta bg-terracotta text-white animate-pulse" : "border-leaf/40 bg-leaf/10"}`}>
      🗣️ {state === "live" ? t.talkStop : state === "connecting" ? t.talkConnecting : t.talk}
      <span className="ml-1 text-xs font-normal opacity-70">Sarvam Voice Agents</span>
      </button>
      <p className="mt-1 text-center text-xs text-muted">{t.talkNote}</p>
    </div>
  );
}
