import { describe, expect, test } from 'bun:test'
import { headerItemsSchema } from 'kehikot-module-protocol'

import { SCOPE_IS_THE_PERSONS, headerItems } from '../src/board/header.ts'
import { inboxItems } from '../src/board/inbox.ts'
import { newJob } from '../job/flow.ts'
import type { Job } from '../job/shape.ts'

const base = newJob({ id: 'shout-a1b2', title: 'Make the greeting shout', feature: 'x', anglesAsked: null, place: { epic: 'greetings', parts: ['loud'], kehikko: 'k-main' }, session: 'session-1234', now: '2026-10-21T12:00:00.000Z' })
const at = (over: Partial<Job>): Job => ({ ...base, ...over })

describe('the Inbox', () => {
  test('a job waiting for the person is one attention item at its place, labelled with the job', () => {
    const [item] = inboxItems([at({ stage: 'waiting', waiting: { why: 'judge-approved', said: 'The judge approves.' } })])
    expect(item).toMatchObject({ id: 'job:shout-a1b2', state: 'attention', label: 'Build Pipeline job waiting for you: Make the greeting shout', place: { epic: 'greetings', parts: ['loud'], kehikko: 'k-main' } })
  })

  test('a failed job is one item too; running jobs work; cleared jobs are gone; the list is whole', () => {
    const items = inboxItems([at({ stage: 'failed', failed: 'no tests' }), at({ id: 'other-c3d4', stage: 'review' }), at({ id: 'old-e5f6', stage: 'failed', archived: true })])
    expect(items.map((one) => [one.id, one.state])).toEqual([['job:shout-a1b2', 'attention'], ['job:other-c3d4', 'working']])
    expect(inboxItems([])).toEqual([])
  })

  test('a job with no place belongs to the project', () => {
    expect(inboxItems([at({ place: null, stage: 'waiting' })])[0]!.place).toBeUndefined()
  })

  test('the place is the asking conversation’s own space, never the parts it picked there (Jalez/kehikko#672)', () => {
    const placeOf = (place: Job['place']) => inboxItems([at({ place, stage: 'waiting' })])[0]!.place
    /* Asked from P with A picked: P's. */
    expect(placeOf({ space: ['greetings'], epic: 'greetings', parts: ['loud'], kehikko: 'k-main' })).toEqual({ epic: 'greetings', space: ['greetings'], kehikko: 'k-main' })
    expect(placeOf({ space: ['greetings'], epic: 'greetings', parts: ['loud', 'quiet'] })).toEqual({ epic: 'greetings', space: ['greetings'] })
    /* Asked from A: A's; and the same deeper. */
    expect(placeOf({ space: ['greetings', 'loud'], epic: 'greetings', parts: ['loud'] })).toEqual({ epic: 'greetings', parts: ['loud'], space: ['greetings', 'loud'] })
    expect(placeOf({ space: ['greetings', 'loud', 'caps'], epic: 'greetings', parts: ['loud'] })).toEqual({ epic: 'greetings', parts: ['loud'], space: ['greetings', 'loud', 'caps'] })
    /* A job kept without a space (an older host) is said as it was kept. */
    expect(placeOf({ epic: 'greetings', parts: ['loud'] })).toEqual({ epic: 'greetings', parts: ['loud'] })
  })
})

describe('the header', () => {
  const waiting = at({ stage: 'waiting', waiting: { why: 'judge-approved', said: 'x' } })

  test('approve and send back are there for the selected waiting job, and refused for anything else', () => {
    const items = headerItems('epic', waiting, false)
    expect(items.find((one) => one.id === 'approve')).toMatchObject({ kind: 'run', disabled: null })
    expect(headerItems('epic', null, false).find((one) => one.id === 'approve')).toMatchObject({ disabled: 'Select a job on the board first.' })
    expect(headerItems('epic', at({ stage: 'build' }), false).find((one) => one.id === 'send-back')?.kind === 'run').toBe(true)
    expect((headerItems('epic', at({ stage: 'build' }), false).find((one) => one.id === 'send-back') as { disabled: string | null }).disabled).not.toBeNull()
  })

  test('an agent can switch the view but never press merge or send back', () => {
    const items = headerItems('reviews', waiting, false)
    expect(items.find((one) => one.id === 'view')?.agents).toBe(true)
    const approve = items.find((one) => one.id === 'approve')!
    expect(approve.agents).toBe(false)
    expect(approve.kind === 'run' && approve.confirm).toBe(true)
    expect(items.find((one) => one.id === 'send-back')?.agents).toBe(false)
    /* The protocol itself refuses a confirmed run marked for agents. */
    expect(headerItemsSchema.safeParse([{ ...approve, agents: true }]).success).toBe(false)
  })

  test('the view switches between the boards only: which epics show is the scope (protocol 2.29.0)', () => {
    const view = headerItems('epic', null, false).find((one) => one.id === 'view')!
    expect(view.kind === 'switch' && view.options.map((one) => [one.id, one.label])).toEqual([
      ['epic', 'Jobs'],
      ['reviews', 'Reviews'],
    ])
    expect(SCOPE_IS_THE_PERSONS).toContain('Build Pipeline’s settings')
  })
})
