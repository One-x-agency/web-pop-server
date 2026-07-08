import pkg from 'rrule';
const { RRule } = pkg;
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezonePlugin from 'dayjs/plugin/timezone.js';
import Logger from '@/shared/configs/logger.js';

dayjs.extend(utc);
dayjs.extend(timezonePlugin);

interface RecurrenceParams {
  startAt: Date;
  recurrenceType: 'once' | 'secondly' | 'minutely' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'custom';
  recurrenceInterval?: number;
  timezone: string;
  endAt?: Date | null;
}

const FREQ_BY_TYPE: Record<string, number> = {
  secondly: RRule.SECONDLY,
  minutely: RRule.MINUTELY,
  hourly: RRule.HOURLY,
  daily: RRule.DAILY,
  weekly: RRule.WEEKLY,
  monthly: RRule.MONTHLY,
  custom: RRule.DAILY,
};

// rrule's tzid support expects inputs as "fake UTC" (the local wall time stored
// in a Date's UTC fields) and returns occurrences the same way, so every value
// crossing the rrule boundary goes through these two converters.
const toFakeUtc = (d: dayjs.Dayjs) =>
  new Date(Date.UTC(d.year(), d.month(), d.date(), d.hour(), d.minute(), d.second()));

const fromFakeUtc = (d: Date, timezone: string) =>
  dayjs.tz(dayjs.utc(d).format('YYYY-MM-DD HH:mm:ss'), timezone).toDate();

const buildRule = (params: RecurrenceParams) => {
  const { recurrenceType, recurrenceInterval, timezone, endAt } = params;

  const now = dayjs().tz(timezone);
  let start = dayjs(params.startAt).tz(timezone);

  // Performance optimization: if the frequency is high (secondly/minutely)
  // and the start date is far in the past, move it forward to avoid RRule
  // iterating millions of occurrences, keeping the same phase.
  if (recurrenceType === 'secondly' || recurrenceType === 'minutely') {
    const oneHourAgo = now.subtract(1, 'hour');
    if (start.isBefore(oneHourAgo)) {
      const diffSeconds = now.diff(start, 'second');
      const intervalInSeconds = recurrenceType === 'secondly' ? (recurrenceInterval || 1) : (recurrenceInterval || 1) * 60;
      const skipSeconds = Math.floor(diffSeconds / intervalInSeconds) * intervalInSeconds;
      start = start.add(skipSeconds, 'second');
    }
  }

  const rule = new RRule({
    freq: FREQ_BY_TYPE[recurrenceType] ?? RRule.DAILY,
    interval: recurrenceInterval || 1,
    dtstart: toFakeUtc(start),
    until: endAt ? toFakeUtc(dayjs(endAt).tz(timezone)) : undefined,
    tzid: timezone,
  });

  return { rule, now, start };
};

export const calculateNextTrigger = (params: RecurrenceParams): Date | null => {
  if (!params.startAt || isNaN(new Date(params.startAt).getTime())) return null;
  const timezone = params.timezone || 'UTC';

  if (params.recurrenceType === 'once') {
    const now = dayjs().tz(timezone);
    const start = dayjs(params.startAt).tz(timezone);
    return start.isAfter(now) ? start.toDate() : null;
  }

  try {
    const { rule, now } = buildRule({ ...params, timezone });
    const next = rule.after(toFakeUtc(now), false);
    return next ? fromFakeUtc(next, timezone) : null;
  } catch (error) {
    Logger.error(`RRule Error in calculateNextTrigger: ${error}`);
    return null;
  }
};

export const getUpcomingOccurrences = (params: RecurrenceParams, count: number = 5): Date[] => {
  if (!params.startAt || isNaN(new Date(params.startAt).getTime())) return [];
  const timezone = params.timezone || 'UTC';

  if (params.recurrenceType === 'once') {
    const now = dayjs().tz(timezone);
    const start = dayjs(params.startAt).tz(timezone);
    return start.isAfter(now) ? [start.toDate()] : [];
  }

  try {
    const { rule, now } = buildRule({ ...params, timezone });
    const occurrences: Date[] = [];
    let current = toFakeUtc(now);
    for (let i = 0; i < count; i++) {
      const next = rule.after(current, i === 0);
      if (!next) break;
      occurrences.push(fromFakeUtc(next, timezone));
      current = next;
    }
    return occurrences;
  } catch (error) {
    Logger.error(`RRule Error in getUpcomingOccurrences: ${error}`);
    return [];
  }
};
