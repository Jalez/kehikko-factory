import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { TICKET, answer, setHostResolve, setNeeds } from '../doors.ts'
import type { HostAsk } from '../rev/vision.ts'
import { UNSTAMPED_MS, treeCache } from '../tree-cache.ts'
import type { TreeAt } from '../store.ts'
import { scratchRepo, testNeeds } from './repo.ts'

/*
 * #625 (the host's issue): the board asked the host `spaces.tree` on every read — 256 asks in 120 s on a 400-space
 * project, about 640 ms of the host's thread each. The tree is asked once, and again only on the host's news.
 */

let repo: ReturnType<typeof scratchRepo>
let now = 0
const asked: string[] = []
/** A host that answers `spaces.tree` with an empty tree, counting each ask. */
const host: HostAsk = async (method) => {
  asked.push(method)
  return method === 'spaces.tree' ? { ok: true as const, data: { tree: [], holds: [] } as never } : { ok: false as const, why: 'not in this test' }
}
const treeAsks = () => asked.filter((one) => one === 'spaces.tree').length

beforeAll(() => {
  repo = scratchRepo()
  setHostResolve(async (folder) => (folder === repo.root ? { ok: true, path: folder } : { ok: false, reason: 'not-project', why: `${folder} is not a project open in Kehikot.` }))
})
afterAll(() => {
  setNeeds(null)
  setHostResolve(null)
  repo.done()
})

const q = (o: Record<string, string>) => new URLSearchParams(o)
const fresh = () => {
  asked.length = 0
  now = 0
  setNeeds(() => testNeeds([repo.root], { ask: host }), () => now)
}

describe('the tree of spaces is asked of the host once, and again only on its news', () => {
  test('the page reading twice a second for two minutes, nothing changed: one ask', async () => {
    fresh()
    for (let tick = 0; tick < 240; tick++) {
      const board = await answer('GET', '/api/jobs', q({ projectPath: repo.root, spaces: 'spaces * 100' }), null, TICKET)
      expect(board?.status).toBe(200)
      now += 500
    }
    expect(treeAsks()).toBeLessThanOrEqual(1)
  })

  test('the host’s news moves the page’s stamp: one more ask, then quiet again', async () => {
    fresh()
    await answer('GET', '/api/jobs', q({ projectPath: repo.root, spaces: 'spaces * 100' }), null, TICKET)
    for (let tick = 0; tick < 120; tick++) {
      await answer('GET', '/api/jobs', q({ projectPath: repo.root, spaces: 'spaces * 200' }), null, TICKET)
      now += 500
    }
    expect(treeAsks()).toBe(2)
  })

  test('callers with no stamp (another module’s work.status, the agent door): at most one ask a minute', async () => {
    fresh()
    for (let tick = 0; tick < 240; tick++) {
      await answer('GET', '/api/jobs', q({ ref: 'jalez/app#7', projectPath: repo.root }), null, null)
      await answer('POST', '/mcp', q({}), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'jobs', arguments: { project: repo.root } } }, null)
      now += 500
    }
    expect(treeAsks()).toBeLessThanOrEqual(Math.ceil((240 * 500) / UNSTAMPED_MS))
  })

  test('reads at the same moment share one ask', async () => {
    fresh()
    await Promise.all(Array.from({ length: 20 }, () => answer('GET', '/api/jobs', q({ projectPath: repo.root, spaces: 's' }), null, TICKET)))
    expect(treeAsks()).toBe(1)
  })
})

describe('treeCache', () => {
  const tree = (n: number): TreeAt => ({ tree: [{ id: `s${n}`, title: `s${n}`, children: [] } as never], holds: [] })

  test('a stamp keeps the tree however long; a new stamp reads again', async () => {
    let clock = 0
    let reads = 0
    const cache = treeCache(async () => tree(++reads), () => clock)
    expect(await cache.get('/p', 'a')).toEqual(tree(1))
    clock += 10 * UNSTAMPED_MS
    expect(await cache.get('/p', 'a')).toEqual(tree(1))
    expect(await cache.get('/p', 'b')).toEqual(tree(2))
    expect(reads).toBe(2)
  })

  test('no stamp: good for UNSTAMPED_MS, then read again', async () => {
    let clock = 0
    let reads = 0
    const cache = treeCache(async () => tree(++reads), () => clock)
    await cache.get('/p')
    clock += UNSTAMPED_MS - 1
    await cache.get('/p')
    expect(reads).toBe(1)
    clock += 1
    await cache.get('/p')
    expect(reads).toBe(2)
  })

  test('a stamp that moved while a read was out reads once more after it, never answered with the older tree', async () => {
    let reads = 0
    let release: (() => void) | null = null
    const cache = treeCache(
      () =>
        new Promise<TreeAt>((resolve) => {
          const n = ++reads
          release = () => resolve(tree(n))
        }),
    )
    const first = cache.get('/p', 'a')
    const second = cache.get('/p', 'b')
    release!()
    expect(await first).toEqual(tree(1))
    await Promise.resolve()
    await new Promise((settle) => setTimeout(settle, 0))
    release!()
    expect(await second).toEqual(tree(2))
    expect(reads).toBe(2)
  })

  test('no host: null, not kept against a stamp, and a throw is null too', async () => {
    let reads = 0
    const cache = treeCache(async () => {
      reads++
      if (reads === 1) throw new Error('down')
      return null
    })
    expect(await cache.get('/p', 'a')).toBeNull()
    expect(await cache.get('/p', 'a')).toBeNull()
    expect(reads).toBe(2)
  })

  test('projects are kept apart', async () => {
    let reads = 0
    const cache = treeCache(async () => tree(++reads))
    await cache.get('/p', 'a')
    await cache.get('/q', 'a')
    expect(reads).toBe(2)
  })
})
