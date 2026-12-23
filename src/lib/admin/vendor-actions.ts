"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { LOCATIONS, type LocationId } from "../../../config/locations.ts";
import { SERVICES, type ServiceId } from "../../../config/services.ts";
import { isValidUsPhone } from "../../components/intake/validation.ts";
import { getDatabase } from "../db/client.ts";
import { VENDOR_STATUSES, type VendorStatus } from "../db/schema.ts";
import { resolveAdminAccess } from "./authorize.ts";
import { isReassignmentEnabled } from "./reassignment.ts";
import { deliverVendorNotification } from "../opportunity/notify.ts";

import {loadVendor} from "./vendors.ts";
import {isVendorEligible} from "./eligibility.ts";
import {vendorContactState,hasVendorEmail} from "./vendor-contact.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

async function gateAdmin(): Promise<{ userId: string }> {
  const result = await resolveAdminAccess();
  if (!result.ok) {
    redirect("/admin/login");
  }
  return { userId: result.userId };
}

function vendorPath(id: string, kind: "notice" | "error", message: string): never {
  const params = new URLSearchParams();
  params.set(kind, message);
  redirect(`/admin/vendors/${id}?${params.toString()}`);
}

export async function saveVendor(formData: FormData): Promise<void> {
  const admin = await gateAdmin();
  const rawId = String(formData.get("vendorId") ?? "").trim();
  const businessName = String(formData.get("businessName") ?? "").trim();
  const contactName = String(formData.get("contactName") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const website = String(formData.get("website") ?? "").trim();
  const source = String(formData.get("source") ?? "").trim();
  const sourceUrl = String(formData.get("sourceUrl") ?? "").trim();
  const discoveryNotes = String(formData.get("discoveryNotes") ?? "").trim();
  const status = String(formData.get("status") ?? "");
  const accepting =
    status === "ACTIVE" && formData.get("acceptingLeads") === "on";
  const registration = String(formData.get("registrationNumber") ?? "").trim();
  const license = String(formData.get("licenseNumber") ?? "").trim();
  const insurance = formData.get("insuranceVerified") === "on";
  const notes = String(formData.get("credentialsNotes") ?? "").trim();
  const serviceIds = formData
    .getAll("serviceIds")
    .map(String)
    .filter((id): id is ServiceId => SERVICES.some((service) => service.id === id));
  const locationIds = formData
    .getAll("locationIds")
    .map(String)
    .filter((id): id is LocationId =>
      LOCATIONS.some((location) => location.id === id),
    );

  const back = rawId && isUuid(rawId) ? `/admin/vendors/${rawId}` : "/admin/vendors/new";
  const fail = (message: string): never => {
    const params = new URLSearchParams();
    params.set("error", message);
    redirect(`${back}?${params.toString()}`);
  };

  if (businessName.length < 1 || businessName.length > 160) {
    fail("Enter a business name (160 characters or fewer).");
  }
  if (!(VENDOR_STATUSES as readonly string[]).includes(status)) {
    fail("Choose a vendor status.");
  }
  if (phone && !isValidUsPhone(phone)) {
    fail("Enter a valid US phone number or leave phone blank.");
  }
  if (email && !EMAIL_RE.test(email)) {
    fail("Enter a valid email or leave email blank.");
  }
  if (notes.length > 2000) {
    fail("Credential notes must be 2000 characters or fewer.");
  }
  if (discoveryNotes.length > 2000) {
    fail("Discovery notes must be 2000 characters or fewer.");
  }
  if (website && !/^https?:\/\//i.test(website)) {
    fail("Website must start with http:// or https://.");
  }
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) {
    fail("Source URL must start with http:// or https://.");
  }

  const db = getDatabase();
  const { data, error } = await db.rpc("admin_upsert_vendor", {
    p_vendor_id: rawId && isUuid(rawId) ? rawId : null,
    p_business_name: businessName,
    p_contact_name: contactName || null,
    p_phone: phone || null,
    p_email: email || null,
    p_website: website || null,
    p_source: source || null,
    p_source_url: sourceUrl || null,
    p_discovery_notes: discoveryNotes || null,
    p_status: vendorContactState(email,status as VendorStatus,accepting).status,
    p_accepting_leads: vendorContactState(email,status as VendorStatus,accepting).acceptingLeads,
    p_registration_number: registration || null,
    p_license_number: license || null,
    p_insurance_verified: insurance,
    p_credentials_notes: notes || null,
    p_service_ids: serviceIds,
    p_location_ids: locationIds,
    p_actor_user_id: admin.userId,
  });

  if (error) {
    console.error("[admin] upsert vendor", error.code ?? "error");
    fail("Vendor save failed.");
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | { ok?: boolean; error_code?: string | null; vendor_id?: string | null }
    | undefined;
  const savedId = row?.ok ? row.vendor_id : null;
  if (typeof savedId !== "string" || savedId.length === 0) {
    fail("Vendor save failed.");
  } else {
    revalidatePath("/admin/vendors");
    revalidatePath(`/admin/vendors/${savedId}`);
    revalidatePath("/admin/queue");
    vendorPath(savedId, "notice", email ? "Vendor saved." : "Vendor saved as inactive until a business email is added.");
  }
}

/** Revoke the current offer only. A separate, explicit assignment sends the next email. */
export async function releaseUnansweredAssignment(formData: FormData): Promise<void> {
  const admin = await gateAdmin();
  const leadId = String(formData.get("leadId") ?? "");
  const assignmentId = String(formData.get("assignmentId") ?? "");
  if (!isReassignmentEnabled() || !isUuid(leadId) || !isUuid(assignmentId)) {
    redirect("/admin/queue");
  }
  const path = `/admin/leads/${leadId}`;
  const { data, error } = await getDatabase().rpc("admin_release_unanswered_assignment", {
    p_lead_id: leadId,
    p_assignment_id: assignmentId,
    p_actor_user_id: admin.userId,
  });
  const row = (Array.isArray(data) ? data[0] : data) as
    | { ok?: boolean; error_code?: string }
    | undefined;
  if (error || !row?.ok) {
    const message = row?.error_code === "not_open"
      ? "This assignment is no longer open for reassignment. Check the latest vendor response."
      : row?.error_code === "notification_pending"
        ? "The vendor email is still sending. Refresh before reassigning."
        : "Couldn’t confirm the release. Check the current assignment before trying again.";
    redirect(`${path}?${new URLSearchParams({ error: message })}`);
  }
  for (const page of [path, "/admin/leads", "/admin/queue", "/admin"]) revalidatePath(page);
  const notice = "Previous link revoked. Select a vendor in step 3 to send the lead.";
  redirect(`${path}?${new URLSearchParams({ notice })}#assignment`);
}

export async function assignLeadToVendor(formData: FormData): Promise<void> {
  const admin = await gateAdmin();
  const leadId = String(formData.get("leadId") ?? "");
  const vendorId = String(formData.get("vendorId") ?? "");
  const params = new URLSearchParams();

  if (!isUuid(leadId) || !isUuid(vendorId)) {
    params.set("error", "Choose an eligible vendor.");
    redirect(`/admin/leads/${leadId || "invalid"}?${params.toString()}`);
  }

  const db = getDatabase();
  const [vendor,leadResult]=await Promise.all([loadVendor(vendorId),db.from('leads').select('service_id,location_id,archived_at').eq('id',leadId).single()]);
  if(!vendor||!hasVendorEmail(vendor.email)||leadResult.error||leadResult.data.archived_at||!isVendorEligible(vendor,{serviceId:leadResult.data.service_id,locationId:leadResult.data.location_id})){
    params.set('error','Choose an active vendor with email covering this service and town.');
    redirect(`/admin/leads/${leadId}?${params.toString()}`);
  }
  const { data, error } = await db.rpc("admin_assign_lead_to_vendor", {
    p_lead_id: leadId,
    p_vendor_id: vendorId,
    p_actor_user_id: admin.userId,
  });

  if (error) {
    console.error("[admin] assign lead", error.code ?? "error");
    params.set("error", "Assignment failed.");
    redirect(`/admin/leads/${leadId}?${params.toString()}`);
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | { ok?: boolean; error_code?: string | null; assignment_id?: string | null }
    | undefined;
  if (!row?.ok || !row.assignment_id) {
    const message =
      row?.error_code === "vendor_not_eligible"
        ? "That vendor is not eligible for this lead."
        : row?.error_code === "vendor_previously_passed"
          ? "That vendor already passed on this lead."
          : row?.error_code === "unclassified"
          ? "Classify service and location before assignment."
          : row?.error_code === "active_assignment_exists"
            ? "This lead already has an open assignment."
            : row?.error_code === "stale_status"
              ? "This lead is no longer QUALIFIED. Refresh before assigning."
              : "Assignment failed.";
    params.set("error", message);
    redirect(`/admin/leads/${leadId}?${params.toString()}`);
  }

  const delivery = await deliverVendorNotification(row.assignment_id, admin.userId);
  revalidatePath(`/admin/leads/${leadId}`);
  revalidatePath("/admin/leads");
  revalidatePath("/admin/queue");
  revalidatePath("/admin");
  params.set(
    "notice",
    delivery.ok
      ? "Vendor assigned and email sent."
      : delivery.code === "vendor_email_required"
        ? "Vendor assigned. Vendor email is required before the notification can be sent."
        : "Vendor assigned. The email could not be sent. You can retry.",
  );
  redirect(`/admin/leads/${leadId}?${params.toString()}`);
}

export async function sendVendorEmail(formData: FormData): Promise<void> {
  const admin = await gateAdmin();
  const leadId = String(formData.get("leadId") ?? "");
  const assignmentId = String(formData.get("assignmentId") ?? "");
  const params = new URLSearchParams();
  if (!isUuid(leadId) || !isUuid(assignmentId)) {
    params.set("error", "Choose an assignment before sending email.");
    redirect(`/admin/leads/${leadId || "invalid"}?${params.toString()}`);
  }
  const delivery = await deliverVendorNotification(assignmentId, admin.userId);
  revalidatePath(`/admin/leads/${leadId}`);
  revalidatePath("/admin/queue");
  if (delivery.ok) {
    params.set("notice", "Vendor email sent.");
  } else if (delivery.code === "vendor_email_required") {
    params.set("error", "Vendor email is required before the notification can be sent.");
  } else if (delivery.code === "already_sent") {
    params.set("notice", "This assignment already has a sent email.");
  } else if (delivery.code === "vendor_not_active" || delivery.code === "vendor_not_eligible") {
    params.set("error", "Only an active vendor who is accepting leads can be emailed.");
  } else {
    params.set("error", "The vendor email could not be sent. The assignment was not changed.");
  }
  redirect(`/admin/leads/${leadId}?${params.toString()}`);
}
