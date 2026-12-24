import type { EmailSettings, EmailTemplateKey } from './email-settings';

export type BaseTemplateInput = {
  recipientName?: string;
  workspaceName?: string;
  workspaceCode?: string;
  loginId?: string;
  reason?: string;
};

export type RenderEmailTemplateInput = BaseTemplateInput & {
  template: EmailTemplateKey;
  settings: EmailSettings;
};

export type RenderedEmail = {
  subject: string;
  text: string;
  html: string;
};

type TemplateTheme = {
  accent: string;
  accentDark: string;
  soft: string;
  emoji: string;
  tag: string;
  title: string;
};

const THEMES: Record<EmailTemplateKey, TemplateTheme> = {
  welcome: {
    accent: '#3f7cac',
    accentDark: '#2c5c82',
    soft: '#eaf2f8',
    emoji: '📩',
    tag: 'Registrasi diterima',
    title: 'Registrasi Anda sudah kami terima',
  },
  workspaceActivated: {
    accent: '#2f9e6b',
    accentDark: '#227a51',
    soft: '#e6f6ee',
    emoji: '✅',
    tag: 'Workspace aktif',
    title: 'Workspace Anda sudah aktif',
  },
  registrationRejected: {
    accent: '#c0563b',
    accentDark: '#9b4230',
    soft: '#fbeae3',
    emoji: '📄',
    tag: 'Registrasi ditolak',
    title: 'Registrasi workspace belum disetujui',
  },
  passwordReset: {
    accent: '#c98a2b',
    accentDark: '#a06d1e',
    soft: '#fbf1de',
    emoji: '🔑',
    tag: 'Keamanan akun',
    title: 'Password akun Anda telah direset',
  },
};

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeAppUrl(value: string): string {
  const trimmed = value.trim();
  return trimmed.replace(/\/+$/, '') || 'http://localhost:3000';
}

function bodyCopy(input: RenderEmailTemplateInput): {
  intro: string;
  bullets: string[];
  ctaLabel: string;
  ctaPath: string;
  footer: string;
} {
  const workspaceName = input.workspaceName || input.workspaceCode || 'workspace Anda';

  if (input.template === 'workspaceActivated') {
    return {
      intro: `Workspace ${workspaceName} sudah aktif dan siap digunakan.`,
      bullets: [
        'Anda sudah bisa masuk ke dashboard NovaAssure.',
        'Semua fitur workspace kini terbuka untuk tim Anda.',
        'Jika ini login pertama, periksa profil dan keamanan akun Anda.',
      ],
      ctaLabel: 'Masuk ke Dashboard',
      ctaPath: '/dashboard',
      footer: 'Email ini dikirim setelah Super Admin mengaktifkan workspace Anda.',
    };
  }

  if (input.template === 'registrationRejected') {
    const reason = (input.reason || '').trim();
    return {
      intro: `Mohon maaf, registrasi workspace ${workspaceName} belum dapat kami setujui.`,
      bullets: [
        ...(reason ? [`Alasan: ${reason}`] : []),
        'Anda dapat mendaftar ulang dengan data yang sudah diperbaiki.',
        'Email dan kode workspace ini kembali tersedia untuk digunakan.',
      ],
      ctaLabel: 'Daftar Ulang',
      ctaPath: '/register',
      footer: 'Email ini dikirim setelah Super Admin meninjau registrasi Anda.',
    };
  }

  if (input.template === 'passwordReset') {
    return {
      intro: `Password untuk akun Anda telah direset oleh admin workspace.`,
      bullets: [
        'Gunakan password sementara yang diberikan admin untuk login ulang.',
        'Setelah masuk, segera ganti password dari halaman Profil Saya.',
        'Semua sesi aktif dapat dikeluarkan sesuai pilihan admin.',
      ],
      ctaLabel: 'Login Ulang',
      ctaPath: '/',
      footer: 'Jika Anda tidak meminta reset password, segera hubungi admin workspace Anda.',
    };
  }

  return {
    intro: `Registrasi workspace ${workspaceName} sudah kami terima.`,
    bullets: [
      'Workspace sedang menunggu review dan approval Admin.',
      'Anda akan menerima email lanjutan setelah workspace aktif.',
      'Proses ini biasanya hanya membutuhkan waktu singkat.',
    ],
    ctaLabel: 'Buka NovaAssure',
    ctaPath: '/',
    footer: 'Terima kasih sudah mendaftar. Tim kami akan meninjau workspace Anda.',
  };
}

