const JAKARTA_TIMEZONE = 'Asia/Jakarta';
const JAKARTA_LOCALE = 'id-ID';

type DateInput = Date | string | number | null | undefined;

function parseDateInput(value: DateInput): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  if (typeof value !== 'string') {
    return null;
  }

  const raw = value.trim();
  if (!raw) {
    return null;
  }

  const asUtcNoTz = raw.match(
    /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)$/
  );
  if (asUtcNoTz) {
    const date = new Date(`${asUtcNoTz[1]}T${asUtcNoTz[2]}Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getJakartaTimeHms(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: JAKARTA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  const second = parts.find((part) => part.type === 'second')?.value ?? '00';
  return `${hour}:${minute}:${second}`;
}

export function formatJakartaTime(value: DateInput = new Date()): string {
  const date = parseDateInput(value);
  if (!date) {
    return '--:--:-- WIB';
  }

  return `${getJakartaTimeHms(date)} WIB`;
}

export function formatJakartaDateTime(value: DateInput): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }

  const date = parseDateInput(value);
  if (!date) {
    return String(value);
  }

  const dateParts = new Intl.DateTimeFormat(JAKARTA_LOCALE, {
    timeZone: JAKARTA_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);

  const day = dateParts.find((part) => part.type === 'day')?.value ?? '00';
  const month = dateParts.find((part) => part.type === 'month')?.value ?? '00';
  const year = dateParts.find((part) => part.type === 'year')?.value ?? '0000';
  const time = getJakartaTimeHms(date);

  return `${day}/${month}/${year} ${time} WIB`;
}
