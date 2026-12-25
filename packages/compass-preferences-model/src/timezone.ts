import type { GlyphName } from '@mongodb-js/compass-components';

// Creating a formatter is by far the slowest part of reading an offset, so code
// that needs several offsets of one timezone should share one
function createOffsetFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    timeZoneName: 'longOffset',
  });
}

function getTimezoneLongOffset(
  formatter: Intl.DateTimeFormat,
  date: Date = new Date()
): string | undefined {
  const parts = formatter.formatToParts(date);
  return parts.find((p) => p.type === 'timeZoneName')?.value;
}

export function getUtcOffset(
  timeZone: string,
  formatter = createOffsetFormatter(timeZone)
): string | undefined {
  const offset = getTimezoneLongOffset(formatter);
  return offset === 'GMT' ? 'UTC+00:00' : offset?.replace('GMT', 'UTC');
}

/**
 * Detects daylight savings time by comparing the timezone's UTC offset on
 * January 1 and July 1 of the current year. A different offset indicates
 * a seasonal clock change.
 *
 * Using UTC dates keeps interpretation independent of the system timezone.
 */
export function timezoneObservesDaylightSavings(
  timeZone: string,
  formatter = createOffsetFormatter(timeZone)
): boolean {
  const year = new Date().getFullYear();
  const janOffset = getTimezoneLongOffset(
    formatter,
    new Date(Date.UTC(year, 0, 1))
  );
  const julyOffset = getTimezoneLongOffset(
    formatter,
    new Date(Date.UTC(year, 6, 1))
  );
  return janOffset !== julyOffset;
}

export const SYSTEM_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const TIMEZONES = [
  ...new Set([
    'UTC', // Always show UTC as first option
    SYSTEM_TIMEZONE, // Followed by the system timezone
    ...(Intl.supportedValuesOf?.('timeZone') ?? []),
  ]),
];

export function isSupportedTimezone(timeZone: string): boolean {
  if (TIMEZONES.includes(timeZone)) {
    return true;
  }
  try {
    // The above check should be sufficient in most of the cases, but mms has some really old
    // timezone names hard-coded (check `/v2/timezones`). We have 6 timezone names that are not
    // part of the TIMEZONES list above, but are still valid timezone names and Intl supports
    // them. So we are checking if the timezone is valid by trying to create a DateTimeFormat
    // object with it.
    //
    // 1. America/Indiana/Indianapolis -> America/Indianapolis
    // 2. America/Argentina/Buenos_Aires -> America/Buenos_Aires
    // 3. Etc/UTC -> UTC
    // 4. Asia/Kolkata -> Asia/Calcutta
    // 5. Asia/Kathmandu -> Asia/Katmandu
    // 6. Asia/Chongqing -> Asia/Shanghai
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export type TimezoneOption = {
  label: string;
  description?: string;
  glyph?: GlyphName;
};

function getTimezoneOption(tz: string): TimezoneOption {
  const formatter = createOffsetFormatter(tz);
  const observesDaylightSavings = timezoneObservesDaylightSavings(
    tz,
    formatter
  );

  const label =
    tz === 'UTC'
      ? 'UTC+00:00'
      : `(${getUtcOffset(tz, formatter) ?? ''}) - ${tz}`;
  const description =
    tz === 'UTC'
      ? 'Coordinated Universal Time'
      : tz === SYSTEM_TIMEZONE
        ? "Your system's timezone"
        : observesDaylightSavings
          ? 'Observes daylight savings.'
          : undefined;

  return {
    label,
    description,
    glyph: observesDaylightSavings ? 'Sun' : undefined,
  };
}

let timezoneOptions: Record<string, TimezoneOption> | undefined;

// Only built when something asks for it. It formats dates in more than 400
// timezones, this module is loaded at startup by the main process and by every
// window, and only the settings modal shows the result.
export function getTimezoneOptions(): Record<string, TimezoneOption> {
  timezoneOptions ??= Object.fromEntries(
    TIMEZONES.map((tz) => [tz, getTimezoneOption(tz)])
  );
  return timezoneOptions;
}
