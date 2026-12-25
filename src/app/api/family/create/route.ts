import { db } from "@/lib/db";
import { fail } from "@/lib/http";
import { LANG_CODES } from "@/lib/langs";

export async function POST(req: Request) {
  try {
    const { familyName, name, relation, lang, gender } = await req.json();
    if (!familyName?.trim() || !name?.trim()) {
      return Response.json({ error: "Family name and your name are required" }, { status: 400 });
    }
    if (!LANG_CODES.has(lang)) return Response.json({ error: "Pick a language" }, { status: 400 });
    const r = await db.createFamily(familyName.trim(), name.trim(), (relation ?? "").trim(), lang, gender === "male" ? "male" : "female");
    return Response.json({ memberId: r.member_id, token: r.token, code: r.code });
  } catch (e) {
    return fail(e);
  }
}
