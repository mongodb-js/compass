import ReactDOM from 'react-dom';
import React, {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DrawerLayout,
  DisplayMode as DrawerDisplayMode,
  useDrawerToolbarContext,
  type DrawerLayoutProps,
} from '@leafygreen-ui/drawer';
import { css, cx } from '@leafygreen-ui/emotion';
import { palette } from '@leafygreen-ui/palette';
import { isEqual } from 'lodash';
import { BaseFontSize, fontWeights } from '@leafygreen-ui/tokens';
import { useSyncStateOnPropChange } from '../hooks/use-sync-state-on-prop-change';
import { rafraf } from '../utils/rafraf';
import { useInitialValue } from '../hooks/use-initial-value';
import { useCurrentValueRef } from '../hooks/use-current-value-ref';
import { useDarkMode } from '../hooks/use-theme';
import { useStackedComponent } from '../hooks/use-stacked-component';
import { GuideCue, type GuideCueProps } from './guide-cue/guide-cue';

type ToolbarData = Required<DrawerLayoutProps>['toolbarData'];

type SectionData = ToolbarData[number];

type DrawerSectionProps = Omit<SectionData, 'content' | 'onClick'> & {
  // Title exists in DrawerLayoutProps, but is optional, whereas for us it needs
  // to be required (also due to merging of types inside leafygreen, we can't
  // convince typescript that our toolbarData is compatible with lg toolbarData
  // if that is not explicit)
  title: React.ReactNode;
  /**
   * If `true` will automatically open the section when first mounted. Default: `false`
   */
  autoOpen?: boolean;
  /**
   * Allows to control item oder in the drawer toolbar, items without the order
   * provided will stay unordered at the bottom of the list
   */
  order?: number;
  guideCue?: GuideCueProps<HTMLButtonElement>;
  // TODO(COMPASS-10475): Cleanup workaround for drawer beforeSectionHide
  /**
   * Called before the drawer section is hidden (closed or switched away from).
   * If the callback resolves to `false`, the drawer will not be hidden.
   */
  beforeSectionHide?: () => Promise<boolean>;
  /**
   * When `true`, renders this section's content in a fixed overlay covering
   * the full viewport instead of the regular (narrow, resizable-up-to-a-cap)
   * drawer panel. LeafyGreen's embedded DrawerLayout has no public API to
   * resize or expand the panel itself, so content with its own "expand to
   * fullscreen" affordance (e.g. the assistant-sdk chat) needs the host to
   * grow the section's container instead.
   */
  fullscreen?: boolean;
};

type DrawerOpenStateContextValue = boolean;

type DrawerSetOpenStateContextValue = (isOpen: boolean) => void;

type DrawerActionsContextValue = {
  current: {
    openDrawer: (id: string) => void;
    closeDrawer: () => void;
    updateToolbarData: (data: DrawerSectionProps) => void;
    removeToolbarData: (id: string) => void;
    setCurrent: (
      fn: (current: DrawerActionsContextValue['current']) => void
    ) => void;
  };
};

const DrawerStateContext = React.createContext<DrawerSectionProps[]>([]);

const DrawerOpenStateContext =
  React.createContext<DrawerOpenStateContextValue>(false);

const DrawerSetOpenStateContext =
  React.createContext<DrawerSetOpenStateContextValue>(() => {});

type DrawerCurrentTabStateContextValue = string | null;

type DrawerSetCurrentTabContextValue = (currentTab: string | null) => void;

const DrawerCurrentTabStateContext =
  React.createContext<DrawerCurrentTabStateContextValue>(null);

const DrawerSetCurrentTabContext =
  React.createContext<DrawerSetCurrentTabContextValue>(() => {});

const DrawerActionsContext = React.createContext<DrawerActionsContextValue>({
  current: {
    openDrawer: () => undefined,
    closeDrawer: () => undefined,
    updateToolbarData: () => undefined,
    removeToolbarData: () => undefined,
    setCurrent: () => undefined,
  },
});

