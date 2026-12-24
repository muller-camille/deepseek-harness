/** Browser command service, with one keyboard adapter per plugin lifetime. */
import { Service } from '@deepseek-ai/cordis'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { SyncedConfig, SyncedConfigRef } from '@deepseek-ai/dsh-client-config/types'
import type { ShortcutsConfig } from '../types.ts'
import { ShortcutRegistry } from './registry.ts'
import { detectPlatform, installKeyboard } from './dom.ts'
import { bindingIssue, initialShortcutConfig, normalizeBinding, overlappingBindings, presentBinding } from '../protocol.ts'
import type { ShortcutSaveResult } from '../protocol.ts'
import { webShortcutStorage } from './storage.ts'
import type { Shortcuts } from './types.ts'
import type { ShortcutFixedInput } from './types.ts'

export type { ShortcutCatalogEntry, ShortcutCommand, ShortcutContext, ShortcutGesture, Shortcuts } from './types.ts'
export type { ShortcutFixedInput, ShortcutFixedCommand, ShortcutFixedCatalogEntry } from './types.ts'
export type { ShortcutBinding, ShortcutCommandId, ShortcutPlatform } from '../protocol.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Window-local application commands and effective keycap catalog. */
    shortcuts: Shortcuts
  }
}

/** Double-Escape interval while the Host sends none; equals the Host schema default. */
const ABSENT_STOP_SEQUENCE_MS = 500

/** Cordis keyboard provider over the window's DOM keyboard and localStorage preferences. */
export default class ShortcutsService extends Service implements Shortcuts {
  static inject = ['locale']
  readonly platform: Shortcuts['platform']
  readonly catalog: Shortcuts['catalog']
  readonly config: Shortcuts['config']
  readonly fixedCatalog: Shortcuts['fixedCatalog']
  private readonly stopSequence: SyncedConfigRef<number | undefined>
  private readonly fixedListeners = new Set<(input: ShortcutFixedInput) => void>()
  private readonly adapter: ReturnType<typeof webShortcutStorage>
  private active = true
  private connected = false
  private readonly registry: ShortcutRegistry

  /**
   * @param ctx - plugin-owned Client context.
   * @param config - Host-synced sequence timing, read whenever `stopSequenceMs` is read.
   */
  constructor(ctx: Context, config: SyncedConfig<ShortcutsConfig>) {
    super(ctx, 'shortcuts')
    this.platform = detectPlatform(navigator)
    this.stopSequence = config.stopSequenceMs
    this.registry = new ShortcutRegistry(this.platform, initialShortcutConfig())
    this.catalog = this.registry.catalog
    this.config = this.registry.config
    this.fixedCatalog = this.registry.fixedCatalog
    const publish = (snapshot: ReturnType<Shortcuts['config']['getSnapshot']>): void => {
      if (this.active && this.connected && snapshot.sequence >= this.config.getSnapshot().sequence) this.registry.configure(snapshot)
    }
    const adapter = webShortcutStorage(window, this.platform, publish)
    this.adapter = adapter
    ctx.effect(() => () => { this.active = false; adapter.dispose() }, 'shortcuts: preferences')
    this.syncDefinitions()
    ctx.effect(() => {
      const off = installKeyboard(window, this.registry, (input) => { this.fixedInput(input) })
      return () => { off(); this.fixedListeners.clear() }
    }, 'shortcuts: keyboard')
    ctx.effect(() => ctx.locale.subscribe(() => { this.registry.refreshLabels() }), 'shortcuts: locale')
  }

  get stopSequenceMs(): number {
    return this.stopSequence.get() ?? ABSENT_STOP_SEQUENCE_MS
  }

  register(command: Parameters<Shortcuts['register']>[0]): () => void {
    const off = this.registry.register(command)
    this.syncDefinitions()
    return () => { off(); this.syncDefinitions() }
  }

  registerFixed(command: Parameters<Shortcuts['registerFixed']>[0]): () => void {
    const off = this.registry.registerFixed(command)
    this.syncDefinitions()
    return () => { off(); this.syncDefinitions() }
  }

  observeFixedInput(listener: (input: ShortcutFixedInput) => void): () => void {
    this.fixedListeners.add(listener)
    return () => { this.fixedListeners.delete(listener) }
  }

  private fixedInput(input: ShortcutFixedInput): void {
    let consumed = false
    for (const listener of [...this.fixedListeners]) {
      if (!this.fixedListeners.has(listener)) continue
      try {
        listener(input.type === 'reset' ? input : { ...input,
          gesture: { ...input.gesture, defaultPrevented: input.gesture.defaultPrevented || consumed },
          consume: () => { consumed = true; input.consume() } })
      } catch (error) {
        console.error('Fixed shortcut handler failed', error)
      }
    }
  }

  describeBinding(binding: Parameters<Shortcuts['describeBinding']>[0]): ReturnType<Shortcuts['describeBinding']> {
    const normalized = binding === null ? null : normalizeBinding(binding, this.platform)
    return { binding: normalized,
      keys: presentBinding(normalized, this.platform).keys,
      issue: normalized === null ? null : bindingIssue(normalized, this.platform),
      conflicts: normalized === null ? [] : [...this.catalog.getSnapshot().filter(row => row.binding !== null
        && overlappingBindings(row.binding, normalized)).map(row => row.id),
      ...this.fixedCatalog.getSnapshot().filter(row => row.bindings.some(binding => overlappingBindings(binding, normalized)))
        .map(row => row.id)] }
  }

  private syncDefinitions(): void {
    if (!this.active) return
    void this.adapter.get(this.registry.definitions()).then((snapshot) => {
      this.connected = true
      if (this.active && snapshot.sequence >= this.config.getSnapshot().sequence) this.registry.configure(snapshot)
    }, () => { this.failRead() })
  }

  private failRead(): void {
    if (this.active) this.registry.configure({ ...this.config.getSnapshot(), status: 'unreadable', error: 'read' })
  }

  /**
   * Persist one reviewed operation while retaining accepted bindings on failure.
   * @param args - edit and expected revision supplied by the editor.
   * @returns classified save outcome and accepted snapshot.
   */
  async edit(...args: Parameters<Shortcuts['edit']>): ReturnType<Shortcuts['edit']> {
    let result: ShortcutSaveResult
    try {
      result = await this.adapter.edit(...args)
    } catch (error) {
      if (this.active) console.error('Shortcut preference save failed', error)
      return { status: 'write-failed', snapshot: this.config.getSnapshot() }
    }
    if (this.active && result.snapshot.sequence >= this.config.getSnapshot().sequence) this.registry.configure(result.snapshot)
    return result
  }
}
