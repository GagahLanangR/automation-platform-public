'use client';

import type { FileEditorFileKind } from '@/components/create-scenarios/file-editor-utils';
import type { EditMiniAssistAction } from '@/features/create-scenarios/services/create-scenarios-service.types';
import { MINI_AI_ASSIST_DESCRIPTION } from '@/components/create-scenarios/edit-existing-file-copy';
import { EDITOR_HELPER_LABELS } from '@/components/create-scenarios/create-scenarios-product-copy';
import styles from '@/components/create-scenarios/file-editor-mini-assist.module.css';

type FileEditorMiniAiPanelProps = {
  action: EditMiniAssistAction;
  instruction: string;
  selectionPreview: string;
  fileKind: FileEditorFileKind;
  hasSelection: boolean;
  runState: 'idle' | 'loading' | 'success' | 'error';
  runError: string;
  onActionChange: (action: EditMiniAssistAction) => void;
  onInstructionChange: (value: string) => void;
  onRun: () => void;
};

const ACTION_OPTIONS: Array<{
  key: EditMiniAssistAction;
  label: string;
  hint: string;
  placeholder: string;
  usageTip: string;
  whenToUse: string;
}> = [
  {
    key: 'explain_selection',
    label: 'Jelaskan bagian yang dipilih',
    hint: 'Ringkas maksud kode terpilih.',
    placeholder: 'Contoh: jelaskan fungsi blok ini dan potensi risikonya.',
    usageTip: 'Paling efektif jika Anda memilih blok kode dulu di editor.',
    whenToUse: 'Gunakan saat ingin memahami kode existing sebelum mengubahnya.',
  },
  {
    key: 'improve_code',
    label: 'Rapikan kode',
    hint: 'Refactor kecil yang aman.',
    placeholder: 'Contoh: rapikan locator login supaya lebih stabil.',
    usageTip: 'Pilih blok kode agar perbaikan fokus ke bagian yang ingin dirapikan.',
    whenToUse: 'Gunakan saat ingin merapikan kode tanpa rewrite file penuh.',
  },
  {
    key: 'ask_anything',
    label: 'Tanya AI',
    hint: 'Instruksi bebas untuk file aktif, tetap aman dan perlu review sebelum diterapkan.',
    placeholder: 'Contoh: buat method POM untuk tombol Submit ke Editor lalu pakai selector paling stabil.',
    usageTip: 'Tulis instruksi bebas. Bantuan cepat akan memilih mode paling cocok untuk file aktif.',
    whenToUse: 'Gunakan saat kebutuhan Anda tidak pas dengan pilihan yang tersedia, misalnya minta method POM, contoh pytest, selector, atau penjelasan dalam satu instruksi.',
  },
  {
    key: 'suggest_selectors',
    label: 'Sarankan selector',
    hint: 'Prioritas locator Python Playwright berbasis DOM snippet.',
    placeholder: 'Contoh: prioritas selector untuk form login dan tombol submit.',
    usageTip: 'Pastikan Bantuan selector halaman terisi HTML target agar hasil selector lebih akurat.',
    whenToUse: 'Gunakan saat Anda butuh kandidat locator yang lebih stabil.',
  },
  {
    key: 'generate_test_snippet',
    label: 'Buat contoh langkah test',
    hint: 'Template pytest cepat.',
    placeholder: 'Contoh: buat smoke test login sukses dengan 2 field runtime.',
    usageTip: 'Jika sedang edit file page, gunakan hasil ini sebagai snippet untuk file test dan tetap panggil POM jika flow reusable.',
    whenToUse: 'Gunakan saat Anda butuh draft test cepat sebagai baseline pytest.',
  },
  {
    key: 'generate_page_method',
    label: 'Buat method page',
    hint: 'Template method page object.',
    placeholder: 'Contoh: ubah snippet ini jadi method page object yang valid.',
    usageTip: 'Pilih snippet Playwright dulu agar method Python Page Object yang dihasilkan lebih relevan.',
    whenToUse: 'Gunakan saat ingin mengubah langkah Playwright menjadi method POM reusable.',
  },
];

