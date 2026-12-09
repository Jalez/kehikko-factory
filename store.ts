import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

import {
  TREE_MODULES,
  flatten,
  kehikotDir,
  moduleDir,
  moduleFolder,
  nodeOf,
  rooted,
  spaceOfHeld,
  within,
  type SpaceHold,
  type SpaceNode,
  type SubtreeNode,
} from 'kehikot-module-protocol'
import { copyIntoTree, ensureModuleDir, movedIntoTree, projectOnTree } from 'kehikot-module-protocol/serve'

import { ANGLE_ID, DEFAULT_SETTINGS, JOB_ID, jobSchema, queueItemSchema, settingsSchema, type Job, type JobPlace, type QueueItem, type Settings } from './job/shape.ts'
import { ID } from './manifest.ts'

/**
 * Everything this module keeps, inside the project it is about, under `<project>/.kehikot/factory/`:
 *
 *     settings.json            the person's switch: may the judge merge by itself (off)
 *     queue.json               what the person lined up for /factory next
 *     jobs/<job-id>/job.json   a job's state (only `job/flow.ts` decides it)
 *     jobs/<job-id>/spec.md, plan.md, build.md, decision.md
 *     jobs/<job-id>/round-<n>/review-<angle>.md, counter-<angle>.md, judgement.md
 *
 * Once the host has moved the project's `.kehikot` to the tree of spaces, each job's folder is kept in the space it
 * was started in, `<space>/modules/factory/jobs/<job-id>/`, and everything else (settings, queue, reviews) in Root's
 * `.kehikot/modules/factory/`. A job is found by walking the tree (`jobSpace`), never the folders; the tree is the
 * host's (`spaces.tree`), passed in as `at` by whoever asked. The flat folder moves in once (`moveIntoTree`),
 * switched by `moved.json`, and is kept for the person to remove.
 *
 * The folder and the joins are the protocol's (`moduleDir`, `moduleFile`). Nothing goes in the
 * project's own tree: a job's code lives in its worktree beside the project, on its own branch.
 *
 * There is no default project: with no root every read is empty and every write is refused. Both
 * sides are realpath'd before the containment check, so a `.kehikot` that is a symlink out of the
 * project is refused rather than followed. Every write is synchronous from read to rename, so two
 * writes in this one-threaded server never interleave.
 */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

const NO_PROJECT = 'Nothing has said which project this is, so there is nowhere to keep a job.'

/** The files of a job an agent writes and a person reads: a fixed set of shapes, never a path from a request. */
export const JOB_FILE = new RegExp(
  `^(?:(?:spec|plan|build|decision)\\.md|round-[1-9][0-9]?/(?:(?:review|counter)-${ANGLE_ID.source.slice(1, -1)}|judgement)\\.md)$`,
)

/** The real folder of a project, or why not. */
export function projectRoot(projectPath: string | null | undefined): Result<string> {
  const raw = typeof projectPath === 'string' ? projectPath.trim() : ''
  if (!raw) return { ok: false, error: NO_PROJECT }
  if (!isAbsolute(raw)) return { ok: false, error: `"${raw}" is not an absolute path.` }
  try {
    const real = realpathSync(raw)
    if (!statSync(real).isDirectory()) return { ok: false, error: `"${raw}" is not a folder.` }
    return { ok: true, value: real }
  } catch {
    return { ok: false, error: `there is no folder at "${raw}" on this machine.` }
  }
}

/** The project's tree of spaces as the host answers `spaces.tree`: its `holds` say which space holds each epic now. */
export interface TreeAt {
  tree: readonly SpaceNode[]
  holds: readonly SpaceHold[]
}

const NO_TREE = 'This project keeps its jobs in its tree of spaces, and no Kehikot host said what that tree is, so nothing was read or written. Open the project in Kehikot.'

/**
 * This module's own folder: `<project>/.kehikot/factory`, or, once it has moved into the tree, Root's
 * `.kehikot/modules/factory`. Settings, the queue and the reviews are kept here.
 */
export const factoryDir = (root: string): string => (movedIntoTree(root, ID) ? moduleDir(root, ID, [])! : moduleDir(root, ID)!)

/**
 * The tree to find jobs in: null for the flat folder (a project not on the tree, or one the host moved whose tree
 * was not said yet), else `at`, after the flat folder has moved into it.
 */
