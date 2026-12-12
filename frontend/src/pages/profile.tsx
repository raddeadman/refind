/**
 * My profile (proposal §4.1 users "Edit profile", owner: Faisal).
 *
 * The user changes their name, phone and preferred contact. Email and
 * student ID are shown but fixed: the Lost & Found office checks the
 * student ID at handover. Only changed fields are sent.
 */
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { errorMessage } from '@/api/fetcher'
import { useUpdateMyProfile } from '@/api/generated/users/users'
import type { ProfileUpdate, UserOut } from '@/api/generated/model'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth-context'

export function ProfilePage() {
  const { user } = useAuth()
  if (!user) return <Skeleton className="mx-auto h-96 max-w-xl rounded-xl" />
  // key: start a fresh form when the saved profile comes back.
  return <ProfileForm key={`${user.name}|${user.profile.phone}|${user.profile.preferredContact}`} user={user} />
}

function ProfileForm({ user }: { user: UserOut }) {
  const { refresh } = useAuth()
  const [name, setName] = useState(user.name)
  const [phone, setPhone] = useState(user.profile.phone ?? '')
  const [contact, setContact] = useState<'email' | 'phone'>(user.profile.preferredContact ?? 'email')
  const update = useUpdateMyProfile({
    mutation: {
      onSuccess: () => {
        toast.success('Profile saved')
        refresh()
      },
      // 422: empty name, a phone number that is not valid, or phone contact without a number.
      onError: (e) => toast.error(errorMessage(e)),
    },
  })

  const changes: ProfileUpdate = {}
  if (name.trim() !== user.name) changes.name = name.trim()
  if (phone.trim() !== (user.profile.phone ?? '')) changes.phone = phone.trim() || null
  if (contact !== (user.profile.preferredContact ?? 'email')) changes.preferredContact = contact
  const changed = Object.keys(changes).length > 0
  const phoneMissing = contact === 'phone' && !phone.trim()

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (changed) update.mutate({ data: changes })
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My profile</h1>
        <p className="text-muted-foreground">How the Lost &amp; Found office can reach you about your items.</p>
      </div>

      <Card>
        <form onSubmit={onSubmit}>
          <CardHeader>
            <CardTitle>Your details</CardTitle>
            <CardDescription>
              {user.email}
              {user.studentId ? ` · University ID ${user.studentId}` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="py-4">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="profile-name">Name</FieldLabel>
                <Input id="profile-name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="profile-phone">Phone</FieldLabel>
                <Input
                  id="profile-phone"
                  type="tel"
                  maxLength={20}
                  placeholder="+973 3312 3456"
                  pattern="\+?[0-9 ()\-]{7,20}"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <FieldDescription>Optional. Leave empty to remove it.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="profile-contact">Preferred contact</FieldLabel>
                <Select value={contact} onValueChange={(v) => setContact(v as 'email' | 'phone')}>
                  <SelectTrigger id="profile-contact" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="email">Email</SelectItem>
                    <SelectItem value="phone">Phone</SelectItem>
                  </SelectContent>
                </Select>
                <FieldDescription className={phoneMissing ? 'text-amber-700 dark:text-amber-400' : undefined}>
                  {phoneMissing ? 'Add a phone number to be contacted by phone.' : 'Email and student ID cannot be changed here.'}
                </FieldDescription>
              </Field>
            </FieldGroup>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={!changed || phoneMissing || update.isPending}>
              Save profile
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}
