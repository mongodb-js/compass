import { readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { expect } from 'chai';
import tesseract from 'tesseract.js';
import toNS from '@mongodb-js/mongodb-ns';
import { Key, type ChainablePromiseElement } from 'webdriverio';
import type { CompassBrowser } from '../helpers/compass-browser.ts';
import {
  init,
  cleanup,
  screenshotIfFailed,
  getDefaultConnectionNames,
} from '../helpers/compass.ts';
import type { Compass } from '../helpers/compass.ts';
import * as Selectors from '../helpers/selectors.ts';
import {
  createNestedDocumentsCollection,
  createNumbersStringCollection,
} from '../helpers/mongo-clients.ts';
import {
  cleanUpDownloadedFile,
  waitForFileDownload,
} from '../helpers/downloads.ts';

const { recognize } = tesseract;

type Node = {
  id: string;
  position: { x: number; y: number };
};

interface Edge {
  id: string;
  source: string;
  target: string;
  markerStart: string;
  markerEnd: string;
  selected: boolean;
}

type DiagramInstance = {
  getNodes: () => Array<Node>;
  getEdges: () => Array<Edge>;
};

/**
 * Clicks on a specific element at the given coordinates.
 * element.click({ x: number, y: number }) doesn't work as expected,
 * so we do this manually using the actions API.
 * @param browser The Compass browser instance.
 * @param element The WebdriverIO element to click on.
 * @param coordinates The coordinates to click at.
 */
async function clickElementAtCoordinates(
  browser: CompassBrowser,
  element: ChainablePromiseElement,
  coordinates: {
    x: number;
    y: number;
  }
) {
  await element.waitForClickable();
  const location = await element.getLocation();
  await browser
    .action('pointer')
    .move({
      x: location.x + coordinates.x,
      y: location.y + coordinates.y,
    })
    .down({ button: 0 }) // Left mouse button
    .perform();
}

async function setupDiagram(
  browser: CompassBrowser,
  options: {
    diagramName: string;
    connectionName: string;
    databaseName: string;
  },
  stopAtStep?: 'newDiagramSetup' | 'collectionsSelection' | 'diagramSettings'
) {
  await browser.navigateToDataModeling();

  // Click on create new data model button
  await browser.clickVisible(Selectors.CreateNewDataModelButton);

  // Fill in model details
  await browser.setValueVisible(
    Selectors.CreateDataModelNameInput,
    options.diagramName
  );

  // Select existing connection
  await browser.selectOption({
    selectSelector: Selectors.CreateDataModelConnectionSelector,
    optionText: options.connectionName,
  });

  // Select a database
  await browser.selectOption({
    selectSelector: Selectors.CreateDataModelDatabaseSelector,
    optionText: options.databaseName,
  });
  if (stopAtStep === 'newDiagramSetup') {
    return;
  }
  await browser.clickVisible(Selectors.CreateDataModelConfirmButton);

  // Ensure that all the collections are selected by default. The modal fetches
  // the collections when it opens, so this text is not there immediately.
  // 2 is based on the collections we create in beforeEach hook
  await waitForModalText(browser, '2/2 total collections selected.');
  if (stopAtStep === 'collectionsSelection') {
    return;
  }
  await browser.clickVisible(Selectors.CreateDataModelConfirmButton);

  // Pass the diagram settings step without changes
  await waitForModalText(browser, 'Diagram settings');
  if (stopAtStep === 'diagramSettings') {
    return;
  }
  await browser.$(Selectors.CreateDataModelConfirmButton).isClickable();
  await browser.clickVisible(Selectors.CreateDataModelConfirmButton);

  // Wait for the diagram editor to load
  const dataModelEditor = browser.$(Selectors.DataModelEditor);
  await dataModelEditor.waitForDisplayed();

  // Expect the overview drawer to be opened and close it
  const drawer = browser.$(Selectors.SideDrawer);
  await drawer.waitForDisplayed();
  await browser.$('span=Data Model Overview').waitForDisplayed();
  await closeDrawerIfOpen(browser);
}

async function closeDrawerIfOpen(browser: CompassBrowser) {
  const drawer = browser.$(Selectors.SideDrawer);
  if (
    (await drawer.isDisplayed()) &&
    (await drawer.$(Selectors.SideDrawerCloseButton).isClickable())
  ) {
    await browser.clickVisible(Selectors.SideDrawerCloseButton);
    await drawer.waitForDisplayed({ reverse: true, withinViewport: true });
  }
}

async function selectCollectionOnTheDiagram(
  browser: CompassBrowser,
  ns: string
) {
  // If the drawer is open, close it
  // Otherwise the drawer or the minimap can cover the collection node
  await closeDrawerIfOpen(browser);

  // Click on the collection node to open the drawer
  const collectionNode = browser.$(Selectors.DataModelPreviewCollection(ns));
  await collectionNode.waitForClickable();

  await clickElementAtCoordinates(browser, collectionNode, {
    // we're aiming for the header (top of the node)
    // the default click is in the middle, most likely on a field
    x: 100,
    y: 15,
  });

  await browser.$(Selectors.SideDrawer).waitForDisplayed();

  const collectionName = await browser.getInputByLabel(
    browser.$(Selectors.SideDrawer).$(Selectors.DataModelNameInputLabel)
  );
  expect(await collectionName.getValue()).to.equal(toNS(ns).collection);
}

async function waitForModalText(
  browser: CompassBrowser,
  expectedText: string
): Promise<void> {
  const modal = browser.$(Selectors.CreateDataModelModal);
  await browser.waitUntil(
    async () => (await modal.getText()).includes(expectedText),
    {
      timeoutMsg: `Expected the data model modal to contain "${expectedText}"`,
    }
  );
}

async function getDiagramNodes(
  browser: CompassBrowser,
  expectedCount: number,
  expectedNodeIds: string[] = []
): Promise<Node[]> {
  let nodes: Node[] = [];
  await browser.waitUntil(async () => {
    nodes = await browser.execute(function (selector) {
      const node = document.querySelector(selector);
      if (!node) {
        throw new Error(`Element with selector ${selector} not found`);
      }

      return (node as Element & { _diagram: DiagramInstance })._diagram
        .getNodes()
        .map((node: Node): Node => ({
          // do not add any non-serializable properties here,
          // the result of browser.execute must be serializable
          id: node.id,
          position: node.position,
        }));
    }, Selectors.DataModelEditor);
    return (
      nodes.length === expectedCount &&
      expectedNodeIds.every((id) => nodes.some((node) => node.id === id))
    );
  });
  return nodes;
}

async function getDiagramEdges(
  browser: CompassBrowser,
  expectedCount: number
): Promise<Edge[]> {
  let edges: Edge[] = [];
  await browser.waitUntil(async () => {
    edges = await browser.execute(function (selector) {
      const node = document.querySelector(selector);
      if (!node) {
        throw new Error(`Element with selector ${selector} not found`);
      }
      return (node as Element & { _diagram: DiagramInstance })._diagram
        .getEdges()
        .map((edge: Edge): Edge => ({
          // do not add any non-serializable properties here,
          // the result of browser.execute must be serializable
          id: edge.id,
          source: edge.source,
          target: edge.target,
          markerStart: edge.markerStart,
          markerEnd: edge.markerEnd,
          selected: edge.selected,
        }));
    }, Selectors.DataModelEditor);
    return edges.length === expectedCount;
  });
  return edges;
}

async function waitForNodeLocation(
  browser: CompassBrowser,
  node: ChainablePromiseElement,
  expectedLocation: { x: number; y: number }
) {
  let lastLocation: { x: number; y: number } | undefined;
  await browser.waitUntil(
    async () => {
      lastLocation = await node.getLocation();
      return (
        lastLocation.x === expectedLocation.x &&
        lastLocation.y === expectedLocation.y
      );
    },
    {
      timeoutMsg: `Expected node to be at ${JSON.stringify(
        expectedLocation
      )}, but it was at ${JSON.stringify(lastLocation)}`,
    }
  );
}

/**
 * Moves a node to the specified coordinates and returns its original position.
 */
async function dragNode(
  browser: CompassBrowser,
  selector: string,
  pointerActionMoveParams: {
    x: number;
    y: number;
    origin?: 'pointer' | 'viewport';
  }
) {
  const node = browser.$(selector);

  const startPosition = await node.getLocation();
  const nodeSize = await node.getSize();

  await browser
    .action('pointer')
    .move({
      x: Math.round(startPosition.x + nodeSize.width / 2),
      y: Math.round(startPosition.y + 15), // we're aiming for the header area (top of the node)
    })
    .down({ button: 0 }) // Left mouse button
    .move({ duration: 1000, origin: 'pointer', ...pointerActionMoveParams })
    .pause(1000)
    .move({ duration: 1000, origin: 'pointer', ...pointerActionMoveParams })
    .up({ button: 0 }) // Release the left mouse button
    .perform();
  await browser.waitForAnimations(node);
  return startPosition;
}

/**
 * The diagram does not expose a "fit view" control, and the initial auto-fit
 * can leave nodes placed outside the viewport. Zoom out until every selector
 * is visible on screen so pointer-based drag coordinates land on real nodes.
 */
async function ensureNodesVisible(
  browser: CompassBrowser,
  selectors: string[]
) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const allVisible = await Promise.all(
      selectors.map((selector) =>
        browser.$(selector).isDisplayed({ withinViewport: true })
      )
    );
    if (allVisible.every(Boolean)) {
      return;
    }
    await browser.clickVisible(Selectors.DataModelZoomOutButton);
  }
  throw new Error(
    `Could not get all of ${JSON.stringify(
      selectors
    )} visible within the viewport`
  );
}

