/**
 * Manage users & roles (proposal §6.1, owner: Abdullah, M7). Admin only.
 *
 * Search by name or email, filter by role and status, change a role and
 * disable or enable an account. Each change sends the role/status shown on
 * screen; if another admin changed it first the API answers 409 and the
 * list reloads. Your own row is read-only (the API refuses it with 403).
 */
import { BanIcon, CheckIcon, SearchIcon, XIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '@/api/fetcher'
import { Role, UserStatus, type UserOut } from '@/api/generated/model'
import { getListUsersQueryKey, useChangeUserRole, useListUsers, useSetUserStatus } from '@/api/generated/users/users'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/lib/auth-context'

const PAGE_SIZE = 20
const ALL = 'all'
const ROLES = Object.values(Role)
const STATUSES = Object.values(UserStatus)

const ROLE_LABEL: Record<Role, string> = { user: 'User', officer: 'Officer', admin: 'Admin' }
const STATUS_LABEL: Record<UserStatus, string> = { unverified: 'Unverified', active: 'Active', disabled: 'Disabled' }

export function AdminUsersPage() {
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const page = Math.max(1, Number(params.get('page')) || 1)

  const { data, isPending, error } = useListUsers(
    {
      q: params.get('q') || undefined,
      role: (params.get('role') as Role | null) || undefined,
      status: (params.get('status') as UserStatus | null) || undefined,
      page,
      pageSize: PAGE_SIZE,
    },
    { query: { placeholderData: (previous) => previous } },
  )
  const result = data?.data
  const pages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : 1

  function update(key: string, value: string | null) {
    setParams((p) => {
      const next = new URLSearchParams(p)
      if (value && value !== ALL) next.set(key, value)
      else next.delete(key)
      if (key !== 'page') next.delete('page')
      return next
    })
  }

  function onSearch(event: FormEvent) {
    event.preventDefault()
    update('q', text.trim() || null)
  }

  const filtered = ['q', 'role', 'status'].some((k) => params.get(k))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Manage users & roles</h1>
        <p className="text-muted-foreground">
          Officers run the Lost & Found desk; admins also manage categories and users. Disabling an account signs it
          out at once.
        </p>
      </div>

      <div className="grid gap-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <form onSubmit={onSearch} className="flex gap-2">
          <Input
            aria-label="Search users"
            placeholder="Name or email"
            maxLength={100}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit">
            <SearchIcon /> Search
          </Button>
        </form>
        <Select value={params.get('role') ?? ALL} onValueChange={(v) => update('role', v)}>
          <SelectTrigger aria-label="Role" className="w-full lg:w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All roles</SelectItem>
            {ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {ROLE_LABEL[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={params.get('status') ?? ALL} onValueChange={(v) => update('status', v)}>
          <SelectTrigger aria-label="Status" className="w-full lg:w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All statuses</SelectItem>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          disabled={!filtered}
          onClick={() => {
            setText('')
            setParams({})
          }}
        >
          <XIcon /> Clear
        </Button>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load users</AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      ) : null}

      {result && (
        <p className="text-sm text-muted-foreground">
          {result.total} user{result.total === 1 ? '' : 's'}
        </p>
      )}

      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Account</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending &&
              Array.from({ length: 5 }, (_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={5}>
                    <Skeleton className="h-8" />
                  </TableCell>
                </TableRow>
              ))}
            {result?.items.map((u) => <UserRow key={u.id} user={u} />)}
            {result && result.total === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  No users match these filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {result && pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="outline" disabled={page <= 1} onClick={() => update('page', String(page - 1))}>
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Button variant="outline" disabled={page >= pages} onClick={() => update('page', String(page + 1))}>
            Next
          </Button>
        </div>
      )}
    </div>
  )
}

function UserRow({ user }: { user: UserOut }) {
  const { user: me } = useAuth()
  const queryClient = useQueryClient()
  const isMe = me?.id === user.id
  const reload = () => queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() })
  const handlers = (done: string) => ({
    onSuccess: () => {
      toast.success(done)
      reload()
    },
    // 403 (own account) / 409 (changed by another admin): say why, then show the current state.
    onError: (e: unknown) => {
      toast.error(errorMessage(e))
      reload()
    },
  })

  const changeRole = useChangeUserRole()
  const setStatus = useSetUserStatus()
  const busy = changeRole.isPending || setStatus.isPending
  const disabled = user.status === 'disabled'

  function onRole(role: string) {
    if (role === user.role) return
    changeRole.mutate(
      { userId: user.id, data: { role: role as Role, currentRole: user.role } },
      handlers(`${user.name} is now ${ROLE_LABEL[role as Role].toLowerCase()}`),
    )
  }

  function onToggle() {
    if (!disabled && !window.confirm(`Disable ${user.name}? They are signed out immediately.`)) return
    setStatus.mutate(
      { userId: user.id, data: { status: disabled ? 'active' : 'disabled', currentStatus: user.status } },
      handlers(disabled ? `${user.name} can sign in again` : `${user.name} is disabled`),
    )
  }

  return (
    <TableRow className={disabled ? 'text-muted-foreground' : undefined}>
      <TableCell className="font-medium">
        {user.name}
        {isMe && (
          <Badge variant="outline" className="ml-2">
            You
          </Badge>
        )}
      </TableCell>
      <TableCell>{user.email}</TableCell>
      <TableCell>
        <Select value={user.role} onValueChange={onRole} disabled={isMe || busy}>
          <SelectTrigger aria-label={`Role of ${user.name}`} size="sm" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {ROLE_LABEL[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell>
        <Badge variant={user.status === 'active' ? 'secondary' : 'outline'}>{STATUS_LABEL[user.status]}</Badge>
      </TableCell>
      <TableCell className="text-right">
        <Button
          variant={disabled ? 'outline' : 'ghost'}
          size="sm"
          disabled={isMe || busy}
          title={isMe ? 'You cannot disable your own account' : undefined}
          onClick={onToggle}
        >
          {disabled ? (
            <>
              <CheckIcon /> Enable
            </>
          ) : (
            <>
              <BanIcon /> Disable
            </>
          )}
        </Button>
      </TableCell>
    </TableRow>
  )
}
