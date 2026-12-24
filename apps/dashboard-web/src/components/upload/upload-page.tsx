'use client';

import { ChangeEvent, DragEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

import PageShell from '@/components/common/page-shell';
import { CheckIcon, DownloadIcon, UploadIcon } from '@/components/common/icons';
import { isAdminRole } from '@/lib/access-control';
import { getUploadPreviewRows } from '@/features/test-cases/services/test-cases-service';
import { getStoredSession } from '@/lib/session/storage';

type PreviewRow = {
  id: number;
  scenario: string;
  module: string;
  expectedResult: string;
};

export default function UploadPage() {
  const uploadPreviewRows = getUploadPreviewRows();
  const router = useRouter();
  const [dragActive, setDragActive] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [previewData, setPreviewData] = useState<PreviewRow[] | null>(null);
  const [error, setError] = useState('');
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);

  useEffect(() => {
    const savedRole = getStoredSession()?.role || '';
    if (!isAdminRole(savedRole)) {
      setIsAuthorized(false);
      router.replace('/dashboard');
      return;
    }

    setIsAuthorized(true);
  }, [router]);

  if (isAuthorized === false) return null;
  if (isAuthorized === null) return null;

  const fillPreview = (file: File) => {
    setError('');
    setUploadedFile(file);
    setPreviewData(uploadPreviewRows);
  };

  const validateAndLoad = (file: File | undefined) => {
    if (!file) return;

    if (!(file.name.endsWith('.xlsx') || file.name.endsWith('.xls'))) {
      setError('Upload file Excel dengan format .xlsx atau .xls.');
      setUploadedFile(null);
      setPreviewData(null);
      return;
    }

    fillPreview(file);
  };

  const handleDrag = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    }

    if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    setDragActive(false);
    validateAndLoad(e.dataTransfer.files?.[0]);
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    validateAndLoad(e.target.files?.[0]);
  };

  return (
    <PageShell title="Upload scenario test" subtitle="Import scenario test dari file Excel">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div
          className={`rounded-xl border-2 border-dashed p-12 text-center transition-all ${dragActive ? 'border-indigo-400 bg-indigo-50' : 'border-slate-300 bg-slate-50'}`}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
        >
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-full bg-white p-4 shadow-sm"><UploadIcon className="h-8 w-8 text-indigo-600" /></div>
            <div>
              <p className="mb-1 text-lg font-medium text-slate-900">Tarik file Excel ke sini</p>
              <p className="text-sm text-slate-600">atau klik untuk memilih file dari komputer</p>
            </div>
            <input type="file" accept=".xlsx,.xls" onChange={handleFileInput} className="hidden" id="file-upload" />
            <label htmlFor="file-upload" className="cursor-pointer rounded-lg bg-indigo-600 px-6 py-2.5 font-medium text-white transition-colors hover:bg-indigo-700">Pilih file</label>
            <p className="text-xs text-slate-500">Format yang didukung: .xlsx, .xls (maksimal 10MB)</p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <DownloadIcon className="h-4 w-4 text-slate-600" />
          <button className="text-sm font-medium text-indigo-600 underline hover:text-indigo-700">Download file template</button>
          <span className="text-xs text-slate-500">Gunakan template ini agar format scenario sesuai.</span>
        </div>

        {error ? (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        ) : null}
      </div>

      {previewData ? (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Preview file: {uploadedFile?.name}</h2>
                <p className="mt-1 text-sm text-slate-600">{previewData.length} scenario siap diimport</p>
              </div>
              <span className="valid-format-badge flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700">
                <CheckIcon className="h-4 w-4" />
                Format valid
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-600">Nama scenario</th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-600">Module</th>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-600">Hasil yang diharapkan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {previewData.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-6 py-4 text-sm text-slate-900">{item.scenario}</td>
                    <td className="px-6 py-4 text-sm text-slate-600"><span className="rounded bg-blue-100 px-2 py-1 text-xs font-medium text-blue-700">{item.module}</span></td>
                    <td className="px-6 py-4 text-sm text-slate-600">{item.expectedResult}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 p-6">
            <div className="text-sm text-slate-600">Semua scenario berhasil divalidasi</div>
            <div className="flex gap-3">
              <button className="rounded-lg border border-slate-300 px-6 py-2.5 font-medium text-slate-700 transition-colors hover:bg-white">Batal</button>
              <button className="rounded-lg bg-indigo-600 px-6 py-2.5 font-medium text-white transition-colors hover:bg-indigo-700">Import scenario</button>
            </div>
          </div>
        </div>
      ) : null}
    </PageShell>
  );
}
