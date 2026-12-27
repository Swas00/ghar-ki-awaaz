import { db } from "@/lib/db";
import { familyContext } from "@/lib/context";
import { fail, identityFrom } from "@/lib/http";
import { langName } from "@/lib/langs";
import { chatJSON, translate } from "@/lib/sarvam";

export const maxDuration = 60;

type Draft = {
  headline: string;
  call_today: { member_name: string; reason: string };
  ask_about: { member_name: string; question: string }[];
  opener: string;
};

type Nudge = Omit<Draft, "opener"> & { opener: { in_their_language: string; meaning: string } };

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
If any message is flagged by Sarvam Prism as a possible concern, the person who sent it comes first: suggest calling them and ask about it gently.
Otherwise prefer the person they have heard from least, or someone who mentioned something worth following up.
Respond ONLY with a JSON object.`;

    // The person we've heard from least is the fallback callee.
    const lastHeard = (id: string) => {
      const last = messages.filter((m) => m.sender_id === id).at(-1);
      return last ? new Date(last.created_at).getTime() : 0;
    };
    const quietest = [...others].sort((a, b) => lastHeard(a.id) - lastHeard(b.id))[0];

    const names = others.map((m) => m.name).join(", ");
    const user = `${familyContext(family, messages, me)}

The user is ${me.name}${me.relation ? ` (${me.relation})` : ""}. People they can call: ${names}.

Write a JSON object with these fields:
- headline: one warm sentence about how the family is doing, based on the messages.
- call_today.member_name: exactly one of these names: ${names}.
- call_today.reason: one sentence on why to call that person today, referring to something they actually said if possible.
- ask_about: 2 or 3 objects, each with member_name (one of: ${names}) and question (a caring, specific question to ask them).
- opener: a short, warm first line to say when that person picks up (how you would greet them, using a family term like Nani or Mausi if fitting).

Write member_name values exactly as given above, in the same letters. Write every other field in ${langName(me.language_code)} (native script).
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
            properties: { member_name: { type: "string", enum: others.map((m) => m.name) }, reason: { type: "string" } },
          },
          ask_about: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["member_name", "question"],
              properties: { member_name: { type: "string", enum: others.map((m) => m.name) }, question: { type: "string" } },
            },
          },
          opener: { type: "string" },
        },
      },
    };

    const dots = (v: unknown) => typeof v !== "string" || !v.trim() || /^\s*\.{2,}\s*$/.test(v);
    const looksEmpty = (n: Draft) =>
      !n || dots(n.headline) || dots(n.call_today?.member_name) || dots(n.call_today?.reason) || dots(n.opener) ||
      !Array.isArray(n.ask_about) || n.ask_about.length === 0;

    let draft = await chatJSON<Draft>(system, user, 1500, schema);
    if (looksEmpty(draft)) draft = await chatJSON<Draft>(system, user, 1500); // retry once in plain JSON mode
    if (looksEmpty(draft)) {
      return Response.json({ error: "Couldn't think of a suggestion right now. Try again in a moment." }, { status: 502 });
    }
    const pick = draft.call_today.member_name.toLowerCase();
    const callee = others.find((m) => m.name.toLowerCase() === pick) ?? others.find((m) => pick.includes(m.name.toLowerCase())) ?? quietest;

    // Mayura puts the opener into the callee's own language, so the script is always right.
    const line = String(draft.opener ?? "").trim();
    const inTheirs =
      line && callee.language_code !== me.language_code
        ? (await translate(line, me.language_code, callee.language_code)).text
        : line;
    const nudge: Nudge = {
      ...draft,
      call_today: { ...draft.call_today, member_name: callee.name },
      opener: { in_their_language: inTheirs, meaning: line },
    };
    return Response.json({ nudge, calleeId: callee?.id ?? null, calleeLang: callee?.language_code ?? null });
  } catch (e) {
    return fail(e);
  }
}
