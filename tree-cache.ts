import type { TreeAt } from './store.ts'

/**
 * The project's tree of spaces, asked of the host once and kept until the host says it changed (#625 in the host:
 * the board asked `spaces.tree` on every read, about twice a second while a job ran).
 *
 * The news is the host's: it announces `CONTENT_SPACES` in the page's `context.content` whenever anything
 * `spaces.tree` answers may have changed, and the page hands its stamp of that (`contentStamp`) to this server with
 * every read. A caller that names a stamp gets the kept tree while the stamp is the one it was read under, and a new
 * read when the stamp moved — never on a clock. A caller with no stamp to name (an agent's door, another module's
 * `work.status`, the skill's reports) asks the host, which answers from its store of the project without reading
 * anything.
 *
 * Nothing here runs unless somebody asks: no timer, no poll. Held in memory only.
 */

/** How the tree is read: `treeOf` (place.ts), the host's answer, or null when no host said. */
export type ReadTree = (root: string) => Promise<TreeAt | null>

export interface TreeCache {
  /** The tree for `root`; `stamp` is the page's `contentStamp` of `CONTENT_SPACES`, or absent when the caller has none. */
  get(root: string, stamp?: string | null): Promise<TreeAt | null>
  /** Forget what is kept (every project, or one). */
  forget(root?: string): void
}

export function treeCache(read: ReadTree): TreeCache {
  const kept = new Map<string, { at: TreeAt; stamp: string }>()
  return {
    async get(root, stamp = null) {
      const one = kept.get(root)
      /* A stamp names the host's revision: the same one is the same tree, however long ago it was read. */
      if (stamp !== null && one?.stamp === stamp) return one.at
      const at = await read(root).catch(() => null)
      /* Kept under the stamp it was asked under: what it read is at least that new. */
      if (stamp !== null && at !== null) kept.set(root, { at, stamp })
      return at
    },
    forget: (root) => {
      if (root === undefined) kept.clear()
      else kept.delete(root)
    },
  }
}
