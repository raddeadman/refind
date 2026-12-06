/**
 * Edit an item (reporter or officer). Sends only the fields that changed,
 * with the `version` the form was opened on: if someone else saved in
 * between, the API answers 409 and nothing is overwritten; the form then
 * offers to load the latest version.
 */
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { ApiError, errorMessage } from '@/api/fetcher'
import { useListCategories } from '@/api/generated/categories/categories'
import { useUpdateItem } from '@/api/generated/items/items'
import { LocationBuilding, type ItemFull, type ItemUpdate } from '@/api/generated/model'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

const BUILDINGS = Object.values(LocationBuilding)
const today = () => new Date().toLocaleDateString('en-CA')

function formOf(item: ItemFull) {
  return {
    title: item.title,
    category: item.category,
    color: item.attributes.color ?? '',
    brand: item.attributes.brand ?? '',
    model: item.attributes.model ?? '',
    description: item.description ?? '',
    building: item.location.building as string,
    floor: item.location.floor ?? '',
    area: item.location.area ?? '',
    details: item.location.details ?? '',
    date: item.date.slice(0, 10),
    approxTime: item.approxTime ?? '',
    heldAt: item.heldAt ?? '',
  }
}

type Form = ReturnType<typeof formOf>
const opt = (value: string) => value.trim() || null

/** Only what changed; location and attributes go as a whole when any part changed. */
function changes(before: Form, after: Form, found: boolean): Omit<ItemUpdate, 'version'> {
  const out: Omit<ItemUpdate, 'version'> = {}
  const differs = (...keys: (keyof Form)[]) => keys.some((k) => before[k].trim() !== after[k].trim())
  if (differs('title')) out.title = after.title.trim()
  if (differs('category')) out.category = after.category
  if (differs('color', 'brand', 'model')) {
    out.attributes = { color: opt(after.color), brand: opt(after.brand), model: opt(after.model) }
  }
  if (differs('description')) out.description = opt(after.description)
  if (differs('building', 'floor', 'area', 'details')) {
    out.location = {
      building: after.building as LocationBuilding,
      floor: opt(after.floor),
      area: opt(after.area),
      details: opt(after.details),
    }
  }
  if (differs('date')) out.date = after.date
  if (differs('approxTime')) out.approxTime = opt(after.approxTime)
  if (found && differs('heldAt')) out.heldAt = opt(after.heldAt)
  return out
}

export function ItemEditForm({
  item,
  onSaved,
  onCancel,
  onReload,
}: {
  item: ItemFull
  onSaved: (item: ItemFull) => void
  onCancel: () => void
  /** Fetch the latest version after a 409. */
  onReload: () => void
}) {
  const categories = useListCategories()
  const update = useUpdateItem()
  const [initial] = useState(() => formOf(item))
  const [form, setForm] = useState(initial)
  const [conflict, setConflict] = useState(false)
  const found = item.type === 'found'

  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const diff = changes(initial, form, found)
    if (Object.keys(diff).length === 0) {
      onCancel()
      return
    }
    try {
      const saved = await update.mutateAsync({ itemId: item.id, data: { version: item.version, ...diff } })
      toast.success('Changes saved')
      onSaved(saved.data)
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && /changed by someone else/.test(error.message)) {
        setConflict(true)
      } else {
        toast.error(errorMessage(error))
      }
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {conflict && (
        <Alert variant="destructive">
          <AlertTitle>Someone else changed this report</AlertTitle>
          <AlertDescription>
            Your changes were not saved, so nothing was overwritten. Load the latest version and make them again.
            <Button type="button" size="sm" variant="outline" className="mt-2 w-fit" onClick={onReload}>
              Load latest version
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="edit-title">Title</FieldLabel>
            <Input id="edit-title" required maxLength={100} value={form.title} onChange={set('title')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-category">Category</FieldLabel>
            <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v }))}>
              <SelectTrigger id="edit-category" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(categories.data?.data ?? []).map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field>
            <FieldLabel htmlFor="edit-color">Colour</FieldLabel>
            <Input id="edit-color" maxLength={30} value={form.color} onChange={set('color')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-brand">Brand</FieldLabel>
            <Input id="edit-brand" maxLength={50} value={form.brand} onChange={set('brand')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-model">Model</FieldLabel>
            <Input id="edit-model" maxLength={50} value={form.model} onChange={set('model')} />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="edit-description">Description</FieldLabel>
          <Textarea id="edit-description" maxLength={1000} value={form.description} onChange={set('description')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field>
            <FieldLabel htmlFor="edit-building">Building</FieldLabel>
            <Select value={form.building} onValueChange={(v) => setForm((f) => ({ ...f, building: v }))}>
              <SelectTrigger id="edit-building" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BUILDINGS.map((b) => (
                  <SelectItem key={b} value={b}>
                    {b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-floor">Floor</FieldLabel>
            <Input id="edit-floor" maxLength={30} value={form.floor} onChange={set('floor')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-area">Area</FieldLabel>
            <Input id="edit-area" maxLength={60} value={form.area} onChange={set('area')} />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="edit-details">Location details</FieldLabel>
          <Input id="edit-details" maxLength={300} value={form.details} onChange={set('details')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="edit-date">Date {found ? 'found' : 'lost'}</FieldLabel>
            <Input id="edit-date" type="date" required max={today()} value={form.date} onChange={set('date')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-time">Approximate time</FieldLabel>
            <Input id="edit-time" type="time" value={form.approxTime} onChange={set('approxTime')} />
          </Field>
        </div>
        {found && (
          <Field>
            <FieldLabel htmlFor="edit-held">Where is the item now?</FieldLabel>
            <Input id="edit-held" maxLength={100} value={form.heldAt} onChange={set('heldAt')} />
          </Field>
        )}
      </FieldGroup>
      <div className="flex gap-2">
        <Button type="submit" disabled={update.isPending || conflict}>
          Save changes
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
