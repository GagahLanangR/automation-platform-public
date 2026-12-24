export type EmailTemplateKey =
  | 'welcome'
  | 'workspaceActivated'
  | 'registrationRejected'
  | 'passwordReset';

export type EmailSettings = {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  appUrl: string;
  templateSubjects: Record<EmailTemplateKey, string>;
  templatePreheaders: Record<EmailTemplateKey, string>;
};

export type PublicEmailSettings = Omit<EmailSettings, 'password'> & {
  passwordConfigured: boolean;
};

const EMAIL_PARAMETER_KEYS = [
  'email.enabled',
  'email.smtp.host',
  'email.smtp.port',
  'email.smtp.secure',
  'email.smtp.username',
  'email.smtp.password',
  'email.from_name',
  'email.from_email',
  'email.reply_to',
  'email.app_url',
  'email.template.welcome.subject',
  'email.template.welcome.preheader',
  'email.template.workspace_activated.subject',
  'email.template.workspace_activated.preheader',
  'email.template.registration_rejected.subject',
  'email.template.registration_rejected.preheader',
  'email.template.password_reset.subject',
  'email.template.password_reset.preheader',
] as const;

type EmailParameterKey = (typeof EMAIL_PARAMETER_KEYS)[number];
type AnyRecord = Record<string, unknown>;

const DEFAULT_TEMPLATE_SUBJECTS: Record<EmailTemplateKey, string> = {
  welcome: 'Registrasi NovaAssure diterima',
  workspaceActivated: 'Workspace NovaAssure Anda sudah aktif',
  registrationRejected: 'Registrasi NovaAssure belum disetujui',
  passwordReset: 'Password NovaAssure Anda telah direset',
};

const DEFAULT_TEMPLATE_PREHEADERS: Record<EmailTemplateKey, string> = {
  welcome: 'Kami sudah menerima registrasi workspace Anda dan sedang menunggu approval.',
  workspaceActivated: 'Workspace Anda sudah bisa digunakan untuk masuk ke dashboard NovaAssure.',
  registrationRejected: 'Mohon maaf, pengajuan workspace Anda belum dapat kami setujui.',
  passwordReset: 'Admin telah mereset password akun Anda. Silakan login ulang.',
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;
  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function asPositiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.round(parsed);
}

// The Neon/postgres compat client used to double-JSON-encode jsonb writes, so
// stored scalars could be wrapped in one or MORE layers of JSON quoting (e.g.
// host saved repeatedly became `"\"smtp.sumopod.com\""`). Unwrap repeatedly so
// corrupted rows render clean in the UI and the next save persists the plain
// value.
function unwrapJsonScalar(value: unknown): unknown {
  let current: unknown = value;
  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== 'string') return current;
    const trimmed = current.trim();
    const looksEncoded =
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      trimmed === 'true' ||
      trimmed === 'false' ||
      /^-?\d+(\.\d+)?$/.test(trimmed);
    if (!looksEncoded) return current;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'boolean' || typeof parsed === 'number') return parsed;
      if (typeof parsed !== 'string' || parsed === current) return parsed;
      current = parsed;
    } catch {
      return current; // not valid JSON — keep as-is
    }
  }
  return current;
}

function settingFromRows(rows: AnyRecord[], key: EmailParameterKey): unknown {
  const row = rows.find((item) => asText(item.parameter_key ?? item.key) === key);
  if (!row) return undefined;
  return unwrapJsonScalar(row.value_json ?? row.resolved_value_json ?? row.current_value);
}

function envText(name: string, fallback = ''): string {
  return asText(process.env[name]) || fallback;
}

function envBool(name: string, fallback: boolean): boolean {
  return asBool(process.env[name], fallback);
}

function envPort(name: string, fallback: number): number {
  return asPositiveInt(process.env[name], fallback);
}

