import { placeOfSpace, sessionsPlaceOfResult } from 'kehikot-module-protocol'

import { askTheHost, type HostAsk } from './rev/vision.ts'
import type { JobPlace } from './job/shape.ts'
import type { TreeAt } from './store.ts'

/**
 * Where a job was started: the place the conversation is filed under, asked of the host by this
 * module's server (protocol 2.85.0, `sessions.placeOf` under `sessions:place`), which answers from the
 * records it already reads. No other module's file is read. A conversation filed under no place — or
 * no host, or a host too old to answer — is unplaced: never guessed from what is on screen.
 */

/**
 * The place the host says, read through the protocol's own schema: `space` (protocol 2.144.0: the whole path of ids
 * at any depth, `[]` for Root) when the host says one, which is what `/factory next` walks from; the epic, its parts
 * and the kehikko beside it. A host before 2.144.0 says no space, and the place is the epic and parts it says; with
 * no epic either it is unplaced (`placeOfSpace`), never taken for Root.
 */
export async function placeOfSession(root: string, session: string, ask: HostAsk = askTheHost): Promise<JobPlace | null> {
  if (!session) return null
  let asked: Awaited<ReturnType<HostAsk>>
  try {
    asked = await ask('sessions.placeOf', { session }, root)
  } catch {
    return null
  }
  if (!asked.ok) return null
  const read = sessionsPlaceOfResult.safeParse(asked.data)
  const said = read.success ? read.data.place : null
  if (!said || placeOfSpace(said) === null) return null
  const place: JobPlace = {}
  if (said.space) place.space = [...said.space]
  if (said.epic) place.epic = said.epic
  if (said.parts.length) place.parts = [...said.parts]
  if (said.kehikko) place.kehikko = said.kehikko
  return place
}

/**
 * The project's tree of spaces, as the host says it (`spaces.tree`, under `spaces:read`): where a job is kept on the
 * tree of spaces (`store.ts`) and what `/factory next` walks. Null when no host answers, or one too old to.
 */
export async function treeOf(root: string, ask: HostAsk = askTheHost): Promise<TreeAt | null> {
  try {
    const asked = await ask('spaces.tree', {}, root)
    return asked.ok ? { tree: asked.data.tree, holds: asked.data.holds ?? [] } : null
  } catch {
    return null
  }
}
