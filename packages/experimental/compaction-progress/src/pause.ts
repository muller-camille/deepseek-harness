/** Abortable wait shared by the Host poller and the browser source. */

/**
 * Wait, or stop waiting early when the signal aborts.
 * @param ms - how long to wait.
 * @param signal - ends the wait early; the promise then resolves too.
 * @returns a promise that resolves, never rejects, after the wait or the abort.
 */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once: true })
  })
}