function buildDefaultEmailSettings(): EmailSettings {
  const appUrl =
    envText('NEXT_PUBLIC_APP_URL') ||
    envText('DASHBOARD_WEB_BASE_URL') ||
    'http://localhost:3000';

  return {
    enabled: envBool('EMAIL_ENABLED', false),
    host: envText('SMTP_HOST', 'smtp.sumopod.com'),
    port: envPort('SMTP_PORT', 465),
    secure: envBool('SMTP_SECURE', true),
    username: envText('SMTP_USER'),
    password: envText('SMTP_PASSWORD'),
    fromName: envText('SMTP_FROM_NAME', 'NovaAssure'),
    fromEmail: envText('SMTP_FROM_EMAIL') || envText('EMAIL_FROM_EMAIL', 'noreply@novaassure.my.id'),
    replyTo: envText('SMTP_REPLY_TO'),
    appUrl,
    templateSubjects: { ...DEFAULT_TEMPLATE_SUBJECTS },
    templatePreheaders: { ...DEFAULT_TEMPLATE_PREHEADERS },
  };
}

function mergeRowSettings(defaults: EmailSettings, rows: AnyRecord[]): EmailSettings {
  return {
    ...defaults,
    enabled: asBool(settingFromRows(rows, 'email.enabled'), defaults.enabled),
    host: asText(settingFromRows(rows, 'email.smtp.host')) || defaults.host,
    port: asPositiveInt(settingFromRows(rows, 'email.smtp.port'), defaults.port),
    secure: asBool(settingFromRows(rows, 'email.smtp.secure'), defaults.secure),
    username: asText(settingFromRows(rows, 'email.smtp.username')) || defaults.username,
    password: asText(settingFromRows(rows, 'email.smtp.password')) || defaults.password,
    fromName: asText(settingFromRows(rows, 'email.from_name')) || defaults.fromName,
    fromEmail: asText(settingFromRows(rows, 'email.from_email')) || defaults.fromEmail,
    replyTo: asText(settingFromRows(rows, 'email.reply_to')) || defaults.replyTo,
    appUrl: asText(settingFromRows(rows, 'email.app_url')) || defaults.appUrl,
    templateSubjects: {
      welcome:
        asText(settingFromRows(rows, 'email.template.welcome.subject')) ||
        defaults.templateSubjects.welcome,
      workspaceActivated:
        asText(settingFromRows(rows, 'email.template.workspace_activated.subject')) ||
        defaults.templateSubjects.workspaceActivated,
      registrationRejected:
        asText(settingFromRows(rows, 'email.template.registration_rejected.subject')) ||
        defaults.templateSubjects.registrationRejected,
      passwordReset:
        asText(settingFromRows(rows, 'email.template.password_reset.subject')) ||
        defaults.templateSubjects.passwordReset,
    },
    templatePreheaders: {
      welcome:
        asText(settingFromRows(rows, 'email.template.welcome.preheader')) ||
        defaults.templatePreheaders.welcome,
      workspaceActivated:
        asText(settingFromRows(rows, 'email.template.workspace_activated.preheader')) ||
        defaults.templatePreheaders.workspaceActivated,
      registrationRejected:
        asText(settingFromRows(rows, 'email.template.registration_rejected.preheader')) ||
        defaults.templatePreheaders.registrationRejected,
      passwordReset:
        asText(settingFromRows(rows, 'email.template.password_reset.preheader')) ||
        defaults.templatePreheaders.passwordReset,
    },
  };
}

export function sanitizeEmailSettings(settings: EmailSettings): PublicEmailSettings {
  const { password: _password, ...safeSettings } = settings;
  return {
    ...safeSettings,
    passwordConfigured: Boolean(settings.password),
  };
}

export async function loadEmailSettings(supabaseServer?: any): Promise<EmailSettings> {
  const defaults = buildDefaultEmailSettings();
  if (!supabaseServer) return defaults;

  try {
    const { data, error } = await supabaseServer
      .from('system_parameters')
      .select('parameter_key, value_json')
      .in('parameter_key', [...EMAIL_PARAMETER_KEYS])
      .eq('scope_type', 'global')
      .eq('status', 'active');

    if (error) return defaults;
    return mergeRowSettings(defaults, Array.isArray(data) ? data : []);
  } catch {
    return defaults;
  }
}

