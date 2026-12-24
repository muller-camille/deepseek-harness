/** Running indicator of the Chat status: an arc in the text color that turns while motion is allowed. */
import css from './ChatView.module.css'

/**
 * Render the decorative running indicator; the stylesheet turns it only without a reduced-motion or forced-colors
 * preference.
 * @returns the indicator.
 */
export function RunningIndicator() {
  return (
    <span className={css.runningIcon} aria-hidden="true">
      <svg className={css.runningSpinner} width="100%" height="100%" viewBox="0 0 16 16" fill="none">
        <path d="M8 2.5A5.5 5.5 0 1 1 2.5 8" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
      </svg>
    </span>
  )
}
