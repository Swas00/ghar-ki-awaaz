import { db } from "@/lib/db";
import { fail, identityFrom, uniqueLangs } from "@/lib/http";
import { normaliseLang } from "@/lib/langs";
import { translate } from "@/lib/sarvam";
import { analyseMessage } from "@/lib/insight";

/** A typed message: Mayura detects its language and translates it for everyone. */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    const { text } = await req.json();
    const clean = String(text ?? "").trim().slice(0, 1000);
    if (!clean) return Response.json({ error: "Message is empty" }, { status: 400 });

    const family = await db.getFamily(id);
    const me = family.members.find((m) => m.id === id.memberId)!;
    const langs = family.members.map((m) => m.language_code);

    // Detect the language people actually typed in (Hinglish, English, native script...)
    const firstTarget = langs.find((l) => l !== me.language_code) ?? (me.language_code === "en-IN" ? "hi-IN" : "en-IN");
    const first = await translate(clean, "auto", firstTarget);
    const source = normaliseLang(first.source, me.language_code);

    const translations: Record<string, string> = { [source]: clean };
    if (firstTarget !== source) translations[firstTarget] = first.text;

    const targets = uniqueLangs(langs, source).filter((t) => !(t in translations));
    const results = await Promise.allSettled(targets.map((t) => translate(clean, source, t)));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") translations[targets[i]] = r.value.text;
      else console.error("translate failed", targets[i], r.reason);
    });

    const messageId = await db.addMessage(id, { kind: "text", text: clean, lang: source, translations });
    // Sarvam Prism: does this person need someone to check on them?
    await analyseMessage(id, messageId, me, translations["en-IN"] ?? clean);
    return Response.json({ id: messageId });
  } catch (e) {
    return fail(e);
  }
}
