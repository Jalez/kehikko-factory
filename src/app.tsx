import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { CONTENT_SPACES, LIMITS, activityItemsSchema, contentStamp, pickedParts, trackerColumnsResult, trackerReadingResult, type HeaderItem, type PressValue } from 'kehikot-module-protocol'
import { Cover, coverFor, useHost, useKept, useServerStanding, type Host as ProtocolHost, type KeepsFor } from 'kehikot-module-protocol/client/react'

import { ID } from '../manifest.ts'

import { COLUMNS, boardView, columnOf, inView, partsWords, scopeLine } from '@/board/columns'
import { SCOPE_IS_THE_PERSONS, headerItems, decisionRefusal, type View } from '@/board/header'
import { footerItems } from '@/board/footer'
import { inboxItems } from '@/board/inbox'
import { reviewInboxItems } from '@/board/review-inbox'
import { HeaderFallback } from 'kehikot-module-protocol/client/header-fallback'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Card } from '@/view/card'
import { JobView } from '@/view/job-view'
import { QueueView } from '@/view/queue-view'
import { ReviewBoardView } from '@/view/review-board'
import { ReviewSettingsView } from '@/view/review-settings'
import { ReviewView } from '@/view/review-view'
import { api as realApi, type Api, type Board, type BoardJob, type BoardRun, type FoundBoard, type ReviewBoard } from '@/wire/api'

type Press = { item: string; value?: PressValue }
type PressAnswer = string | true | void

/** What the screen needs from the host. A plain object, so a test can draw the board without one. */
export type Host = Pick<ProtocolHost, 'where' | 'projectPath' | 'epic' | 'parts' | 'header' | 'activity' | 'request'> &
  Partial<Pick<ProtocolHost, 'drawsHeader' | 'headerPressed'>> &
  Partial<Pick<ProtocolHost, 'kehikko' | 'containers' | 'selection' | 'scope' | 'footer' | 'drawsFooter' | 'ready' | 'context'>> &
  Partial<KeepsFor>

/**
 * Where the container's view is kept: the host's kept state (protocol 2.51.0), per container and
 * across restarts. A plain test host without `kept`/`read`/`remember` keeps it in the component
 * instead, as `useState` did; the protocol's `useHost` always has all three.
 */
function useKeeps(host: Host): KeepsFor {
  const [local, setLocal] = useState<unknown>(null)
  const latest = useRef(local)
  latest.current = local
  if (host.read && host.remember) return host as KeepsFor
  return {
    kept: local,
    read: () => ({ kept: latest.current }),
    remember: (next: never) => {
      latest.current = next
      setLocal(next)
    },
  }
}

const isView = (value: unknown): value is View => value === 'epic' || value === 'reviews'
const isId = (value: unknown): value is string | null => value === null || typeof value === 'string'

export function App() {
  const press = useRef<(press: Press) => PressAnswer>(() => 'Build Pipeline is not ready yet.')
  const host = useHost(ID, { onPress: (one) => press.current(one) }, { keepView: { except: ['settings'] } })
  return <Screen host={host} press={press} />
}

/**
 * The board: the project's jobs across their stages, live from the files. Pressing a card opens the
 * job; the header's Run menu approves or sends back the job that is open.
 */
