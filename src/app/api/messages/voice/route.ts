import { db } from "@/lib/db";
import { fail, identityFrom, uniqueLangs } from "@/lib/http";
import { normaliseLang } from "@/lib/langs";
import { transcribe, translate } from "@/lib/sarvam";
import { analyseMessage } from "@/lib/insight";

export const maxDuration = 60;

/**
 * A voice note: Saaras transcribes it in the speaker's language, then Mayura
 * translates the transcript into every other language spoken in the family.
 */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    const t0 = Date.now();
    const timing: Record<string, number> = {};
    const form = await req.formData();
    const file = form.get("audio");
    if (!(file instanceof Blob) || file.size === 0) {
      return Response.json({ error: "No audio received" }, { status: 400 });
    }
    if (file.size > 2_500_000) return Response.json({ error: "Voice note is too long" }, { status: 413 });

    const family = await db.getFamily(id);
    timing.family = Date.now() - t0;
    const me = family.members.find((m) => m.id === id.memberId)!;

    const mime = file.type || "audio/webm";
    const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "webm";

    // 1) Saaras: speech -> text, in the speaker's chosen language
    let stt = await transcribe(file, `note.${ext}`, me.language_code);
    if (!stt.transcript) stt = await transcribe(file, `note.${ext}`, "unknown"); // maybe they spoke another language
    timing.saaras = Date.now() - t0 - timing.family;
    if (!stt.transcript) {
      return Response.json({ error: "Couldn't hear anything. Try again a little closer to the mic." }, { status: 422 });
    }
    const source = normaliseLang(stt.languageCode, me.language_code);

    // 2) Mayura: translate into every other family language
    const targets = uniqueLangs(family.members.map((m) => m.language_code), source);
    const translations: Record<string, string> = { [source]: stt.transcript };
    const results = await Promise.allSettled(targets.map((t) => translate(stt.transcript, source, t)));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") translations[targets[i]] = r.value.text;
      else console.error("translate failed", targets[i], r.reason);
    });

    timing.mayura = Date.now() - t0 - timing.family - timing.saaras;

    const audioB64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    const messageId = await db.addMessage(id, {
      kind: "voice",
      text: stt.transcript,
      lang: source,
      audioB64,
      mime,
      translations,
    });
    // Sarvam Prism: does this person need someone to check on them?
    await analyseMessage(id, messageId, me, translations["en-IN"] ?? stt.transcript);
    timing.prism = Date.now() - t0 - timing.family - timing.saaras - timing.mayura;
    timing.total = Date.now() - t0;
    console.log("voice note timing (ms)", JSON.stringify(timing));
    return Response.json({ id: messageId, timing });
  } catch (e) {
    return fail(e);
  }
}
