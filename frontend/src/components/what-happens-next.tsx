/**
 * Short numbered "what happens next" panel shown after a report is saved,
 * so a worried user knows what the system and the Lost & Found desk do now.
 */
import { Link } from 'react-router'

import type { ItemType } from '@/api/generated/model'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'

const STEPS: Record<ItemType, string[]> = {
  lost: [
    "We're checking found items for matches now.",
    "We'll notify you if one looks like yours.",
    "If it's a match, claim it and bring your university ID to the Lost & Found desk.",
  ],
  found: [
    'Please hand the item to the Lost & Found desk.',
    "We'll suggest it to anyone who reported a similar lost item.",
    'Only someone who answers your private questions can collect it.',
  ],
}

export function WhatHappensNext({ type, itemId }: { type: ItemType; itemId: string }) {
  return (
    <Card size="sm" className="text-left">
      <CardHeader>
        <CardTitle>What happens next</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-3">
          {STEPS[type].map((step, i) => (
            <li key={step} className="flex gap-3">
              <span
                aria-hidden="true"
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-medium text-accent-foreground"
              >
                {i + 1}
              </span>
              <span className="pt-0.5">{step}</span>
            </li>
          ))}
        </ol>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link to="/my-reports">My reports</Link>
        </Button>
        {type === 'lost' && (
          <Button asChild variant="outline" size="sm">
            <Link to={`/items/${itemId}/matches`}>Possible matches</Link>
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}
