/** Uploads only to A5's grant-checked same-origin gateway. No storage credentials. */
export async function uploadPhotoToSignedUrl(input: {
  path: string;
  token: string;
  signedUrl: string;
  submissionKey: string;
  file: File;
  contentType: string;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const url = new URL(input.signedUrl, window.location.origin);
    if (url.origin !== window.location.origin || url.pathname !== "/api/photo-uploads/object" || url.searchParams.get("path") !== input.path) return { ok: false, reason: "upload_destination_invalid" };
    const response = await fetch(url, {
      method: "PUT",
      headers: { "content-type": input.contentType, authorization: `Bearer ${input.token}`, "idempotency-key": input.submissionKey },
      body: input.file,
      credentials: "same-origin",
      redirect: "error",
    });
    return response.ok ? { ok: true } : { ok: false, reason: "upload_failed" };
  } catch { return { ok: false, reason: "upload_failed" }; }
}