function ctaButtonHtml(theme: TemplateTheme, actionUrl: string, label: string): string {
  const safeUrl = escapeHtml(actionUrl);
  const safeLabel = escapeHtml(label);
  return `
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 4px auto 0;">
      <tr>
        <td align="center" style="border-radius: 10px; background: ${theme.accent}; box-shadow: 0 6px 16px ${theme.soft};">
          <a href="${safeUrl}" target="_blank" style="display: inline-block; padding: 14px 30px; color: #ffffff; font-size: 15px; font-weight: 700; text-decoration: none; border-radius: 10px; letter-spacing: 0.01em;">${safeLabel} &nbsp;&rsaquo;</a>
        </td>
      </tr>
    </table>`;
}

function bulletRowsHtml(theme: TemplateTheme, bullets: string[]): string {
  return bullets
    .map(
      (item) => `
        <tr>
          <td style="padding: 7px 0; vertical-align: top; width: 30px;">
            <table role="presentation" cellspacing="0" cellpadding="0">
              <tr>
                <td style="width: 20px; height: 20px; border-radius: 999px; background: ${theme.soft}; color: ${theme.accentDark}; font-size: 12px; font-weight: 700; text-align: center; line-height: 20px;">&#10003;</td>
              </tr>
            </table>
          </td>
          <td style="padding: 7px 0 7px 4px; color: #3f4c47; font-size: 14px; line-height: 1.6;">${escapeHtml(item)}</td>
        </tr>`
    )
    .join('');
}

