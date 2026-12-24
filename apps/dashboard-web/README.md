# Self-Service Test Dashboard

Dashboard automation testing berbasis Next.js untuk login, create skenario, eksekusi test, tracking histori, dan laporan hasil.

## Ringkasan Produk (Yang Sedang Berjalan)

Proyek ini saat ini sudah berjalan dengan fitur utama:
- Login page dengan pilihan role akses.
- Autentikasi ke backend melalui API `POST /api/login` dan RPC database Neon `verify_app_login`.
- Proteksi halaman internal menggunakan `AuthGuard` (cek session dari `localStorage`).
- Dashboard utama dengan statistik, quick action, dan recent runs.
- Modul create skenario (khusus role admin).
- Modul test scenarios, run test simulation, execution history, dan reports.
- Toggle light/dark mode (termasuk login page dan sidebar collapse).

## Modul dan Route

| Route | Modul | Keterangan |
|---|---|---|
| `/login` | Login | Form login + pilih role + theme toggle |
| `/dashboard` | Dashboard Overview | Ringkasan metrik, quick actions, recent runs |
| `/create-scenarios` | Create Scenarios | Wizard pembuatan scenario (project/folder, analisis DOM, selector) |
| `/upload-scenarios` | Create Scenarios (Legacy Alias) | Alias route lama yang mengarah ke halaman create scenario |
| `/test-cases` | Test Scenarios | Cari, filter, pilih skenario test |
| `/run-test` | Run Tests | Pilih mode run dan simulasi progres |
| `/execution-history` | Execution History | Daftar histori eksekusi |
| `/reports` | Reports | Tabel hasil test + filter status |
| `/api/login` | API Auth | Verifikasi login via RPC database Neon |

## Role dan Akses

Role yang tersedia di login:
- `Quality Assurance`
- `Project Manager`
- `Bisnis Analis`
- `Developer`
- `Other's`

Catatan akses:
- Menu `Create Scenarios` ditampilkan untuk role admin.
- Penentuan admin menggunakan helper `isAdminRole` di `src/lib/access-control.ts`.

## Arsitektur Project

```text
Dashboard/
|- package.json                      # root runner
|- README.md
|- my-dashboard/
   |- package.json                   # Next.js app
   |- .env.local                     # env aplikasi
   |- src/app/                       # routing App Router
   |- src/components/                # UI & page components
   |- src/lib/                       # helper, data, access control
```

Root project dipakai sebagai runner command, sedangkan aplikasi Next.js ada di folder `my-dashboard`.

## Panduan Penggunaan Produk

1. Buka aplikasi di `/login`.
2. Isi `login id`, `password`, lalu pilih `access_role`.
3. Klik `Run Authentication`.
4. Setelah berhasil login, masuk ke `/dashboard`.
5. Lanjutkan alur sesuai kebutuhan:
   - buat skenario di `Create Scenarios` (jika punya akses),
   - pilih test di `Test Scenarios`,
   - jalankan test di `Run Tests`,
   - pantau hasil di `Execution History` dan `Reports`.

## Tech Stack

- Next.js 14 (App Router)
- React 18
- TypeScript
- Tailwind CSS
- Neon database compatibility layer

## Setup dan Menjalankan Project

### 1) Prasyarat

- Node.js 18+ (disarankan Node.js 20 LTS)
- npm 9+

### 2) Install dependency

Jalankan dari root project:

```powershell
cd C:\work\Dashboard
npm --prefix my-dashboard install
```

### 3) Konfigurasi environment

Pastikan file `my-dashboard/.env.local` berisi minimal:

```env
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
HEALTH_SECRET=replace_with_a_long_random_secret
```

### 4) Jalankan mode development

Dari root:

```powershell
npm run dev
```

Jika PowerShell memblokir `npm.ps1`, gunakan:

```powershell
npm.cmd run dev
```

Default URL:
- `http://localhost:3000`

## Build dan Start Production

```powershell
npm run build
npm run start
```

## Script yang Tersedia

Di root `package.json`:
- `npm run dev` -> forward ke `my-dashboard`
- `npm run build` -> forward ke `my-dashboard`
- `npm run start` -> forward ke `my-dashboard`

Di `my-dashboard/package.json`:
- `npm run dev`
- `npm run build`
- `npm run start`

## Troubleshooting

### 1) `ENOENT: ... package.json`

Penyebab:
- Command dijalankan di folder yang salah.

Solusi:
- Jalankan command dari `C:\work\Dashboard`.

### 2) `EADDRINUSE: address already in use :::3000`

Penyebab:
- Port `3000` dipakai proses lain.

Solusi:

```powershell
cd my-dashboard
npm run dev -- -p 3001
```

### 3) PowerShell `npm.ps1 cannot be loaded`

Penyebab:
- Execution policy PowerShell memblokir script.

Solusi cepat:

```powershell
npm.cmd run dev
```

### 4) Login gagal karena env belum lengkap

Cek ulang:
- `DATABASE_URL`
- `HEALTH_SECRET`

`DATABASE_URL` wajib untuk API database (termasuk `/api/login`), dan `HEALTH_SECRET` wajib untuk endpoint `/api/health`.
