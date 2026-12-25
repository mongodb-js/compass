import React, { useMemo } from 'react';
import { css } from '@leafygreen-ui/emotion';

import { InlineDefinition } from '../inline-definition';
import { useBSONDisplayOptions } from './bson-display-options-context';
import { bsonValueDisplayVar } from './bson-utils';

function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

// Creating a formatter is slow, so we keep it and reuse it.
// The timezone comes from Settings and we never pass a locale,
// so there's usually just one in here.
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function getDateFormatter(
  timezone: string,
  locale?: string
): Intl.DateTimeFormat {
  const key = `${locale ?? ''}|${timezone}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      timeZone: isValidTimezone(timezone) ? timezone : 'UTC',
      dateStyle: 'long',
      timeStyle: 'long',
    });
    dateFormatters.set(key, formatter);
  }
  return formatter;
}

/**
 * Exported for tests only.
 * @internal
 */
export function formatDateWithTimezone(
  value: Date | number | string,
  timezone = 'UTC',
  locale?: string
): string {
  const date = value instanceof Date ? value : new Date(value);

  if (isNaN(date.valueOf())) {
    return 'Invalid Date';
  }

  try {
    return getDateFormatter(timezone, locale).format(date);
  } catch {
    return 'Invalid Date';
  }
}

// Inline styles to make things more easily copy-pasteable.
const containerStyles = css({
  display: 'inline',
  whiteSpace: 'normal',
  [bsonValueDisplayVar]: 'inline',
});

const valueStyles = css({
  display: 'inline',
  paddingRight: '8px',
});

const dateWithTimezoneHintStyles = css({
  userSelect: 'none',
});

export function DateWithTimezoneHint({
  value,
  children,
}: {
  value: Date | number | string;
  children: React.ReactNode;
}) {
  const { timezone } = useBSONDisplayOptions();
  const timezoneFormattedValue = useMemo(() => {
    return formatDateWithTimezone(value, timezone);
  }, [value, timezone]);
  return (
    <span className={containerStyles}>
      <span className={valueStyles}>{children}</span>
      <wbr />
      <InlineDefinition
        className={dateWithTimezoneHintStyles}
        data-testid="date-with-timezone-hint"
        definition="This personal timezone display preference may be configured in Compass Settings."
      >
        {timezoneFormattedValue}
      </InlineDefinition>
    </span>
  );
}
