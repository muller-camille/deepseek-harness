/** Inline physical-key recording and revision-aware command editing. */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { ShortcutKeys, focusWithoutRing, observeComposition } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ShortcutBinding, ShortcutCommandId, ShortcutEdit, ShortcutRevision } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ReferenceInjected } from './Reference.tsx'
import { shortcutFailure, shortcutReadFailure } from './feedback.ts'
import css from './Reference.module.css'

type EditorInjected = ReferenceInjected
type EditorProps = InjectFace<EditorInjected> & PropsLocale<'shortcuts'> & {
  target: ShortcutCatalogEntry
  onClose(this: void): void
  onSaved(this: void): void
  onError(this: void, message: string): void
}

/**
 * Save a released physical combination against the configuration the user reviewed.
 * @param props - command, accepted snapshots, and storage/feedback callbacks.
 * @returns inline command controls; failures retain the draft and allow another recording.
 */
export function ShortcutEditor({ target, onClose, onSaved, onError, useCatalog, useConfig, useFixedCatalog,
  edit, describeBinding, platform, t }:
EditorProps) {
  const config = useConfig(value => value)
  const catalog = useCatalog(value => value)
  const fixed = useFixedCatalog(value => value)
  const [revision, setRevision] = useState<ShortcutRevision>(config.revision)
  const [candidate, setCandidate] = useState<ShortcutBinding | null>(null)
  const [captured, setCaptured] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [retry, setRetry] = useState<ShortcutBinding | null>(null)
  const descriptionId = useId()
  const recorder = useRef<HTMLButtonElement>(null)
  const mounted = useRef(true)
  const writing = useRef(false)
  /* v8 ignore next -- The effect installs reset before the recorder is enabled. */
  const restart = useRef(() => {})
  const targetId = target.id
  const stale = revision !== config.revision
  const report = (text: string): void => { setMessage(text); onError(text) }
  const save = async (operation: ShortcutEdit, reviewedRevision = revision): Promise<void> => {
    if (writing.current) return
    writing.current = true
    setBusy(true)
    const result = await edit(operation, reviewedRevision)
    if (!mounted.current) return
    writing.current = false
    setBusy(false)
    if (result.status === 'saved') onSaved()
    else { setRetry(operation.type === 'set' ? operation.binding : null); report(shortcutFailure(result, [...catalog, ...fixed], t)) }
  }
  const capture = (binding: ShortcutBinding, id: ShortcutCommandId): void => {
    setCandidate(binding); setCaptured(true); setRetry(null)
    const described = describeBinding(binding)
    const conflicts = described.conflicts.filter(value => value !== id)
      .map(value => [...catalog, ...fixed].find(row => row.id === value)?.label ?? value)
    if (described.issue !== null) {
      report(t(described.issue))
      return
    }
    if (conflicts.length > 0) { report(t('conflict', { commands: conflicts.join(', ') })); return }
    if (stale) { setRetry(binding); report(t('stale')); return }
    if (config.status !== 'ready') { report(config.status === 'loading' ? t('not-ready') : shortcutReadFailure(config, t)); return }
    void save({ type: 'set', id, binding })
  }
  const handlers = useRef({ capture, report, onClose })
  useLayoutEffect(() => { handlers.current = { capture, report, onClose } })
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    const composition = observeComposition(document)
    let pending: ShortcutBinding | null = null
    let dead = false
    const reset = (): void => { pending = null; dead = false }
    restart.current = reset
    const down = (event: KeyboardEvent): void => {
      if (composition.guards(event) || event.getModifierState('AltGraph')) return
      if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault(); event.stopPropagation()
        if (!event.repeat && !writing.current) handlers.current.onClose()
        return
      }
      const commandDeadKey = platform === 'macos' && document.activeElement === recorder.current
        && event.code === 'KeyN' && event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey
      if (event.key === 'Dead' && !commandDeadKey) { dead = true; return }
      if (dead) { dead = false; return }
      const modifiers = (['control', 'alt', 'shift', 'meta'] as const).filter(value => ({ control: event.ctrlKey,
        alt: event.altKey, shift: event.shiftKey, meta: event.metaKey })[value])
      const recordTab = (platform === 'macos' || platform === 'windows') && modifiers.length >= 3
      if (document.activeElement !== recorder.current || (event.key === 'Tab' && !recordTab)) return
      event.preventDefault(); event.stopPropagation()
      if (writing.current || event.repeat) return
      if (/^(Control|Alt|Shift|Meta)(Left|Right)$/u.test(event.code)) return
      try {
        pending = describeBinding({ code: event.code, modifiers }).binding
        setCandidate(pending); setCaptured(false); setMessage(''); setRetry(null)
      } catch (_error) { pending = null; handlers.current.report(t('unsupported-key')) }
    }
    const up = (event: KeyboardEvent): void => {
      const binding = pending !== null && (pending.code === event.code
        || pending.modifiers.some(modifier => modifier === event.code.replace(/(Left|Right)$/u, '').toLowerCase())) ? pending : null
      if (binding === null) return
      pending = null
      handlers.current.capture(binding, targetId)
    }
    document.addEventListener('keydown', down, true)
    document.addEventListener('keyup', up, true)
    window.addEventListener('blur', reset)
    return () => {
      composition.dispose()
      document.removeEventListener('keydown', down, true)
      document.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', reset)
    }
  }, [describeBinding, t, targetId, platform])
  useEffect(() => {
    // The recorder is an unconditional descendant attached before this effect.
    focusWithoutRing(recorder.current as HTMLButtonElement)
  }, [])
  const readonly = busy || stale || config.status !== 'ready'
  const review = stale && <div className={css.review}>
    <span>{t('stale')}</span><button type="button" className={css.inlineAction} disabled={busy}
      onClick={() => { setRevision(config.revision); setMessage('') }}>{t('review')}</button>
  </div>
  return <div className={css.inlineEditor} role="group" aria-label={target.label} data-shortcut-modal="shortcut-edit" aria-busy={busy}>
    <div className={css.inlineControls}>
      <button type="button" className={css.inlineAction} disabled={readonly} onClick={() => { void save({ type: 'reset', id: target.id }) }}>{t('reset')}</button>
      {target.binding !== null && <button type="button" className={css.inlineAction} disabled={readonly}
        onClick={() => { void save({ type: 'set', id: target.id, binding: null }) }}>{t('clear')}</button>}
      <button ref={recorder} type="button" className={clsx(css.recorder, message && css.invalid)} aria-disabled={busy}
        onBlur={() => { restart.current() }}
        aria-label={t('record')} aria-invalid={message !== ''} aria-describedby={descriptionId}
        onClick={() => { if (!writing.current) { restart.current(); setCaptured(false); setMessage(''); setRetry(null) } }}>
        {captured && message === '' ? <ShortcutKeys keys={describeBinding(candidate).keys} className={css.recorded} /> : t('record')}
      </button>
    </div>
    <span id={descriptionId} className={css.srOnly}>{message
      || t(platform === 'windows' ? 'windows-web-help' : platform === 'macos' ? 'macos-web-help' : 'web-help')}</span>
    {review}
    {retry !== null && !stale && <button type="button" className={css.inlineAction} disabled={readonly}
      onClick={() => { capture(retry, target.id) }}>{t('retry-save')}</button>}
  </div>
}
