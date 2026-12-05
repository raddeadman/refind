/**
 * Statistics (proposal §4.5, owner: Abdullah). Officers and admins.
 *
 * One request (GET /api/stats) for the chosen date range, shown as:
 * headline numbers, the busiest buildings for lost items (bars), the
 * reporting delay for lost vs found reports (paired bars with a legend),
 * and items per category per month plus the monthly return rate (tables).
 * Every bar carries its value as text, so nothing is read from colour alone.
 */
import { XIcon } from 'lucide-react'
import { useSearchParams } from 'react-router'

import { errorMessage } from '@/api/fetcher'
import { useListCategories } from '@/api/generated/categories/categories'
import type { CategoryMonth, Statistics } from '@/api/generated/model'
import { useGetStatistics } from '@/api/generated/statistics/statistics'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

// Categorical slots 1 and 2 of the validated reference palette, stepped for each mode.
const SERIES = '[--series-lost:#257de0] [--series-found:#f47230] dark:[--series-lost:#338ced] dark:[--series-found:#e76624]'

const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`

function monthLabel(month: string) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export function StatisticsPage() {
  const [params, setParams] = useSearchParams()
  const dateFrom = params.get('dateFrom') || undefined
  const dateTo = params.get('dateTo') || undefined
  const { data, isPending, error } = useGetStatistics({ dateFrom, dateTo }, { query: { placeholderData: (p) => p } })
  const stats = data?.data
  const categories = useListCategories()
  const categoryName = (code: string) => categories.data?.data.find((c) => c.code === code)?.name ?? code

  function update(key: string, value: string) {
    setParams((p) => {
      const next = new URLSearchParams(p)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    })
  }

  return (
    <div className={`space-y-6 ${SERIES}`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Statistics</h1>
          <p className="text-muted-foreground">
            {stats
              ? `Items dated ${stats.dateFrom} to ${stats.dateTo}.`
              : 'Lost and found activity by category, building and month.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input type="date" aria-label="From" title="From" className="w-40" value={dateFrom ?? stats?.dateFrom ?? ''}
                 onChange={(e) => update('dateFrom', e.target.value)} />
          <Input type="date" aria-label="To" title="To" className="w-40" value={dateTo ?? stats?.dateTo ?? ''}
                 onChange={(e) => update('dateTo', e.target.value)} />
          <Button variant="ghost" disabled={!dateFrom && !dateTo} onClick={() => setParams({})}>
            <XIcon /> Last 12 months
          </Button>
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load statistics</AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      ) : null}

      {isPending && (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-56 rounded-xl" />)}
        </div>
      )}

      {stats && (
        <>
          <Headline stats={stats} />
          <div className="grid gap-4 lg:grid-cols-2">
            <BusiestBuildings stats={stats} />
            <ReportingDelay stats={stats} />
          </div>
          <PerCategory rows={stats.itemsPerCategoryMonth} categoryName={categoryName} />
          <ReturnRateByMonth stats={stats} />
        </>
      )}
    </div>
  )
}

function Headline({ stats }: { stats: Statistics }) {
  const lost = stats.itemsPerCategoryMonth.reduce((n, r) => n + r.lost, 0)
  const tiles = [
    { label: 'Return rate', value: stats.returnRate.found ? percent(stats.returnRate.rate) : '–',
      note: 'returned ÷ found' },
    { label: 'Found items', value: stats.returnRate.found.toLocaleString() },
    { label: 'Returned to owners', value: stats.returnRate.returned.toLocaleString() },
    { label: 'Lost reports', value: lost.toLocaleString() },
  ]
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} size="sm">
          <CardHeader>
            <CardDescription>{t.label}</CardDescription>
            <p className="text-3xl font-semibold tracking-tight tabular-nums">{t.value}</p>
            {t.note && <p className="text-xs text-muted-foreground">{t.note}</p>}
          </CardHeader>
        </Card>
      ))}
    </div>
  )
}

/** A thin horizontal bar, rounded at the data end, with its value as text beside it. */
function Bar({ value, max, color, label }: { value: number; max: number; color: string; label: string }) {
  const width = max ? (value / max) * 100 : 0
  return (
    <div className="flex items-center gap-2" title={label}>
      <div className="h-3 flex-1">
        {value > 0 && (
          <div className="h-full rounded-r-[4px]" style={{ width: `${Math.max(width, 1)}%`, background: color }} />
        )}
      </div>
      <span className="w-10 text-right text-sm tabular-nums">{value}</span>
    </div>
  )
}

function BusiestBuildings({ stats }: { stats: Statistics }) {
  const rows = stats.busiestBuildings
  const max = Math.max(0, ...rows.map((r) => r.lost))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Busiest buildings for lost items</CardTitle>
        <CardDescription>Lost reports per building, top {rows.length || 10}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {rows.length === 0 && <p className="text-sm text-muted-foreground">No lost reports in this range.</p>}
        {rows.map((r) => (
          <div key={r.building} className="grid grid-cols-[9rem_1fr] items-center gap-3">
            <span className="truncate text-sm" title={r.building}>{r.building}</span>
            <Bar value={r.lost} max={max} color="var(--series-lost)" label={`${r.building}: ${r.lost} lost reports`} />
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

function ReportingDelay({ stats }: { stats: Statistics }) {
  const max = Math.max(0, ...stats.reportingDelay.flatMap((b) => [b.lost, b.found]))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Reporting delay</CardTitle>
        <CardDescription>Days from the day it happened to the report</CardDescription>
        <div className="flex gap-4 pt-1 text-sm text-muted-foreground" aria-hidden>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm" style={{ background: 'var(--series-lost)' }} /> Lost
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm" style={{ background: 'var(--series-found)' }} /> Found
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {stats.reportingDelay.map((b) => (
          <div key={b.label} className="grid grid-cols-[9rem_1fr] items-center gap-3">
            <span className="text-sm">{b.label}</span>
            <div className="space-y-0.5">
              <Bar value={b.lost} max={max} color="var(--series-lost)" label={`${b.label}: ${b.lost} lost`} />
              <Bar value={b.found} max={max} color="var(--series-found)" label={`${b.label}: ${b.found} found`} />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

function PerCategory({ rows, categoryName }: { rows: CategoryMonth[]; categoryName: (code: string) => string }) {
  const months = [...new Set(rows.map((r) => r.month))].sort()
  const codes = [...new Set(rows.map((r) => r.category))].sort((a, b) => categoryName(a).localeCompare(categoryName(b)))
  const cell = new Map(rows.map((r) => [`${r.category}|${r.month}`, r]))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Items per category per month</CardTitle>
        <CardDescription>Lost / found reports, by the item's date</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No items in this range.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                {months.map((m) => (
                  <TableHead key={m} className="text-right">{monthLabel(m)}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {codes.map((code) => (
                <TableRow key={code}>
                  <TableCell className="font-medium">{categoryName(code)}</TableCell>
                  {months.map((m) => {
                    const r = cell.get(`${code}|${m}`)
                    return (
                      <TableCell key={m} className="text-right tabular-nums text-muted-foreground">
                        {r ? (
                          <>
                            <span className="text-foreground">{r.lost}</span> / <span className="text-foreground">{r.found}</span>
                          </>
                        ) : (
                          '–'
                        )}
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

function ReturnRateByMonth({ stats }: { stats: Statistics }) {
  const months = stats.returnRate.byMonth
  if (months.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Return rate by month</CardTitle>
        <CardDescription>Found items handed back to their owner</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Found</TableHead>
              <TableHead className="text-right">Returned</TableHead>
              <TableHead className="text-right">Return rate</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {months.map((m) => (
              <TableRow key={m.month}>
                <TableCell>{monthLabel(m.month)}</TableCell>
                <TableCell className="text-right tabular-nums">{m.found}</TableCell>
                <TableCell className="text-right tabular-nums">{m.returned}</TableCell>
                <TableCell className="text-right tabular-nums">{percent(m.rate)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
