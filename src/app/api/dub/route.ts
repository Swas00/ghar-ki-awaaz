import { connection } from "next/server";
import { db } from "@/lib/db";
import { fail, identityFrom } from "@/lib/http";
import { dubStatus, startDub } from "@/lib/sarvam";

export const maxDuration = 60;

/** Sarvam Content Studio: dub a short video wish into another member's language. */
export async function POST(req: Request) {
  try {
    const id = identityFrom(req);
    const family = await db.getFamily(id);
    const me = family.members.find((m) => m.id === id.memberId)!;
    const form = await req.formData();
    const video = form.get("video");
    const to = family.members.find((m) => m.id === form.get("forMember"));
    if (!(video instanceof Blob) || video.size === 0) return Response.json({ error: "No video received" }, { status: 400 });
    if (video.size > 4_000_000) return Response.json({ error: "Choose a video under 4 MB (about 15 seconds)" }, { status: 413 });
    if (!to || to.language_code === me.language_code) return Response.json({ error: "Choose someone who speaks another language" }, { status: 400 });
    const jobId = await startDub(video, video.type || "video/mp4", me.language_code, to.language_code);
    return Response.json({ jobId });
  } catch (e) {
    return fail(e);
  }
}

export async function GET(req: Request) {
  await connection();
  try {
    await db.getFamily(identityFrom(req)); // members only
    const jobId = new URL(req.url).searchParams.get("job") ?? "";
    if (!/^[\w-]{4,80}$/.test(jobId)) return Response.json({ error: "Unknown video" }, { status: 400 });
    return Response.json(await dubStatus(jobId));
  } catch (e) {
    return fail(e);
  }
}
