import { getCloudflareEnv } from "@/lib/cloudflare/context";
import { getDatabase } from "@/lib/db/client";
import { privatePhotoResponse, uploadGrantedPhoto } from "@/lib/photos/r2-upload";

export const runtime = "nodejs";
export async function PUT(request: Request) {
  const env = getCloudflareEnv();
  if (!env.LEAD_UPLOADS || env.A5_WRITE_FREEZE === "true") return privatePhotoResponse("Uploads temporarily unavailable", 503);
  try {
    return await uploadGrantedPhoto(request, {
      bucket: env.LEAD_UPLOADS,
      secrets: env,
      async leadMatches(leadId, submissionKey) {
        const result = await getDatabase().from("leads").select("id").eq("id", leadId).eq("submission_key", submissionKey).is("archived_at", null).maybeSingle();
        return !result.error && Boolean(result.data);
      },
    });
  } catch { return privatePhotoResponse("Upload unavailable", 503); }
}
