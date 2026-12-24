'use client';

import { useEffect, useMemo, useState } from 'react';

import { ClockIcon, PlusIcon, TrashIcon, XIcon } from '@/components/common/icons';
import {
  createSuiteSchedule,
  deleteSuiteSchedule,
  fetchSuiteSchedules,
  updateSuiteSchedule,
} from '@/features/test-suites/services/test-suites-service';
import type { SuiteSchedule, SuiteScheduleInput } from '@/features/test-suites/types';

type EnvironmentOption = { value: string; label: string };

type TestSuiteSchedulesPanelProps = {
  suiteId: string;
  suiteActive: boolean;
  environments: EnvironmentOption[];
  defaultEnvironment: string;
};

// Weekday numbering matches Date.getUTCDay(): 0=Sunday..6=Saturday.
const WEEKDAY_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
// Display order Monday..Sunday to match Indonesian week convention.
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];
const MAX_SKIP_DATES = 60;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatTime(hour: number, minute: number): string {
  return `${pad2(hour)}:${pad2(minute)} WIB`;
}

function formatSkipDate(value: string): string {
  const [y, m, d] = value.split('-').map((part) => Number.parseInt(part, 10));
  if (!y || !m || !d) return value;
  return `${d} ${MONTH_SHORT[m - 1] ?? m} ${y}`;
}

