export const IST_TIMEZONE = "Asia/Kolkata";

interface IstParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday ... 6 = Saturday
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getIstParts(date: Date = new Date()): IstParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = part.value;
    }
  }

  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: WEEKDAY_MAP[map.weekday] ?? 0,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatIsoDateFromYmd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function getTodayIstIso(now: Date = new Date()): string {
  const p = getIstParts(now);
  return formatIsoDateFromYmd(p.year, p.month, p.day);
}

/**
 * Returns an ISO-8601 timestamp string explicitly carrying the +05:30 IST offset.
 */
export function getNowIstTimestamp(now: Date = new Date()): string {
  const p = getIstParts(now);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}+05:30`;
}

export function parseIsoDateStrict(isoDate: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const parsed = parseIsoDateStrict(isoDate);
  if (!parsed) throw new Error(`Invalid ISO date: ${isoDate}`);
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + days, 12, 0, 0));
  return formatIsoDateFromYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function isSaturdayDate(isoDate: string): boolean {
  const parsed = parseIsoDateStrict(isoDate);
  if (!parsed) return false;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0));
  return dt.getUTCDay() === 6;
}

/**
 * Computes the next upcoming Saturday in IST.
 * If today is Saturday and current IST time is before the session start time (default 12:00),
 * returns today; otherwise returns next week's Saturday.
 */
export function getNextSaturdayIst(now: Date = new Date(), cutoffHHmm = "12:00"): string {
  const p = getIstParts(now);
  const todayIso = formatIsoDateFromYmd(p.year, p.month, p.day);
  const cutoffMinutes = timeStringToMinutes(cutoffHHmm) ?? 720;
  const currentMinutes = p.hour * 60 + p.minute;

  let daysUntilSaturday = (6 - p.weekday + 7) % 7;
  if (daysUntilSaturday === 0 && currentMinutes >= cutoffMinutes) {
    daysUntilSaturday = 7;
  }
  return addDaysToIsoDate(todayIso, daysUntilSaturday);
}

export function getUpcomingSaturdaysIst(count = 4, now: Date = new Date(), cutoffHHmm = "12:00"): string[] {
  const first = getNextSaturdayIst(now, cutoffHHmm);
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    result.push(addDaysToIsoDate(first, i * 7));
  }
  return result;
}

/** Formats YYYY-MM-DD as YYMMDD for roll numbers (e.g. 2026-01-02 -> 260102). */
export function formatRollDate(isoDate: string): string {
  const parsed = parseIsoDateStrict(isoDate);
  if (!parsed) throw new Error(`Invalid ISO date: ${isoDate}`);
  return `${String(parsed.year).slice(-2)}${pad2(parsed.month)}${pad2(parsed.day)}`;
}

/** Formats YYYY-MM-DD into a human-friendly IST date (e.g. Saturday, 2 January 2027). */
export function formatSessionDate(isoDate: string): string {
  const parsed = parseIsoDateStrict(isoDate);
  if (!parsed) return isoDate;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(dt);
}

export function timeStringToMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToTimeString(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

export function formatTime12h(hhmm: string): string {
  const mins = timeStringToMinutes(hhmm);
  if (mins === null) return hhmm;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad2(m)} ${period}`;
}

export function formatWindowLabel(startHHmm: string, endHHmm: string): string {
  return `${formatTime12h(startHHmm)} – ${formatTime12h(endHHmm)} IST`;
}

export function buildRollNumber(assessmentType: "TCF" | "TEF", isoDate: string, sequence: number): string {
  return `${assessmentType}-${formatRollDate(isoDate)}-${String(sequence).padStart(3, "0")}`;
}

export function formatIstDateTime(timestamp: string): string {
  const dt = new Date(timestamp);
  if (Number.isNaN(dt.getTime())) return timestamp;
  return `${new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(dt)} IST`;
}
