import { connection } from "next/server";
import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { voiceAgentEnv } from "@/lib/voice-agent";

/**
 * Proxy for the Voice Agents web SDK. It asks for a short-lived signed WebSocket
 * URL; only family members get one, only for our agent, and the key stays here.
 */
export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  await connection();
  try {
    await db.getFamily(identityFrom(req));
    const env = voiceAgentEnv();
    const path = (await ctx.params).path.join("/");
    if (!env || path !== `orgs/${env.org}/workspaces/${env.workspace}/apps/${env.app}/url`) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const res = await fetch(`https://apps.sarvam.ai/api/app-runtime/${path}${new URL(req.url).search}`, {
      headers: { "X-API-Key": env.key },
      cache: "no-store",
    });
    const body = await res.text();
    if (!res.ok) console.error("Voice Agents signed URL failed", res.status, body.slice(0, 300));
    return new Response(body, { status: res.status, headers: { "Content-Type": "application/json" } });
  } catch (e) {
    return fail(e);
  }
}
