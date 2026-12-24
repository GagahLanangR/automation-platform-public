import { RunOptions } from '@/features/run-test/types';

export const runOptionsMock: RunOptions = {
  environments: [
    {
      value: 'staging',
      label: 'Stagging atau Demo',
      description: 'Environment aman untuk testing',
    },
    {
      value: 'production',
      label: 'Produksi',
      description: 'Environment produksi aktif',
    },
  ],
  runTypes: [
    {
      value: 'all',
      title: 'Jalankan semua scenario',
      desc: 'Jalankan semua scenario test yang tersedia',
      totalToRun: 0,
      estimatedTime: '~15 menit',
    },
    {
      value: 'selected',
      title: 'Jalankan scenario terpilih saja',
      desc: 'Jalankan hanya scenario yang kamu pilih',
      totalToRun: 12,
      estimatedTime: '~5 menit',
    },
    {
      value: 'failed',
      title: 'Jalankan ulang test yang gagal',
      desc: 'Jalankan hanya 8 scenario yang gagal',
      totalToRun: 8,
      estimatedTime: '~2 menit',
    },
  ],
};
