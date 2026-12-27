import "server-only";
import type { Family, Member, Message } from "./db";
import { langName } from "./langs";

const DAY = 24 * 60 * 60 * 1000;

/** Plain-text family context for Sarvam 105B: who is who, and the recent conversation. */
export function familyContext(family: Family, messages: Message[], viewer: Member, sinceDays = 14): string {
  const now = Date.now();
  const recent = messages.filter((m) => now - new Date(m.created_at).getTime() < sinceDays * DAY).slice(-60);
  const byId = new Map(family.members.map((m) => [m.id, m]));

  const people = family.members
    .map((m) => {
      const mine = messages.filter((x) => x.sender_id === m.id);
      const last = mine.at(-1);
      const days = last ? Math.floor((now - new Date(last.created_at).getTime()) / DAY) : null;
      const heard = days === null ? "has not sent anything yet" : days === 0 ? "last messaged today" : `last messaged ${days} day(s) ago`;
      return `- ${m.name}${m.relation ? ` (${m.relation})` : ""}, speaks ${langName(m.language_code)}, ${heard}${m.id === viewer.id ? " [this is the user]" : ""}`;
    })
    .join("\n");

  const convo = recent
    .map((m) => {
      const who = byId.get(m.sender_id)?.name ?? "Someone";
      const text = m.translations["en-IN"] ?? m.original_text;
      const when = new Date(m.created_at).toISOString().slice(0, 16).replace("T", " ");
      const flag =
        m.insight && m.insight.concern >= 0.6
          ? ` [Sarvam Prism: possible ${m.insight.topic} concern, ${Math.round(m.insight.concern * 100)}% likely; call ${
              m.insight.urgency >= 2.5 ? "right now" : m.insight.urgency >= 1.5 ? "today" : "this week"
            }]`
          : "";
      return `[${when}] ${who}: ${text}${flag}`;
    })
    .join("\n");

  return `Family: ${family.name}
Today (UTC): ${new Date().toISOString().slice(0, 10)}

Members:
${people}

Recent messages (oldest first, shown in English where available):
${convo || "(no messages yet)"}`;
}