function located(root: string, at: TreeAt | null): Result<TreeAt | null> {
  if (!projectOnTree(root)) return { ok: true, value: null }
  if (!movedIntoTree(root, ID)) {
    if (!at) return { ok: true, value: null }
    const moved = moveIntoTree(root, at)
    if (!moved.ok) return moved
  }
  return at ? { ok: true, value: at } : { ok: false, error: NO_TREE }
}

/** Every space of the project, Root first, in the tree's order: THE walk, from the protocol's subtree core. */
export function everySpace(at: TreeAt): SubtreeNode[] {
  return flatten(rooted(at.tree)).map((one) => one.node)
}

/**
 * The space a job started at `place` belongs to: its `space`, else the space that holds its epic (and its one part)
 * now (`spaceOfHeld`), else Root; Root too for a space the tree no longer has.
 */
export function spaceOfPlace(at: TreeAt, place: JobPlace | null | undefined): string[] {
  const parts = place?.parts ?? []
  const ids = place?.space?.length ? [...place.space] : place?.epic ? (spaceOfHeld(at.holds, place.epic, parts.length === 1 ? parts[0] : null) ?? []) : []
  return nodeOf(at.tree, ids) ? ids : []
}

/** The `jobs` folder of one space. */
const spaceJobs = (root: string, ids: readonly string[]): string => join(moduleDir(root, ID, [...ids])!, 'jobs')

/** The space whose folder keeps the job `id`, walking the whole tree in its order; null when none does. */
function jobSpace(root: string, at: TreeAt, id: string): SubtreeNode | null {
  return everySpace(at).find((node) => existsSync(join(spaceJobs(root, node.ids), id))) ?? null
}

/** Every `jobs` folder of the project: the flat one, or each space's, in the tree's order. */
export function jobsDirs(root: string, at: TreeAt | null): string[] {
  const where = located(root, at)
  if (!where.ok) return []
  return where.value ? everySpace(where.value).map((node) => spaceJobs(root, node.ids)) : [join(moduleDir(root, ID)!, 'jobs')]
}

/**
 * A job's folder: in the flat folder, or in whichever space keeps it; a job not kept anywhere yet goes in the space
 * its place names (`job`, when it is being made). Null for what is not a job id, or a project whose tree is unknown.
 */
export function jobDir(root: string, at: TreeAt | null, id: string, job: Pick<Job, 'place'> | null = null): string | null {
  if (!JOB_ID.test(id)) return null
  const where = located(root, at)
  if (!where.ok) return null
  if (!where.value) return join(moduleDir(root, ID)!, 'jobs', id)
  return join(spaceJobs(root, jobIds(root, where.value, id, job)), id)
}

/** The ids of the space that keeps the job, or, for one not kept anywhere yet, of the space its place names. */
function jobIds(root: string, at: TreeAt, id: string, job: Pick<Job, 'place'> | null): string[] {
  return jobSpace(root, at, id)?.ids ?? spaceOfPlace(at, job?.place)
}

/** A job's file by its relative name (`round-2/review-security.md`), or null when that is not one. */
export function jobFile(root: string, at: TreeAt | null, id: string, name: string): string | null {
  const dir = jobDir(root, at, id)
  if (!dir || !JOB_FILE.test(name)) return null
  return join(dir, name)
}

/**
 * The flat folder moved into the tree, once: each job's folder into the space it was started in (`spaceOfPlace`),
 * everything else into Root but the parts cache (`parts-known.json`), which the tree replaces. Through the protocol's
 * one move (staged, read back, switched by `moved.json` last); the flat folder is kept.
 */
export function moveIntoTree(root: string, at: TreeAt): Result<null> {
  if (movedIntoTree(root, ID)) return { ok: true, value: null }
  const flat = moduleDir(root, ID)!
  const pieces: { from: string; to: { space: string[]; path: string } }[] = []
  for (const name of existsSync(flat) ? readdirSync(flat) : []) {
    if (name === 'parts-known.json') continue
    if (name !== 'jobs') {
      pieces.push({ from: name, to: { space: [], path: name } })
      continue
    }
    for (const id of readdirSync(join(flat, 'jobs'))) {
      let place: JobPlace | null = null
      try {
        place = jobSchema.shape.place.parse(JSON.parse(readFileSync(join(flat, 'jobs', id, 'job.json'), 'utf8')).place ?? null)
      } catch {
        place = null
      }
      pieces.push({ from: `jobs/${id}`, to: { space: spaceOfPlace(at, place), path: `jobs/${id}` } })
    }
  }
  const done = copyIntoTree(root, ID, pieces)
  return done.outcome === 'refused' ? { ok: false, error: done.why } : { ok: true, value: null }
}

