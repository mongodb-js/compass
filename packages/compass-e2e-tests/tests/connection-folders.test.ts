import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import type { CompassBrowser } from '../helpers/compass-browser.ts';
import {
  init,
  cleanup,
  screenshotIfFailed,
  skipForWeb,
  getDefaultConnectionNames,
  getDefaultConnectionStrings,
} from '../helpers/compass.ts';
import type { Compass } from '../helpers/compass.ts';
import * as Selectors from '../helpers/selectors.ts';

// Folder and connection names in tree order, indented by tree level. Only
// folder and connection rows are listed, so databases of a connected
// connection don't get in the way.
async function getSidebarTree(browser: CompassBrowser): Promise<string[]> {
  return await browser.execute((selector) => {
    // eslint-disable-next-line no-restricted-globals -- This runs in the browser
    return Array.from(document.querySelectorAll(selector)).flatMap(
      (treeItem) => {
        // eslint-disable-next-line no-restricted-globals -- This runs in the browser
        const item = treeItem.querySelector<HTMLElement>(
          '[data-folder-name], [data-connection-name]'
        );
        const name = item?.dataset.folderName ?? item?.dataset.connectionName;
        const level = Number(treeItem.getAttribute('aria-level'));
        return name ? ['  '.repeat(level - 1) + name] : [];
      }
    );
  }, Selectors.SidebarTreeItems);
}

async function expectSidebarTree(browser: CompassBrowser, expected: string[]) {
  let tree: string[] = [];
  await browser
    .waitUntil(async () => {
      tree = await getSidebarTree(browser);
      return JSON.stringify(tree) === JSON.stringify(expected);
    })
    .catch(() => {
      // The assertion below reports the difference.
    });
  expect(tree).to.deep.equal(expected);
}

// Pointer actions in two steps: dnd-kit listens to mouse events and only
// starts a drag after the pointer has moved past its activation distance.
async function dragConnection(
  browser: CompassBrowser,
  connectionName: string,
  targetSelector: string,
  // Offset from the target's center; the drop area wraps the whole tree, so
  // aim below the rows.
  y = 0
) {
  const source = browser.$(Selectors.sidebarConnection(connectionName));
  await source.waitForDisplayed();
  await browser
    .action('pointer')
    .move({ origin: await source.getElement() })
    .down({ button: 0 })
    .move({ origin: 'pointer', y: 20, duration: 100 })
    .perform(true);
  const target = browser.$(targetSelector);
  await target.waitForDisplayed();
  await browser
    .action('pointer')
    .move({ origin: await target.getElement(), y, duration: 300 })
    .up({ button: 0 })
    .perform();
}

async function dismissToast(browser: CompassBrowser, toast: string) {
  await browser.$(toast).waitForDisplayed();
  await browser.clickVisible(Selectors.closeToastButton(toast));
  await browser.$(toast).waitForDisplayed({ reverse: true });
}