// TODO(COMPASS-10475): Cleanup workaround for drawer beforeSectionHide
type BeforeSectionHideContextValue = {
  callbacks: React.MutableRefObject<
    Record<string, (() => Promise<boolean>) | undefined>
  >;
  register: (id: string, callback: () => Promise<boolean>) => void;
  unregister: (id: string) => void;
  /**
   * Check if the current drawer section allows hiding. Returns true if hiding
   * is allowed, false if it should be prevented.
   */
  checkBeforeHide: (currentTabId: string | null) => Promise<boolean>;
};

const BeforeSectionHideContext =
  React.createContext<BeforeSectionHideContextValue>({
    callbacks: { current: {} },
    register: () => {},
    unregister: () => {},
    checkBeforeHide: () => Promise.resolve(true),
  });

/**
 * Drawer component that keeps track of drawer rendering state and provides
 * context to all places that require it. Separating it from DrawerAnchor and
 * DrawerSection allows to freely move the actual drawer around while allowing
 * the whole application access to the Drawer state, not only parts of it
 * wrapped in the Drawer
 *
 * @example
 *
 * function App() {
 *   return (
 *     <DrawerContentProvider>
 *       <DrawerAnchor>
 *         <Content></Content>
 *       </DrawerAnchor>
 *     </DrawerContentProvider>
 *   )
 * }
 *
 * function Content() {
 *   const [showDrawerSection, setShowDrawerSection] = useState(false);
 *   return (
 *     <>
 *       <button onClick={() => setShowDrawerSection(true)}></button>
 *       {showDrawerSection &&
 *         <DrawerSection id="section-1" title="Drawer Title">
 *           This will be rendered inside the drawer
 *         </>
 *       )}
 *     </>
 *   )
 * }
 */
export const DrawerContentProvider: React.FunctionComponent<{
  onDrawerSectionOpen?: (drawerSectionId: string) => void;
  onDrawerSectionHide?: (drawerSectionId: string) => void;
  children?: React.ReactNode;
}> = ({ onDrawerSectionOpen, onDrawerSectionHide, children }) => {
  const [drawerState, setDrawerState] = useState<DrawerSectionProps[]>([]);
  const [drawerOpenState, setDrawerOpenState] =
    useState<DrawerOpenStateContextValue>(false);
  const [drawerCurrentTab, setDrawerCurrentTab] =
    useState<DrawerCurrentTabStateContextValue>(null);
  const drawerActions = useRef<DrawerActionsContextValue['current']>({
    openDrawer: () => undefined,
    closeDrawer: () => undefined,
    updateToolbarData: (data: DrawerSectionProps) => {
      setDrawerState((prevState) => {
        const itemIndex = prevState.findIndex((item) => {
          return item.id === data.id;
        });
        if (itemIndex === -1) {
          return [...prevState, data];
        }
        const newState = [...prevState];
        newState[itemIndex] = data;
        return newState;
      });
    },
    removeToolbarData: (id: string) => {
      setDrawerState((prevState) => {
        return prevState.filter((data) => {
          return data.id !== id;
        });
      });
    },
    setCurrent: (fn) => {
      fn(drawerActions.current);
    },
  });

  // TODO(COMPASS-10475): Cleanup workaround for drawer beforeSectionHide
  const beforeSectionHideCallbacksRef = useRef<
    Record<string, (() => Promise<boolean>) | undefined>
  >({});

  const beforeSectionHideContextValue =
    useInitialValue<BeforeSectionHideContextValue>(() => {
      return {
        callbacks: beforeSectionHideCallbacksRef,
        register: (id, callback) => {
          beforeSectionHideCallbacksRef.current[id] = callback;
        },
        unregister: (id) => {
          delete beforeSectionHideCallbacksRef.current[id];
        },
        checkBeforeHide: async (currentTabId) => {
          if (!currentTabId) {
            return true;
          }
          const callback = beforeSectionHideCallbacksRef.current[currentTabId];
          if (!callback) {
            return true;
          }
          try {
            return await callback();
          } catch {
            return true; // default to allowing hide if the callback throws
          }
        },
      };
    });

  const prevDrawerCurrentTabRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (drawerCurrentTab === prevDrawerCurrentTabRef.current) {
      // ignore unless it changed
      return;
    }

    if (drawerCurrentTab) {
      onDrawerSectionOpen?.(drawerCurrentTab);
    }

    if (prevDrawerCurrentTabRef.current) {
      onDrawerSectionHide?.(prevDrawerCurrentTabRef.current);
    }

    prevDrawerCurrentTabRef.current = drawerCurrentTab;
  }, [drawerCurrentTab, onDrawerSectionHide, onDrawerSectionOpen]);

  return (
    <DrawerStateContext.Provider value={drawerState}>
      <DrawerOpenStateContext.Provider value={drawerOpenState}>
        <DrawerSetOpenStateContext.Provider value={setDrawerOpenState}>
          <DrawerCurrentTabStateContext.Provider value={drawerCurrentTab}>
            <DrawerSetCurrentTabContext.Provider value={setDrawerCurrentTab}>
              <DrawerActionsContext.Provider value={drawerActions}>
                <BeforeSectionHideContext.Provider
                  value={beforeSectionHideContextValue}
                >
                  {children}
                </BeforeSectionHideContext.Provider>
              </DrawerActionsContext.Provider>
            </DrawerSetCurrentTabContext.Provider>
          </DrawerCurrentTabStateContext.Provider>
        </DrawerSetOpenStateContext.Provider>
      </DrawerOpenStateContext.Provider>
    </DrawerStateContext.Provider>
  );
};

