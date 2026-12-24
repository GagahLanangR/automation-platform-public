'use client';

import { useEffect, useRef } from 'react';

interface UseVisibleIntervalOptions {
  /**
   * Panggil callback sekali segera saat tab kembali terlihat (default: true).
   * Berguna agar data langsung fresh begitu user membuka lagi tab-nya.
   */
  runOnResume?: boolean;
}

/**
 * Menjalankan `callback` pada interval `delayMs`, tetapi otomatis berhenti saat
 * tab browser tidak terlihat (di-minimize atau user pindah tab) dan lanjut lagi
 * saat tab kembali aktif.
 *
 * Tujuannya menghemat invocation API yang sia-sia saat dashboard dibiarkan
 * terbuka tanpa dilihat — ini menurunkan Vercel Active CPU / jumlah request.
 *
 * @param callback Fungsi yang dipanggil tiap tick. Tidak dipanggil saat tab hidden.
 * @param delayMs  Interval dalam ms. Beri `null` untuk menonaktifkan polling.
 */
export function useVisibleInterval(
  callback: () => void,
  delayMs: number | null,
  options?: UseVisibleIntervalOptions,
): void {
  const savedCallback = useRef(callback);
  const runOnResume = options?.runOnResume ?? true;

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (delayMs == null) return undefined;
    if (typeof document === 'undefined') return undefined;

    let timer: ReturnType<typeof setInterval> | null = null;

    const tick = () => savedCallback.current();

    const start = () => {
      if (timer != null) return;
      timer = setInterval(tick, delayMs);
    };

    const stop = () => {
      if (timer != null) {
        clearInterval(timer);
        timer = null;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (runOnResume) tick();
        start();
      } else {
        stop();
      }
    };

    // Mulai hanya jika tab sedang terlihat saat mount.
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      stop();
    };
  }, [delayMs, runOnResume]);
}
