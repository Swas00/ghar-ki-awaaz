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

    const user = `${familyContext(family, messages, me)}

The user is ${me.name}${me.relation ? ` (${me.relation})` : ""}. Write every field in ${langName(me.language_code)} (native script), EXCEPT opener.in_their_language, which must be in the language of the person to call.

Return JSON exactly in this shape:
{
  "headline": "one warm sentence about how the family is doing",
  "call_today": { "member_name": "name of one family member (not the user)", "reason": "why call them today, one sentence" },
  "ask_about": [ { "member_name": "...", "question": "a caring question to ask" } ],
  "opener": { "in_their_language": "a natural first line to say when they pick up, in the callee's language", "meaning": "what that line means, in the user's language" }
}
ask_about must have 2 or 3 items.`;

    const nudge = await chatJSON<Nudge>(system, user);
    const callee = others.find((m) => m.name.toLowerCase() === nudge.call_today?.member_name?.toLowerCase());
    return Response.json({ nudge, calleeId: callee?.id ?? null, calleeLang: callee?.language_code ?? null });
  } catch (e) {
    return fail(e);
  }
}
