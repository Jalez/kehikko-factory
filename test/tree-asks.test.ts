import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { TICKET, answer, setHostResolve, setNeeds } from '../doors.ts'
import type { HostAsk } from '../rev/vision.ts'
import { treeCache } from '../tree-cache.ts'
import type { TreeAt } from '../store.ts'
import { scratchRepo, testNeeds } from './repo.ts'

/*
 * #625 (the host's issue): the board asked the host `spaces.tree` on every read — 256 asks in 120 s on a 400-space
 * project, about 640 ms of the host's thread each. The tree is asked once, and again only on the host's news.
 */

let repo: ReturnType<typeof scratchRepo>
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
  setNeeds(() => testNeeds([repo.root], { ask: host }))
}

describe('the tree of spaces is asked of the host once, and again only on its news', () => {
  test('the page reading twice a second for two minutes, nothing changed: one ask', async () => {
    fresh()
    for (let tick = 0; tick < 240; tick++) {
      const board = await answer('GET', '/api/jobs', q({ projectPath: repo.root, spaces: 'spaces * 100' }), null, TICKET)
      expect(board?.status).toBe(200)
    }
    expect(treeAsks()).toBe(1)
  })

  test('the host’s news moves the page’s stamp: one more ask, then quiet again', async () => {
    fresh()
    await answer('GET', '/api/jobs', q({ projectPath: repo.root, spaces: 'spaces * 100' }), null, TICKET)
    for (let tick = 0; tick < 120; tick++) await answer('GET', '/api/jobs', q({ projectPath: repo.root, spaces: 'spaces * 200' }), null, TICKET)
    expect(treeAsks()).toBe(2)
  })

  test('a caller with no stamp (another module’s work.status, the agent door) asks the host each time', async () => {
    fresh()
    for (let tick = 0; tick < 3; tick++) await answer('GET', '/api/jobs', q({ ref: 'jalez/app#7', projectPath: repo.root }), null, null)
    expect(treeAsks()).toBe(3)
  })
})

describe('treeCache', () => {
  const tree = (n: number): TreeAt => ({ tree: [{ id: `s${n}`, title: `s${n}`, children: [] } as never], holds: [] })

  test('a stamp keeps the tree however long; a new stamp reads again', async () => {
    let reads = 0
    const cache = treeCache(async () => tree(++reads))
    expect(await cache.get('/p', 'a')).toEqual(tree(1))
    expect(await cache.get('/p', 'a')).toEqual(tree(1))
    expect(await cache.get('/p', 'b')).toEqual(tree(2))
    expect(reads).toBe(2)
  })

  test('no stamp: read each time, and the kept tree is left as it was', async () => {
    let reads = 0
    const cache = treeCache(async () => tree(++reads))
    await cache.get('/p', 'a')
    expect(await cache.get('/p')).toEqual(tree(2))
    expect(await cache.get('/p', 'a')).toEqual(tree(1))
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
