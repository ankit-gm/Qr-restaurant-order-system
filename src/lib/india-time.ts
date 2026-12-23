const IST_TIME_ZONE = 'Asia/Kolkata';
const DATE_STRING_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REPORT_RANGE_DAYS = 366;

/**
 * Formats a Date into YYYY-MM-DD in India Standard Time (Asia/Kolkata, UTC+05:30).
 */
export function getIstDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Converts an inclusive IST date range [fromDate, toDate] (YYYY-MM-DD)
 * into a half-open UTC ISO range [startIso, endExclusiveIso) for Postgres queries.
 * India has no DST, so IST is always UTC+05:30.
 */
export function getIstDateRangeBoundsUtc(
  fromDate: string,
  toDate: string
): { startIso: string; endExclusiveIso: string; days: number } {
  if (!DATE_STRING_RE.test(fromDate) || !DATE_STRING_RE.test(toDate)) {
    throw new Error('Dates must be in YYYY-MM-DD format.');
  }

  const startMs = Date.parse(`${fromDate}T00:00:00.000+05:30`);
  const endDayStartMs = Date.parse(`${toDate}T00:00:00.000+05:30`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endDayStartMs)) {
    throw new Error('Invalid date range.');
  }
  if (endDayStartMs < startMs) {
    throw new Error('End date must be on or after start date.');
  }

  const days = Math.round((endDayStartMs - startMs) / 86_400_000) + 1;
  if (days > MAX_REPORT_RANGE_DAYS) {
    throw new Error(`Report range cannot exceed ${MAX_REPORT_RANGE_DAYS} days.`);
  }

  const endExclusiveMs = endDayStartMs + 86_400_000;
  return {
    startIso: new Date(startMs).toISOString(),
    endExclusiveIso: new Date(endExclusiveMs).toISOString(),
    days,
  };
}

/**
 * Shifts an IST YYYY-MM-DD string by N calendar days.
 */
export function shiftIstDate(dateStr: string, deltaDays: number): string {
  const baseMs = Date.parse(`${dateStr}T12:00:00.000+05:30`);
  return getIstDateString(new Date(baseMs + deltaDays * 86_400_000));
}
