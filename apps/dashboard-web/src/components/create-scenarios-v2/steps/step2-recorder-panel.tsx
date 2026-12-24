'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import {
  startRecorderSession,
  fetchRecorderFrame,
  hitTestRecorder,
  actRecorder,
  stopRecorderSession,
  RECORDER_TO_STEP_ACTION,
  type RecorderFrame,
  type RecorderHitElement,
  type RecorderStepAction,
} from '@/features/create-scenarios-v2/services/recorder';

type PopupAction = {
  key: RecorderStepAction | 'assert_visible' | 'assert_text';
  label: string;
  needsValue?: boolean;
  isAssert?: boolean;
};

function actionsForElement(el: RecorderHitElement): PopupAction[] {
  const tag = el.tag.toLowerCase();
  const type = el.type.toLowerCase();
  const textLikeInput =
    tag === 'textarea' ||
    (tag === 'input' && !['checkbox', 'radio', 'submit', 'button', 'file', 'image', 'reset'].includes(type));

  const actions: PopupAction[] = [];
  if (textLikeInput) {
    actions.push({ key: 'fill', label: 'Isi Teks', needsValue: true });
    actions.push({ key: 'clear', label: 'Kosongkan' });
    actions.push({ key: 'press_key', label: 'Tekan Tombol', needsValue: true });
  } else if (tag === 'input' && (type === 'checkbox' || type === 'radio')) {
    actions.push({ key: 'check', label: 'Centang' });
    actions.push({ key: 'uncheck', label: 'Hapus Centang' });
    actions.push({ key: 'click', label: 'Klik' });
  } else if (tag === 'select') {
    actions.push({ key: 'select_option', label: 'Pilih Opsi', needsValue: true });
    actions.push({ key: 'click', label: 'Klik' });
  } else {
    actions.push({ key: 'click', label: 'Klik' });
    actions.push({ key: 'dblclick', label: 'Klik Ganda' });
    actions.push({ key: 'right_click', label: 'Klik Kanan' });
    actions.push({ key: 'hover', label: 'Hover' });
  }
  actions.push({ key: 'assert_visible', label: 'Assert Terlihat', isAssert: true });
  actions.push({ key: 'assert_text', label: 'Assert Teks', needsValue: true, isAssert: true });
  return actions;
}

type ActivePopup = {
  element: RecorderHitElement;
  imgX: number;
  imgY: number;
  actions: PopupAction[];
};