function buildQuickAssistContextGuidance(input: {
  action: EditMiniAssistAction;
  fileKind: FileEditorFileKind;
  hasSelection: boolean;
}): {
  summary: string;
  recommendation: string;
  emphasis: string;
} {
  const fileLabel =
    input.fileKind === 'pages'
      ? 'page object'
      : input.fileKind === 'tests'
        ? 'test file'
        : input.fileKind === 'conftest.py'
          ? 'project config'
          : input.fileKind === 'other'
            ? 'Python file'
            : 'file aktif';

  if (!input.hasSelection) {
    if (
      input.action === 'explain_selection' ||
      input.action === 'improve_code' ||
      input.action === 'generate_page_method'
    ) {
      return {
        summary: `Saat ini Anda sedang di ${fileLabel} tanpa teks yang dipilih.`,
        recommendation: 'Pilih blok kode dulu agar hasil Bantuan cepat lebih fokus dan lebih mudah diganti.',
        emphasis: 'Paling baik dengan teks terpilih',
      };
    }
  }

  if (input.action === 'ask_anything') {
    return {
      summary: `Mode bebas aktif untuk ${fileLabel}.`,
      recommendation: 'Tulis permintaan seperti ke pair programmer. Hasil tetap masuk Saran perubahan dan tidak diterapkan otomatis.',
      emphasis: 'Instruksi bebas',
    };
  }

  if (input.fileKind === 'pages' && input.action === 'generate_test_snippet') {
    return {
      summary: 'Aksi ini tetap bisa dipakai dari file page object.',
      recommendation: 'Hasil paling aman biasanya disalin lalu ditempel ke file test, bukan langsung disisipkan ke file page.',
      emphasis: 'Paling cocok untuk test',
    };
  }

  if (input.fileKind === 'tests' && input.action === 'generate_page_method') {
    return {
      summary: 'Aksi ini lebih cocok untuk file di folder pages/.',
      recommendation: 'Jika ingin membuat method reusable, gunakan hasilnya sebagai referensi lalu pindahkan ke page object.',
      emphasis: 'Paling cocok untuk page',
    };
  }

  if (input.action === 'suggest_selectors') {
    return {
      summary: `Aksi ini memakai Bantuan selector halaman sebagai sumber utama selector untuk ${fileLabel}.`,
      recommendation: 'Pastikan HTML target sudah ditempel di Bantuan selector halaman agar locator yang muncul lebih relevan.',
      emphasis: 'Butuh bantuan selector halaman',
    };
  }

  return {
    summary: `Bantuan cepat siap dipakai untuk ${fileLabel}.`,
    recommendation: 'Jika hasilnya sudah sesuai, terapkan ke editor lalu simpan file secara manual.',
    emphasis: 'Siap dipakai',
  };
}

export function FileEditorMiniAiPanel(props: FileEditorMiniAiPanelProps) {
  const {
    action,
    instruction,
    selectionPreview,
    fileKind,
    hasSelection,
    runState,
    runError,
    onActionChange,
    onInstructionChange,
    onRun,
  } = props;
  const activeAction = ACTION_OPTIONS.find((option) => option.key === action) || ACTION_OPTIONS[0];
  const contextGuidance = buildQuickAssistContextGuidance({
    action,
    fileKind,
    hasSelection,
  });

  return (
    <div className={styles.card}>
      <div className={styles.cardHeader}>
        <div className={styles.cardTitle}>{EDITOR_HELPER_LABELS.quickAssist}</div>
        <div className={styles.cardDesc}>{MINI_AI_ASSIST_DESCRIPTION}</div>
      </div>
      <div className={styles.cardBody}>
        <div className={styles.pillRow}>
          {ACTION_OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              className={`${styles.pill} ${action === option.key ? styles.pillActive : ''}`}
              onClick={() => onActionChange(option.key)}
              title={option.hint}
            >
              {option.label}
            </button>
          ))}
        </div>
        <textarea
          className={styles.textArea}
          value={instruction}
          onChange={(event) => onInstructionChange(event.target.value)}
          placeholder={activeAction.placeholder}
        />
        <div className={styles.smallMuted}>
          Preview teks terpilih: {selectionPreview || '(kosong, memakai file aktif)'}
        </div>
        <div className={styles.smallMuted}>{activeAction.usageTip}</div>
        <div className={styles.infoBox}>
          <strong>{contextGuidance.emphasis}</strong>
          <div>{contextGuidance.summary}</div>
          <div className={styles.smallMuted}>{contextGuidance.recommendation}</div>
        </div>
        <div className={styles.infoBox}>
          <strong>Cara memakai Bantuan cepat</strong>
          <ol className={styles.list}>
            <li>Pilih file aktif di editor.</li>
            <li>Pilih kode jika ingin hasil fokus dan bisa mengganti teks yang dipilih.</li>
            <li>Pilih bantuan yang sesuai kebutuhan, lalu isi instruksi singkat (opsional).</li>
            <li>Klik Jalankan Bantuan cepat, cek Saran perubahan, lalu terapkan, sisipkan, tambahkan, atau salin.</li>
          </ol>
          <div className={styles.smallMuted}>
            Kapan pakai <strong>{activeAction.label}</strong>: {activeAction.whenToUse}
          </div>
        </div>
        <div className={styles.buttonRow}>
          <button
            type="button"
            className={`${styles.button} ${styles.buttonPrimary}`}
            onClick={onRun}
            disabled={runState === 'loading'}
          >
            {runState === 'loading' ? 'Menjalankan bantuan cepat...' : 'Jalankan Bantuan cepat'}
          </button>
        </div>
        {runError ? <div className={styles.warnBox}>{runError}</div> : null}
      </div>
    </div>
  );
}
