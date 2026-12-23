export const providerTimeout = 5_000

export async function withProviderDeadline<T>(run: (signal: AbortSignal) => Promise<T>, caller?: AbortSignal): Promise<T> {
  const controller = new AbortController()
  const signal = caller ? AbortSignal.any([caller, controller.signal]) : controller.signal
  signal.throwIfAborted()
  const timeout = setTimeout(() => controller.abort(new DOMException("Provider timed out", "TimeoutError")), providerTimeout)
  let onAbort: () => void
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason)
    signal.addEventListener("abort", onAbort, { once: true })
  })
  try {
    return await Promise.race([aborted, run(signal)])
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener("abort", onAbort!)
    controller.abort()
  }
}
