import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { nodeOf } from 'kehikot-module-protocol'

import { firstOpen } from '../factory.ts'
import { newJob } from '../job/flow.ts'
import type { JobPlace } from '../job/shape.ts'
import { factoryDir, jobDir, listJobs, makeJobDir, readJob, readSettings, writeJob, writeSettings, type TreeAt } from '../store.ts'

const home = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-factory-tree-')))
afterAll(() => rmSync(home, { recursive: true, force: true }))

function project(name: string): string {
  const dir = join(home, name)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** A project the host has moved to the tree: Root's switch and a folder for each space, as the host makes them. */
function onTree(dir: string, spaces: string[][]): string {
  mkdirSync(join(dir, '.kehikot', 'modules', 'host'), { recursive: true })
  writeFileSync(join(dir, '.kehikot', 'modules', 'host', 'space.json'), '{}')
  for (const ids of spaces) mkdirSync(join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id])), { recursive: true })
  return dir
}

/* Root, a top-level space, and a space three deep: the same rule at each. */
const SPACES = [['auth'], ['auth', 'login'], ['auth', 'login', 'form'], ['billing']]
const at: TreeAt = {
  tree: [
    { id: 'auth', name: 'Auth', children: [{ id: 'login', name: 'Login', children: [{ id: 'form', name: 'Form', children: [] }] }] },
    { id: 'billing', name: 'Billing', children: [] },
  ],
  holds: [],
}
const folder = (dir: string, ...ids: string[]) => join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id]), 'modules', 'factory')
const job = (id: string, place: JobPlace | null) =>
  newJob({ id, title: id, feature: id, anglesAsked: null, place, session: 'test-session', now: '2026-12-09T00:00:00.000Z', ref: null })

describe('the move into the tree', () => {
  test('once, on the first read with the tree: each job to the space it was started in, the rest to Root, the flat folder kept', () => {
    const dir = project('moving')
    const flat = join(dir, '.kehikot', 'factory')
    for (const [id, place] of [
      ['top-0001', { epic: 'auth' }],
      ['deep-0002', { space: ['auth', 'login', 'form'] }],
      ['part-0003', { epic: 'auth', parts: ['login'] }],
      ['none-0004', null],
      ['gone-0005', { epic: 'retired' }],
    ] as [string, JobPlace | null][]) {
      mkdirSync(join(flat, 'jobs', id), { recursive: true })
      writeFileSync(join(flat, 'jobs', id, 'job.json'), `${JSON.stringify(job(id, place))}\n`)
      writeFileSync(join(flat, 'jobs', id, 'spec.md'), `# ${id}\n`)
    }
    mkdirSync(join(flat, 'reviews', 'r-1'), { recursive: true })
    writeFileSync(join(flat, 'reviews', 'r-1', 'run.json'), '{}')
    writeFileSync(join(flat, 'settings.json'), JSON.stringify({ judgeMerges: true }))
    writeFileSync(join(flat, 'queue.json'), JSON.stringify({ version: 1, items: [] }))
    writeFileSync(join(flat, 'parts-known.json'), JSON.stringify({ version: 1, epics: {} }))
    onTree(dir, SPACES)

    /* Before the host has said the tree, the flat folder is still the live one. */
    expect(listJobs(dir, null)).toHaveLength(5)
    expect(existsSync(join(folder(dir), 'moved.json'))).toBe(false)

    expect(listJobs(dir, at).map((one) => one.id).sort()).toEqual(['deep-0002', 'gone-0005', 'none-0004', 'part-0003', 'top-0001'])
    expect(existsSync(join(folder(dir, 'auth'), 'jobs', 'top-0001', 'spec.md'))).toBe(true)
    expect(existsSync(join(folder(dir, 'auth', 'login', 'form'), 'jobs', 'deep-0002', 'job.json'))).toBe(true)
    expect(existsSync(join(folder(dir, 'auth', 'login'), 'jobs', 'part-0003', 'job.json'))).toBe(true)
    expect(existsSync(join(folder(dir), 'jobs', 'none-0004', 'job.json'))).toBe(true)
    expect(existsSync(join(folder(dir), 'jobs', 'gone-0005', 'job.json'))).toBe(true)
    expect(existsSync(join(folder(dir), 'reviews', 'r-1', 'run.json'))).toBe(true)
    expect(existsSync(join(folder(dir), 'queue.json'))).toBe(true)
    expect(readSettings(dir).judgeMerges).toBe(true)
    expect(factoryDir(dir)).toBe(folder(dir))
    /* The parts cache is the tree's now: not moved. */
    expect(existsSync(join(folder(dir), 'parts-known.json'))).toBe(false)
    expect(existsSync(join(folder(dir), 'moved.json'))).toBe(true)
    /* The old folder is kept as it was. */
    expect(readFileSync(join(flat, 'jobs', 'top-0001', 'spec.md'), 'utf8')).toBe('# top-0001\n')
  })

  test('once moved, with no tree from the host no job is read', () => {
    const dir = onTree(project('refusing'), SPACES)
    expect(listJobs(dir, at)).toEqual([])
    expect(existsSync(join(folder(dir), 'moved.json'))).toBe(true)
    expect(readJob(dir, null, 'some-0001').ok).toBe(false)
  })
})

