import "./globals.css";

import { ClientErrorGuard } from '@/components/common/client-error-guard';

export const metadata = {
  title: "NovaAssure",
  description: "NovaAssure Automation Dashboard",
  icons: {
    icon: "/icon.svg",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ClientErrorGuard />
        {children}
      </body>
    </html>
  );
}
