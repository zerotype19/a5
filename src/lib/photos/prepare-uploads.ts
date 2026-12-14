import { randomUUID } from "node:crypto";
import { getDatabase } from "../db/client.ts";
import { getCloudflareEnv } from "../cloudflare/context.ts";
import { parseSubmissionKey } from "../intake/validate-submission.ts";
import {
  extensionForMime,
  isAllowedPhotoMime,
  isExplicitlyBlockedFilename,
  validatePhotoMetas,
  type AllowedPhotoMime,
  type PhotoFileMeta,
} from "./constants.ts";
import { issuePhotoUploadGrant } from "./upload-grant.ts";

export type PreparedUpload = {
  path: string;
  token: string;
  signedUrl: string;
  mimeType: AllowedPhotoMime;
  originalFilename: string;
  fileSize: number;
};

export type PrepareUploadResult =
  | {
      success: true;
      grantToken: string;
      uploads: PreparedUpload[];
    }
  | {
      success: false;
      error: "validation" | "not_found" | "configuration" | "persistence";
      message?: string;
    };

/**
 * After a successful A5-004 lead (resolved by submission_key), issue path-scoped
 * signed upload URLs. Rejects lead_id / public_reference as sole credentials.
 */
export async function preparePhotoUploads(input: {
  submissionKey: string | null | undefined;
  files: PhotoFileMeta[];
  claimedLeadId?: unknown;
  claimedPublicReference?: unknown;
}): Promise<PrepareUploadResult> {
  if (input.claimedLeadId != null || input.claimedPublicReference != null) {
    if (!parseSubmissionKey(input.submissionKey)) {
      return {
        success: false,
        error: "validation",
        message:
          "Upload authorization requires the active submission capability.",
      };
    }
  }

  const submissionKey = parseSubmissionKey(input.submissionKey);
  if (!submissionKey) {
    return {
      success: false,
      error: "validation",
      message: "Missing submission key.",
    };
  }

  if (!Array.isArray(input.files) || input.files.length === 0) {
    return {
      success: false,
      error: "validation",
      message: "No photos to prepare.",
    };
  }

  for (const file of input.files) {
    if (isExplicitlyBlockedFilename(file.originalFilename ?? "")) {
      return {
        success: false,
        error: "validation",
        message: "That file type is not allowed.",
      };
    }
  }

  const issues = validatePhotoMetas(input.files);
  if (issues.length > 0) {
    return {
      success: false,
      error: "validation",
      message: issues[0]?.message ?? "Invalid photos.",
    };
  }

  let admin;
  try {
    admin = getDatabase();
    if (!getCloudflareEnv().LEAD_UPLOADS || getCloudflareEnv().A5_WRITE_FREEZE === "true") return { success: false, error: "configuration" };
  } catch {
    return { success: false, error: "configuration" };
  }

  const { data: lead, error: leadErr } = await admin
    .from("leads")
    .select("id")
    .is("archived_at", null)
    .eq("submission_key", submissionKey)
    .maybeSingle();

  if (leadErr) {
    console.error("[photos] lead lookup failed", leadErr.code ?? "error");
    return { success: false, error: "persistence" };
  }
  if (!lead?.id) {
    return {
      success: false,
      error: "not_found",
      message: "No project request found for this submission.",
    };
  }

  const leadId = lead.id as string;
  const uploads: PreparedUpload[] = [];

  for (const file of input.files) {
    const mime = file.mimeType as AllowedPhotoMime;
    if (!isAllowedPhotoMime(mime)) {
      return {
        success: false,
        error: "validation",
        message: "Use JPEG, PNG, or WEBP photos only.",
      };
    }
    const path = `${leadId}/${randomUUID()}.${extensionForMime(mime)}`;
    uploads.push({
      path,
      token: "",
      signedUrl: `/api/photo-uploads/object?path=${encodeURIComponent(path)}`,
      mimeType: mime,
      originalFilename: file.originalFilename.trim().slice(0, 255),
      fileSize: file.fileSize,
    });
  }

  let grantToken: string;
  try {
    grantToken = issuePhotoUploadGrant({ leadId, submissionKey, files: uploads.map(({ path, mimeType, fileSize, originalFilename }) => ({ path, mimeType, fileSize, originalFilename })) }, getCloudflareEnv());
  } catch { return { success: false, error: "configuration" }; }
  for (const upload of uploads) upload.token = grantToken;

  return { success: true, grantToken, uploads };
}
