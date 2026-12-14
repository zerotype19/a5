import { resolveAdminAccess } from "@/lib/admin/authorize";
import { loadAdminPhoto, streamPrivatePhoto } from "@/lib/photos/read-photo";
import { privatePhotoResponse } from "@/lib/photos/r2-upload";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await resolveAdminAccess();
  if (!access.ok) return privatePhotoResponse("Forbidden", 403);
  try { return await streamPrivatePhoto(await loadAdminPhoto((await context.params).id)); }
  catch { return privatePhotoResponse("Photo unavailable", 503); }
}
