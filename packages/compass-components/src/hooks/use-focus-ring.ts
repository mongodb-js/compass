import {
  spacing,
  focusRing as lgFocusRing,
  hoverRing as lgHoverRing,
} from '@leafygreen-ui/tokens';
import { css, cx } from '@leafygreen-ui/emotion';
import { palette } from '@leafygreen-ui/palette';
import { useLayoutEffect, useMemo } from 'react';
import { useDarkMode } from './use-theme';

const focusOutlineColorVar = '--compass-focus-outline-color';

export const focusOutlineColor = `var(${focusOutlineColorVar})`;

/**
 * Set on :root so that it also applies to popovers portaled outside of the
 * Compass root element (e.g. to the Cloud UI body in compass-web)
 */
export function useFocusOutlineColorVariable(darkMode: boolean) {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    // TODO(COMPASS-10860): Matches the ring colors of the `focusRing` token
    // from LG, which doesn't expose them directly. Via has a `border.focus`
    // token, not used yet because the two systems' colors differ
    style.setProperty(
      focusOutlineColorVar,
      darkMode ? palette.blue.light1 : palette.blue.base
    );
    return () => {
      style.removeProperty(focusOutlineColorVar);
    };
  }, [darkMode]);
}

const focusRingStyles = css({
  position: 'relative',
  outline: 'none',
  '&::after': {
    position: 'absolute',
    content: '""',
    pointerEvents: 'none',
    top: 4,
    right: 4,
    bottom: 4,
    left: 4,
    borderRadius: spacing[100],
    boxShadow: `0 0 0 0 transparent`,
    transition: 'box-shadow .16s ease-in',
    zIndex: 1,
  },
});

const focusRingVisibleStyles = (darkMode: boolean) =>
  css({
    '&::after': {
      boxShadow: `${
        lgFocusRing[darkMode ? 'dark' : 'light'].default
      } !important`,
      transitionTimingFunction: 'ease-out',
    },
  });

const focusRingHoverVisibleStyles = (darkMode: boolean) =>
  css({
    '&::after': {
      boxShadow: lgHoverRing[darkMode ? 'dark' : 'light'].gray,
      transitionTimingFunction: 'ease-out',
    },
  });

const focusRingVisible = (darkMode: boolean) =>
  css({
    // It's important that we only show focus ring when the focus is determined by
    // the browser as "visible". This means that e.g., buttons will only get the
    // ring around them when navigating application with a keyboard and not just
    // clicking a button which can be annoying
    //
    // https://developer.mozilla.org/en-US/docs/Web/CSS/:focus-visible
    '&:focus-visible': focusRingVisibleStyles(darkMode),
  });

/**
 * Default focus ring styles. Can be used for simple cases where we want the
 * default ring with no customization at all. Not theme-aware (always uses the
 * light mode ring), prefer `useFocusRing` where possible
 */
export const focusRing = css(focusRingStyles, focusRingVisible(false));

const focusRingDark = css(focusRingStyles, focusRingVisible(true));

const focusRingOuter = css({
  '&::after': {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
});

const focusRingWithinLight = css({
  '&:focus-within': focusRingVisibleStyles(false),
});

const focusRingWithinDark = css({
  '&:focus-within': focusRingVisibleStyles(true),
});

const focusRingHover = (darkMode: boolean) =>
  css({
    '&:hover': focusRingHoverVisibleStyles(darkMode),
  });

/**
 * Provides focus ring styles with a few additional options allowing to override
 * default style
 *
 * @param options
 * @param options.outer show focus ring outside the component (default: false)
 * @param options.focusWithin show focus ring on focus within instead of focus visible (default: false)
 * @param options.hover show focus ring on hover in addition to focus (default: false)
 * @param options.radius focus ring radius (default: 4px or spacing[100] from leafygreen)
 * @returns props to apply to the component
 */
export function useFocusRing({
  outer = false,
  focusWithin = false,
  hover = false,
  radius,
}: {
  /** show focus ring outside the component (default: false) */
  outer?: boolean;
  /** show focus ring on focus within in addition to focus visible (default: false) */
  focusWithin?: boolean;
  /** show focus ring on hover in addition to focus (default: false) */
  hover?: boolean;
  /** focus ring radius (default: 4px or spacing[100] from leafygreen) */
  radius?: number;
} = {}) {
  const darkMode = useDarkMode();
  const outerClass = useMemo(() => {
    return outer && focusRingOuter;
  }, [outer]);

  const radiusClass = useMemo(() => {
    return (
      typeof radius === 'number' &&
      css({
        '&::after': {
          borderRadius: radius,
        },
      })
    );
  }, [radius]);

  const focusWithinClass = useMemo(() => {
    return (
      focusWithin && (darkMode ? focusRingWithinDark : focusRingWithinLight)
    );
  }, [focusWithin, darkMode]);

  const hoverClass = useMemo(() => {
    return hover && focusRingHover(!!darkMode);
  }, [hover, darkMode]);

  return {
    className: cx(
      darkMode ? focusRingDark : focusRing,
      outerClass,
      radiusClass,
      focusWithinClass,
      hoverClass
    ),
  };
}
