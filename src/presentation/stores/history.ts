import type { HistoryEntry } from '@/application/session/journal'

// The journal types live in the application layer (shared with the
// multiplayer server); this module only keeps the browser persistence.
export {
  nowIso,
  snapshotHand,
  type HistoryEntry,
  type PlayerHandSnapshot,
} from '@/application/session/journal'

export const HISTORY_STORAGE_KEY = 'flip7:history-v1'

/** Read the journal from localStorage. Returns [] on miss or corruption. */
export function loadHistory(storage: Storage = window.localStorage): HistoryEntry[] {
  let raw: string | null
  try {
    raw = storage.getItem(HISTORY_STORAGE_KEY)
  } catch {
    return []
  }
  if (raw === null) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : []
  } catch {
    return []
  }
}

export function saveHistory(
  history: readonly HistoryEntry[],
  storage: Storage = window.localStorage,
): void {
  storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history))
}

export function clearHistory(storage: Storage = window.localStorage): void {
  storage.removeItem(HISTORY_STORAGE_KEY)
}
