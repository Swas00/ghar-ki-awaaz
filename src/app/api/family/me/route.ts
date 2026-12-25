import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { LANG_CODES } from "@/lib/langs";

/** The family, its members and the latest messages, in one poll. */
export async function GET(req: Request) {
  try {
    const id = identityFrom(req);
    const [family, messages] = await Promise.all([db.getFamily(id), db.listMessages(id)]);
    return Response.json({ family, messages, me: id.memberId });
  } catch (e) {
    return fail(e);
  }
}

/** Change my language or the voice used when my messages are read aloud. */
export async function PATCH(req: Request) {
  try {
    const id = identityFrom(req);
    const { lang, gender } = await req.json();
    if (lang && !LANG_CODES.has(lang)) return Response.json({ error: "Unknown language" }, { status: 400 });
    await db.updateMember(id, lang ?? null, gender === "male" || gender === "female" ? gender : null);
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