function formatNextRun(value: string | null): string {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '-';
  return parsed.toLocaleString('id-ID', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Effective run days = (runWeekdays or every day) minus skipWeekdays. */
function effectiveRunDays(runWeekdays: number[], skipWeekdays: number[]): number[] {
  const base = runWeekdays.length > 0 ? runWeekdays : [0, 1, 2, 3, 4, 5, 6];
  const skip = new Set(skipWeekdays);
  return base.filter((day) => !skip.has(day));
}

function toggleDay(list: number[], day: number): number[] {
  return list.includes(day)
    ? list.filter((d) => d !== day)
    : [...list, day].sort((a, b) => a - b);
}

function describeCadence(schedule: SuiteSchedule): string {
  const runDays = effectiveRunDays(schedule.runWeekdays, schedule.skipWeekdays);
  const time = formatTime(schedule.hour, schedule.minute);
  const base =
    runDays.length >= 7
      ? `Setiap hari, ${time}`
      : `${WEEKDAY_ORDER.filter((d) => runDays.includes(d)).map((d) => WEEKDAY_SHORT[d]).join(', ')} · ${time}`;
  return schedule.skipDates.length > 0
    ? `${base} · libur ${schedule.skipDates.length} tanggal`
    : base;
}

const EMPTY_FORM = (defaultEnvironment: string): SuiteScheduleInput => ({
  scheduleName: '',
  hour: 8,
  minute: 0,
  runWeekdays: [], // empty = every day
  skipWeekdays: [],
  skipDates: [],
  environmentCode: defaultEnvironment,
  isActive: true,
  notifyOnFailure: false,
  notifyEmails: [],
});

export function TestSuiteSchedulesPanel({
  suiteId,
  suiteActive,
  environments,
  defaultEnvironment,
}: TestSuiteSchedulesPanelProps) {
  const [schedules, setSchedules] = useState<SuiteSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SuiteScheduleInput>(() => EMPTY_FORM(defaultEnvironment));
  const [newSkipDate, setNewSkipDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError('');
      const result = await fetchSuiteSchedules(suiteId);
      if (cancelled) return;
      if (!result.success) {
        setLoadError(result.error || 'Gagal memuat jadwal.');
        setSchedules([]);
      } else {
        setSchedules(result.schedules);
      }
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [suiteId]);

  const activeCount = useMemo(() => schedules.filter((s) => s.isActive).length, [schedules]);
  const effectiveDays = useMemo(
    () => effectiveRunDays(form.runWeekdays, form.skipWeekdays),
    [form.runWeekdays, form.skipWeekdays]
  );

  function resetForm() {
    setForm(EMPTY_FORM(defaultEnvironment));
    setNewSkipDate('');
    setEditingId(null);
    setFormOpen(false);
  }

  function openCreate() {
    setActionError('');
    setActionMessage('');
    setForm(EMPTY_FORM(defaultEnvironment));
    setNewSkipDate('');
    setEditingId(null);
    setFormOpen(true);
  }

  function openEdit(schedule: SuiteSchedule) {
    setActionError('');
    setActionMessage('');
    setForm({
      scheduleName: schedule.scheduleName,
      hour: schedule.hour,
      minute: schedule.minute,
      runWeekdays: [...schedule.runWeekdays],
      skipWeekdays: [...schedule.skipWeekdays],
      skipDates: [...schedule.skipDates],
      environmentCode: schedule.environmentCode || defaultEnvironment,
      isActive: schedule.isActive,
      notifyOnFailure: schedule.notifyOnFailure,
      notifyEmails: [...schedule.notifyEmails],
    });
    setNewSkipDate('');
    setEditingId(schedule.id);
    setFormOpen(true);
  }

  function addSkipDate() {
    const value = newSkipDate.trim();
    if (!DATE_RE.test(value)) {
      setActionError('Pilih tanggal yang valid.');
      return;
    }
    setActionError('');
    setForm((f) => {
      if (f.skipDates.includes(value) || f.skipDates.length >= MAX_SKIP_DATES) return f;
      return { ...f, skipDates: [...f.skipDates, value].sort() };
    });
    setNewSkipDate('');
  }

  function removeSkipDate(value: string) {
    setForm((f) => ({ ...f, skipDates: f.skipDates.filter((d) => d !== value) }));
  }

  async function handleSubmit() {
    if (!form.scheduleName.trim()) {
      setActionError('Nama jadwal wajib diisi.');
      return;
    }
    if (effectiveDays.length === 0) {
      setActionError('Semua hari dikecualikan — sisakan minimal satu hari untuk dijalankan.');
      return;
    }
    setSaving(true);
    setActionError('');
    setActionMessage('');

    const result = editingId
      ? await updateSuiteSchedule(suiteId, editingId, form)
      : await createSuiteSchedule(suiteId, form);

    setSaving(false);

    if (!result.success || !result.schedule) {
      setActionError(result.error || 'Gagal menyimpan jadwal.');
      return;
    }

    setSchedules((prev) => {
      const next = prev.filter((s) => s.id !== result.schedule!.id);
      return [result.schedule!, ...next];
    });
    setActionMessage(editingId ? 'Jadwal berhasil diperbarui.' : 'Jadwal berhasil dibuat.');
    resetForm();
  }

  async function handleToggle(schedule: SuiteSchedule) {
    setBusyId(schedule.id);
    setActionError('');
    setActionMessage('');
    const result = await updateSuiteSchedule(suiteId, schedule.id, {
      scheduleName: schedule.scheduleName,
      hour: schedule.hour,
      minute: schedule.minute,
      runWeekdays: schedule.runWeekdays,
      skipWeekdays: schedule.skipWeekdays,
      skipDates: schedule.skipDates,
      environmentCode: schedule.environmentCode,
      isActive: !schedule.isActive,
      notifyOnFailure: schedule.notifyOnFailure,
      notifyEmails: schedule.notifyEmails,
    });
    setBusyId(null);
    if (!result.success || !result.schedule) {
      setActionError(result.error || 'Gagal mengubah status jadwal.');
      return;
    }
    setSchedules((prev) => prev.map((s) => (s.id === result.schedule!.id ? result.schedule! : s)));
  }

  async function handleDelete(schedule: SuiteSchedule) {
    setBusyId(schedule.id);
    setActionError('');
    setActionMessage('');
    const result = await deleteSuiteSchedule(suiteId, schedule.id);
    setBusyId(null);
    if (!result.success) {
      setActionError(result.error || 'Gagal menghapus jadwal.');
      return;
    }
    setSchedules((prev) => prev.filter((s) => s.id !== schedule.id));
    setActionMessage('Jadwal dihapus.');
  }

  function renderDayChips(
    selected: number[],
    onToggle: (day: number) => void,
    tone: 'run' | 'skip'
  ) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {WEEKDAY_ORDER.map((day) => {
          const active = selected.includes(day);
          const activeClass =
            tone === 'skip'
              ? 'border-[var(--qa-rose-soft)] bg-[var(--qa-rose-soft)] text-[var(--qa-rose-deep)]'
              : 'border-[var(--qa-primary)] bg-[var(--qa-primary)] text-[var(--qa-white)]';
          return (
            <button
              key={day}
              type="button"
              onClick={() => onToggle(day)}
              aria-pressed={active}
              className={`rounded-[8px] border px-2.5 py-1 text-xs font-medium transition-colors ${
                active
                  ? activeClass
                  : 'border-[var(--qa-sage-200)] bg-[var(--qa-white)] text-[var(--qa-text-sub)] hover:bg-[var(--qa-sage-50)]'
              }`}
            >
              {WEEKDAY_SHORT[day]}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="qa-test-suites-schedule-box rounded-[14px] border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClockIcon className="h-4 w-4 text-[var(--qa-text-sub)]" />
          <span className="text-sm font-semibold text-[var(--qa-text)]">Jadwal otomatis</span>
          {schedules.length > 0 ? (
            <span className="qa-admin-pill is-sky inline-flex px-1.5 py-0.5 text-[10px]">
              {activeCount} aktif / {schedules.length}
            </span>
          ) : null}
        </div>
        {suiteActive ? (
          <button
            type="button"
            onClick={formOpen ? resetForm : openCreate}
            className="qa-history-secondary-btn inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-semibold"
          >
            {formOpen ? <XIcon className="h-3.5 w-3.5" /> : <PlusIcon className="h-3.5 w-3.5" />}
            {formOpen ? 'Tutup' : 'Tambah jadwal'}
          </button>
        ) : null}
      </div>

      <p className="mt-1 text-xs text-[var(--qa-text-light)]">
        Jalankan daftar test ini secara berulang (mis. regression harian). Waktu dalam WIB.
      </p>

      {actionError ? (
        <div className="qa-run-inline-alert is-error mt-2 text-xs">{actionError}</div>
      ) : null}
      {actionMessage ? (
        <div className="qa-run-inline-alert is-warning mt-2 text-xs">{actionMessage}</div>
      ) : null}

      {formOpen ? (
        <div className="mt-3 space-y-3 rounded-[12px] bg-[var(--qa-sage-50)] p-3">
          <label className="qa-test-suites-field">
            <span>Nama jadwal</span>
            <input
              type="text"
              value={form.scheduleName}
              maxLength={120}
              onChange={(e) => setForm((f) => ({ ...f, scheduleName: e.target.value }))}
              placeholder="mis. Regression harian pagi"
              className="qa-history-select"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="qa-test-suites-field">
              <span>Jam (0-23)</span>
              <input
                type="number"
                min={0}
                max={23}
                value={form.hour}
                onChange={(e) =>
                  setForm((f) => ({ ...f, hour: Math.min(23, Math.max(0, Number(e.target.value) || 0)) }))
                }
                className="qa-history-select"
              />
            </label>
            <label className="qa-test-suites-field">
              <span>Menit (0-59)</span>
              <input
                type="number"
                min={0}
                max={59}
                value={form.minute}
                onChange={(e) =>
                  setForm((f) => ({ ...f, minute: Math.min(59, Math.max(0, Number(e.target.value) || 0)) }))
                }
                className="qa-history-select"
              />
            </label>
          </div>

          <div className="qa-test-suites-field">
            <span>
              Jalankan pada hari{' '}
              <em className="not-italic text-[var(--qa-text-light)]">(kosong = setiap hari)</em>
            </span>
            {renderDayChips(
              form.runWeekdays,
              (day) => setForm((f) => ({ ...f, runWeekdays: toggleDay(f.runWeekdays, day) })),
              'run'
            )}
          </div>

          <div className="qa-test-suites-field">
            <span>
              Kecualikan hari{' '}
              <em className="not-italic text-[var(--qa-text-light)]">(tidak dijalankan)</em>
            </span>
            {renderDayChips(
              form.skipWeekdays,
              (day) => setForm((f) => ({ ...f, skipWeekdays: toggleDay(f.skipWeekdays, day) })),
              'skip'
            )}
          </div>

          <div className="qa-test-suites-field">
            <span>
              Kecualikan tanggal libur{' '}
              <em className="not-italic text-[var(--qa-text-light)]">(opsional)</em>
            </span>
            <div className="flex gap-2">
              <input
                type="date"
                value={newSkipDate}
                onChange={(e) => setNewSkipDate(e.target.value)}
                className="qa-history-select flex-1"
              />
              <button
                type="button"
                onClick={addSkipDate}
                disabled={!newSkipDate || form.skipDates.length >= MAX_SKIP_DATES}
                className="qa-history-secondary-btn inline-flex items-center gap-1 rounded-[10px] px-3 py-2 text-xs font-semibold disabled:opacity-55"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                Tambah
              </button>
            </div>
            {form.skipDates.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {form.skipDates.map((date) => (
                  <span
                    key={date}
                    className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--qa-sage-200)] bg-[var(--qa-white)] px-2 py-1 text-xs text-[var(--qa-text-sub)]"
                  >
                    {formatSkipDate(date)}
                    <button
                      type="button"
                      onClick={() => removeSkipDate(date)}
                      aria-label={`Hapus tanggal ${date}`}
                      className="text-[var(--qa-rose-deep)]"
                    >
                      <XIcon className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <label className="qa-test-suites-field">
            <span>Lingkungan</span>
            <select
              className="qa-history-select"
              value={form.environmentCode}
              onChange={(e) => setForm((f) => ({ ...f, environmentCode: e.target.value }))}
            >
              {environments.map((env) => (
                <option key={env.value} value={env.value}>
                  {env.label}
                </option>
              ))}
            </select>
          </label>

          <p className="text-xs text-[var(--qa-text-light)]">
            {effectiveDays.length === 0
              ? 'Semua hari dikecualikan — jadwal tidak akan pernah berjalan.'
              : effectiveDays.length >= 7
                ? `Berjalan setiap hari pukul ${formatTime(form.hour, form.minute)}.`
                : `Berjalan setiap ${WEEKDAY_ORDER.filter((d) => effectiveDays.includes(d))
                    .map((d) => WEEKDAY_SHORT[d])
                    .join(', ')} pukul ${formatTime(form.hour, form.minute)}.`}
          </p>

          <label className="flex items-center gap-2 text-xs font-medium text-[var(--qa-text-sub)]">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
              className="h-4 w-4"
            />
            Aktifkan jadwal segera
          </label>

          {/* Email notification on failure */}
          <label className="flex items-center gap-2 text-xs font-medium text-[var(--qa-text-sub)]">
            <input
              type="checkbox"
              checked={form.notifyOnFailure}
              onChange={(e) => setForm((f) => ({ ...f, notifyOnFailure: e.target.checked }))}
              className="h-4 w-4"
            />
            📧 Kirim email jika jadwal GAGAL (ke Admin &amp; QA workspace)
          </label>
          {form.notifyOnFailure && (
            <div className="pl-6">
              <input
                type="text"
                value={form.notifyEmails.join(', ')}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    notifyEmails: e.target.value.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean),
                  }))
                }
                placeholder="email tambahan (opsional), pisahkan dengan koma"
                className="w-full rounded-[8px] border border-slate-300 px-2 py-1.5 text-xs outline-none focus:border-[#5a8a5a]"
              />
              <p className="mt-1 text-[11px] text-[var(--qa-text-sub)]">
                Admin &amp; QA workspace otomatis menerima email. Isi di sini untuk penerima tambahan (mis. lead/manajer di luar workspace).
              </p>
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={saving}
              className="qa-run-start-btn inline-flex flex-1 items-center justify-center gap-2 rounded-[10px] py-2 text-sm font-semibold disabled:opacity-60"
            >
              {saving ? <ClockIcon className="h-4 w-4 animate-spin" /> : null}
              {editingId ? 'Simpan perubahan' : 'Buat jadwal'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              disabled={saving}
              className="qa-history-secondary-btn rounded-[10px] px-3 py-2 text-sm font-medium"
            >
              Batal
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-3 space-y-2">
        {loading ? (
          <div className="text-xs text-[var(--qa-text-light)]">Memuat jadwal...</div>
        ) : loadError ? (
          <div className="qa-run-inline-alert is-error text-xs">{loadError}</div>
        ) : schedules.length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-[var(--qa-sage-100)] px-3 py-4 text-center text-xs text-[var(--qa-text-light)]">
            Belum ada jadwal. Tambahkan untuk menjalankan suite ini otomatis.
          </div>
        ) : (
          schedules.map((schedule) => (
            <div
              key={schedule.id}
              className={`flex items-center justify-between gap-2 rounded-[10px] border px-3 py-2.5 ${
                schedule.isActive
                  ? 'border-[var(--qa-sage-100)] bg-[var(--qa-white)]'
                  : 'border-[var(--qa-sage-100)] bg-[var(--qa-sage-50)] opacity-70'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-[var(--qa-text)]">
                    {schedule.scheduleName}
                  </span>
                  <span className={`qa-badge ${schedule.isActive ? 'qa-badge-green' : ''}`}>
                    {schedule.isActive ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-[var(--qa-text-light)]">
                  {describeCadence(schedule)} · {schedule.environmentCode}
                </div>
                <div className="mt-0.5 text-xs text-[var(--qa-text-light)]">
                  Berikutnya: {schedule.isActive ? formatNextRun(schedule.nextRunAt) : '-'}
                  {schedule.lastRunStatus ? ` · Terakhir: ${schedule.lastRunStatus}` : ''}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyId === schedule.id}
                  onClick={() => void handleToggle(schedule)}
                  className="qa-history-secondary-btn rounded-[10px] px-2.5 py-1.5 text-xs font-medium disabled:opacity-55"
                >
                  {schedule.isActive ? 'Jeda' : 'Aktifkan'}
                </button>
                <button
                  type="button"
                  disabled={busyId === schedule.id}
                  onClick={() => openEdit(schedule)}
                  className="qa-history-secondary-btn rounded-[10px] px-2.5 py-1.5 text-xs font-medium disabled:opacity-55"
                >
                  Ubah
                </button>
                <button
                  type="button"
                  disabled={busyId === schedule.id}
                  onClick={() => void handleDelete(schedule)}
                  className="inline-flex items-center rounded-[10px] border border-[var(--qa-rose-soft)] px-2 py-1.5 text-[var(--qa-rose-deep)] hover:bg-[var(--qa-rose-soft)] disabled:opacity-55"
                  aria-label="Hapus jadwal"
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
