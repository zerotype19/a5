import { isAllowedPhotoMime, MAX_PHOTO_BYTES } from "./constants.ts";
import { verifyPhotoUploadGrant, type PhotoGrantSecrets } from "./upload-grant.ts";
import type { R2Bucket } from "../db/types.ts";

export function imageBytesMatch(bytes: Uint8Array, mime: string): boolean {
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value);
  if (mime === "image/webp") return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  return false;
}
async function boundedBody(request: Request, limit: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } catch { return null; }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}
export function privatePhotoResponse(body: BodyInit | null, status: number, extra: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow, noarchive", "X-Content-Type-Options": "nosniff", ...extra } });
}

/** The grant, live lead lookup, byte limit and non-overwrite condition all precede a write. */
export async function uploadGrantedPhoto(request: Request, dependencies: {
  bucket: R2Bucket;
  secrets: PhotoGrantSecrets;
  leadMatches: (leadId: string, submissionKey: string) => Promise<boolean>;
}): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return privatePhotoResponse("Forbidden", 403);
  const submissionKey = request.headers.get("idempotency-key") ?? "";
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : null;
  const grant = verifyPhotoUploadGrant(token, { submissionKey }, dependencies.secrets);
  if (!grant.ok || grant.payload.v !== 2) return privatePhotoResponse("Upload authorization expired or invalid", 403);
  const path = url.searchParams.get("path") ?? "";
  const file = grant.payload.files?.find(item => item.path === path);
  if (!file || !isAllowedPhotoMime(file.mimeType)) return privatePhotoResponse("Forbidden", 403);
  const mime = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  const length = request.headers.get("content-length");
  if (mime !== file.mimeType || (length !== null && Number(length) !== file.fileSize)) return privatePhotoResponse("File does not match upload authorization", 400);
  if (!await dependencies.leadMatches(grant.payload.leadId, submissionKey)) return privatePhotoResponse("Upload authorization expired or invalid", 403);
  const bytes = await boundedBody(request, Math.min(file.fileSize, MAX_PHOTO_BYTES));
  if (!bytes || bytes.byteLength !== file.fileSize || !imageBytesMatch(bytes, file.mimeType)) return privatePhotoResponse("Invalid image or file size", 400);
  const stored = await dependencies.bucket.put(path, bytes, { onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: file.mimeType, cacheControl: "private, no-store" }, customMetadata: { leadId: grant.payload.leadId } });
  if (!stored) return privatePhotoResponse("Upload already exists", 409);
  return privatePhotoResponse(null, 204);
}