function loginDetailHtml(theme: TemplateTheme, workspaceLabel: string, loginId?: string): string {
  const rows: string[] = [];
  if (workspaceLabel) {
    rows.push(`
      <tr>
        <td style="padding: 2px 0; color: #8a968f; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em;">Workspace</td>
      </tr>
      <tr>
        <td style="padding: 0 0 10px; color: #17211d; font-size: 15px; font-weight: 700;">${escapeHtml(workspaceLabel)}</td>
      </tr>`);
  }
  if (loginId) {
    rows.push(`
      <tr>
        <td style="padding: 2px 0; color: #8a968f; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em;">Login ID</td>
      </tr>
      <tr>
        <td style="padding: 0; color: #17211d; font-size: 15px; font-weight: 700; font-family: 'Courier New', Consolas, monospace;">${escapeHtml(loginId)}</td>
      </tr>`);
  }
  if (rows.length === 0) return '';

  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 4px 0 22px;">
      <tr>
        <td style="padding: 16px 18px; background: ${theme.soft}; border-left: 4px solid ${theme.accent}; border-radius: 8px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            ${rows.join('')}
          </table>
        </td>
      </tr>
    </table>`;
}

export function renderEmailTemplate(input: RenderEmailTemplateInput): RenderedEmail {
  const theme = THEMES[input.template];
  const subject = input.settings.templateSubjects[input.template];
  const preheader = input.settings.templatePreheaders[input.template];
  const appUrl = normalizeAppUrl(input.settings.appUrl);
  const copy = bodyCopy(input);
  const actionUrl = `${appUrl}${copy.ctaPath}`;
  const greetingName = input.recipientName || input.loginId || 'there';
  const workspaceLabel = input.workspaceName || input.workspaceCode || '';
  const fromName = (input.settings.fromName || 'NovaAssure').trim() || 'NovaAssure';

  const text = [
    subject,
    '',
    `Halo ${greetingName},`,
    copy.intro,
    '',
    ...(workspaceLabel ? [`Workspace: ${workspaceLabel}`] : []),
    ...(input.loginId ? [`Login ID: ${input.loginId}`] : []),
    '',
    ...copy.bullets.map((item) => `- ${item}`),
    '',
    `${copy.ctaLabel}: ${actionUrl}`,
    '',
    copy.footer,
    '',
    `— Tim ${fromName}`,
  ].join('\n');

  const html = `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="x-apple-disable-message-reformatting">
    <meta name="color-scheme" content="light">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin: 0; padding: 0; background: #eef4f1; font-family: -apple-system, 'Segoe UI', Roboto, Arial, Helvetica, sans-serif; color: #17211d; -webkit-font-smoothing: antialiased;">
    <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; color: transparent;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background: #eef4f1; padding: 36px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 600px; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 20px 48px rgba(23, 33, 29, 0.12);">
            <tr>
              <td style="height: 5px; background: ${theme.accent}; line-height: 5px; font-size: 5px;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding: 30px 36px 26px; background-color: #17211d; background-image: linear-gradient(135deg, #1d2a24 0%, #17211d 60%, #101915 100%);">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="vertical-align: middle;">
                      <div style="font-size: 12px; letter-spacing: 0.22em; text-transform: uppercase; color: #b8d5c4; font-weight: 700;">${escapeHtml(fromName)}</div>
                    </td>
                    <td align="right" style="vertical-align: middle;">
                      <span style="display: inline-block; padding: 6px 12px; background: rgba(255,255,255,0.10); border: 1px solid rgba(255,255,255,0.16); border-radius: 999px; color: #d7e7dd; font-size: 11px; font-weight: 700; letter-spacing: 0.04em;">${escapeHtml(theme.tag)}</span>
                    </td>
                  </tr>
                </table>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 22px 0 0;">
                  <tr>
                    <td style="width: 56px; height: 56px; background: ${theme.accent}; border-radius: 16px; text-align: center; font-size: 26px; line-height: 56px;">${theme.emoji}</td>
                    <td style="padding-left: 16px; vertical-align: middle;">
                      <div style="color: #ffffff; font-size: 22px; line-height: 1.3; font-weight: 700;">${escapeHtml(theme.title)}</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding: 32px 36px 8px;">
                <p style="margin: 0 0 14px; color: #5a6862; font-size: 15px; line-height: 1.6;">Halo ${escapeHtml(greetingName)},</p>
                <p style="margin: 0 0 22px; color: #17211d; font-size: 18px; line-height: 1.5; font-weight: 700;">${escapeHtml(copy.intro)}</p>
                ${loginDetailHtml(theme, workspaceLabel, input.loginId)}
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 0 0 26px;">
                  ${bulletRowsHtml(theme, copy.bullets)}
                </table>
                ${ctaButtonHtml(theme, actionUrl, copy.ctaLabel)}
                <p style="margin: 26px 0 0; color: #6b7772; font-size: 13px; line-height: 1.65; text-align: center;">${escapeHtml(copy.footer)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding: 22px 36px 30px;">
                <div style="height: 1px; background: #e4efe8; margin-bottom: 18px;"></div>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="color: #94a29b; font-size: 12px; line-height: 1.6;">
                      Email otomatis dari <strong style="color: #6b7772;">${escapeHtml(fromName)}</strong>. Abaikan jika informasi ini tidak relevan untuk Anda.
                    </td>
                    <td align="right" style="vertical-align: top; white-space: nowrap;">
                      <a href="${escapeHtml(appUrl)}" target="_blank" style="color: ${theme.accentDark}; font-size: 12px; font-weight: 700; text-decoration: none;">Buka aplikasi &rsaquo;</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
          <div style="max-width: 600px; margin: 18px auto 0; color: #9fada6; font-size: 11px; line-height: 1.6; text-align: center;">
            &copy; ${escapeHtml(fromName)} &middot; Automation &amp; QA Platform
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}