/**
 * What the board's watcher watches (`watch.ts`): this module's folder, or, on the tree, the whole `.kehikot`, where
 * only a change under a `modules/factory/` is news.
 */
export function watchedOf(root: string): { path: string; under: string | null } {
  if (movedIntoTree(root, ID)) return { path: kehikotDir(root)!, under: `${TREE_MODULES}/${moduleFolder(ID)}/` }
  return { path: moduleDir(root, ID)!, under: null }
}

function escapes(root: string, child: string): string | null {
  let real: string
  try {
    real = realpathSync(child)
  } catch {
    return `${child} could not be resolved, so nothing is read or written through it.`
  }
  return within(root, real) ? null : `${child} resolves to ${real}, outside the project. Refused rather than followed.`
}

/** Every existing level from `.kehikot` down to `path` resolves inside the project. */
export function confined(root: string, path: string): string | null {
  const top = kehikotDir(root)!
  if (!within(top, path)) return `${path} is not under ${top}.`
  let at = path
  const levels: string[] = []
  while (within(top, at)) {
    levels.push(at)
    if (at === top) break
    at = dirname(at)
  }
  for (const level of levels.reverse()) {
    if (!existsSync(level)) break
    const escaped = escapes(root, level)
    if (escaped) return escaped
  }
  return null
}

/** Make the folders down to `dir`, inside the project, checked before and after. */
export function makeDir(root: string, dir: string): string | null {
  const before = confined(root, dir)
  if (before) return before
  mkdirSync(dir, { recursive: true })
  return confined(root, dir)
}

export function writeAtomic(root: string, path: string, text: string): Result<null> {
  const made = makeDir(root, dirname(path))
  if (made) return { ok: false, error: made }
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, text)
  renameSync(temporary, path)
  return { ok: true, value: null }
}

