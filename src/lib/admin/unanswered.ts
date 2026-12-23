/** Time the operator reminder from the current successful send, independent of link expiry. */
export const UNANSWERED_AFTER_MS = 24 * 60 * 60 * 1000;

export function isUnansweredOverdue(sentAt: string | null, now: number): boolean {
  return !!sentAt && now - Date.parse(sentAt) >= UNANSWERED_AFTER_MS;
}