const DrawerContextGrabber: React.FunctionComponent<{
  children?: React.ReactNode;
}> = ({ children }) => {
  const drawerToolbarContext = useDrawerToolbarContext();
  const openStateSetter = useContext(DrawerSetOpenStateContext);
  const currentTabSetter = useContext(DrawerSetCurrentTabContext);
  const actions = useContext(DrawerActionsContext);

  actions.current.setCurrent((current) => {
    current.openDrawer = drawerToolbarContext.openDrawer;
    current.closeDrawer = drawerToolbarContext.closeDrawer;
  });

  useEffect(() => {
    openStateSetter(drawerToolbarContext.isDrawerOpen);
  }, [drawerToolbarContext.isDrawerOpen, openStateSetter]);

  useEffect(() => {
    const currentTab =
      drawerToolbarContext.getActiveDrawerContent()?.id ?? null;

    currentTabSetter(currentTab);
  }, [drawerToolbarContext, currentTabSetter]);

  return <>{children}</>;
};

// Leafygreen Drawer gets right in the middle of our layout messing up most of
// the expectations for the workspace layouting. We override those to make them
// more flexible
const drawerLayoutFixesStyles = css({
  // content section
  '& > div:nth-child(1)': {
    display: 'flex',
    alignItems: 'stretch',
    overflow: 'auto',
  },

  // drawer section
  '& > div:nth-child(2) > div': {
    // hiding the border border as we already have one in the place where the
    // Anchor is currently rendered
    borderTop: 'none',
    borderBottom: 'none',

    // Settings inline-size allows us to use @container queries inside the drawer section.
    containerType: 'inline-size',
  },

  // drawer content > title content
  '& > div:nth-child(2) > div:nth-child(2) > div:nth-child(2) > div:first-child > div:first-child > div:first-child':
    {
      // fix for the flex parent not allowing flex children to collapse if they
      // are overflowing the container
      minWidth: 0,
    },

  // drawer content > title bar
  // Shrunk so this chrome (shared by every drawer section) reads as a lighter
  // divider rather than competing with content that renders its own header
  // row (e.g. the assistant-sdk chat's name/new-conversation/expand row).
  '& > div:nth-child(2) > div:nth-child(2) > div:nth-child(2) > div:first-child > div:first-child':
    {
      height: 'auto',
      padding: '8px 16px',
    },
});

const emptyDrawerLayoutFixesStyles = css({
  // Otherwise causes a weird content animation when the drawer becomes empty,
  // the only way not to have this oterwise is to always keep the drawer toolbar
  // on the screen and this eats up precious screen space
  transition: 'none',
  // Leafygreen removes areas when there are no drawer sections and this just
  // completely breaks the grid and messes up the layout
  gridTemplateAreas: '"content drawer"',
  // Bug in leafygreen where if `toolbarData` becomes empty while the drawer is
  // open, it never resets this value to the one that would allow drawer section
  // to collapse
  gridTemplateColumns: 'auto 0 !important',

  // template-columns 0 doesn't do anything if the content actually takes space,
  // so we override the values to hide the drawer toolbar when there's nothing
  // to show
  '& > div:nth-child(2)': {
    width: '0 !important',
    overflow: 'hidden',
  },
});