export function readText(root: string, path: string): Result<string | null> {
  if (!existsSync(path)) return { ok: true, value: null }
  const escaped = confined(root, path)
  if (escaped) return { ok: false, error: escaped }
  try {
    return { ok: true, value: readFileSync(path, 'utf8') }
  } catch (e) {
    return { ok: false, error: `${path} could not be read: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** Make a job's folder (and a round's), so an agent has somewhere to write. */
export function makeJobDir(root: string, at: TreeAt | null, id: string, round = 0, job: Pick<Job, 'place'> | null = null): Result<string> {
  const where = located(root, at)
  if (!where.ok) return where
  const dir = jobDir(root, at, id, job)
  if (!dir) return { ok: false, error: `"${id}" is not a job id.` }
  if (where.value) {
    /* Only this module's folder, in a space the host made. */
    try {
      ensureModuleDir(root, ID, jobIds(root, where.value, id, job))
    } catch (error) {
      return { ok: false, error: `${(error as Error).message} Nothing was changed.` }
    }
  }
  const inside = round > 0 ? join(dir, `round-${round}`) : dir
  const made = makeDir(root, inside)
  return made ? { ok: false, error: made } : { ok: true, value: dir }
}

/* ---- Jobs ------------------------------------------------------------ */

export function readJob(root: string, at: TreeAt | null, id: string): Result<Job | null> {
  const where = located(root, at)
  if (!where.ok) return where
  const dir = jobDir(root, at, id)
  if (!dir) return { ok: false, error: `"${id.slice(0, 60)}" is not a job id.` }
  const text = readText(root, join(dir, 'job.json'))
  if (!text.ok) return text
  if (text.value === null) return { ok: true, value: null }
  try {
    const parsed = jobSchema.safeParse(JSON.parse(text.value))
    if (!parsed.success) return { ok: false, error: `${join(dir, 'job.json')} is not a job this Build Pipeline can read.` }
    return { ok: true, value: parsed.data }
  } catch {
    return { ok: false, error: `${join(dir, 'job.json')} is not readable JSON.` }
  }
}

export function writeJob(root: string, at: TreeAt | null, job: Job): Result<null> {
  const where = located(root, at)
  if (!where.ok) return where
  const dir = jobDir(root, at, job.id, job)
  if (!dir) return { ok: false, error: `"${job.id}" is not a job id.` }
  return writeAtomic(root, join(dir, 'job.json'), `${JSON.stringify(jobSchema.parse(job), null, 2)}\n`)
}

/** Every job of the project that can be read, newest first, whichever space keeps it. Unreadable ones are skipped. */
export function listJobs(root: string, at: TreeAt | null): Job[] {
  const jobs: Job[] = []
  for (const dir of jobsDirs(root, at)) {
    if (!existsSync(dir) || confined(root, dir)) continue
    for (const name of readdirSync(dir)) {
      if (!JOB_ID.test(name)) continue
      const read = readJob(root, at, name)
      if (read.ok && read.value) jobs.push(read.value)
    }
  }
  return jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** One of a job's markdown files, or null when it is not written yet. */
export function readJobFile(root: string, at: TreeAt | null, id: string, name: string): Result<string | null> {
  const path = jobFile(root, at, id, name)
  if (!path) return { ok: false, error: `"${name.slice(0, 80)}" is not one of a job's files.` }
  return readText(root, path)
}

/** Which of a job's files exist, by relative name, in reading order. */
export function jobFiles(root: string, at: TreeAt | null, id: string): string[] {
  const dir = jobDir(root, at, id)
  if (!dir || !existsSync(dir) || confined(root, dir)) return []
  const out: string[] = []
  for (const name of ['spec.md', 'plan.md', 'build.md']) if (existsSync(join(dir, name))) out.push(name)
  const rounds = readdirSync(dir)
    .map((name) => /^round-([1-9][0-9]?)$/.exec(name))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b)
  for (const round of rounds) {
    const order = (name: string) => (name.startsWith('review-') ? 0 : name.startsWith('counter-') ? 1 : 2)
    const names = readdirSync(join(dir, `round-${round}`)).sort((a, b) => order(a) - order(b) || a.localeCompare(b))
    for (const name of names) {
      const relative = `round-${round}/${name}`
      if (JOB_FILE.test(relative)) out.push(relative)
    }
  }
  if (existsSync(join(dir, 'decision.md'))) out.push('decision.md')
  return out
}

/** The module's own account of a job's end, `decision.md`. */
export function writeDecision(root: string, at: TreeAt | null, id: string, text: string): Result<null> {
  const path = jobFile(root, at, id, 'decision.md')
  if (!path) return { ok: false, error: `"${id}" is not a job id.` }
  return writeAtomic(root, path, text)
}

/* ---- Settings, queue (Root's) ------------------------------------------ */

/** One of this module's own JSON files, in its folder (`factoryDir`: Root's on the tree). */
const ownFile = (root: string, name: string): string => join(factoryDir(root), `${name}.json`)

export function readJson(root: string, name: string): Result<unknown> {
  const text = readText(root, ownFile(root, name))
  if (!text.ok) return text
  if (text.value === null) return { ok: true, value: null }
  try {
    return { ok: true, value: JSON.parse(text.value) }
  } catch {
    return { ok: false, error: `${ownFile(root, name)} is not readable JSON. Nothing was changed; fix or remove the file.` }
  }
}

export function writeJson(root: string, name: string, value: unknown): Result<null> {
  return writeAtomic(root, ownFile(root, name), `${JSON.stringify(value, null, 2)}\n`)
}

/** The person's settings, off by default; a file that cannot be read is the defaults. */
export function readSettings(root: string): Settings {
  const read = readJson(root, 'settings')
  if (!read.ok || read.value === null) return { ...DEFAULT_SETTINGS }
  const parsed = settingsSchema.safeParse(read.value)
  return parsed.success ? parsed.data : { ...DEFAULT_SETTINGS }
}

export function writeSettings(root: string, settings: Settings): Result<null> {
  return writeJson(root, 'settings', settingsSchema.parse(settings))
}

export function readQueue(root: string): QueueItem[] {
  const read = readJson(root, 'queue')
  if (!read.ok || !read.value || typeof read.value !== 'object') return []
  const items = (read.value as { items?: unknown }).items
  if (!Array.isArray(items)) return []
  return items.flatMap((one) => {
    const parsed = queueItemSchema.safeParse(one)
    return parsed.success ? [parsed.data] : []
  })
}

export function writeQueue(root: string, items: QueueItem[]): Result<null> {
  return writeJson(root, 'queue', { version: 1, items: items.map((one) => queueItemSchema.parse(one)) })
}
