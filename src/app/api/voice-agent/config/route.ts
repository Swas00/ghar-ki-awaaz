import { connection } from "next/server";
import { familyContext } from "@/lib/context";
import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { langName } from "@/lib/langs";
import { voiceAgentEnv } from "@/lib/voice-agent";

/** What the browser needs to start a call: ids (not secrets) and the family's news. */
export async function GET(req: Request) {
  await connection();
  try {
    const id = identityFrom(req);
    const family = await db.getFamily(id);
    const env = voiceAgentEnv();
    if (!env) return Response.json({ enabled: false });
    const me = family.members.find((m) => m.id === id.memberId)!;
    const messages = await db.listMessages(id, 40);
    return Response.json({
      enabled: true,
      org_id: env.org,
      workspace_id: env.workspace,
      app_id: env.app,
      language: langName(me.language_code),
      variables: { member_name: me.name, family_news: familyContext(family, messages, me, 7).slice(0, 3000) },
    });
  } catch (e) {
    return fail(e);
  }
}
