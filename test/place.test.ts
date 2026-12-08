import { describe, expect, test } from 'bun:test'

import { placeOfSession } from '../place.ts'
import { spaceOfPlace, type TreeAt } from '../store.ts'
import type { HostAsk } from '../rev/vision.ts'

/** A host that answers `sessions.placeOf` with `place`, and records what it was asked. */
function host(place: unknown, asked: unknown[] = []): HostAsk {
  return async (method, params, project) => {
    asked.push([method, params, project])
    return method === 'sessions.placeOf' ? { ok: true as const, data: { place } as never } : { ok: false as const, why: 'no' }
  }
}

describe('where a conversation is placed, asked of the host (sessions.placeOf)', () => {
  test('the host’s place, asked about this project and this session', async () => {
    const asked: unknown[] = []
    expect(await placeOfSession('/p', 's-1', host({ epic: 'greetings', parts: ['a', 'b'], kehikko: 'k1' }, asked))).toEqual({ epic: 'greetings', parts: ['a', 'b'], kehikko: 'k1' })
    expect(asked).toEqual([['sessions.placeOf', { session: 's-1' }, '/p']])
  })

  test('no parts and no kehikko are left out', async () => {
    expect(await placeOfSession('/p', 's-1', host({ epic: 'greetings', parts: [], kehikko: null }))).toEqual({ epic: 'greetings' })
  })

  test('unplaced: no record, no epic, no session, no host, a host too old, or a throw', async () => {
    expect(await placeOfSession('/p', 's-1', host(null))).toBeNull()
    expect(await placeOfSession('/p', 's-1', host({ epic: null, parts: [], kehikko: 'k1' }))).toBeNull()
    expect(await placeOfSession('/p', '', host({ epic: 'greetings' }))).toBeNull()
    expect(await placeOfSession('/p', 's-1', async () => ({ ok: false as const, why: 'No Kehikot host answered.' }))).toBeNull()
    expect(await placeOfSession('/p', 's-1', async () => ({ ok: false as const, why: 'too old', declined: 'host-too-old' as const, since: '2.85.0' }))).toBeNull()
    expect(await placeOfSession('/p', 's-1', async () => { throw new Error('down') })).toBeNull()
  })

  test('with no host at all (the tests ask a port nothing listens on): unplaced', async () => {
    expect(await placeOfSession('/p', 's-1')).toBeNull()
  })
})

/* Protocol 2.144.0: the host says the space at any depth, Root included, and `next` walks from it. */
const AT: TreeAt = {
  tree: [{ id: 'auth', name: 'Auth', children: [{ id: 'login', name: 'Login', children: [{ id: 'form', name: 'Form', children: [] }] }] }],
  holds: [],
}

describe('the space the host says (protocol 2.144.0)', () => {
  for (const [label, space] of [['Root', []], ['depth 1', ['auth']], ['depth 3', ['auth', 'login', 'form']]] as [string, string[]][]) {
    test(`${label}: the place carries the space, and that is where next walks from`, async () => {
      const place = await placeOfSession('/p', 's-1', host({ epic: space[0] ?? null, parts: space[1] ? [space[1]] : [], kehikko: 'k1', space }))
      expect(place?.space).toEqual(space)
      expect(spaceOfPlace(AT, place)).toEqual(space)
    })
  }
})
