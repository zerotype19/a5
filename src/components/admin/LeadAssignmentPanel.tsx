import { SubmitButton } from "./SubmitButton";
import Link from "next/link";
import type { AssignmentRow, VendorCoverage } from "@/lib/admin/vendors";
import { AssignmentVendorSelect } from "./AssignmentVendorSelect";
import { assignLeadToVendor, sendVendorEmail } from "@/lib/admin/vendor-actions";
import { isOpenAssignmentStatus } from "@/lib/admin/eligibility";
import { missingClassification } from "@/lib/admin/missing-classification";
import { formatAdminDateTime, formatStatus } from "@/lib/admin/format";
import styles from "./admin.module.css";

type Props = {
  leadId: string;
  status: string;
  serviceId: string | null;
  locationId: string | null;
  eligible: VendorCoverage[];
  assignments: AssignmentRow[];
};

export function LeadAssignmentPanel({
  leadId,
  status,
  serviceId,
  locationId,
  eligible,
  assignments,
}: Props) {
  const current = assignments.find((row) => isOpenAssignmentStatus(row.status));
  const missing = missingClassification(serviceId, locationId);

  return (
    <section id="assignment" className={styles.section} aria-labelledby="assignment-heading">
      <h2 id="assignment-heading" className={styles.sectionTitle}>
        3. Assign & notify
      </h2>
      {current ? (
        <div className={styles.panel}>
          <h3>Current assignment</h3>
          <dl className={styles.dl}>
            <dt>Vendor</dt>
            <dd><Link href={`/admin/vendors/${current.vendorId}`}>{current.vendorName}</Link></dd>
            <dt>Assignment status</dt>
            <dd>{formatStatus(current.status)}</dd>
            <dt>Notification</dt>
            <dd>{current.notificationStatus ?? "Not sent"}</dd>
            <dt>Assigned</dt>
            <dd>{formatAdminDateTime(current.assignedAt)}</dd>
            <dt>Email sent</dt>
            <dd>{formatAdminDateTime(current.notificationSentAt)}</dd>
            <dt>Accepted</dt>
            <dd>{formatAdminDateTime(current.acceptedAt)}</dd>
            <dt>Passed</dt>
            <dd>{formatAdminDateTime(current.passedAt)}</dd>
          </dl>
          {current.status === "ASSIGNED" && current.notificationStatus === "SENT" && (
            <p className={styles.mutedCopy}>Waiting for the vendor to accept or pass. Sent means our email provider accepted the message. It doesn’t confirm the vendor opened it.</p>
          )}
          {current.status === "ASSIGNED" && !current.vendorEmail ? (
            <p className={styles.empty}>
              Vendor email required before notification can be sent.
            </p>
          ) : null}
          {current.status === "ASSIGNED" &&
          current.vendorEmail &&
          current.notificationStatus !== "SENT" ? (
            <form className={styles.form} action={sendVendorEmail}>
              <input type="hidden" name="leadId" value={leadId} />
              <input type="hidden" name="assignmentId" value={current.id} />
              <SubmitButton pendingLabel="Sending…">
                {current.notificationStatus === "FAILED" ||
                current.notificationStatus === "PENDING"
                  ? "Retry email"
                  : "Send vendor email"}
              </SubmitButton>
            </form>
          ) : null}
          {current.notificationError ? (
            <p className={styles.empty}>Last email error: {current.notificationError}</p>
          ) : null}
        </div>
      ) : null}
      {!current && (status === "NEW" || status === "QUALIFIED") ? (
          missing || status === "NEW" ? (
            <p className={styles.empty}>
              <a href="#qualify">Return to step 2</a> to {missing ? `save the ${missing}` : "qualify the lead"}.
              {missing && status === "NEW" && " Then qualify the lead to choose a vendor."}
            </p>
          ) : eligible.length > 0 ? (
            <form className={styles.form} action={assignLeadToVendor}>
              <input type="hidden" name="leadId" value={leadId} />
              <p className={styles.mutedCopy}>Choose one vendor who covers this service and town. Assigning the lead emails the vendor immediately.</p>
              <AssignmentVendorSelect vendors={eligible.map(({id,businessName,status,discoveryNotes,credentialsNotes,serviceIds,locationIds})=>({id,businessName,status,discoveryNotes,credentialsNotes,serviceMatch:serviceId?serviceIds.includes(serviceId):null,locationMatch:locationId?locationIds.includes(locationId):null}))} />
              <SubmitButton pendingLabel="Assigning…">Assign vendor & send email</SubmitButton>
            </form>
          ) : (
            <p className={styles.empty}>
              No eligible vendor matches this service and town. <Link href="/admin/vendors">Check vendor coverage</Link> for an active vendor with a valid email. Vendors who passed on this lead are excluded.
            </p>
          )
      ) : null}
      <details className={styles.secondaryDetails}><summary>Assignment history ({assignments.length})</summary>
      {assignments.length === 0 ? (
        <p className={styles.empty}>No assignments yet.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Vendor</th>
                <th scope="col">Status</th>
                <th scope="col">Notification</th>
                <th scope="col">Assigned</th>
                <th scope="col">Email sent</th>
              </tr>
            </thead>
            <tbody>
              {assignments.map((row) => (
                <tr key={row.id}>
                  <td data-label="Vendor">{row.vendorName}</td>
                  <td data-label="Status">{formatStatus(row.status)}</td>
                  <td data-label="Notification">{row.notificationStatus ?? "Not sent"}</td>
                  <td data-label="Assigned">{formatAdminDateTime(row.assignedAt)}</td>
                  <td data-label="Email sent">{formatAdminDateTime(row.notificationSentAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}</details>
    </section>
  );
}
