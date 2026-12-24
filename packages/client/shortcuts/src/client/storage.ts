/** Browser preference adapter over localStorage and same-origin external updates. */
import { ShortcutPersistence } from '../protocol.ts'
import type { ShortcutConfigSnapshot, ShortcutDefinition, ShortcutPlatform, ShortcutPreferences } from '../protocol.ts'

/** Browser-profile and origin-local preference key. */
export const SHORTCUT_STORAGE_KEY = 'dsh.keybindings.v1'

/**
 * Connect localStorage and same-origin external updates to the shared transaction coordinator.
 * @param window - owning browser window.
 * @param platform - visiting device platform.
 * @param publish - accepts complete configuration snapshots.
 * @returns adapter and lifecycle disposal.
 */
export function webShortcutStorage(window: Window, platform: ShortcutPlatform,
  publish: (snapshot: ShortcutConfigSnapshot) => void): ShortcutPreferences & { dispose(): void } {
  const persistence = new ShortcutPersistence({
    read: () => window.localStorage.getItem(SHORTCUT_STORAGE_KEY),
    write: (raw) => { window.localStorage.setItem(SHORTCUT_STORAGE_KEY, raw) },
  }, platform, true, publish)
  const changed = (event: StorageEvent): void => {
    if (event.key === null || event.key === SHORTCUT_STORAGE_KEY) void persistence.readCurrent()
  }
  window.addEventListener('storage', changed)
  return {
    get: (definitions: readonly ShortcutDefinition[]) => { persistence.setDefinitions(definitions); return persistence.readCurrent() },
    edit: (edit, revision) => persistence.edit(edit, revision),
    dispose: () => { window.removeEventListener('storage', changed); persistence.dispose() },
  }
}