export function Screen({ host, api = realApi, press }: { host: Host; api?: Api; press?: { current: (press: Press) => PressAnswer } }) {
  const { projectPath, epic, parts } = host
  /* The container's scope (protocol 2.29.0): the open epic, or the whole project — picked by the person in
     the host, or "All epics" — when both boards show every epic, each card labelled with its epic. */
  const scope = host.scope ?? 'epic'
  const server = useServerStanding()
  const [board, setBoard] = useState<Board | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  /* Kept per container (protocol 2.51.0): the board shown, and the job or review open on it — ways of
     looking, back after a restart. The settings panel is not: it is opened to change something. */
  const keeps = useKeeps(host)
  const [view, setView] = useKept<View>(keeps, 'view', 'epic', isView)
  const [selected, setSelected] = useKept<string | null>(keeps, 'job', null, isId)
  const [openRun, setOpenRun] = useKept<string | null>(keeps, 'run', null, isId)
  const [side, setSide] = useState(false)
  const [noting, setNoting] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [reviews, setReviews] = useState<ReviewBoard | null>(null)

  /* ---- Reading, live ---------------------------------------------------- */

  /* The host's news of the tree of spaces (`CONTENT_SPACES`): handed to the server with each read, which asks the
     host for the tree again only when this moved (tree-cache.ts), and a move is itself a reason to read — jobs are
     kept on the tree. Never a clock. */
  const spaces = contentStamp(host.context?.content, { sources: [CONTENT_SPACES] })
  const spacesNow = useRef(spaces)
  spacesNow.current = spaces

  /* One read at a time: news that lands while one is out asks for one more after it, never one per change. */
  const reading = useRef<{ out: boolean; again: boolean }>({ out: false, again: false })
  const latest = useRef<() => Promise<void>>(async () => {})
  const read = useCallback(async () => {
    if (!projectPath) return
    if (reading.current.out) {
      reading.current.again = true
      return
    }
    reading.current = { out: true, again: false }
    try {
      const [jobs, runs] = await Promise.all([api.board(projectPath, spacesNow.current), api.reviews(projectPath)])
      /* A read for a project this page has since left is not shown: the one after it reads the project it is on. */
      if (latest.current !== read) return
      setBoard(jobs)
      setReviews(runs)
      setTrouble(null)
    } catch (error) {
      if (latest.current === read) setTrouble(error instanceof Error ? error.message : String(error))
    } finally {
      const again = reading.current.again
      reading.current = { out: false, again: false }
      if (again) void latest.current()
    }
  }, [api, projectPath])
  latest.current = read

  useEffect(() => {
    /* The open job and review stay: they are kept for this container, and one that is not in this
       project's boards simply opens nothing. */
    setBoard(null)
    setReviews(null)
    if (!projectPath) return
    void read()
    return api.watch(projectPath, () => void read())
  }, [api, projectPath, read])

  const spacesRead = useRef(spaces)
  useEffect(() => {
    if (spacesRead.current === spaces) return
    spacesRead.current = spaces
    void read()
  }, [spaces, read])

  /* Which kehikko this page is on, what else is on it, and what is selected: /review-factory asks. */
  const kehikkoKey = host.kehikko?.key ?? null
  const modulesKey = JSON.stringify((host.containers ?? []).map((one) => one.module))
  const selectionKey = JSON.stringify(host.selection ?? [])
  useEffect(() => {
    if (!projectPath || !kehikkoKey) return
    void api.reviewAct(projectPath, { act: 'seen', kehikko: kehikkoKey, modules: [ID, ...(JSON.parse(modulesKey) as string[])], selection: JSON.parse(selectionKey) as string[] }).catch(() => undefined)
  }, [api, projectPath, kehikkoKey, modulesKey, selectionKey])

  /* The host's rows of the changes under review (protocol 2.7.0 fields), for the re-review signals: asked when the
     changes under review are others, and when the host says its tracker reading landed (`context.tracker.at`,
     `reacts: ['tracker']`), never on a clock; handed to the server only when they differ from the rows last handed (#548). */
  const refsKey = JSON.stringify([...new Set((reviews?.runs ?? []).filter((run) => !run.archived).map((run) => run.change.ref))].sort())
  const trackerAt = host.context?.tracker?.at ?? null
  const handed = useRef<string | null>(null)
  const { request } = host
  useEffect(() => {
    const refs = JSON.parse(refsKey) as string[]
    if (!projectPath || !refs.length) return
    let live = true
    void (async () => {
      try {
        const reading = trackerReadingResult.safeParse(await request('tracker.get', { refs: refs.slice(0, LIMITS.TRACKER_ASK) }))
        if (!live || !reading.success) return
        const print = JSON.stringify([projectPath, reading.data.rows])
        if (print === handed.current) return
        handed.current = print
        await api.reviewAct(projectPath, { act: 'rows', rows: reading.data.rows })
      } catch {
        /* No host, or it would not answer: nothing is due. */
      }
    })()
    return () => {
      live = false
    }
  }, [api, projectPath, request, refsKey, trackerAt])

  /* ---- What is shown ---------------------------------------------------- */

  const jobs = board?.jobs ?? []
  const pickedKey = JSON.stringify(pickedParts(parts).map((part) => [part.id, part.heading]))
  const picked = useMemo(() => (JSON.parse(pickedKey) as [string, string][]).map(([id, heading]) => ({ id, heading })), [pickedKey])
  const pickedIds = useMemo(() => picked.map((part) => part.id), [picked])
  const jobsView = boardView('epic', scope)
  const runsView = boardView('epic', scope)
  const shownJobs = useMemo(() => inView(jobs, jobsView, epic, pickedIds), [jobs, jobsView, epic, pickedIds])
  const runs = reviews?.runs
  const shownRuns = useMemo(() => inView(runs ?? [], runsView, epic, pickedIds), [runs, runsView, epic, pickedIds])
  const shownQuestions = useMemo(() => (reviews?.questions ?? []).filter((one) => shownRuns.some((run) => run.id === one.run)), [reviews, shownRuns])
  const open = view === 'reviews' ? null : (jobs.find((job) => job.id === selected) ?? null)

  /* ---- The Inbox: the whole list, every time it changes ------------------ */

  const { activity } = host
  const items = useMemo(
    () => activityItemsSchema.parse([...inboxItems(jobs), ...reviewInboxItems(reviews?.runs ?? [], reviews?.questions ?? [])].slice(0, LIMITS.ACTIVITY_ITEMS)),
    [jobs, reviews],
  )
  useEffect(() => {
    if (board) activity(items)
  }, [activity, items, board])

  /* ---- Acts --------------------------------------------------------------- */

  const say = (text: string) => {
    setSaid(text)
    void read()
  }
  const approve = useCallback((): PressAnswer => {
    const refused = decisionRefusal(open)
    if (refused || !open || !projectPath) return refused ?? 'Select a job first.'
    setBusy(true)
    api
      .act(projectPath, { act: 'approve', job: open.id })
      .then(say, (e: unknown) => say(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
    return true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, open, projectPath])

  const startSendBack = useCallback((): PressAnswer => {
    const refused = decisionRefusal(open)
    if (refused) return refused
    setNote('')
    setNoting(true)
    return true
  }, [open])

  const onPress = useCallback(
    ({ item, value }: Press): PressAnswer => {
      if (item === 'view') {
        if (value === 'all') return SCOPE_IS_THE_PERSONS
        if (value !== 'epic' && value !== 'reviews') return 'The view is "epic" (the Jobs board) or "reviews".'
        setView(value)
        return true
      }
      if (item === 'settings') {
        if (typeof value !== 'boolean') return '"settings" is a toggle: say true or false.'
        setSide(value)
        return true
      }
      if (item === 'approve') return approve()
      if (item === 'send-back') return startSendBack()
      return `Build Pipeline has nothing called "${item}" to press.`
    },
    [approve, startSendBack],
  )
  if (press) press.current = onPress

  /* The footer the host draws, when it draws one (2.38.0): the board's line, the selected job with
     Approve and Send back beside it, and what an act said. The page then draws no row of its own. */
  const footed = host.where === 'hosted' && host.drawsFooter === true
  const menus: HeaderItem[] = useMemo(() => headerItems(view, open, busy, { footed, settings: side }), [view, open, busy, footed, side])
  const { header } = host
  useEffect(() => header(menus), [header, menus])
  const footerSaid = footed
    ? JSON.stringify(footerItems({ summary: summary(shownJobs, view, epic, picked, shownRuns, shownQuestions.length, scope), open, busy, said, trouble }))
    : null
  const { footer } = host
  useEffect(() => {
    if (footerSaid) footer?.(JSON.parse(footerSaid))
  }, [footer, footerSaid])

  /* The boards the host read (protocol 2.6.0); null from a host that has none or does not answer. */
  const hostBoards = useCallback(async (): Promise<FoundBoard[] | null> => {
    try {
      const answer = trackerColumnsResult.safeParse(await request('tracker.columns', {}))
      return answer.success ? answer.data.boards : null
    } catch {
      return null
    }
  }, [request])

  /* ---- Drawing ---------------------------------------------------------- */

  /* The host's cover is held until the page is drawn (protocol 2.70.0): once the boards are read, or the read
     failed, or a cover says why there is nothing to read. */
  const cover = server === 'stale' ? 'stale' : (coverFor(host as never, { project: true }) ?? (server === 'down' && !board ? 'down' : null))
  const drawn = cover !== null ? cover !== 'waiting' : board !== null || trouble !== null
  const { ready } = host
  useEffect(() => {
    if (drawn) ready?.()
  }, [drawn, ready])
  if (cover) return <Cover state={cover} name="Build Pipeline" onRetry={() => void read()} />

  return (
    <div data-kehikot-page className="flex h-screen min-w-0 flex-col text-sm">
      {footed ? null : (
        <header className="flex min-h-8 shrink-0 items-center gap-2 border-b px-2 py-1">
          <span className="min-w-0 flex-1 truncate text-xs text-[var(--muted-foreground)]" data-testid="summary">
            {summary(shownJobs, view, epic, picked, shownRuns, shownQuestions.length, scope)}
          </span>
          {/* Settings is a toggle in the header now; where no host draws the header, the page draws its items itself. */}
          <HeaderFallback host={host} items={menus} onPress={onPress} className="relative shrink-0" />
        </header>
      )}
      {said && !footed ? (
        <p className="shrink-0 border-b px-2 py-1 text-xs" role="status" data-testid="said">
          {said}
          <button type="button" className="ml-2 text-[var(--muted-foreground)]" aria-label="dismiss" onClick={() => setSaid(null)}>
            ×
          </button>
        </p>
      ) : null}
      {trouble && !footed ? <p role="alert" className="shrink-0 border-b px-2 py-1 text-xs text-[var(--destructive)]">{trouble}</p> : null}
      {side && board && projectPath && view !== 'reviews' ? (
        <div className="max-h-[50%] shrink-0 overflow-auto border-b">
          <QueueView board={board} projectPath={projectPath} epic={epic} parts={pickedIds} api={api} hostBoards={hostBoards} onSaid={say} />
        </div>
      ) : null}
      {side && reviews && projectPath && view === 'reviews' ? (
        <div className="max-h-[50%] shrink-0 overflow-auto border-b">
          <ReviewSettingsView settings={reviews.settings} projectPath={projectPath} api={api} onSaid={say} />
        </div>
      ) : null}
      {view === 'reviews' && projectPath ? (
        (() => {
          const run = reviews?.runs.find((one) => one.id === openRun) ?? null
          if (run) {
            return (
              <ReviewView
                run={run}
                projectPath={projectPath}
                api={api}
                question={reviews?.questions.find((one) => one.author === run.change.author?.login) ?? null}
                recommended={reviews?.settings.defaultRule ?? ''}
                onBack={() => setOpenRun(null)}
                onOpenChange={() => void request('view.goto', { ref: run.change.ref }).catch(() => say(`Select ${run.change.ref} on the canvas; ${run.drafted?.in ?? 'the module that keeps your draft review'} shows the draft.`))}
                onSaid={say}
              />
            )
          }
          return (
            <main data-kehikot-scroll className="min-h-0 flex-1 overflow-auto">
              {!reviews ? null : <ReviewBoardView runs={shownRuns} questions={shownQuestions} selected={openRun} onOpen={setOpenRun} showPlace={runsView === 'all'} empty={reviewsEmpty(epic, picked, reviews.runs.some((one) => !one.archived), scope)} />}
            </main>
          )
        })()
      ) : open && projectPath ? (
        <JobView job={open} projectPath={projectPath} api={api} onBack={() => setSelected(null)} onApprove={() => approve()} onSendBack={() => startSendBack()} onSaid={say} />
      ) : (
        <main data-kehikot-scroll className="min-h-0 flex-1 overflow-auto">
          {!board ? null : shownJobs.length === 0 ? (
            <Empty view={jobsView} epic={epic} picked={picked} any={jobs.some((job) => !job.archived)} />
          ) : (
            <div className="flex min-h-full gap-2 p-2" data-testid="board">
              {COLUMNS.map((column) => {
                const here = shownJobs.filter((job) => columnOf(job.stage) === column.id)
                if (!here.length && (column.id === 'failed' || column.id === 'merged')) return null
                return (
                  <section key={column.id} aria-label={column.label} className="flex w-44 shrink-0 flex-col gap-1.5" data-testid={`column-${column.id}`}>
                    <h2 className={`px-0.5 text-[0.7rem] font-medium ${column.id === 'waiting' && here.length ? 'text-[var(--attention)]' : 'text-[var(--muted-foreground)]'}`}>
                      {column.label} {here.length ? <span className="font-normal">({here.length})</span> : null}
                    </h2>
                    {here.map((job) => (
                      <Card key={job.id} job={job} selected={job.id === selected} showPlace={jobsView === 'all'} onOpen={() => setSelected(job.id)} />
                    ))}
                  </section>
                )
              })}
            </div>
          )}
        </main>
      )}
      <Dialog open={noting} onOpenChange={setNoting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send back with a note</DialogTitle>
            <DialogDescription>The builder reads your note first, on its next round. Type /factory next in a Claude Code conversation in this project to build it.</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (!open || !projectPath || !note.trim()) return
              setNoting(false)
              api.act(projectPath, { act: 'send-back', job: open.id, note }).then(say, (e: unknown) => say(e instanceof Error ? e.message : String(e)))
            }}
          >
            <textarea
              autoFocus
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={5}
              maxLength={4000}
              aria-label="your note to the builder"
              className="w-full rounded border bg-transparent p-2 text-xs"
              data-testid="note"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setNoting(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!note.trim()} data-testid="send-note">
                Send back
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function summary(jobs: readonly BoardJob[], view: View, epic: string | null, picked: readonly { id: string; heading: string }[], runs: readonly BoardRun[], questions: number, scope: 'epic' | 'project'): string {
  if (view === 'reviews') {
    const waiting = runs.filter((run) => run.waiting !== null).length + questions
    return `${scopeLine('Reviews', 'epic', epic, picked, scope)}${waiting ? ` · ${waiting} waiting for you` : ''}`
  }
  const waiting = jobs.filter((job) => job.stage === 'waiting').length
  return `${scopeLine('Jobs', 'epic', epic, picked, scope)}${waiting ? ` · ${waiting} waiting for you` : ''}`
}

/** The empty Reviews board's words: no epic, the picked parts, or nothing reviewed yet. */
export function reviewsEmpty(epic: string | null, picked: readonly { id: string; heading: string }[], any: boolean, scope: 'epic' | 'project' = 'epic'): string | undefined {
  /* "All epics": the whole project, so an empty board is nothing reviewed yet. */
  if (scope === 'project') return undefined
  if (!epic) return 'No epic is open. Open an epic to see its reviews.'
  if (!any) return undefined
  return picked.length ? `No review on ${epic} is in the picked ${picked.length === 1 ? 'part' : 'parts'}: ${partsWords(picked)}.` : `No review was started on ${epic}.`
}

function Empty({ view, epic, picked, any }: { view: 'epic' | 'all'; epic: string | null; picked: readonly { id: string; heading: string }[]; any: boolean }) {
  const line =
    view === 'epic' && !epic
      ? 'No epic is open. Switch the view to all jobs, or open an epic.'
      : view === 'epic' && any && picked.length
        ? `No job on ${epic} is in the picked ${picked.length === 1 ? 'part' : 'parts'}: ${partsWords(picked)}. Jobs on the whole epic show here too.`
        : view === 'epic' && any
          ? 'No job was started on this epic. Switch the view to all jobs to see the others.'
          : 'No jobs yet. In a Claude Code conversation in this project, type /factory <feature>.'
  return (
    <div className="flex flex-col gap-1 p-3 text-xs text-[var(--muted-foreground)]" data-testid="empty">
      <p>{line}</p>
    </div>
  )
}
