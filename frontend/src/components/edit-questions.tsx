/**
 * Replace a found item's verification questions (officers and admins, owner: Habib).
 *
 * Allowed only while nobody has claimed the item: the API answers 409 once a
 * claim exists, and the message is shown as is. Answers are stored as hashes,
 * so every answer must be typed again; they are never shown back.
 */
import { MinusIcon, PlusIcon, ShieldQuestionIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '@/api/fetcher'
import { getGetItemQuestionsQueryKey, useGetItemQuestions, useReplaceItemQuestions } from '@/api/generated/claims/claims'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

const MAX = 5
type Row = { question: string; answer: string }

export function EditQuestions({ itemId }: { itemId: string }) {
  const queryClient = useQueryClient()
  // 403 when the officer reported the item themselves (nobody may claim their own report); the form still works.
  const current = useGetItemQuestions(itemId, { query: { retry: false } })
  const [editing, setEditing] = useState(false)
  const [rows, setRows] = useState<Row[]>([{ question: '', answer: '' }])
  const replace = useReplaceItemQuestions({
    mutation: {
      onSuccess: () => {
        toast.success('Verification questions replaced')
        setEditing(false)
        queryClient.invalidateQueries({ queryKey: getGetItemQuestionsQueryKey(itemId) })
      },
      // 409: someone has already claimed the item, or it can no longer be claimed.
      onError: (e) => toast.error(errorMessage(e)),
    },
  })

  function start() {
    const questions = current.data?.data.questions ?? ['']
    setRows(questions.map((question) => ({ question, answer: '' })))
    setEditing(true)
  }

  const set = (i: number, key: keyof Row, value: string) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [key]: value } : r)))

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    replace.mutate({
      itemId,
      data: { verification: rows.map((r) => ({ question: r.question.trim(), answer: r.answer.trim() })) },
    })
  }

  const questions = current.data?.data.questions

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldQuestionIcon className="size-4" /> Verification questions
        </CardTitle>
        <CardDescription>
          Claimants must answer these. They can be replaced until someone claims the item.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!editing ? (
          <div className="space-y-3 text-sm">
            {questions && (
              <ol className="list-decimal space-y-1 pl-5">
                {questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ol>
            )}
            <Button size="sm" variant="outline" onClick={start}>
              Replace questions
            </Button>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <FieldGroup>
              {rows.map((r, i) => (
                <div key={i} className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
                  <Field>
                    <FieldLabel htmlFor={`q-${i}`}>Question {i + 1}</FieldLabel>
                    <Input id={`q-${i}`} required minLength={3} maxLength={200} value={r.question}
                           onChange={(e) => set(i, 'question', e.target.value)} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`a-${i}`}>Answer</FieldLabel>
                    <Input id={`a-${i}`} required maxLength={100} autoComplete="off" value={r.answer}
                           onChange={(e) => set(i, 'answer', e.target.value)} />
                  </Field>
                  <Button type="button" size="icon" variant="ghost" aria-label={`Remove question ${i + 1}`}
                          disabled={rows.length === 1}
                          onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                    <MinusIcon />
                  </Button>
                </div>
              ))}
            </FieldGroup>
            <p className="text-xs text-muted-foreground">
              Answers are stored securely and cannot be shown again, so type every answer. Capitals and punctuation do
              not matter to claimants.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" disabled={rows.length >= MAX}
                      onClick={() => setRows((rs) => [...rs, { question: '', answer: '' }])}>
                <PlusIcon /> Add question
              </Button>
              <Button type="submit" size="sm" disabled={replace.isPending}>
                Save questions
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
