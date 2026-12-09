import React from 'react';
import {
  VisuallyHidden,
  css,
  cx,
  palette,
  spacing,
  useDarkMode,
  useFocusRing,
} from '@mongodb-js/compass-components';
import {
  ColorCircleGlyph,
  NoColorCircleGlyph,
  useConnectionColor,
} from '@mongodb-js/connection-form';

const swatchListStyles = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: spacing[200],
  margin: `${spacing[400]}px 0px`,
});

const swatchStyles = css({
  display: 'flex',
  borderRadius: '50%',
  cursor: 'pointer',
  '&:has(input:checked)': {
    boxShadow: `0 0 0 2px ${palette.black}`,
  },
});

const swatchDarkModeStyles = css({
  '&:has(input:checked)': {
    boxShadow: `0 0 0 2px ${palette.gray.light2}`,
  },
});

const NO_COLOR = 'no-color';
const GLYPH_SIZE = spacing[600] + spacing[100];

export function ColorSwatchPicker({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange(value: string | undefined): void;
}) {
  const darkMode = useDarkMode();
  // Focus lands on the visually hidden radio, so the ring goes on its label.
  const focusRingProps = useFocusRing({
    outer: true,
    focusWithin: true,
    radius: GLYPH_SIZE / 2,
  });
  const { connectionColorCodes, connectionColorToHex, connectionColorToName } =
    useConnectionColor();

  const options = [
    { code: NO_COLOR, label: 'No color', hex: null },
    ...connectionColorCodes().map((code) => ({
      code,
      label: connectionColorToName(code),
      hex: connectionColorToHex(code),
    })),
  ];

  return (
    <div role="radiogroup" aria-label="Color" className={swatchListStyles}>
      {options.map(({ code, label, hex }) => (
        <label
          key={code}
          title={label}
          className={cx(
            swatchStyles,
            darkMode && swatchDarkModeStyles,
            focusRingProps.className
          )}
          data-testid={`color-swatch-${code}`}
        >
          <VisuallyHidden>
            <input
              type="radio"
              name="folder-color"
              value={code}
              aria-label={label}
              checked={(value ?? NO_COLOR) === code}
              onChange={() => onChange(code === NO_COLOR ? undefined : code)}
            />
          </VisuallyHidden>
          {hex ? (
            <ColorCircleGlyph hexColor={hex} size={GLYPH_SIZE} />
          ) : (
            <NoColorCircleGlyph size={GLYPH_SIZE} />
          )}
        </label>
      ))}
    </div>
  );
}
