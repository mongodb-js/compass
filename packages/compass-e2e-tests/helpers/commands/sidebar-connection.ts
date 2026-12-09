import type { CompassBrowser } from '../compass-browser.ts';
import * as Selectors from '../selectors.ts';

export async function getConnectionIdByName(
  browser: CompassBrowser,
  connectionName: string
): Promise<string> {
  const connections = browser.$$(Selectors.sidebarConnection(connectionName));

  const numConnections = await connections.length;

  if (numConnections !== 1) {
    throw new Error(
      `Found ${numConnections} connections named ${connectionName}.`
    );
  }

  const connectionId = await browser
    .$(Selectors.sidebarConnection(connectionName))
    .getAttribute('data-connection-id');

  if (!connectionId) {
    throw new Error(
      `Could not find connection id for connection ${connectionName}`
    );
  }

  return connectionId;
}

export async function selectConnection(
  browser: CompassBrowser,
  connectionName: string
): Promise<void> {
  await browser.selectConnectionMenuItem(
    connectionName,
    Selectors.EditConnectionItem
  );

  await browser.waitUntil(async () => {
    const connectionTitleSelector = Selectors.ConnectionModalTitle;

    const text = await browser.$(connectionTitleSelector).getText();
    return text === connectionName;
  });
}

/** Reads the color from the connection's edit form, then closes it. */
export async function getConnectionColor(
  browser: CompassBrowser,
  connectionName: string
) {
  await browser.selectConnection(connectionName);
  const color = await browser
    .$(Selectors.ConnectionFormConnectionColor)
    .getValue();
  await browser.clickVisible(Selectors.ConnectionModalCloseButton);
  await browser.waitForOpenModal(Selectors.ConnectionModal, { reverse: true });
  return color;
}

export async function selectConnectionMenuItem(
  browser: CompassBrowser,
  connectionName: string,
  itemSelector: string,
  openMenu = true
) {
  const selector = Selectors.sidebarConnection(connectionName);

  await browser.waitUntil(async () => {
    if (
      await browser
        .$(Selectors.sidebarConnectionMenuButton(connectionName))
        .isDisplayed()
    ) {
      return true;
    }

    // It takes some time for the connections to load
    await browser.$(selector).waitForDisplayed();

    // workaround for weirdness in the ItemActionControls menu opener icon
    await browser.clickVisible(Selectors.ConnectionsTitle);

    // Hover over an arbitrary other element to ensure that the second hover will
    // actually be a fresh one. This otherwise breaks if this function is called
    // twice in a row.
    await browser.hover(Selectors.ConnectionsTitle);

    await browser.hover(selector);
    return false;
  });

  // if the action lives outside of the three-dot menu, then there's no need to open the menu
  if (openMenu) {
    await browser.clickVisible(
      Selectors.sidebarConnectionMenuButton(connectionName)
    );
    await browser.$(Selectors.ConnectionMenu).waitForDisplayed();
  }

  await browser.clickVisible(itemSelector);
}

export async function removeConnection(
  browser: CompassBrowser,
  connectionName: string
): Promise<boolean> {
  // make sure there's no filter because if the connection is not displayed then we can't remove it
  if (
    (await browser.$(Selectors.SidebarFilterInput).isExisting()) &&
    (await browser
      .$(Selectors.SidebarFilterInput)
      .getAttribute('aria-disabled')) !== 'true'
  ) {
    await browser.clickVisible(Selectors.SidebarFilterInput);
    await browser.setValueVisible(Selectors.SidebarFilterInput, '');

    // wait for a connection to appear. It must because if there are no
    // connections the filter field wouldn't exist in the first place
    await browser.$(Selectors.SidebarTreeItems).waitForDisplayed();
  }

  const selector = Selectors.sidebarConnection(connectionName);
  if (await browser.$(selector).isExisting()) {
    await browser.selectConnectionMenuItem(
      connectionName,
      Selectors.RemoveConnectionItem
    );
    await browser.$(selector).waitForExist({ reverse: true });
    return true;
  }
  return false;
}

export async function hasConnectionMenuItem(
  browser: CompassBrowser,
  connectionName: string,
  itemSelector: string,
  openMenu = true
) {
  const selector = Selectors.sidebarConnection(connectionName);

  await browser.waitUntil(async () => {
    if (
      await browser
        .$(Selectors.sidebarConnectionMenuButton(connectionName))
        .isDisplayed()
    ) {
      return true;
    }

    // It takes some time for the connections to load
    await browser.$(selector).waitForDisplayed();

    // workaround for weirdness in the ItemActionControls menu opener icon
    await browser.clickVisible(Selectors.ConnectionsTitle);

    // Hover over an arbitrary other element to ensure that the second hover will
    // actually be a fresh one. This otherwise breaks if this function is called
    // twice in a row.
    await browser.hover(Selectors.ConnectionsTitle);

    await browser.hover(selector);
    return false;
  });

  // if the action lives outside of the three-dot menu, then there's no need to open the menu
  if (openMenu) {
    await browser.clickVisible(
      Selectors.sidebarConnectionMenuButton(connectionName)
    );
    await browser.$(Selectors.ConnectionMenu).waitForDisplayed();
  }

  return await browser.$(itemSelector).isExisting();
}
