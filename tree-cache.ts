import type { TreeAt } from './store.ts'

/**
 * The project's tree of spaces, asked of the host once and kept until the host says it changed (#625 in the host:
 * the board asked `spaces.tree` on every read, about twice a second while a job ran, and each answer is the whole
 * tree, which on a 400-space project costs the host most of a second).
 *
 * The news is the host's: it announces `CONTENT_SPACES` in the page's `context.content` whenever anything
 * `spaces.tree` answers may have changed, and the page hands its stamp of that (`contentStamp`) to this server with
 * every read. One rule for every caller:
 *
 * - a caller that names a stamp gets the kept tree while the stamp is the one it was read under, and a new read
 *   when the stamp moved — never on a clock;
 * - a caller with no stamp to name (an agent's door, another module's `work.status`, the skill's reports) gets the
 *   kept tree while it is younger than `UNSTAMPED_MS`, so the most it can cost is one read per that long;
 * - one read per project at a time: whoever asks while a read is out waits for that read (single-flight), and a
 *   caller whose stamp moved while it was out reads once more after it, so a change is never answered with the tree
 *   from before it.
 *
 * Nothing here runs unless somebody asks: no timer, no poll. Held in memory only.
 */

/** How long a tree read for a caller with no stamp stays good for another caller with none. */
export const UNSTAMPED_MS = 60_000

/** How the tree is read: `treeOf` (place.ts), the host's answer, or null when no host said. */
export type ReadTree = (root: string) => Promise<TreeAt | null>

export interface TreeCache {
  /** The tree for `root`; `stamp` is the page's `contentStamp` of `CONTENT_SPACES`, or absent when the caller has none. */
  get(root: string, stamp?: string | null): Promise<TreeAt | null>
  /** Forget what is kept (every project, or one). */
  forget(root?: string): void
}

interface Kept {
  at: TreeAt | null
  /** The stamp the read was asked under; null for a caller that named none. */
  stamp: string | null
  readAt: number
}

interface Out {
  stamp: string | null
  read: Promise<TreeAt | null>
}

export function treeCache(read: ReadTree, now: () => number = Date.now): TreeCache {
  const kept = new Map<string, Kept>()
  const out = new Map<string, Out>()

  const good = (one: Kept | undefined, stamp: string | null): boolean => {
    if (!one) return false
    /* A stamp names the host's revision: the same one is the same tree, however long ago it was read. */
    if (stamp !== null && one.at !== null && one.stamp === stamp) return true
    /* No stamp to go by (or no tree said yet): good for a while, never for ever. */
    return stamp === null && now() - one.readAt < UNSTAMPED_MS
  }

  const start = (root: string, stamp: string | null): Promise<TreeAt | null> => {
    const reading = read(root)
      .catch(() => null)
      .then((at) => {
        const before = kept.get(root)
        /* A caller with no stamp does not wipe the revision a page named: the tree it read is at least that new. */
        kept.set(root, { at, stamp: stamp ?? (at !== null ? (before?.stamp ?? null) : null), readAt: now() })
        return at
      })
      .finally(() => {
        if (out.get(root)?.read === reading) out.delete(root)
      })
    out.set(root, { stamp, read: reading })
    return reading
  }

  const get = async (root: string, stamp: string | null = null): Promise<TreeAt | null> => {
    const reading = out.get(root)
    if (reading) {
      const at = await reading.read
      /* The read that was out answers a caller with no stamp, or one whose stamp it was asked under. */
      if (stamp === null || reading.stamp === stamp) return at
      return get(root, stamp)
    }
    const one = kept.get(root)
    if (good(one, stamp)) return one!.at
    return start(root, stamp)
  }

  return {
    get,
    forget: (root) => {
      if (root === undefined) kept.clear()
      else kept.delete(root)
    },
  }
}