const drawerSectionPortalStyles = css({
  minWidth: '100%',
  minHeight: '100%',
  height: '100%',
});

const drawerSectionContentNodeStyles = css({
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  width: '100%',
  // The portaled content is a flex item of this column, so it needs an
  // explicit flex-basis to stretch to the full height - otherwise it sizes to
  // its own content and any height:100% inside it (e.g. AssistantChat's own
  // scroll region) resolves against an auto-sized parent instead of a
  // definite one, silently growing instead of scrolling.
  '& > *': {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
});

// Appended directly to `document.body` (bypassing the drawer grid, which
// uses `container-type: inline-size` and so would otherwise act as the
// containing block for `position: fixed`, trapping it inside the narrow
// drawer column instead of the actual viewport).
const fullscreenSectionStyles = css({
  position: 'fixed',
  inset: 0,
});

const fullscreenSectionLightStyles = css({
  background: palette.white,
});

const fullscreenSectionDarkStyles = css({
  background: palette.black,
});

// Sits just below the zIndex used for LeafyGreen stacked components (modal,
// toast, popover) so those can still render above a fullscreen drawer section.
const FULLSCREEN_SECTION_FALLBACK_Z_INDEX = 1000;

/**
 * A single DOM node that hosts a DrawerSection's content for the section's
 * entire lifetime. React always portals into this one, stable node, so it is
 * never unmounted/remounted by toggling `fullscreen` - React's portal
 * reconciliation treats a changed portal *target* as a brand-new fiber (even
 * at the same JSX position), which would otherwise reset AssistantChat's
 * scroll position and any unsent draft. Switching between the regular drawer
 * panel and the fullscreen overlay instead happens by moving this same node
 * (via plain DOM `appendChild`) between the two locations, which preserves
 * all component and native DOM state across the switch.
 */
function useDrawerSectionContentNode(
  fullscreen: boolean | undefined,
  darkMode: boolean | undefined,
  portalNode: Element | null
): HTMLDivElement {
  const node = useMemo(() => {
    return document.createElement('div');
  }, []);

  const stackedComponent = useStackedComponent();
  const zIndex =
    (stackedComponent?.zIndex ?? FULLSCREEN_SECTION_FALLBACK_Z_INDEX) - 1;

  useLayoutEffect(() => {
    // `node` is a plain DOM node we own (not React-rendered), so mutating its
    // className/style directly is the correct way to keep it styled - it's
    // not a value that participates in render memoization.
    // eslint-disable-next-line react-hooks/immutability
    node.className = cx(
      drawerSectionContentNodeStyles,
      fullscreen && fullscreenSectionStyles,
      fullscreen &&
        (darkMode ? fullscreenSectionDarkStyles : fullscreenSectionLightStyles)
    );
    // eslint-disable-next-line react-hooks/immutability
    node.style.zIndex = fullscreen ? String(zIndex) : '';
  }, [node, fullscreen, darkMode, zIndex]);

  useLayoutEffect(() => {
    if (fullscreen) {
      document.body.appendChild(node);
      return () => {
        node.remove();
      };
    }
    if (portalNode) {
      portalNode.appendChild(node);
      return () => {
        node.remove();
      };
    }
    return undefined;
  }, [fullscreen, portalNode, node]);

  return node;
}

// Leafygreen dynamically changes styles of the title group based on whether or
// not title is a `string` or a `ReactNode`, we want it to consistently have
// bold title styles no matter what title you provided, so we wrap it in our own
// container
const drawerTitleGroupStyles = css({
  width: '100%',
  fontSize: BaseFontSize.Body2,
  fontWeight: fontWeights.bold,
});

/**
 * DrawerAnchor component will render the drawer in any place it is rendered.
 * This component has to wrap any content that Drawer will be shown near
 */
export const DrawerAnchor: React.FunctionComponent<{
  children?: React.ReactNode;
}> = ({ children }) => {
  const actions = useContext(DrawerActionsContext);
  const drawerSectionItems = useContext(DrawerStateContext);
  const currentDrawerTab = useContext(DrawerCurrentTabStateContext);
  const { callbacks: beforeSectionHideCallbacks, checkBeforeHide } = useContext(
    BeforeSectionHideContext
  );
  const prevDrawerSectionItems = useRef<DrawerSectionProps[]>([]);
  useEffect(() => {
    const prevIds = new Set(
      prevDrawerSectionItems.current.map((data) => {
        return data.id;
      })
    );
    for (const item of drawerSectionItems) {
      if (!prevIds.has(item.id) && item.autoOpen) {
        rafraf(() => {
          actions.current.openDrawer(item.id);
        });
      }
    }
    prevDrawerSectionItems.current = drawerSectionItems;
  }, [actions, drawerSectionItems]);
  const toolbarData = useMemo(() => {
    return drawerSectionItems
      .map((data) => {
        return {
          hasPadding: false,
          ...data,
          title: (
            <div key={data.id} className={drawerTitleGroupStyles}>
              {data.title}
            </div>
          ),
          content: (
            <div
              key={data.id}
              data-drawer-section={data.id}
              className={drawerSectionPortalStyles}
            ></div>
          ),
        };
      })
      .sort(({ order: orderA = Infinity }, { order: orderB = Infinity }) => {
        return orderB < orderA ? 1 : orderB > orderA ? -1 : 0;
      });
  }, [drawerSectionItems]);

  const [toolbarIconNodes, setToolbarIconNodes] = useState<
    Record<string, HTMLButtonElement | undefined>
  >({});

  // TODO(COMPASS-10475): Cleanup workaround for drawer beforeSectionHide
  // Intercept clicks on toolbar buttons and close button to route through guarded functions
  useLayoutEffect(
    function () {
      const drawerEl = document.querySelector('.compass-drawer-anchor');
      if (!drawerEl) {
        return;
      }

      // Flag to prevent concurrent checkBeforeHide operations
      let isChecking = false;

      const handleClick = (event: Event) => {
        // Find the clicked button
        const target = event.target as HTMLElement;
        const button = target.closest<HTMLButtonElement>('button[aria-label]');
        if (!button) {
          return;
        }

        // Ensure the button is within the drawer toolbar/header area (not in content)
        // LeafyGreen drawer toolbar has data-lgid ending with "-toolbar"
        // The close button may be in a different area, so also check for close button lgid
        const isInToolbarOrHeader =
          button.closest('[data-lgid$="-toolbar"]') ||
          button.matches('[data-lgid$="-close_button"]') ||
          button.closest('[data-lgid$="-close_button"]');
        if (!isInToolbarOrHeader) {
          return;
        }

        // Determine what action this button triggers
        const label = button.getAttribute('aria-label');
        const clickedToolbarItem = toolbarData.find(
          (item) => item.label === label
        );
        const isCloseButton = label === 'Close drawer';

        if (!clickedToolbarItem && !isCloseButton) {
          return;
        }

        // Check if the currently open drawer has a beforeSectionHide callback
        if (!currentDrawerTab) {
          return;
        }

        const beforeHideCallback =
          beforeSectionHideCallbacks.current[currentDrawerTab];
        if (!beforeHideCallback) {
          return;
        }

        // Prevent concurrent checkBeforeHide operations
        if (isChecking) {
          return;
        }

        // Prevent LeafyGreen from handling - we'll call our guarded functions instead
        event.stopPropagation();
        event.preventDefault();

        isChecking = true;

        // Determine which guarded action to call
        if (isCloseButton) {
          // Close drawer
          void checkBeforeHide(currentDrawerTab)
            .then((canHide) => {
              if (canHide) {
                actions.current.closeDrawer();
              }
            })
            .catch(() => {
              // If checkBeforeHide throws, allow the action to proceed
              actions.current.closeDrawer();
            })
            .finally(() => {
              isChecking = false;
            });
        } else if (clickedToolbarItem) {
          if (clickedToolbarItem.id === currentDrawerTab) {
            // Clicking the same tab closes the drawer
            void checkBeforeHide(currentDrawerTab)
              .then((canHide) => {
                if (canHide) {
                  actions.current.closeDrawer();
                }
              })
              .catch(() => {
                // If checkBeforeHide throws, allow the action to proceed
                actions.current.closeDrawer();
              })
              .finally(() => {
                isChecking = false;
              });
          } else {
            // Switching to a different tab
            void checkBeforeHide(currentDrawerTab)
              .then((canHide) => {
                if (canHide) {
                  actions.current.openDrawer(clickedToolbarItem.id);
                }
              })
              .catch(() => {
                // If checkBeforeHide throws, allow the action to proceed
                actions.current.openDrawer(clickedToolbarItem.id);
              })
              .finally(() => {
                isChecking = false;
              });
          }
        }
      };

      // Use capture phase to intercept before LeafyGreen handles the click
      drawerEl.addEventListener('click', handleClick, true);

      return () => {
        drawerEl.removeEventListener('click', handleClick, true);
      };
    },
    [
      toolbarData,
      currentDrawerTab,
      beforeSectionHideCallbacks,
      checkBeforeHide,
      actions,
    ]
  );

  useLayoutEffect(
    function () {
      const drawerEl = document.querySelector('.compass-drawer-anchor');
      if (!drawerEl) {
        throw new Error(
          'Can not use DrawerSection without DrawerAnchor being mounted on the page'
        );
      }

      function check() {
        if (!drawerEl) {
          return;
        }
        const nodes: Record<string, HTMLButtonElement | undefined> =
          Object.create(null);
        for (const item of toolbarData) {
          if (!item.guideCue) {
            continue;
          }

          const button = drawerEl.querySelector<HTMLButtonElement>(
            `button[aria-label="${item.label}"]`
          );
          if (button) {
            nodes[item.id] = button;
          }
        }

        setToolbarIconNodes((oldNodes) => {
          // account for removed nodes by checking all keys of both old and new
          for (const id of Object.keys({ ...oldNodes, ...nodes })) {
            if (nodes[id] !== oldNodes[id]) {
              return nodes;
            }
          }
          return oldNodes;
        });
      }
      check();

      const mutationObserver = new MutationObserver(() => {
        check();
      });

      // use a mutation observer because at least in unit tests the button
      // elements don't exist immediately
      mutationObserver.observe(drawerEl, {
        subtree: true,
        childList: true,
      });
      return () => {
        mutationObserver.disconnect();
      };
    },
    [toolbarData]
  );

  return (
    <>
      {toolbarData.map((item) => {
        return (
          toolbarIconNodes[item.id] &&
          item.guideCue && (
            <GuideCue<HTMLButtonElement>
              key={item.id}
              {...item.guideCue}
              triggerNode={toolbarIconNodes[item.id]}
            />
          )
        );
      })}
      <DrawerLayout
        displayMode={DrawerDisplayMode.Embedded}
        resizable
        toolbarData={toolbarData}
        className={cx(
          drawerLayoutFixesStyles,
          toolbarData.length === 0 && emptyDrawerLayoutFixesStyles,
          // classname is the only property leafygreen passes over to the drawer
          // wrapper component that would allow us to target it
          'compass-drawer-anchor'
        )}
      >
        <DrawerContextGrabber>{children}</DrawerContextGrabber>
      </DrawerLayout>
    </>
  );
};

function querySectionPortal(
  parent: Document | Element | null,
  id?: string
): HTMLElement | null {
  return (
    parent?.querySelector(`[data-drawer-section${id ? `=${id}` : ''}]`) ?? null
  );
}

/**
 * DrawerSection allows to declaratively render sections inside the drawer
 * independantly from the Drawer itself
 */
export const DrawerSection: React.FunctionComponent<
  React.PropsWithChildren<DrawerSectionProps>
> = ({ children, ...props }) => {
  const [portalNode, setPortalNode] = useState<Element | null>(() => {
    return querySectionPortal(document, props.id);
  });
  const darkMode = useDarkMode();
  const contentNode = useDrawerSectionContentNode(
    props.fullscreen,
    darkMode,
    portalNode
  );
  const actions = useContext(DrawerActionsContext);
  const prevProps = useRef<DrawerSectionProps>();
  useSyncStateOnPropChange(() => {
    setPortalNode(querySectionPortal(document, props.id));
  }, [props.id]);
  useEffect(() => {
    if (!isEqual(prevProps.current, props)) {
      actions.current.updateToolbarData({ autoOpen: false, ...props });
      prevProps.current = props;
    }
  });
  useLayoutEffect(() => {
    const drawerEl = document.querySelector(
      '.compass-drawer-anchor > div:nth-child(2)'
    );
    if (!drawerEl) {
      throw new Error(
        'Can not use DrawerSection without DrawerAnchor being mounted on the page'
      );
    }
    const mutationObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'childList') {
          for (const node of Array.from(mutation.addedNodes)) {
            // Added node can be either the drawer section portal itself, a
            // parent node containing the section (in that case we won't get an
            // explicit mutation for the section itself), or something
            // completely unrelated, like a text node insert. By searching for
            // the section portal from added node parent element we cover all
            // these cases in one go
            const drawerSectionNode = querySectionPortal(
              node.parentElement,
              props.id
            );
            if (drawerSectionNode) {
              setPortalNode(drawerSectionNode);
            }
          }
        }
      }
    });
    mutationObserver.observe(drawerEl, {
      subtree: true,
      childList: true,
    });
    return () => {
      mutationObserver.disconnect();
    };
  }, [props.id]);

  // TODO(COMPASS-10475): Cleanup workaround for drawer beforeSectionHide
  useEffect(() => {
    const actionsRef = actions.current;
    return () => {
      // Reset so that a remount
      prevProps.current = undefined;
      actionsRef.removeToolbarData(props.id);
    };
  }, [actions, props.id]);

  // Register/unregister beforeSectionHide callback
  const { register, unregister } = useContext(BeforeSectionHideContext);
  useEffect(() => {
    if (props.beforeSectionHide) {
      register(props.id, props.beforeSectionHide);
    }
    return () => {
      unregister(props.id);
    };
  }, [register, unregister, props.id, props.beforeSectionHide]);

  if (!props.fullscreen && !portalNode) {
    return null;
  }
  return ReactDOM.createPortal(children, contentNode);
};

