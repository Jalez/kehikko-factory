import { LIMITS, activityItemsSchema, epicPartsOf, type ActivityItem } from 'kehikot-module-protocol'

import { isRunning } from '../../job/flow.ts'
import type { Job } from '../../job/shape.ts'

/**
 * What Build Pipeline reports to the host's Inbox (`activity.set`), as one whole list for the open project:
 *
 *  - a job waiting for the person: `attention`, labelled with the job, at its place;
 *  - a failed job: `attention` too, low priority, until it is cleared from the board;
 *  - a job a conversation is running: `working`;
 *  - a job merged in the last day: `done`, low priority.
 *
 * The id is the job's, so an item keeps its timeline across stages. A job with no place belongs to
 * the project. Labels and details are cut to the protocol's bounds, never refused for length.
 */

export const DONE_FOR_MS = 24 * 60 * 60 * 1000

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`)

/**
 * An item's place, for a job and a review alike: the asking conversation's own space when it was recorded (`space`,
 * with the epic and the depth-2 part an older host reads, `epicPartsOf`), never the parts it had picked there — a
 * conversation in P with A picked is P's, not A's (Jalez/kehikko#672). A place kept without a space (a host before
 * 2.144.0) is said as it was kept. The kehikko beside it either way.
 */
export function itemPlace(place: { space?: string[]; epic?: string; parts?: string[]; kehikko?: string } | null | undefined): ActivityItem['place'] | undefined {
  const kehikko = place?.kehikko ? { kehikko: place.kehikko } : {}
  if (place?.space?.length) {
    const { parts } = epicPartsOf({ path: place.space.map((id) => ({ id })) })
    return { epic: place.space[0]!, ...(parts.length ? { parts } : {}), space: [...place.space], ...kehikko }
  }
  if (!place?.epic) return undefined
  return { epic: place.epic, ...(place.parts?.length ? { parts: place.parts.slice(0, LIMITS.PLACE_PARTS) } : {}), ...kehikko }
}

const placeOf = (job: Job): ActivityItem['place'] | undefined => itemPlace(job.place)

function sinceOf(job: Job): number | undefined {
  const at = Date.parse(job.updatedAt)
  return Number.isFinite(at) && at >= 0 ? at : undefined
}

export function inboxItems(jobs: readonly Job[], now = Date.now()): ActivityItem[] {
  const items: ActivityItem[] = []
  for (const job of jobs) {
    if (job.archived) continue
    const base = { id: `job:${job.id}`.slice(0, LIMITS.ACTIVITY_ID), place: placeOf(job), since: sinceOf(job), group: 'factory' }
    if (job.stage === 'waiting') {
      items.push({
        ...base,
        state: 'attention',
        label: cut(job.waiting?.why === 'sent-back' ? `Sent back, to build: ${job.title}` : `Build Pipeline job waiting for you: ${job.title}`, LIMITS.ACTIVITY_LABEL),
        detail: cut(job.waiting?.said ?? 'Waiting for your decision.', LIMITS.ACTIVITY_DETAIL),
        priority: 'normal',
      })
    } else if (job.stage === 'failed') {
      items.push({
        ...base,
        state: 'attention',
        label: cut(`Build Pipeline job failed: ${job.title}`, LIMITS.ACTIVITY_LABEL),
        detail: cut(job.failed ?? 'It failed.', LIMITS.ACTIVITY_DETAIL),
        priority: 'low',
      })
    } else if (isRunning(job)) {
      items.push({ ...base, state: 'working', label: cut(`Build Pipeline: ${job.title}`, LIMITS.ACTIVITY_LABEL) })
    } else if (job.stage === 'merged' && (sinceOf(job) ?? 0) > now - DONE_FOR_MS) {
      items.push({ ...base, state: 'done', label: cut(`Merged: ${job.title}`, LIMITS.ACTIVITY_LABEL), priority: 'low' })
    }
  }
  const strip = items.map((item) => Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined)) as ActivityItem)
  return activityItemsSchema.parse(strip.slice(0, LIMITS.ACTIVITY_ITEMS))
}
