import { AuthGuard } from '@/components/auth/auth-guard';

export default function SuperAdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard
      requireSuperAdmin
      allowOptimisticRender={false}
      redirectTo="/superadmin"
      loadingLabel="Memeriksa akses..."
    >
      {children}
    </AuthGuard>
  );
}
