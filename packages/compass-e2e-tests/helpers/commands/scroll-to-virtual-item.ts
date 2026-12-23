import type { CompassBrowser } from '../compass-browser.ts';

type ItemConfig = {
  firstItemSelector: string;
  firstChildSelector: string;
  waitUntilElementAppears: (
    browser: CompassBrowser,
    selector: string
  ) => Promise<boolean>;
  // eslint-disable-next-line no-restricted-globals
  getScrollContainer: (parent: Element | null) => ChildNode | null | undefined;
};

const gridConfig: ItemConfig = {
  firstItemSelector: '[data-vlist-item-idx="0"]',
  firstChildSelector: '[role="row"]:first-child [role="gridcell"]:first-child',
  waitUntilElementAppears: async (
    browser: CompassBrowser,
    selector: string
  ) => {
    const rowCount = await browser
      .$(`${selector} [role="grid"]`)
      .getAttribute('aria-rowcount');
    const length = await browser.$$(`${selector} [role="row"]`).length;
    return !!(rowCount && length);
  },
  // eslint-disable-next-line no-restricted-globals
  getScrollContainer: (parent: Element | null) => {
    return parent?.firstChild;
  },
};

const treeConfig: ItemConfig = {
  firstItemSelector: '[aria-posinset="1"]',
  firstChildSelector: '[role="treeitem"]:first-child',
  waitUntilElementAppears: async (
    browser: CompassBrowser,
    selector: string
  ) => {
    return (await browser.$$(`${selector} [role="treeitem"]`).length) > 0;
  },
  // eslint-disable-next-line no-restricted-globals
  getScrollContainer: (parent: Element | null) => {
    return parent?.firstChild?.firstChild;
  },
};

export async function scrollToVirtualItem(
  browser: CompassBrowser,
  containerSelector: string,
  targetSelector: string,
  role: 'grid' | 'tree' | 'table'
): Promise<boolean> {
  if (role === 'table') {
    const table = browser.$(`${containerSelector} table`);

    // we disable virtual scrolling for tables for now, but right after a
    // navigation the row count can briefly lag the aria-rowcount attribute
    // (or vice versa), so poll until they agree instead of comparing once.
    let rowCount = 0;
    let expectedRowCount = 0;
    try {
      await browser.waitUntil(async () => {
        const countStr = await table.getAttribute('aria-rowcount');
        if (!countStr) {
          throw new Error('Expected table to have an aria-rowcount attribute');
        }
        expectedRowCount = parseInt(countStr, 10);
        // scope to this table so a leftover table elsewhere on the page
        // can't be counted instead
        rowCount = await table.$$('tbody tr').length;
        return rowCount === expectedRowCount;
      });
    } catch {
      throw new Error(
        `${rowCount} rows found, but expected ${expectedRowCount}. Is virtual rendering of the table disabled as expected?`
      );
    }

    const targetElement = browser.$(targetSelector);
    await targetElement.waitForExist();
    // align the bottom of the element to the bottom of the view so it doesn't
    // sit under the sticky header
    await targetElement.scrollIntoView(false);
    await targetElement.waitForDisplayed();
    return true;
  }

  const config = role === 'tree' ? treeConfig : gridConfig;

  let found = false;

  await browser.$(containerSelector).waitForDisplayed();

  // it takes some time for the grid to initialise
  await browser.waitUntil(async () => {
    return await config.waitUntilElementAppears(browser, containerSelector);
  });

  // scroll to the top and return the height of the scrollbar area and the
  // scroll content
  const [scrollHeight, totalHeight] = await browser.execute(
    (selector, getScrollContainerString): [number, number] | [null, null] => {
      // eslint-disable-next-line no-restricted-globals
      const container = document.querySelector(selector);
      const scrollContainer = eval(getScrollContainerString)(container);
      const heightContainer = scrollContainer?.firstChild;
      if (!heightContainer) {
        return [null, null];
      }
      scrollContainer.scrollTop = 0;
      return [scrollContainer.clientHeight, heightContainer.offsetHeight];
    },
    containerSelector,
    // Due to interprocess, we can not pass a function here.
    // So, we stringify it here and then eval to execute it
    config.getScrollContainer.toString()
  );

  if (scrollHeight === null || totalHeight === null) {
    return false;
  }

  // wait for the first element to be visible to make sure this went into effect
  await browser
    .$(`${containerSelector} ${config.firstItemSelector}`)
    .waitForDisplayed();

  let scrollTop = 0;

  await browser.waitUntil(async () => {
    await browser.pause(100);
    const targetElement = browser.$(targetSelector);
    if (await targetElement.isExisting()) {
      await targetElement.waitForDisplayed();
      await targetElement.scrollIntoView();
      // the item is now visible, so stop scrolling
      found = true;
      return true;
    }

    // Browsers don't mind if we scroll past the last possible position. They
    // will only scroll up to the last possible point. Which is handy, because
    // then we don't have to try and calculate that pixel value.
    scrollTop += scrollHeight;

    if (scrollTop <= totalHeight) {
      // scroll for another screen
      await browser.execute(
        (selector, nextScrollTop, getScrollContainerString) => {
          // eslint-disable-next-line no-restricted-globals
          const container = document.querySelector(selector);
          const scrollContainer = eval(getScrollContainerString)(container);
          if (!scrollContainer) {
            return;
          }

          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          scrollContainer.scrollTop = nextScrollTop;
        },
        containerSelector,
        scrollTop,
        // Due to interprocess, we can not pass a function here.
        // So, we stringify it here and then eval to execute it
        config.getScrollContainer.toString()
      );
      // wait for dom to render
      await browser.waitForAnimations(
        `${containerSelector} ${config.firstChildSelector}`
      );
      return false;
    } else {
      // stop because we got to the end and never found it
      return true;
    }
  });

  return found;
}