export { DrawerDisplayMode };

export function useDrawerActions() {
  const actions = useContext(DrawerActionsContext);
  // TODO(COMPASS-10475): Cleanup workaround for drawer beforeSectionHide
  const currentDrawerTab = useContext(DrawerCurrentTabStateContext);
  const { checkBeforeHide } = useContext(BeforeSectionHideContext);

  const currentDrawerTabRef = useCurrentValueRef(currentDrawerTab);
  const isCheckingRef = useRef(false);

  const stableActions = useInitialValue({
    openDrawer: (id: string) => {
      rafraf(() => {
        // If switching to a different drawer, check if current one allows hiding
        if (currentDrawerTabRef.current && currentDrawerTabRef.current !== id) {
          // Prevent concurrent checkBeforeHide operations
          if (isCheckingRef.current) {
            return;
          }
          isCheckingRef.current = true;

          void checkBeforeHide(currentDrawerTabRef.current)
            .then((canHide) => {
              if (canHide) {
                actions.current.openDrawer(id);
              }
            })
            .catch(() => {
              // If checkBeforeHide throws, allow the action to proceed
              actions.current.openDrawer(id);
            })
            .finally(() => {
              isCheckingRef.current = false;
            });
        } else {
          actions.current.openDrawer(id);
        }
      });
    },
    closeDrawer: () => {
      // Prevent concurrent checkBeforeHide operations
      if (isCheckingRef.current) {
        return;
      }
      isCheckingRef.current = true;

      void checkBeforeHide(currentDrawerTabRef.current)
        .then((canHide) => {
          if (canHide) {
            actions.current.closeDrawer();
          }
        })
        .catch(() => {
          // If checkBeforeHide throws, allow the action to proceed
          actions.current.closeDrawer();
        })
        .finally(() => {
          isCheckingRef.current = false;
        });
    },
  });
  return stableActions;
}

export const useDrawerState = () => {
  const drawerOpenStateContext = useContext(DrawerOpenStateContext);
  const drawerState = useContext(DrawerStateContext);
  return {
    isDrawerOpen:
      drawerOpenStateContext &&
      // the second check is a workaround, because LG doesn't set isDrawerOpen to false when it's empty
      drawerState.length > 0,
  };
};

export { getLgIds as getDrawerIds } from '@leafygreen-ui/drawer';