describe('Connection folders', function () {
  let compass: Compass;
  let browser: CompassBrowser;
  let exportFile: string;
  let first: string;
  let second: string;
  const personal = 'Personal connection';
  // Folders first, then uncategorized connections
  let organizedTree: string[];

  before(async function () {
    skipForWeb(this, 'connection folders are not enabled in compass-web yet');

    first = getDefaultConnectionNames(0);
    second = getDefaultConnectionNames(1);
    organizedTree = [
      'Side projects',
      `  ${personal}`,
      'Work',
      `  ${first}`,
      second,
    ];

    const tmpdir = path.join(
      os.tmpdir(),
      `compass-connection-folders-${Date.now().toString(32)}`
    );
    await fs.mkdir(tmpdir, { recursive: true });
    // The file picker needs an existing file.
    exportFile = path.join(tmpdir, 'connections.json');
    await fs.writeFile(exportFile, '');

    compass = await init(this.test?.fullTitle());
    browser = compass.browser;
    await browser.setupDefaultConnections();
  });

  after(async function () {
    if (compass) {
      await cleanup(compass);
    }
  });

  afterEach(async function () {
    await screenshotIfFailed(compass, this.currentTest);
  });

  it('organizes connections into folders', async function () {
    // Existing connections stay uncategorized
    await browser.setFeature('enableFoldersForConnections', true);
    await browser.$(Selectors.SidebarCreateFolderButton).waitForDisplayed();
    await expectSidebarTree(browser, [first, second]);

    // Move a connection into a new folder from its menu
    await browser.selectConnectionMenuItem(first, 'aria/Move to folder');
    await browser.clickVisible('aria/Create new folder');
    await browser.submitFolderModal('Work', 'Create');

    // Create a folder from the sidebar and file a new connection into it
    // from the connection form
    await browser.clickVisible(Selectors.SidebarCreateFolderButton);
    await browser.submitFolderModal('Personal', 'Create and add connections');
    await browser.clickVisible('aria/Skip');
    await browser.$('aria/Skip').waitForDisplayed({ reverse: true });

    await browser.clickVisible(Selectors.SidebarNewConnectionButton);
    await browser.waitForOpenModal(Selectors.ConnectionModal);
    await browser.setValueVisible(
      Selectors.ConnectionFormStringInput,
      getDefaultConnectionStrings(1)
    );
    await browser.setValueVisible(
      Selectors.ConnectionFormConnectionName,
      personal
    );
    await browser.selectOption({
      selectSelector: Selectors.ConnectionFormConnectionFolder,
      optionText: 'Personal',
    });
    await browser.clickVisible(Selectors.ConnectionModalSaveButton);
    await browser.waitForOpenModal(Selectors.ConnectionModal, {
      reverse: true,
    });

    await browser.selectFolderMenuItem('Personal', 'Rename folder');
    await browser.submitFolderModal('Side projects', 'Rename');

    await browser.expandFolder('Work');
    await browser.expandFolder('Side projects');
    await expectSidebarTree(browser, organizedTree);

    // A connection in a folder still connects
    await browser.connectByName(first);

    // Filter out a folder
    const sideProjectsId = await browser
      .$(Selectors.sidebarFolder('Side projects'))
      .getAttribute('data-folder-id');
    const sideProjectsFilter = `[data-testid="folder-filter-${sideProjectsId}"]`;
    await browser.clickVisible('aria/Filter connections');
    await browser.clickParent(sideProjectsFilter);
    await expectSidebarTree(browser, ['Work', `  ${first}`, second]);
    await browser.clickParent(sideProjectsFilter);
    await browser.clickVisible('aria/Filter connections');
    await expectSidebarTree(browser, organizedTree);

    // Export
    await browser.selectConnectionsMenuItem(
      Selectors.ExportConnectionsModalOpen
    );
    await browser.waitForOpenModal(Selectors.ExportConnectionsModal);
    await browser.selectFile(
      Selectors.ExportImportConnectionsFileInput,
      exportFile
    );
    await browser.clickVisible(Selectors.ExportConnectionsSubmit);
    await dismissToast(browser, Selectors.ExportConnectionsSucceededToast);

    // Deleting a folder keeps its (connected) connection, uncategorized
    await browser.deleteFolder('Work');
    await expectSidebarTree(browser, [
      'Side projects',
      `  ${personal}`,
      first,
      second,
    ]);
    await browser
      .$(Selectors.connectionItemByName(first, { connected: true }))
      .waitForDisplayed();

    // Import recreates the deleted folder and reuses the existing one
    await browser.selectConnectionsMenuItem(
      Selectors.ImportConnectionsModalOpen
    );
    await browser.waitForOpenModal(Selectors.ImportConnectionsModal);
    await browser.selectFile(
      Selectors.ExportImportConnectionsFileInput,
      exportFile
    );
    // All connections already exist, so none are selected by default.
    await browser.clickParent(
      `${Selectors.ImportConnectionsModal} [data-testid="select-list-all-checkbox"]`
    );
    await browser.clickVisible(Selectors.ImportConnectionsSubmit);
    await dismissToast(browser, Selectors.ImportConnectionsSucceededToast);

    await browser.expandFolder('Work');
    await expectSidebarTree(browser, organizedTree);

    // Folders survive a restart
    await cleanup(compass);
    compass = await init(this.test?.fullTitle(), { firstRun: false });
    browser = compass.browser;
    await browser.setFeature('enableFoldersForConnections', true);

    await browser.expandFolder('Work');
    await browser.expandFolder('Side projects');
    await expectSidebarTree(browser, organizedTree);
  });

  it('moves connections into and out of folders by dragging', async function () {
    const secondInWork = [
      'Side projects',
      `  ${personal}`,
      'Work',
      `  ${first}`,
      `  ${second}`,
    ];

    // Any row inside a folder moves the connection into that folder
    await dragConnection(browser, second, Selectors.sidebarConnection(first));
    await expectSidebarTree(browser, secondInWork);

    // No uncategorized rows are left, so the empty space is the only target
    const dropArea = browser.$(Selectors.SidebarUncategorizedDropArea);
    await dragConnection(
      browser,
      second,
      Selectors.SidebarUncategorizedDropArea,
      Math.floor((await dropArea.getSize('height')) / 2) - 10
    );
    await expectSidebarTree(browser, organizedTree);

    // Same for an uncategorized row
    await dragConnection(browser, first, Selectors.sidebarConnection(second));
    await expectSidebarTree(browser, [
      'Side projects',
      `  ${personal}`,
      'Work',
      first,
      second,
    ]);

    await dragConnection(browser, second, Selectors.sidebarFolder('Work'));
    await expectSidebarTree(browser, [
      'Side projects',
      `  ${personal}`,
      'Work',
      `  ${second}`,
      first,
    ]);
  });

  it('hides folders and disables dragging when folders are disabled', async function () {
    await browser.setFeature('enableFoldersForConnections', false);
    await browser
      .$(Selectors.SidebarCreateFolderButton)
      .waitForDisplayed({ reverse: true });
    const flatTree = [first, second, personal].sort();
    await browser.waitUntil(async () => {
      const tree = (await getSidebarTree(browser)).sort();
      return JSON.stringify(tree) === JSON.stringify(flatTree);
    });

    // Would take the connection out of Work if dragging were enabled
    await dragConnection(browser, second, Selectors.sidebarConnection(first));

    await browser.setFeature('enableFoldersForConnections', true);
    await browser.expandFolder('Work');
    await browser.expandFolder('Side projects');
    await expectSidebarTree(browser, [
      'Side projects',
      `  ${personal}`,
      'Work',
      `  ${second}`,
      first,
    ]);
  });

  it('assigns a color to a folder and its connections', async function () {
    const firstColor = await browser.getConnectionColor(first);

    await browser.selectFolderMenuItem('Work', 'Assign color');
    await browser.waitForOpenModal(Selectors.FolderColorModal);
    await browser.clickVisible(Selectors.folderColorSwatch('color3'));
    await browser.clickParent(Selectors.FolderColorApplyToConnectionsCheckbox);
    await browser.clickVisible(Selectors.FolderColorModalSubmitButton);
    await browser.waitForOpenModal(Selectors.FolderColorModal, {
      reverse: true,
    });

    // The modal closes before the connection saves finish
    await browser.waitUntil(
      async () => (await browser.getConnectionColor(second)) === 'color3'
    );
    expect(await browser.getConnectionColor(first)).to.equal(firstColor);

    // The folder keeps its color
    await browser.selectFolderMenuItem('Work', 'Assign color');
    await browser.waitForOpenModal(Selectors.FolderColorModal);
    expect(
      await browser
        .$(Selectors.FolderColorSelectedSwatch)
        .getAttribute('data-testid')
    ).to.equal('color-swatch-color3');
    await browser.clickVisible(
      browser.$(Selectors.FolderColorModal).$('aria/Cancel')
    );
    await browser.waitForOpenModal(Selectors.FolderColorModal, {
      reverse: true,
    });
  });
});