export default function Step2RecorderPanel({ onClose }: { onClose: () => void }) {
  const { projectId, targetUrl, authContextId, addRecordedStep, addPageStep, selectedSteps } =
    useCreateScenarioV2Store();

  const [sessionId, setSessionId] = useState('');
  const [frame, setFrame] = useState<RecorderFrame | null>(null);
  const [status, setStatus] = useState<'starting' | 'ready' | 'error'>('starting');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [popup, setPopup] = useState<ActivePopup | null>(null);
  const [valueInput, setValueInput] = useState('');
  const [recordedCount, setRecordedCount] = useState(0);
  const [navUrl, setNavUrl] = useState('');

  const imgRef = useRef<HTMLImageElement>(null);
  const sessionRef = useRef('');
  const busyRef = useRef(false);
  const popupRef = useRef(false);

  busyRef.current = busy;
  popupRef.current = Boolean(popup);

  // ── Start session on mount, stop on unmount ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await startRecorderSession({
          projectCode: projectId,
          targetUrl,
          authProfileId: authContextId || undefined,
        });
        if (cancelled) {
          void stopRecorderSession(result.sessionId).catch(() => undefined);
          return;
        }
        sessionRef.current = result.sessionId;
        setSessionId(result.sessionId);
        setFrame(result.frame);
        setStatus('ready');
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memulai Recorder.');
          setStatus('error');
        }
      }
    })();
    return () => {
      cancelled = true;
      if (sessionRef.current) {
        void stopRecorderSession(sessionRef.current).catch(() => undefined);
      }
    };
  }, [projectId, targetUrl, authContextId]);

  // ── Poll frames while idle (no popup, not busy) ──
  useEffect(() => {
    if (status !== 'ready') return;
    const timer = setInterval(async () => {
      if (busyRef.current || popupRef.current || !sessionRef.current) return;
      try {
        const next = await fetchRecorderFrame(sessionRef.current);
        setFrame(next);
      } catch {
        // Transient — next tick retries; a dead session surfaces on the next action.
      }
    }, 800);
    return () => clearInterval(timer);
  }, [status]);

  const handleImageClick = useCallback(
    async (event: React.MouseEvent<HTMLImageElement>) => {
      if (busy || !sessionRef.current || !frame) return;
      const img = imgRef.current;
      if (!img) return;
      const rect = img.getBoundingClientRect();
      const scaleX = frame.viewport.width / rect.width;
      const scaleY = frame.viewport.height / rect.height;
      const viewportX = (event.clientX - rect.left) * scaleX;
      const viewportY = (event.clientY - rect.top) * scaleY;

      setBusy(true);
      setError('');
      try {
        const element = await hitTestRecorder({
          sessionId: sessionRef.current,
          x: viewportX,
          y: viewportY,
        });
        setValueInput('');
        setPopup({
          element,
          imgX: event.clientX - rect.left,
          imgY: event.clientY - rect.top,
          actions: actionsForElement(element),
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal membaca elemen.');
      } finally {
        setBusy(false);
      }
    },
    [busy, frame]
  );

  const confirmAction = useCallback(
    async (action: PopupAction) => {
      if (!popup || !sessionRef.current) return;
      const value = action.needsValue ? valueInput.trim() : '';
      if (action.needsValue && !value) return;

      setBusy(true);
      setError('');
      try {
        if (action.isAssert) {
          // Assertion tidak dieksekusi di sesi live — cukup menambah langkah.
          addRecordedStep({
            outerHtml: popup.element.outerHtml,
            action: action.key,
            value: value || undefined,
          });
        } else {
          const liveAction = action.key as RecorderStepAction;
          const nextFrame = await actRecorder({
            sessionId: sessionRef.current,
            action: liveAction,
            selector: buildSelector(popup.element),
            value: value || undefined,
          });
          addRecordedStep({
            outerHtml: popup.element.outerHtml,
            action: RECORDER_TO_STEP_ACTION[action.key] || action.key,
            value: value || undefined,
          });
          setFrame(nextFrame);
        }
        setRecordedCount((c) => c + 1);
        setPopup(null);
        setValueInput('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Aksi gagal dijalankan.');
      } finally {
        setBusy(false);
      }
    },
    [popup, valueInput, addRecordedStep]
  );

  const driveToolbar = useCallback(async (action: RecorderStepAction, value: string) => {
    if (!sessionRef.current || busyRef.current) return;
    setBusy(true);
    setError('');
    try {
      const nextFrame = await actRecorder({ sessionId: sessionRef.current, action, value });
      setFrame(nextFrame);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Aksi gagal.');
    } finally {
      setBusy(false);
    }
  }, []);

  // F3: buka URL di sesi live DAN rekam sebagai langkah navigate_to (level halaman).
  const handleNavigate = useCallback(async () => {
    const url = navUrl.trim();
    if (!url || !sessionRef.current || busyRef.current) return;
    setBusy(true);
    setError('');
    try {
      const nextFrame = await actRecorder({ sessionId: sessionRef.current, action: 'navigate_to', value: url });
      addPageStep('navigate_to', url);
      setFrame(nextFrame);
      setRecordedCount((c) => c + 1);
      setNavUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Navigasi gagal.');
    } finally {
      setBusy(false);
    }
  }, [navUrl, addPageStep]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/95 p-4">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between rounded-xl bg-white px-5 py-3 shadow">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <span className="flex h-6 w-6 items-center justify-center rounded bg-[#e6ede6] text-[#5a8a5a]">🎬</span>
            Recorder Mode
            {status === 'ready' && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">LIVE</span>}
          </h2>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {frame?.url || targetUrl} · {recordedCount} langkah direkam sesi ini · {selectedSteps.length} total
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-slate-400 sm:inline">Klik elemen di layar untuk merekam aksi</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#5a8a5a] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#486f48]"
          >
            Selesai
          </button>
        </div>
      </div>

      {/* Toolbar */}
      {status === 'ready' && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-white/95 px-3 py-2 text-xs shadow">
          <span className="font-semibold text-slate-500">Navigasi:</span>
          <button type="button" disabled={busy} onClick={() => void driveToolbar('scroll', '600')} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40">Scroll ↓</button>
          <button type="button" disabled={busy} onClick={() => void driveToolbar('scroll', '-600')} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40">Scroll ↑</button>
          <span className="ml-2 font-semibold text-slate-500">Tombol:</span>
          {['Enter', 'Tab', 'Escape'].map((key) => (
            <button key={key} type="button" disabled={busy} onClick={() => void driveToolbar('press_key', key)} className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40">{key}</button>
          ))}
          <span className="mx-2 h-4 w-px bg-slate-200" />
          <span className="font-semibold text-slate-500">Buka URL:</span>
          <input
            type="text"
            value={navUrl}
            onChange={(e) => setNavUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleNavigate()}
            placeholder="https://... (direkam sbg langkah)"
            className="w-52 rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-[#486f48]"
          />
          <button type="button" disabled={busy || !navUrl.trim()} onClick={() => void handleNavigate()} className="rounded bg-[#5a8a5a] px-2 py-1 font-semibold text-white hover:bg-[#486f48] disabled:opacity-40">Buka</button>
          <span className="ml-auto text-[10px] text-slate-400">Scroll/tombol tidak direkam · Buka URL direkam</span>
        </div>
      )}

      {/* Viewport */}
      <div className="relative flex min-h-0 flex-1 items-start justify-center overflow-auto rounded-xl bg-slate-800 p-2">
        {status === 'starting' && (
          <div className="flex h-full items-center justify-center text-sm text-slate-300">
            <span className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-slate-500 border-t-white" />
            Menyiapkan browser live di worker...
          </div>
        )}
        {status === 'error' && (
          <div className="m-auto max-w-md rounded-xl border border-red-300 bg-red-50 p-6 text-center">
            <p className="text-sm font-semibold text-red-700">Recorder gagal dimulai</p>
            <p className="mt-2 text-xs text-red-600">{error}</p>
            <button type="button" onClick={onClose} className="mt-4 rounded-lg bg-slate-700 px-4 py-2 text-xs font-semibold text-white">Tutup</button>
          </div>
        )}
        {status === 'ready' && frame && (
          <div className="relative inline-block">
            <img
              ref={imgRef}
              src={`data:image/jpeg;base64,${frame.screenshotB64}`}
              alt="Halaman live"
              onClick={handleImageClick}
              className={`block max-w-full cursor-crosshair rounded shadow-lg ${busy ? 'opacity-70' : ''}`}
              draggable={false}
            />
            {busy && !popup && (
              <div className="absolute right-2 top-2 rounded-full bg-slate-900/80 px-3 py-1 text-[10px] font-semibold text-white">
                Memproses...
              </div>
            )}

            {/* Hit-test popup */}
            {popup && (
              <div
                className="absolute z-10 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-2xl"
                style={{
                  left: Math.min(popup.imgX, (imgRef.current?.clientWidth || 400) - 260),
                  top: Math.min(popup.imgY, (imgRef.current?.clientHeight || 400) - 20),
                }}
              >
                <div className="mb-2 border-b border-slate-100 pb-2">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-[#5a8a5a]">
                    &lt;{popup.element.tag}{popup.element.type ? ` type=${popup.element.type}` : ''}&gt;
                    {popup.element.climbed && <span className="ml-1 text-slate-400">(elemen interaktif terdekat)</span>}
                  </p>
                  {popup.element.text && (
                    <p className="mt-0.5 truncate text-xs text-slate-600">"{popup.element.text}"</p>
                  )}
                </div>
                {popup.actions.some((a) => a.needsValue) && (
                  <input
                    autoFocus
                    value={valueInput}
                    onChange={(e) => setValueInput(e.target.value)}
                    placeholder="Nilai (untuk isi/pilih/assert/tekan)"
                    className="mb-2 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs outline-none focus:border-[#486f48]"
                  />
                )}
                <div className="flex flex-wrap gap-1.5">
                  {popup.actions.map((action) => (
                    <button
                      key={action.key}
                      type="button"
                      disabled={busy || (action.needsValue && !valueInput.trim())}
                      onClick={() => void confirmAction(action)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                        action.isAssert
                          ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                          : 'bg-[#e6ede6] text-[#385938] hover:bg-[#d6e2d6]'
                      }`}
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => { setPopup(null); setValueInput(''); }}
                  className="mt-2 w-full rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50"
                >
                  Batal
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {error && status === 'ready' && (
        <div className="mt-2 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</div>
      )}
    </div>
  );
}

// Selector untuk mengeksekusi aksi di sesi live. Utamakan id/testid; jatuh ke
// name; terakhir teks. Selector final untuk kode dibangun ulang oleh analyzer
// di addRecordedStep — ini hanya untuk mendorong halaman live.
function buildSelector(el: RecorderHitElement): string {
  if (el.id) return `#${el.id}`;
  const testIdMatch = el.outerHtml.match(/data-testid=["']([^"']+)["']/);
  if (testIdMatch) return `[data-testid="${testIdMatch[1]}"]`;
  if (el.name) return `${el.tag}[name="${el.name}"]`;
  if (el.text) return `${el.tag}:has-text("${el.text.replace(/"/g, '\\"').slice(0, 40)}")`;
  return el.tag;
}
