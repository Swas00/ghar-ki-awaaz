import { db } from "@/lib/db";
import { familyContext } from "@/lib/context";
import { fail, identityFrom } from "@/lib/http";
import { langName } from "@/lib/langs";
import { chatJSON, speak } from "@/lib/sarvam";

export const maxDuration = 60;

type Journal = { title: string; story: string; highlights: string[] };

/**
 * Family Memory Journal: Sarvam 105B turns the week's voice notes into a short
 * story in the reader's language, and Bulbul narrates it aloud.
 */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    const { narrate } = await req.json().catch(() => ({ narrate: false }));
    const [family, messages] = await Promise.all([db.getFamily(id), db.listMessages(id)]);
    const me = family.members.find((m) => m.id === id.memberId)!;
    if (messages.length < 2) {
      return Response.json({ error: "Send a few voice notes first, then your family story appears here." }, { status: 400 });
    }

    const system = `You are Ghar Ki Awaaz, keeper of a family's memories.
Turn the last week of family voice notes into a short, warm "this week in our family" story, like a page in a family scrapbook.
Use only things actually said in the messages. Mention people by name. Keep it gentle and positive while being honest about worries (for example illness) with care.
Respond ONLY with a JSON object.`;

    const user = `${familyContext(family, messages, me, 7)}

Write everything in ${langName(me.language_code)} (native script), for ${me.name} to read or listen to.
Return JSON: { "title": "short title for this week", "story": "the story, at most 110 words, flowing prose", "highlights": ["2 to 4 short moments worth remembering"] }`;

    const journal = await chatJSON<Journal>(system, user, 1800);

    let audio: { b64: string; mime: string } | null = null;
    if (narrate && journal.story) {
      audio = await speak(`${journal.title}. ${journal.story}`, me.language_code, "female");
    }
    return Response.json({ journal, audio });
  } catch (e) {
    return fail(e);
  }
}
