import type { ItemStatus } from '@/api/generated/model'

export const STATUS_LABEL: Record<ItemStatus, string> = {
  open: 'Open',
  matched: 'Possible match',
  claimed: 'Claimed',
  returned: 'Returned',
  archived: 'Archived',
}

/** Open and matched items are still in play: claimable, editable by the reporter, withdrawable. */
export const ACTIVE_STATUSES: ItemStatus[] = ['open', 'matched']

export function formatDate(iso: string) {
  // Stored as midnight UTC: format in UTC so the day does not shift.
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
