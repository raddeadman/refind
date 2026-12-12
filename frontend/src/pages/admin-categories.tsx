/**
 * Manage categories (proposal §6.1, owner: Faisal, M7). Admin only.
 *
 * List, create, edit and delete categories. The code is stored on every
 * item, so it is fixed once created; the name and the default verification
 * questions (offered when a found item is reported) can change. A category
 * still used by items cannot be deleted (409), nor can a code be reused (409).
 */
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '@/api/fetcher'
import {
  getListCategoriesQueryKey,
  useCreateCategory,
  useDeleteCategory,
  useListCategories,
  useUpdateCategory,
} from '@/api/generated/categories/categories'
import type { Category } from '@/api/generated/model'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

const MAX_QUESTIONS = 10
const CODE_PATTERN = '[a-z0-9_\\-]{2,40}'

const toLines = (questions: string[] | undefined) => (questions ?? []).join('\n')
const fromLines = (text: string) =>
  text
    .split('\n')
    .map((q) => q.trim())
    .filter(Boolean)

export function AdminCategoriesPage() {
  const { data, isPending, error } = useListCategories()
  const [editing, setEditing] = useState<string | null>(null)
  const categories = data?.data ?? []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Manage categories</h1>
        <p className="text-muted-foreground">
          Each category's default questions are offered to whoever reports a found item in it.
        </p>
      </div>

      <CreateCategory />

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load categories</AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      ) : null}

      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Code</TableHead>
              <TableHead>Default questions</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending &&
              Array.from({ length: 5 }, (_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={4}>
                    <Skeleton className="h-8" />
                  </TableCell>
                </TableRow>
              ))}
            {categories.map((c) =>
              editing === c.code ? (
                <EditRow key={c.code} category={c} onDone={() => setEditing(null)} />
              ) : (
                <CategoryRow key={c.code} category={c} onEdit={() => setEditing(c.code)} />
              ),
            )}
            {data && categories.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  No categories yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  )
}

function useReload() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: getListCategoriesQueryKey() })
}

function CreateCategory() {
  const reload = useReload()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [questions, setQuestions] = useState('')
  const create = useCreateCategory({
    mutation: {
      onSuccess: ({ data }) => {
        toast.success(`Added ${data.name}`)
        setCode('')
        setName('')
        setQuestions('')
        setOpen(false)
        reload()
      },
      // 409: the code is taken; 422: invalid code or too many questions.
      onError: (e) => toast.error(errorMessage(e)),
    },
  })
  const list = fromLines(questions)

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    create.mutate({ data: { code: code.trim(), name: name.trim(), defaultQuestions: list } })
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <PlusIcon /> New category
      </Button>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>New category</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="new-name">Name</FieldLabel>
                <Input id="new-name" required maxLength={60} placeholder="Wallets & purses" value={name}
                       onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-code">Code</FieldLabel>
                <Input id="new-code" required pattern={CODE_PATTERN} maxLength={40} placeholder="wallets" value={code}
                       onChange={(e) => setCode(e.target.value.toLowerCase())} />
                <FieldDescription>Lower-case letters, digits, - and _. It cannot be changed later.</FieldDescription>
              </Field>
            </div>
            <QuestionsField id="new-questions" value={questions} onChange={setQuestions} />
          </FieldGroup>
          <div className="flex gap-2">
            <Button type="submit" disabled={create.isPending || list.length > MAX_QUESTIONS}>
              Add category
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function QuestionsField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const count = fromLines(value).length
  return (
    <Field>
      <FieldLabel htmlFor={id}>Default verification questions</FieldLabel>
      <Textarea id={id} rows={4} placeholder={'What colour is it?\nWhat is written inside?'} value={value}
                onChange={(e) => onChange(e.target.value)} />
      <FieldDescription className={count > MAX_QUESTIONS ? 'text-amber-700 dark:text-amber-400' : undefined}>
        One per line, at most {MAX_QUESTIONS} ({count} now).
      </FieldDescription>
    </Field>
  )
}

function CategoryRow({ category: c, onEdit }: { category: Category; onEdit: () => void }) {
  const reload = useReload()
  const remove = useDeleteCategory({
    mutation: {
      onSuccess: () => toast.success(`Deleted ${c.name}`),
      // 409: items still use it.
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: reload,
    },
  })
  const questions = c.defaultQuestions ?? []

  return (
    <TableRow>
      <TableCell className="font-medium">{c.name}</TableCell>
      <TableCell>
        <Badge variant="secondary">{c.code}</Badge>
      </TableCell>
      <TableCell className="max-w-md whitespace-normal text-muted-foreground">
        {questions.length ? questions.join(' · ') : '–'}
      </TableCell>
      <TableCell className="text-right whitespace-nowrap">
        <Button size="sm" variant="ghost" onClick={onEdit}>
          <PencilIcon /> Edit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={remove.isPending}
          onClick={() => {
            if (window.confirm(`Delete the category "${c.name}"?`)) remove.mutate({ code: c.code })
          }}
        >
          <Trash2Icon /> Delete
        </Button>
      </TableCell>
    </TableRow>
  )
}

function EditRow({ category: c, onDone }: { category: Category; onDone: () => void }) {
  const reload = useReload()
  const [name, setName] = useState(c.name)
  const [questions, setQuestions] = useState(toLines(c.defaultQuestions))
  const update = useUpdateCategory({
    mutation: {
      onSuccess: () => {
        toast.success('Category saved')
        onDone()
      },
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: reload,
    },
  })
  const list = fromLines(questions)

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    update.mutate({ code: c.code, data: { name: name.trim(), defaultQuestions: list } })
  }

  return (
    <TableRow>
      <TableCell colSpan={4} className="whitespace-normal">
        <form onSubmit={onSubmit} className="space-y-4 py-2">
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`name-${c.code}`}>Name</FieldLabel>
                <Input id={`name-${c.code}`} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel>Code</FieldLabel>
                <p className="pt-1.5 text-sm text-muted-foreground">{c.code} (fixed)</p>
              </Field>
            </div>
            <QuestionsField id={`questions-${c.code}`} value={questions} onChange={setQuestions} />
          </FieldGroup>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={update.isPending || list.length > MAX_QUESTIONS}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </form>
      </TableCell>
    </TableRow>
  )
}