describe('on the tree, the same at Root, depth 1 and depth 3', () => {
  const dir = onTree(project('spaces'), SPACES)
  for (const space of [[], ['auth'], ['auth', 'login', 'form']]) {
    test(`a job is kept in the space it was started in, read and written there: ${space.join('/') || 'Root'}`, () => {
      const id = `${space.at(-1) ?? 'root'}-00aa`
      const one = job(id, { space })
      expect(makeJobDir(dir, at, id, 0, one).ok).toBe(true)
      expect(writeJob(dir, at, one).ok).toBe(true)
      expect(jobDir(dir, at, id)).toBe(join(folder(dir, ...space), 'jobs', id))
      expect(existsSync(join(folder(dir, ...space), 'jobs', id, 'job.json'))).toBe(true)
      const read = readJob(dir, at, id)
      expect(read.ok && read.value?.place).toEqual({ space })
      /* Written again where it is, wherever its place now says. */
      expect(writeJob(dir, at, { ...one, place: null, title: 'renamed' }).ok).toBe(true)
      expect(JSON.parse(readFileSync(join(folder(dir, ...space), 'jobs', id, 'job.json'), 'utf8')).title).toBe('renamed')
      expect(listJobs(dir, at).some((each) => each.id === id)).toBe(true)
    })
  }

  test('settings are Root’s', () => {
    expect(writeSettings(dir, { ...readSettings(dir), judgeMerges: true }).ok).toBe(true)
    expect(existsSync(join(folder(dir), 'settings.json'))).toBe(true)
  })
})

describe('/factory next walks the subtree in tree order', () => {
  for (const [view, jobs, want] of [
    [[], [], ['auth', 'login', 'form']],
    [[], [job('a-0001', { space: ['auth', 'login', 'form'] })], ['billing']],
    [['auth'], [], ['auth', 'login', 'form']],
    [['auth', 'login', 'form'], [], ['auth', 'login', 'form']],
    [['auth', 'login', 'form'], [job('a-0001', { space: ['auth', 'login', 'form'] })], null],
    [['billing'], [job('b-0001', { epic: 'billing' })], null],
  ] as [string[], ReturnType<typeof job>[], string[] | null][]) {
    test(`under ${view.join('/') || 'Root'} with ${jobs.length} job(s): ${want?.join('/') ?? 'nothing'}`, () => {
      expect(firstOpen(at, nodeOf(at.tree, view)!, jobs)?.ids ?? null).toEqual(want)
    })
  }
})
