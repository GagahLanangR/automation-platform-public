'use client';

import { useEffect } from 'react';

/**
 * Suppresses browser Event objects (e.g. Worker ErrorEvents, script onerror)
 * that reach window as unhandled errors or rejections.
 *
 * Next.js 15 dev overlay converts these to "[object Event]" because it does
 * String(event.error ?? event.reason) which returns "[object Event]" when the
 * value is a native Event rather than a real Error.
 *
 * This component registers capture-phase listeners that run BEFORE Next.js's
 * bubble-phase listeners, so it can call preventDefault() first.
 *
 * Sources addressed:
 *   - Monaco blob worker ErrorEvents propagating via Monaco's internal catch
 *   - Any other case where a native Event is used as a rejection/error value
 */
export function ClientErrorGuard() {
  useEffect(() => {
    function handleError(event: ErrorEvent) {
      // Worker ErrorEvents that weren't fully suppressed at the Worker level
      // have event.error === null and often event.filename starting with 'blob:'
      if (event.error === null || event.error === undefined) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      // If the thrown value is itself a native Event (not an Error), swallow it
      if (event.error instanceof Event && !(event.error instanceof Error)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }

    function handleUnhandledRejection(event: PromiseRejectionEvent) {
      // Monaco rejects internal promises with the worker ErrorEvent object
      if (event.reason instanceof Event && !(event.reason instanceof Error)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }

    // Capture phase (true) ensures we run before Next.js's bubble-phase handlers
    window.addEventListener('error', handleError, true);
    window.addEventListener('unhandledrejection', handleUnhandledRejection, true);

    return () => {
      window.removeEventListener('error', handleError, true);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection, true);
    };
  }, []);

  return null;
}