describe('Data Modeling tab', function () {
  let compass: Compass;
  let browser: CompassBrowser;
  let exportFileName: string;
  let tmpdir: string;

  before(async function () {
    compass = await init(this.test?.fullTitle());
    browser = compass.browser;
    tmpdir = path.join(
      os.tmpdir(),
      `compass-data-modeling-${Date.now().toString(32)}`
    );
    await fs.mkdir(tmpdir, { recursive: true });
    await browser.setupDefaultConnections();
  });

  beforeEach(async function () {
    if (exportFileName) {
      cleanUpDownloadedFile(exportFileName);
    }
    await createNumbersStringCollection('testCollection-flat');
    await createNestedDocumentsCollection('testCollection-nested');
    await browser.disconnectAll();
    await browser.connectToDefaults();
  });

  after(async function () {
    await fs.rmdir(tmpdir, { recursive: true });
    if (compass) {
      await cleanup(compass);
    }
  });

  afterEach(async function () {
    await screenshotIfFailed(compass, this.currentTest);
    if (exportFileName) {
      cleanUpDownloadedFile(exportFileName);
    }
  });

  it('creates a new data model using an existing connection', async function () {
    const dataModelName = 'Test Data Model';
    await setupDiagram(browser, {
      diagramName: dataModelName,
      connectionName: getDefaultConnectionNames(0),
      databaseName: 'test',
    });

    const nodes = await getDiagramNodes(browser, 2);
    expect(nodes).to.have.lengthOf(2);
    expect(nodes[0].id).to.equal('test.testCollection-flat');
    expect(nodes[1].id).to.equal('test.testCollection-nested');
  });

  it('allows configuring the sample size during diagram creation', async function () {
    const dataModelName = 'Test Data Model - Sample Size';

    await setupDiagram(
      browser,
      {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      },
      'diagramSettings'
    );

    // We're now on the select collections step
    // Verify that sample size input is visible with default value of 100
    const sampleSizeInput = browser.$(Selectors.DataModelSampleSizeInput);
    await sampleSizeInput.scrollIntoView();
    await sampleSizeInput.waitForDisplayed();
    expect(await sampleSizeInput.getValue()).to.equal('100');

    // Verify no warning is shown initially (default is 100, threshold is 100)
    const warning = browser.$(Selectors.DataModelSampleSizeWarning);
    expect(await warning.isDisplayed()).to.be.false;

    // Change to a larger sample size (> 100) and verify warning appears
    await sampleSizeInput.setValue('200');
    await warning.waitForDisplayed();
    expect(await warning.getText()).to.include('Consider your dataset size');

    // Change back to a smaller value and verify warning disappears
    await sampleSizeInput.setValue('50');
    await warning.waitForDisplayed({ reverse: true });

    // Proceed to create the diagram
    await browser.clickVisible(Selectors.CreateDataModelConfirmButton);

    // Wait for the diagram editor to load
    const dataModelEditor = browser.$(Selectors.DataModelEditor);
    await dataModelEditor.waitForDisplayed();

    // Verify the diagram was created successfully
    const nodes = await getDiagramNodes(browser, 2);
    expect(nodes).to.have.lengthOf(2);
  });

  context('Undo/Redo and Storage', function () {
    it('actions are undoable and persist after re-opening', async function () {
      const dataModelName = 'Test Data Model - Undo/Redo';

      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      const dataModelEditor = browser.$(Selectors.DataModelEditor);

      const nodes = await getDiagramNodes(browser, 2);
      expect(nodes).to.have.lengthOf(2);
      expect(nodes[0].id).to.equal('test.testCollection-flat');
      expect(nodes[1].id).to.equal('test.testCollection-nested');

      // Apply change to the model

      // react flow uses its own coordinate system,
      // so we get the node element location for the pointer action
      const testCollection1 = browser.$(
        Selectors.DataModelPreviewCollection('test.testCollection-flat')
      );
      const startPosition = await dragNode(
        browser,
        Selectors.DataModelPreviewCollection('test.testCollection-flat'),
        { x: 100, y: 0 }
      );
      await browser.waitForAnimations(dataModelEditor);

      // Check that the first node has moved and mark the new position
      const newPosition = await testCollection1.getLocation();
      expect(newPosition).not.to.deep.equal(startPosition);

      // Undo the change
      await browser.clickVisible(Selectors.DataModelUndoButton);
      await waitForNodeLocation(browser, testCollection1, startPosition);

      // Redo the change
      await browser.waitForAriaDisabled(Selectors.DataModelRedoButton, false);
      await browser.clickVisible(Selectors.DataModelRedoButton);
      await waitForNodeLocation(browser, testCollection1, newPosition);
      // Open a new tab
      await browser.openNewTab();
      await browser.$(Selectors.DiagramList).waitForDisplayed();

      // Open the saved diagram
      await browser.clickVisible(Selectors.DataModelsListItem(dataModelName));
      await browser.$(Selectors.DataModelEditor).waitForDisplayed();

      const savedNodes = await getDiagramNodes(browser, 2);
      expect(savedNodes).to.have.lengthOf(2);

      // Open a new tab
      await browser.openNewTab();
      await browser.$(Selectors.DiagramList).waitForDisplayed();

      // Delete the saved diagram
      await browser.clickVisible(
        Selectors.DataModelsListItemActions(dataModelName)
      );
      await browser.clickVisible(Selectors.DataModelsListItemDeleteButton);
      await browser.clickVisible(Selectors.confirmationModalConfirmButton());
      await browser
        .$(Selectors.DataModelsListItem(dataModelName))
        .waitForDisplayed({ reverse: true });

      // Verify that the existing diagram is now no longer accessible
      await browser.closeLastTab();
      await browser.waitUntil(async () => {
        const text = await browser
          .$(Selectors.WorkspaceTabsContainer)
          .getText();
        return text.includes('This data model has been deleted.');
      });
    });

    it('allows undo after opening a diagram', async function () {
      const dataModelName = 'Test Data Model - Undo After Open';
      const oldName = 'testCollection-flat';
      const newName = 'testCollection-renamed';
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      const dataModelEditor = browser.$(Selectors.DataModelEditor);

      // Apply change to the diagram
      await selectCollectionOnTheDiagram(browser, `test.${oldName}`);
      const drawer = browser.$(Selectors.SideDrawer);
      await browser.setValueVisible(
        browser.$(Selectors.DataModelNameInput),
        newName
      );
      await drawer.click();

      // Open the saved diagram in new tab
      await browser.openNewTab();
      await browser.$(Selectors.DiagramList).waitForDisplayed();
      await browser.clickVisible(Selectors.DataModelsListItem(dataModelName));
      await browser.$(Selectors.DataModelEditor).waitForDisplayed();

      // Verify that the change is applied and the undo button is enabled
      await browser
        .$(Selectors.DataModelPreviewCollection(`test.${newName}`))
        .waitForDisplayed();
      await browser.waitForAriaDisabled(Selectors.DataModelUndoButton, false);

      // Undo the change
      await browser.clickVisible(Selectors.DataModelUndoButton);
      await browser.waitForAnimations(dataModelEditor);

      // Verify that the change is reverted, undo is disabled and redo is enabled
      await browser
        .$(Selectors.DataModelPreviewCollection(`test.${oldName}`))
        .waitForDisplayed();
      await browser.waitForAriaDisabled(Selectors.DataModelUndoButton, true);
      await browser.waitForAriaDisabled(Selectors.DataModelRedoButton, false);
    });
  });

  context('Export', function () {
    it('exports the data model to JSON', async function () {
      const dataModelName = 'Test Export Model - JSON';
      exportFileName = `${dataModelName}.json`;
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      await browser.clickVisible(Selectors.DataModelExportButton);
      await browser.waitForOpenModal(Selectors.DataModelExportModal);

      await browser.clickParent(Selectors.DataModelExportJsonOption);
      await browser.clickVisible(Selectors.DataModelExportModalConfirmButton);

      const { fileExists, filePath } = await waitForFileDownload(
        exportFileName,
        browser
      );
      expect(fileExists).to.be.true;

      const content = readFileSync(filePath, 'utf-8');
      const model = JSON.parse(content);

      // Within beforeEach hook, we create these two collections
      expect(model).to.deep.equal({
        collections: {
          'test.testCollection-flat': {
            ns: 'test.testCollection-flat',
            jsonSchema: {
              bsonType: 'object',
              required: ['_id', 'i', 'iString', 'j'],
              properties: {
                _id: {
                  bsonType: 'objectId',
                },
                i: {
                  bsonType: 'int',
                },
                iString: {
                  bsonType: 'string',
                },
                j: {
                  bsonType: 'int',
                },
              },
            },
          },
          'test.testCollection-nested': {
            ns: 'test.testCollection-nested',
            jsonSchema: {
              bsonType: 'object',
              required: ['_id', 'addresses', 'names', 'phoneNumbers'],
              properties: {
                _id: {
                  bsonType: 'objectId',
                },
                addresses: {
                  bsonType: 'array',
                  items: {
                    bsonType: 'string',
                  },
                },
                names: {
                  bsonType: 'object',
                  properties: {
                    firstName: {
                      bsonType: 'string',
                    },
                    lastName: {
                      bsonType: 'string',
                    },
                  },
                  required: ['firstName', 'lastName'],
                },
                phoneNumbers: {
                  bsonType: 'array',
                  items: {
                    bsonType: 'object',
                    properties: {
                      label: {
                        bsonType: 'string',
                      },
                      number: {
                        bsonType: 'string',
                      },
                    },
                    required: ['label', 'number'],
                  },
                },
              },
            },
          },
        },
        relationships: [],
      });
    });

    it('exports the data model to PNG', async function () {
      if (process.platform === 'win32') {
        console.warn('Skipping PNG export test on Windows');
        this.skip();
      }
      const dataModelName = 'Test Export Model - PNG';
      exportFileName = `${dataModelName}.png`;
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      await browser.clickVisible(Selectors.DataModelExportButton);
      await browser.waitForOpenModal(Selectors.DataModelExportModal);

      await browser.clickParent(Selectors.DataModelExportPngOption);
      await browser.clickVisible(Selectors.DataModelExportModalConfirmButton);

      const { fileExists, filePath } = await waitForFileDownload(
        exportFileName,
        browser
      );
      expect(fileExists).to.be.true;

      const { data } = await recognize(filePath, 'eng', {
        cachePath: tmpdir,
      });

      const text = data.text.toLowerCase();

      expect(text).to.include('testCollection-flat'.toLowerCase());
      expect(text).to.include('testCollection-nested'.toLowerCase());

      expect(text).to.include('id objectId'.toLowerCase());
      expect(text).to.include('i int');
      // Disabled as it's not recognized correctly by tesseract.js at the moment.
      // expect(text).to.include('j int');
      // it does not correctly recognize `iString` and only returns `String`.
      // its already good enough to verify this for now and if it flakes
      // more, we may need to revisit this test.
      expect(text).to.include('String string'.toLowerCase());
    });

    it('exports the data model to compass format and imports it back', async function () {
      const dataModelName = 'Test Export Model - Save-Open';
      const databaseName = 'test';
      exportFileName = `${dataModelName}.mdm`;
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName,
      });

      const dataModelEditor = browser.$(Selectors.DataModelEditor);

      await dragNode(
        browser,
        Selectors.DataModelPreviewCollection('test.testCollection-flat'),
        { x: 100, y: 0 }
      );

      await browser.waitForAnimations(dataModelEditor);

      await browser.clickVisible(Selectors.DataModelExportButton);
      await browser.waitForOpenModal(Selectors.DataModelExportModal);

      await browser.clickParent(Selectors.DataModelExportDiagramOption);
      await browser.clickVisible(Selectors.DataModelExportModalConfirmButton);

      const { fileExists, filePath } = await waitForFileDownload(
        exportFileName,
        browser
      );
      expect(fileExists).to.be.true;

      const content = readFileSync(filePath, 'utf-8');
      const model = JSON.parse(content);

      expect(model.name).to.equal(dataModelName);
      expect(model.database).to.equal(databaseName);

      const edits = JSON.parse(
        Buffer.from(model.edits, 'base64').toString('utf-8')
      );
      expect(edits).to.be.an('array').of.length(2);
      expect(edits[0].type).to.equal('SetModel');
      expect(edits[1].type).to.equal('MoveCollection');

      // Open the saved diagram
      await browser.closeWorkspaceTabs();
      await browser.navigateToDataModeling();

      await browser.selectFile(Selectors.ImportDataModelInput, filePath);
      await browser.$(Selectors.DataModelEditor).waitForDisplayed();
      const savedNodes = await getDiagramNodes(browser, 2);

      expect(savedNodes).to.have.lengthOf(2);
      expect(savedNodes[0].id).to.equal('test.testCollection-flat');
      expect(savedNodes[1].id).to.equal('test.testCollection-nested');

      // Ensure that two diagrams exist (with correct incremental name)
      await browser.closeWorkspaceTabs();
      await browser.navigateToDataModeling();

      const cardsSelector = Selectors.DataModelsListItem();
      await browser.waitForAnimations(cardsSelector);
      const titles = await browser
        .$$(cardsSelector)
        .map((element) => element.getAttribute('data-diagram-name'));
      expect(titles).to.include(dataModelName);
      // The second one is the one we just opened
      expect(titles).to.include(`${dataModelName} (1)`);
    });
  });

  context('Drawer and Diagram interactions', function () {
    it('allows relationship management via the sidebar', async function () {
      const dataModelName = 'Test Add Relationship Manually';
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      // There are no edges initially
      await getDiagramEdges(browser, 0);

      // Click on the collection to open the drawer
      await selectCollectionOnTheDiagram(browser, 'test.testCollection-flat');

      // Click the add relationship button
      const drawer = browser.$(Selectors.SideDrawer);

      const addRelationshipBtn = drawer.$(
        Selectors.DataModelAddRelationshipBtn
      );
      await addRelationshipBtn.waitForClickable();
      await addRelationshipBtn.click();

      // Verify that the local collection is pre-selected
      const localCollectionSelect = await browser.getInputByLabel(
        drawer.$(Selectors.DataModelRelationshipLocalCollectionSelect)
      );
      expect(await localCollectionSelect.getValue()).to.equal(
        'testCollection-flat'
      );

      // Select the foreign collection
      await browser.selectOption({
        selectSelector: await browser.getInputByLabel(
          drawer.$(Selectors.DataModelRelationshipForeignCollectionSelect)
        ),
        optionText: 'testCollection-nested',
      });

      // See the relationship on the diagram
      const edges = await getDiagramEdges(browser, 1);
      expect(edges).to.have.lengthOf(1);
      expect(edges[0]).to.deep.include({
        source: 'test.testCollection-flat',
        target: 'test.testCollection-nested',
        markerStart: 'one',
        markerEnd: 'one',
      });
      const relationshipId = edges[0].id;

      // Select the other collection and see that the new relationship is listed
      await selectCollectionOnTheDiagram(browser, 'test.testCollection-nested');
      const secondCollectionRelationshipItem = drawer.$(
        Selectors.DataModelCollectionRelationshipItem(relationshipId)
      );
      await secondCollectionRelationshipItem.waitForDisplayed();
      expect(await secondCollectionRelationshipItem.getText()).to.include(
        'testCollection-flat'
      );

      // Edit the relationship
      await secondCollectionRelationshipItem
        .$(Selectors.DataModelCollectionRelationshipItemEdit)
        .waitForDisplayed();
      await secondCollectionRelationshipItem
        .$(Selectors.DataModelCollectionRelationshipItemEdit)
        .waitForClickable();
      await secondCollectionRelationshipItem
        .$(Selectors.DataModelCollectionRelationshipItemEdit)
        .click();

      const foreignCardinalitySelect = await browser.getInputByLabel(
        drawer.$(Selectors.DataModelRelationshipForeignCardinalitySelect)
      );
      await foreignCardinalitySelect.waitForDisplayed();
      await browser.selectOption({
        selectSelector: foreignCardinalitySelect,
        optionSelector: Selectors.DataModelRelationshipCardinalityOption('100'),
      });

      // See the updated relationship on the diagram
      const updatedEdges = await getDiagramEdges(browser, 1);
      expect(updatedEdges).to.have.lengthOf(1);
      expect(updatedEdges[0]).to.deep.include({
        source: 'test.testCollection-flat',
        target: 'test.testCollection-nested',
        markerStart: 'one',
        markerEnd: 'many',
      });

      // Select the first collection again and delete the relationship
      await selectCollectionOnTheDiagram(browser, 'test.testCollection-flat');
      const firstCollectionRelationshipItem = drawer.$(
        Selectors.DataModelCollectionRelationshipItem(relationshipId)
      );
      await firstCollectionRelationshipItem.waitForDisplayed();
      await firstCollectionRelationshipItem
        .$(Selectors.DataModelCollectionRelationshipItemDelete)
        .waitForClickable();
      await firstCollectionRelationshipItem
        .$(Selectors.DataModelCollectionRelationshipItemDelete)
        .click();

      // Verify that the relationship is removed from the list and the diagram
      await firstCollectionRelationshipItem.waitForDisplayed({ reverse: true });
      await getDiagramEdges(browser, 0);
    });

    it('adding relationship by drawing opens it in the sidebar', async function () {
      const dataModelName = 'Test Relationship By Drawing';
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      await browser.clickVisible(
        Selectors.DataModelRelationshipDrawingButton()
      );

      const sourceSelector = Selectors.DataModelPreviewCollection(
        'test.testCollection-flat'
      );
      const targetSelector = Selectors.DataModelPreviewCollection(
        'test.testCollection-nested'
      );
      await ensureNodesVisible(browser, [sourceSelector, targetSelector]);

      const targetNode = browser.$(targetSelector);

      const targetPosition = await targetNode.getLocation();
      const targetSize = await targetNode.getSize();

      await dragNode(browser, sourceSelector, {
        x: Math.round(targetPosition.x + targetSize.width / 2),
        y: Math.round(targetPosition.y + targetSize.height / 2),
        origin: 'viewport',
      });

      const edges = await getDiagramEdges(browser, 1);
      expect(edges).to.have.lengthOf(1);
      expect(edges[0]).to.deep.include({
        source: 'test.testCollection-flat',
        target: 'test.testCollection-nested',
        markerStart: 'one',
        markerEnd: 'one',
      });

      // Verify that the relationship is opened in the sidebar
      const drawer = browser.$(Selectors.SideDrawer);
      const localCollectionSelect = await browser.getInputByLabel(
        drawer.$(Selectors.DataModelRelationshipLocalCollectionSelect)
      );
      expect(await localCollectionSelect.getValue()).to.equal(
        'testCollection-flat'
      );
      const foreignCollectionSelect = await browser.getInputByLabel(
        drawer.$(Selectors.DataModelRelationshipForeignCollectionSelect)
      );
      expect(await foreignCollectionSelect.getValue()).to.equal(
        'testCollection-nested'
      );
    });

    it('allows collection management via the sidebar', async function () {
      const dataModelName = 'Test Edit Collection';
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      // Click on the collection to open the drawer.
      await selectCollectionOnTheDiagram(browser, 'test.testCollection-flat');

      const drawer = browser.$(Selectors.SideDrawer);

      // Rename the collection (it submits on unfocus).
      await browser.setValueVisible(
        browser.$(Selectors.DataModelNameInput),
        'renamedOne'
      );
      await drawer.click(); // Unfocus the input.

      // Verify that the renamed collection is still selected.
      await browser.waitUntil(async () => {
        const collectionName = await browser.getInputByLabel(
          browser.$(Selectors.SideDrawer).$(Selectors.DataModelNameInputLabel)
        );
        return (await collectionName.getValue()) === 'renamedOne';
      });

      // Select the second collection and verify that the new name is in the diagram.
      await selectCollectionOnTheDiagram(browser, 'test.testCollection-nested');
      const nodes = await getDiagramNodes(browser, 2, [
        'test.renamedOne',
        'test.testCollection-nested',
      ]);
      expect(nodes).to.have.lengthOf(2);
      expect(nodes[0].id).to.equal('test.renamedOne');
      expect(nodes[1].id).to.equal('test.testCollection-nested');

      // Remove the collection.
      await drawer
        .$(Selectors.DataModelCollectionSidebarItemDeleteButton)
        .click();
      // Ensure the drawer closed.
      if (await drawer.$(Selectors.DataModelNameInputLabel).isDisplayed()) {
        await drawer
          .$(Selectors.DataModelNameInputLabel)
          .waitForDisplayed({ reverse: true });
      }

      // Verify that the collection is removed from the list and the diagram.
      const nodesPostDelete = await getDiagramNodes(browser, 1);
      expect(nodesPostDelete).to.have.lengthOf(1);
      expect(nodesPostDelete[0].id).to.equal('test.renamedOne');
    });

    it('adding a new empty collection from the toolbar', async function () {
      const dataModelName = 'Test Edit New Collection';
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      // Click on the add collection button.
      await browser.clickVisible(Selectors.DataModelAddCollectionMenuBtn);
      const actionsMenu = browser.$(Selectors.DataModelAddCollectionMenu);
      await actionsMenu.waitForDisplayed();

      await browser.clickVisible(Selectors.DataModelAddEmptyCollectionOption);

      // Verify that the new collection is added to the diagram.
      const nodes = await getDiagramNodes(browser, 3);
      expect(nodes[2].id).to.equal('test.new-collection');

      // Verify that the drawer is opened.
      const drawer = browser.$(Selectors.SideDrawer);
      await drawer.waitForDisplayed();

      // Name the collection (it submits on unfocus).
      const collectionName = 'testCollection-newOne';
      await browser.setValueVisible(
        browser.$(Selectors.DataModelNameInput),
        collectionName
      );
      await drawer.click(); // Unfocus the input.

      // Verify that the new collection is named in the diagram.
      const nodesAfterNaming = await getDiagramNodes(browser, 3, [
        `test.${collectionName}`,
      ]);
      expect(nodesAfterNaming[2].id).to.equal(`test.${collectionName}`);

      // Undo once - verify that the collection is removed
      // This is to ensure that the initial edit of the collection name wasn't a separate edit
      await browser.clickVisible(Selectors.DataModelUndoButton);
      await getDiagramNodes(browser, 2);

      // Repeatedly Redo + Undo through keyboard shortcuts
      await browser.keys([Key.Control, 'y']);
      await getDiagramNodes(browser, 3);
      await browser.keys([Key.Control, 'z']);
      await getDiagramNodes(browser, 2);
      await browser.keys([Key.Command, Key.Shift, 'z']);
      await getDiagramNodes(browser, 3);
      await browser.keys([Key.Command, 'z']);
      await getDiagramNodes(browser, 2);
    });

    it('adding a new database collection from the toolbar', async function () {
      const dataModelName = 'Test Edit New Database Collection';
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      // Add more collections
      const collections = ['testCollection-three', 'testCollection-four'];
      await Promise.all(
        collections.map((coll) => createNumbersStringCollection(coll))
      );

      // Click on the add collection button.
      await browser.clickVisible(Selectors.DataModelAddCollectionMenuBtn);
      const actionsMenu = browser.$(Selectors.DataModelAddCollectionMenu);
      await actionsMenu.waitForDisplayed();

      await browser.clickVisible(Selectors.DataModelSelectFromDatabaseOption);

      // Wait for modal to show up
      await browser
        .$(Selectors.DataModelReselectCollectionsModal)
        .waitForDisplayed();

      // Click on the connect button and wait for collections to show up
      await browser
        .$(Selectors.DataModelReselectCollectionsModalConfirmButton)
        .click();

      // Verify that user is able to see new collections in the list
      // Since the list is scrollable, we need to ensure that the item is in view
      // before we try to click on it.
      for (const coll of collections) {
        const collItem = Selectors.DataModelSelectCollectionItem(coll);
        await browser.$(collItem).scrollIntoView();
        await browser.$(collItem).waitForClickable();
        await browser.$(collItem).click();
      }

      // Confirm adding the selected collections
      await browser.clickVisible(
        Selectors.DataModelReselectCollectionsModalConfirmButton
      );

      // Confirm the settings
      expect(
        await browser.$(Selectors.DataModelReselectCollectionsModal).getText()
      ).to.contain('Diagram settings');

      await browser.clickVisible(
        Selectors.DataModelReselectCollectionsModalConfirmButton
      );

      // Wait for the diagram editor to load
      await browser.$(Selectors.DataModelEditor).waitForDisplayed();

      // Verify that the new collection is added to the diagram.
      const nodes = await getDiagramNodes(browser, 4);
      const nodeIds = nodes.map((n) => n.id);
      expect(nodeIds).to.include.members([
        'test.testCollection-three',
        'test.testCollection-four',
      ]);

      // Repeatedly Redo + Undo through keyboard shortcuts
      // Two collections were added at once, so count changes by 2
      await browser.keys([Key.Control, 'z']);
      await getDiagramNodes(browser, 2); // I
      await browser.keys([Key.Command, Key.Shift, 'z']);
      await getDiagramNodes(browser, 4);
      await browser.keys([Key.Command, 'z']);
      await getDiagramNodes(browser, 2);
    });

    it('selecting and adding fields via the diagram, editing via the sidebar', async function () {
      const dataModelName = 'Test Data Model - Fields via Diagram';
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      // Ensure that we see the collection
      const testCollection1 = browser.$(
        Selectors.DataModelPreviewCollection('test.testCollection-flat')
      );
      await testCollection1.waitForDisplayed();

      // Click on the + button of the collection to add a new field
      await closeDrawerIfOpen(browser);
      const addFieldButton = testCollection1.$(Selectors.DataModelAddFieldBtn);
      await addFieldButton.waitForClickable();
      await addFieldButton.click();

      // Find the new field - 'field-1' and edit its name
      // (via the drawer - inline edit is too flaky)
      await closeDrawerIfOpen(browser);
      const newField = testCollection1.$(
        Selectors.DataModelDiagramField('field-1')
      );
      await newField.waitForDisplayed();
      await newField.click();

      const drawerNF = browser.$(Selectors.SideDrawer);
      await drawerNF.waitForDisplayed();
      const newFieldNameInTheDrawer = await browser.getInputByLabel(
        drawerNF.$(Selectors.DataModelFieldNameInputLabel)
      );
      await newFieldNameInTheDrawer.setValue('Gandalf');
      await drawerNF.click(); // Unfocus the input.

      // Verify that the name is updated in the diagram
      const renamedField = testCollection1.$(
        Selectors.DataModelDiagramField('Gandalf')
      );
      await renamedField.waitForDisplayed();
    });

    it('allows collapsing and expanding collections and fields on the diagram', async function () {
      const dataModelName = 'Test Data Model - Collapse/Expand in Diagram';
      await setupDiagram(browser, {
        diagramName: dataModelName,
        connectionName: getDefaultConnectionNames(0),
        databaseName: 'test',
      });

      // Ensure that we see the collection
      const testCollection1 = browser.$(
        Selectors.DataModelPreviewCollection('test.testCollection-nested')
      );
      await testCollection1.waitForDisplayed();
      await closeDrawerIfOpen(browser);

      // Verify that the fields are expanded
      await testCollection1
        .$(Selectors.DataModelDiagramField('names'))
        .waitForDisplayed();
      await testCollection1
        .$(Selectors.DataModelDiagramField('firstName'))
        .waitForDisplayed();

      // Click on the collapse all button
      const collapseAllButton = testCollection1.$(
        Selectors.DataModelCollapseAllButton
      );
      await collapseAllButton.waitForClickable();
      await collapseAllButton.click();

      // Verify that the fields are collapsed
      await testCollection1
        .$(Selectors.DataModelDiagramField('names'))
        .waitForDisplayed();
      await testCollection1
        .$(Selectors.DataModelDiagramField('firstName'))
        .waitForDisplayed({ reverse: true });

      // Click on the expand all button
      const expandAllButton = testCollection1.$(
        Selectors.DataModelExpandAllButton
      );
      await expandAllButton.waitForClickable();
      await expandAllButton.click();

      // Verify that the fields are expanded
      await testCollection1
        .$(Selectors.DataModelDiagramField('names'))
        .waitForDisplayed();
      await testCollection1
        .$(Selectors.DataModelDiagramField('firstName'))
        .waitForDisplayed();
      await testCollection1
        .$(Selectors.DataModelDiagramField('phoneNumbers'))
        .waitForDisplayed();
      await testCollection1
        .$(Selectors.DataModelDiagramField('label'))
        .waitForDisplayed();

      // Click on the collapse field button
      const collapseFieldButton = testCollection1.$(
        Selectors.DataModelCollapseFieldButton(
          'test.testCollection-nested',
          'phoneNumbers'
        )
      );
      await collapseFieldButton.waitForClickable();
      await collapseFieldButton.click();

      // Verify that the field is collapsed, while the other is expanded
      await testCollection1
        .$(Selectors.DataModelDiagramField('names'))
        .waitForDisplayed();
      await testCollection1
        .$(Selectors.DataModelDiagramField('firstName'))
        .waitForDisplayed();
      await testCollection1
        .$(Selectors.DataModelDiagramField('phoneNumbers'))
        .waitForDisplayed();
      await testCollection1
        .$(Selectors.DataModelDiagramField('label'))
        .waitForDisplayed({ reverse: true });
    });
  });
});
