import React, { useCallback } from 'react';
import { spacing } from '@leafygreen-ui/tokens';
import { css, cx } from '@leafygreen-ui/emotion';
import { palette } from '@leafygreen-ui/palette';
import { useDarkMode } from '../hooks/use-theme';
import { Checkbox } from './leafygreen';

export const checkboxStyles = css({
  padding: spacing[100],
});

export const checkboxSelectAllStyles = css({ paddingRight: 0 });

export const containerStyles = css({
  display: 'flex',
  flexDirection: 'column',
});

const evenRowStylesDark = css({ backgroundColor: palette.gray.dark3 });
const evenRowStylesLight = css({ backgroundColor: palette.gray.light3 });

export const listHeaderStyles = css({
  display: 'flex',
  alignItems: 'center',
  fontWeight: 600,
  borderBottom: `${spacing[100]}px solid ${palette.gray.light2}`,
  flexShrink: 0,
  padding: `${spacing[100]}px 0px`,
});
export const listBodyStyles = css({
  overflow: 'auto',
});
const listItemStyles = css({
  padding: `${spacing[100]}px 0px`,
});
const listItemWithIconStyles = css({
  display: 'flex',
  alignItems: 'center',
});
const iconLabelStyles = css({
  display: 'flex',
  alignItems: 'center',
  gap: spacing[100],
  flex: 1,
});

export const selectAllLabelStyles = css({ lineHeight: '16px' });

export type SelectItem = {
  id: string;
  selected: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
};

type SelectListProps<T extends SelectItem> = {
  items: T[];
  label: {
    displayLabelKey: string & keyof T;
    ariaLabelKey?: string & keyof T;
    name: string | JSX.Element;
  };
  onChange: (newList: T[]) => void;
  disabled?: boolean;
  className?: string;
};

export function SelectList<T extends SelectItem>(
  props: SelectListProps<T>
): React.ReactElement {
  const { items, label, disabled, onChange } = props;

  const isDarkMode = useDarkMode();
  const evenRowStyles = isDarkMode ? evenRowStylesDark : evenRowStylesLight;

  const selectAll = items.every((item) => item.selected);
  const selectNone = items.every((item) => !item.selected);

  const allOptionsDisabled = items.every((item) => item.disabled);

  const handleSelectAllChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onChange(
        items.map((item) => ({
          ...item,
          selected: item.disabled ? item.selected : !!e.target.checked,
        }))
      );
    },
    [items, onChange]
  );
  const handleSelectItemChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onChange(
        items.map((item) =>
          e.target.name === `select-${item.id}`
            ? {
                ...item,
                selected: item.disabled ? item.selected : !!e.target.checked,
              }
            : item
        )
      );
    },
    [items, onChange]
  );

  return (
    <div className={cx(props.className, containerStyles)}>
      <div className={listHeaderStyles}>
        <Checkbox
          className={cx(checkboxStyles, checkboxSelectAllStyles)}
          id="select-list-all"
          data-testid="select-list-all-checkbox"
          aria-label="Select all"
          onChange={handleSelectAllChange}
          checked={selectAll}
          indeterminate={!selectAll && !selectNone}
          disabled={disabled || allOptionsDisabled}
        />
        <div className={selectAllLabelStyles}>{label.name}</div>
      </div>
      <div className={listBodyStyles}>
        {items.map((item, index) => (
          <div
            className={cx(
              listItemStyles,
              !!item.icon && listItemWithIconStyles,
              index % 2 === 0 && evenRowStyles
            )}
            key={`select-list-item-${item.id}`}
            data-testid={`select-list-item-${item.id}`}
          >
            <Checkbox
              className={checkboxStyles}
              key={`select-${item.id}`}
              id={`select-${item.id}`}
              name={`select-${item.id}`}
              data-testid={`select-${item.id}`}
              label={
                item.icon
                  ? undefined
                  : (item[label.displayLabelKey] as React.ReactNode)
              }
              aria-label={
                item[label.ariaLabelKey ?? label.displayLabelKey] as string
              }
              onChange={handleSelectItemChange}
              checked={item.selected}
              disabled={item.disabled || disabled}
            />
            {!!item.icon && (
              <div className={iconLabelStyles}>
                {item.icon}
                {item[label.displayLabelKey] as React.ReactNode}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
