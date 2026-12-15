import type { CompassBrowser } from '../compass-browser.ts';
import * as Selectors from '../selectors.ts';

export async function expandFolder(
  browser: CompassBrowser,
  folderName: string
) {
  const treeItem = browser.$(
    `[role="treeitem"]:has([data-folder-name="${folderName}"])`
  );
  if ((await treeItem.getAttribute('aria-expanded')) !== 'true') {
    await browser.clickVisible(Selectors.sidebarFolder(folderName));
    await browser.waitUntil(async () => {
      return (await treeItem.getAttribute('aria-expanded')) === 'true';
    });
  }
}

export async function selectFolderMenuItem(
  browser: CompassBrowser,
  folderName: string,
  itemLabel: string
) {
  const menuButton = `${Selectors.sidebarFolder(
    folderName
  )} button[title="Show actions"]`;
  // Same hover workaround as selectConnectionMenuItem()
  await browser.waitUntil(async () => {
    if (await browser.$(menuButton).isDisplayed()) {
      return true;
    }
    await browser.hover(Selectors.ConnectionsTitle);
    await browser.hover(Selectors.sidebarFolder(folderName));
    return false;
  });
  await browser.clickVisible(menuButton);
  await browser.clickVisible(
    browser.$(Selectors.ConnectionMenu).$(`aria/${itemLabel}`)
  );
}

export async function submitFolderModal(
  browser: CompassBrowser,
  folderName: string,
  submitLabel: 'Create' | 'Create and add connections' | 'Rename'
) {
  await browser.setValueVisible('aria/Folder name', folderName);
  await browser.clickVisible(`aria/${submitLabel}`);
  await browser.$('aria/Folder name').waitForDisplayed({ reverse: true });
}

/** Connections in the folder are kept and become uncategorized. */
export async function deleteFolder(
  browser: CompassBrowser,
  folderName: string
): Promise<void> {
  await browser.selectFolderMenuItem(folderName, 'Delete folder');
  await browser.waitForOpenModal(Selectors.ConfirmationModal);
  await browser.clickVisible(Selectors.confirmationModalConfirmButton());
  await browser.waitForOpenModal(Selectors.ConfirmationModal, {
    reverse: true,
  });
}
