/** The folder tree's order and open state while a search is active: folders holding
 *  the best matches first, and every folder holding a match drawn open. */
import type { ChatFolder } from '../../types'
import { titleHoldsQuery } from './rows'
import type { Slot } from './types'

/** 0: the folder's name matched, or it holds a title-tier row; 1: it holds only
 *  rows the server found in their text. A folder holding no match has no entry. */
export type FolderSearchTier = 0 | 1

/**
 * Each folder's best match among *rows* (the rows the search keeps), counted over
 * its whole subtree, so a parent sorts by the best match anywhere under it and a
 * nested folder sorts by the same rule inside its parent. *nameMatchIds* is the
 * folder-name match set, subtrees included (`useSearchMatches`).
 */
export function folderSearchTiers(
  folders: readonly ChatFolder[],
  rows: readonly Slot[],
  folderOf: (slot: Slot) => string | undefined,
  text: string,
  nameMatchIds: ReadonlySet<string> | null,
): Map<string, FolderSearchTier> {
  const parentOf = new Map(folders.map(f => [f.id, f.parent_id || '']))
  const tiers = new Map<string, FolderSearchTier>()
  const raise = (start: string, tier: FolderSearchTier) => {
    // Cycle-guarded: folders.json is hand-editable and a parent_id loop must not hang.
    const seen = new Set<string>()
    for (let id = start; id && !seen.has(id); id = parentOf.get(id) ?? '') {
      seen.add(id)
      const had = tiers.get(id)
      if (had !== undefined && had <= tier) return
      tiers.set(id, tier)
    }
  }
  for (const id of nameMatchIds ?? []) raise(id, 0)
  for (const slot of rows) {
    const id = folderOf(slot)
    if (id) raise(id, titleHoldsQuery(slot, text) ? 0 : 1)
  }
  return tiers
}

/** *base* with folders holding a better match sorted ahead; ties, and folders
 *  holding no match, keep *base*'s order. */
export function searchTierComparator(
  base: (a: ChatFolder, b: ChatFolder) => number,
  tiers: ReadonlyMap<string, FolderSearchTier>,
): (a: ChatFolder, b: ChatFolder) => number {
  return (a, b) => (tiers.get(a.id) ?? 2) - (tiers.get(b.id) ?? 2) || base(a, b)
}
