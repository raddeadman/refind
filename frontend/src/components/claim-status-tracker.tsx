/**
 * Where a claim is on its way to the owner: Submitted → Under review →
 * Approved → Collected. Built from the ClaimStatus the API returns plus
 * whether the handover is recorded. Off-path states (locked, rejected,
 * withdrawn) are a calm note under the stepper, never a red step.
 */
import { CheckIcon, LockIcon } from 'lucide-react'

import type { ClaimStatus } from '@/api/generated/model'
import { cn } from '@/lib/utils'

const STEPS = ['Submitted', 'Under review', 'Approved', 'Collected'] as const

/** How many steps are done, and which step (if any) the claim is at now. */
function progress(status: ClaimStatus, collected: boolean): { done: number; current: number | null } {
  switch (status) {
    case 'pending':
      return { done: 1, current: 1 }
    case 'approved':
      return collected ? { done: 4, current: 3 } : { done: 2, current: 2 }
    case 'locked':
      return { done: 0, current: 0 }
    case 'rejected':
      return { done: 2, current: null }
    case 'withdrawn':
      return { done: 1, current: null }
  }
}

const NOTES: Partial<Record<ClaimStatus, { text: string; tone: 'amber' | 'muted' }>> = {
  locked: {
    text: 'Too many incorrect answers. Visit the Lost & Found desk and an officer can unlock it.',
    tone: 'amber',
  },
  rejected: {
    text: "This claim wasn't approved. If you think this is a mistake, visit the Lost & Found desk.",
    tone: 'muted',
  },
  withdrawn: { text: 'You withdrew this claim.', tone: 'muted' },
}

export function ClaimStatusTracker({ status, collected }: { status: ClaimStatus; collected: boolean }) {
  const { done, current } = progress(status, collected)
  const note = NOTES[status]

  return (
    <div className="space-y-3">
      <ol aria-label="Claim progress" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-2">
        {STEPS.map((label, i) => {
          const complete = i < done
          const isCurrent = i === current
          return (
            <li
              key={label}
              aria-current={isCurrent ? 'step' : undefined}
              className="flex items-center gap-2 sm:flex-1"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-medium',
                  isCurrent
                    ? 'border-primary bg-primary text-primary-foreground'
                    : complete
                      ? 'border-primary/40 bg-accent text-accent-foreground'
                      : 'border-border text-muted-foreground',
                )}
              >
                {complete ? <CheckIcon className="size-4" /> : i + 1}
              </span>
              <span
                className={cn(
                  'text-sm',
                  isCurrent ? 'font-medium text-foreground' : complete ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {label}
                <span className="sr-only">
                  {isCurrent ? (complete ? ' (done, current step)' : ' (current step)') : complete ? ' (done)' : ' (not yet)'}
                </span>
              </span>
              {i < STEPS.length - 1 && (
                <span aria-hidden="true" className={cn('hidden h-px flex-1 sm:block', complete ? 'bg-primary/40' : 'bg-border')} />
              )}
            </li>
          )
        })}
      </ol>
      {note && (
        <p
          className={cn(
            'flex items-start gap-2 rounded-lg border px-3 py-2 text-sm',
            note.tone === 'amber'
              ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100'
              : 'bg-muted/50 text-muted-foreground',
          )}
        >
          {status === 'locked' && <LockIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
          {note.text}
        </p>
      )}
    </div>
  )
}
