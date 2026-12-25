import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { speak, translate } from "@/lib/sarvam";

export const maxDuration = 60;

/**
 * "Listen in my language": Bulbul reads a message aloud in the listener's
 * language, in a voice matching the sender. Clips are cached so each message
 * is only synthesised once per language.
 */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    const { messageId } = await req.json();
    const [family, msg] = await Promise.all([db.getFamily(id), db.getMessage(id, messageId)]);
    if (!msg) return Response.json({ error: "Message not found" }, { status: 404 });

    const me = family.members.find((m) => m.id === id.memberId)!;
    const sender = family.members.find((m) => m.id === msg.sender_id);
    const lang = me.language_code;
    const gender = sender?.voice_gender ?? "female";

    const cached = await db.getTts(id, messageId, lang, gender);
    if (cached) return Response.json({ audioId: cached });

    // The listener may have joined (or switched language) after the message was sent.
    let text = msg.translations[lang];
    if (!text) {
      text = (await translate(msg.original_text, msg.original_lang, lang)).text;
      await db.setTranslation(id, messageId, lang, text);
    }

    const clip = await speak(text, lang, gender);
    const audioId = await db.putTts(id, messageId, lang, gender, clip.b64, clip.mime);
    return Response.json({ audioId });
  } catch (e) {
    return fail(e);
  }
}
