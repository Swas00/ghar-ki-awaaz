import { db } from "@/lib/db";
import { familyContext } from "@/lib/context";
import { fail, identityFrom } from "@/lib/http";
import { langName } from "@/lib/langs";
import { chatJSON } from "@/lib/sarvam";

export const maxDuration = 60;

type Nudge = {
  headline: string;
  call_today: { member_name: string; reason: string };
  ask_about: { member_name: string; question: string }[];
  opener: { in_their_language: string; meaning: string };
};

/**
 * Call Nudge: Sarvam 105B reads the family's recent voice notes and suggests
 * who to call today, what to ask, and a first line in that person's language.
 */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    const [family, messages] = await Promise.all([db.getFamily(id), db.listMessages(id)]);
    const me = family.members.find((m) => m.id === id.memberId)!;
    const others = family.members.filter((m) => m.id !== me.id);
    if (!others.length) {
      return Response.json({ error: "Invite someone first: share your family code." }, { status: 400 });
    }

    const system = `You are Ghar Ki Awaaz, a warm assistant that helps Indian families stay close across languages and distance.
You read a family's recent voice notes and help ONE person decide who to call today and what to talk about.
Be specific: refer to real things people mentioned (health, exams, festivals, food, travel). Never invent events that are not in the messages.
If there are few messages, suggest gentle, general but culturally natural questions.
Prefer the person they have heard from least, or someone who mentioned something worth following up.
Respond ONLY with a JSON object.`;

    // The person we've heard from least is the fallback callee.
    const lastHeard = (id: string) => {
      const last = messages.filter((m) => m.sender_id === id).at(-1);
      return last ? new Date(last.created_at).getTime() : 0;
    };
    const quietest = [...others].sort((a, b) => lastHeard(a.id) - lastHeard(b.id))[0];
    const calleeLangs = others.map((m) => `${m.name} speaks ${langName(m.language_code)}`).join("; ");

    const names = others.map((m) => m.name).join(", ");
    const user = `${familyContext(family, messages, me)}

The user is ${me.name}${me.relation ? ` (${me.relation})` : ""}. People they can call: ${names}.

Write a JSON object with these fields:
- headline: one warm sentence about how the family is doing, based on the messages.
- call_today.member_name: exactly one of these names: ${names}.
- call_today.reason: one sentence on why to call that person today, referring to something they actually said if possible.
- ask_about: 2 or 3 objects, each with member_name (one of: ${names}) and question (a caring, specific question to ask them).
- opener.in_their_language: a natural first line to say when that person picks up, written in the language that person speaks (${calleeLangs}).
- opener.meaning: what that line means.

Write headline, reason, questions and opener.meaning in ${langName(me.language_code)} (native script).
Never output placeholder text such as "..." — every field must contain real words.`;

    const schema = {
      name: "call_nudge",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["headline", "call_today", "ask_about", "opener"],
        properties: {
          headline: { type: "string" },
          call_today: {
            type: "object",
            additionalProperties: false,
            required: ["member_name", "reason"],
            properties: { member_name: { type: "string" }, reason: { type: "string" } },
          },
          ask_about: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["member_name", "question"],
              properties: { member_name: { type: "string" }, question: { type: "string" } },
            },
          },
          opener: {
            type: "object",
            additionalProperties: false,
            required: ["in_their_language", "meaning"],
            properties: { in_their_language: { type: "string" }, meaning: { type: "string" } },
          },
        },
      },
    };

    const looksEmpty = (n: Nudge) =>
      !n?.headline || /^\s*\.{2,}\s*$/.test(n.headline) || !n.call_today?.member_name || /^\s*\.{2,}\s*$/.test(n.call_today.member_name);

    let nudge = await chatJSON<Nudge>(system, user, 1500, schema);
    if (looksEmpty(nudge)) nudge = await chatJSON<Nudge>(system, user, 1500); // retry once in plain JSON mode
    if (looksEmpty(nudge)) {
      return Response.json({ error: "Couldn't think of a suggestion right now. Try again in a moment." }, { status: 502 });
    }
    const pick = nudge.call_today.member_name.toLowerCase();
    const callee = others.find((m) => m.name.toLowerCase() === pick) ?? others.find((m) => pick.includes(m.name.toLowerCase())) ?? quietest;
    return Response.json({ nudge, calleeId: callee?.id ?? null, calleeLang: callee?.language_code ?? null });
  } catch (e) {
    return fail(e);
  }
}
