import type { AiTaskOptions } from '../types.js'

// Internal helpers shared by every API wrapper. Not re-exported from index.ts.

export const ABORTED = 'ABORTED'

export function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * True when a failure was caused by the caller aborting. Chrome rejects with an
 * `AbortError` DOMException, but we also trust `signal.aborted` in case the
 * browser surfaces the signal's `reason` (which can be any value) instead.
 */
export function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError'
}

/**
 * Translates our `onDownloadProgress` callback into the `monitor` option Chrome
 * expects on `create()`. `downloadprogress` events report `loaded` as a 0–1 fraction
 * (`total` is always 1), so we pass it through as-is.
 */
function buildMonitor(onDownloadProgress?: (progress: number) => void) {
  if (!onDownloadProgress) return undefined
  return (monitor: EventTarget) => {
    monitor.addEventListener('downloadprogress', (event) => {
      onDownloadProgress((event as ProgressEvent).loaded)
    })
  }
}

/**
 * Builds the `signal` / `monitor` entries every `create()` call accepts.
 * Keys are omitted entirely when unused so the options object stays minimal.
 */
export function buildCreateLifecycle(options?: AiTaskOptions) {
  const monitor = buildMonitor(options?.onDownloadProgress)
  return {
    ...(options?.signal !== undefined && { signal: options.signal }),
    ...(monitor !== undefined && { monitor }),
  }
}

/** Calls `destroy()` on a model instance if it has one. */
export function destroyModel(model: unknown): void {
  const destroy = (model as { destroy?: unknown } | undefined)?.destroy
  if (typeof destroy === 'function') destroy.call(model)
}
