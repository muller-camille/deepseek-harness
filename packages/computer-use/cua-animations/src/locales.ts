/**
 * English copy for the Computer Use window border hint pill.
 *
 * @module @deepseek-ai/dsh-cua-animations/locales
 */

/** Status strings displayed in the bottom-rim window hint pill. */
export interface HintCopy {
  /** Default text shown while an agent actively keeps the window border lit. */
  readonly automating: string
  /** Compact text shown on narrower windows while an agent actively keeps the window border lit. */
  readonly automatingShort: string
  /** Unified text shown while an agent is blocked on a wait (`agent/paused`). */
  readonly paused: string
  /** Compact text shown on narrower windows while an agent is blocked on a wait (`agent/paused`). */
  readonly pausedShort: string
}

/** Hint copy sent to the animator, which carries no built-in copy. */
export const HINT_COPY: HintCopy = {
  automating: 'DeepSeek Harness is operating',
  automatingShort: 'Operating',
  paused: 'DeepSeek Harness is paused',
  pausedShort: 'Paused',
}
