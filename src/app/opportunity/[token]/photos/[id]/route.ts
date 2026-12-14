import { loadOpportunityPhoto, streamPrivatePhoto } from "@/lib/photos/read-photo";
import { privatePhotoResponse } from "@/lib/photos/r2-upload";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await context.params;
  try { return await streamPrivatePhoto(await loadOpportunityPhoto(token, id)); }
  catch { return privatePhotoResponse("Photo unavailable", 503); }
}