export async function saveEmailSettings(
  supabaseServer: any,
  input: Partial<EmailSettings> & { password?: string },
  options: { updatedBy: string }
): Promise<EmailSettings> {
  const current = await loadEmailSettings(supabaseServer);
  const next: EmailSettings = {
    ...current,
    ...input,
    templateSubjects: {
      ...current.templateSubjects,
      ...(input.templateSubjects || {}),
    },
    templatePreheaders: {
      ...current.templatePreheaders,
      ...(input.templatePreheaders || {}),
    },
    password: input.password ? input.password : current.password,
  };

  // Coerce every value to the JSON type that matches its declared value_type.
  // The DB enforces value_json/value_type consistency, so an out-of-range or
  // non-finite number (JSON.stringify(NaN) === "null") would be rejected.
  const bool = (value: unknown): boolean => Boolean(value);
  const port = (value: unknown): number => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) return 465;
    return Math.round(parsed);
  };
  const str = (value: unknown): string => (typeof value === 'string' ? value : String(value ?? ''));

  type ValueType = 'boolean' | 'number' | 'string';
  const writes: Array<{
    key: EmailParameterKey;
    value: boolean | number | string;
    valueType: ValueType;
    label: string;
    isSecret?: boolean;
  }> = [
    { key: 'email.enabled', value: bool(next.enabled), valueType: 'boolean', label: 'Email notifications enabled' },
    { key: 'email.smtp.host', value: str(next.host), valueType: 'string', label: 'SMTP host' },
    { key: 'email.smtp.port', value: port(next.port), valueType: 'number', label: 'SMTP port' },
    { key: 'email.smtp.secure', value: bool(next.secure), valueType: 'boolean', label: 'SMTP SSL/TLS enabled' },
    { key: 'email.smtp.username', value: str(next.username), valueType: 'string', label: 'SMTP username', isSecret: true },
    { key: 'email.from_name', value: str(next.fromName), valueType: 'string', label: 'Email sender name' },
    { key: 'email.from_email', value: str(next.fromEmail), valueType: 'string', label: 'Email sender address' },
    { key: 'email.reply_to', value: str(next.replyTo), valueType: 'string', label: 'Email reply-to address' },
    { key: 'email.app_url', value: str(next.appUrl), valueType: 'string', label: 'Email app URL' },
    { key: 'email.template.welcome.subject', value: str(next.templateSubjects.welcome), valueType: 'string', label: 'Welcome email subject' },
    { key: 'email.template.welcome.preheader', value: str(next.templatePreheaders.welcome), valueType: 'string', label: 'Welcome email preheader' },
    { key: 'email.template.workspace_activated.subject', value: str(next.templateSubjects.workspaceActivated), valueType: 'string', label: 'Workspace activated email subject' },
    { key: 'email.template.workspace_activated.preheader', value: str(next.templatePreheaders.workspaceActivated), valueType: 'string', label: 'Workspace activated email preheader' },
    { key: 'email.template.registration_rejected.subject', value: str(next.templateSubjects.registrationRejected), valueType: 'string', label: 'Registration rejected email subject' },
    { key: 'email.template.registration_rejected.preheader', value: str(next.templatePreheaders.registrationRejected), valueType: 'string', label: 'Registration rejected email preheader' },
    { key: 'email.template.password_reset.subject', value: str(next.templateSubjects.passwordReset), valueType: 'string', label: 'Password reset email subject' },
    { key: 'email.template.password_reset.preheader', value: str(next.templatePreheaders.passwordReset), valueType: 'string', label: 'Password reset email preheader' },
  ];

  if (input.password) {
    writes.push({
      key: 'email.smtp.password',
      value: str(input.password),
      valueType: 'string',
      label: 'SMTP password',
      isSecret: true,
    });
  }

  for (const item of writes) {
    const result = await supabaseServer.rpc('public.upsert_system_parameter', {
      p_parameter_key: item.key,
      p_label: item.label,
      p_scope_type: 'global',
      p_module_code: null,
      p_project_key: null,
      p_value_json: item.value,
      p_value_type: item.valueType,
      p_status: 'active',
      p_apply_mode: 'immediate',
      p_is_secret: Boolean(item.isSecret),
      p_updated_by: options.updatedBy || 'email-settings-ui',
      p_change_reason: 'Email settings updated from UI',
    });

    if (result?.error) {
      const err = result.error as { code?: string; message?: string; details?: string };
      const detail = [
        `Failed to save ${item.key}`,
        err.code ? `code=${err.code}` : null,
        err.message ? `message=${err.message}` : null,
        err.details ? `details=${err.details}` : null,
      ]
        .filter(Boolean)
        .join(' | ');
      throw new Error(detail);
    }
  }

  return loadEmailSettings(supabaseServer);
}

export function isEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
