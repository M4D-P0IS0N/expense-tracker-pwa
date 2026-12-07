const BRL_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const SHORT_DATE_UTC_FORMATTER = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
});

const MONTH_YEAR_UTC_FORMATTER = new Intl.DateTimeFormat('pt-BR', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Formats a numeric amount into Brazilian Real (R$) using a shared singleton formatter.
 */
export function formatCurrencyBRL(value) {
  return BRL_FORMATTER.format(Number(value) || 0);
}

/**
 * Formats the absolute value of a numeric amount into Brazilian Real (R$).
 */
export function formatAbsoluteCurrencyBRL(value) {
  return BRL_FORMATTER.format(Math.abs(Number(value) || 0));
}

/**
 * Parses an ISO date ("YYYY-MM-DD") or timestamp ("YYYY-MM-DDTHH:mm:ss.sssZ")
 * into deterministic UTC calendar parts without timezone day-shift bugs.
 */
export function parseUtcDateParts(dateInput) {
  if (!dateInput) return null;
  const raw = String(dateInput).trim();
  if (!raw) return null;

  // Fast path for standard "YYYY-MM-DD" (10 chars)
  if (raw.length === 10 && raw.charCodeAt(4) === 45 && raw.charCodeAt(7) === 45) {
    const year = Number(raw.slice(0, 4));
    const month = Number(raw.slice(5, 7));
    const day = Number(raw.slice(8, 10));
    if (year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return {
        year,
        month,
        day,
        timestampMs: Date.UTC(year, month - 1, day, 12, 0, 0),
      };
    }
  }

  const parsed = new Date(raw);
  const time = parsed.getTime();
  if (Number.isNaN(time)) return null;

  return {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
    day: parsed.getUTCDate(),
    timestampMs: time,
  };
}

/**
 * Fast timestamp parser for sorting transactions without repeated Date allocations inside comparators.
 */
export function parseDateTimestampMs(dateInput) {
  const parts = parseUtcDateParts(dateInput);
  return parts ? parts.timestampMs : 0;
}

/**
 * Formats any date string ("YYYY-MM-DD" or full ISO timestamp) as "DD/MM/YYYY" in UTC.
 */
export function formatDateBR(dateInput, fallback = '--/--/----') {
  const parts = parseUtcDateParts(dateInput);
  if (!parts) return fallback;
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}/${parts.year}`;
}

/**
 * Formats any date string as short day/month in UTC (e.g. "10 de jul.").
 */
export function formatShortDayMonthUTC(dateInput) {
  const parts = parseUtcDateParts(dateInput);
  if (!parts) return '--';
  return SHORT_DATE_UTC_FORMATTER.format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0)));
}

/**
 * Formats a projected finish month/year label in UTC after adding `monthOffset` months.
 */
export function formatProjectedMonthYearUTC(dateInput, monthOffset = 0) {
  const parts = parseUtcDateParts(dateInput);
  if (!parts) return '';
  const target = addUtcMonthsToParts(parts, monthOffset);
  return MONTH_YEAR_UTC_FORMATTER
    .format(new Date(Date.UTC(target.year, target.month - 1, 1, 12, 0, 0)))
    .toUpperCase();
}

/**
 * Pure UTC month arithmetic that clamps day-of-month to the target month's last day
 * (e.g., Jan 31 + 1 month -> Feb 28/29 at 12:00:00.000Z).
 */
export function addUtcMonthsToParts(parts, monthOffset) {
  const totalMonths = parts.year * 12 + (parts.month - 1) + monthOffset;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const targetMonth = targetMonthIndex + 1;
  const maxDayInTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(parts.day, maxDayInTargetMonth);

  return {
    year: targetYear,
    month: targetMonth,
    day: clampedDay,
    isoString: new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay, 12, 0, 0)).toISOString(),
  };
}
