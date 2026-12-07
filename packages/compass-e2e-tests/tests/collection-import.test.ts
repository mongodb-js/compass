import path from 'node:path';
import chai from 'chai';

import type { CompassBrowser } from '../helpers/compass-browser.ts';
import {
  init,
  cleanup,
  screenshotIfFailed,
  getDefaultConnectionNames,
  skipIfImportExportUnsupported,
} from '../helpers/compass.ts';
import type { Compass } from '../helpers/compass.ts';
import * as Selectors from '../helpers/selectors.ts';
import {
  deleteCommonVariedProperties,
  startTelemetryServer,
} from '../helpers/telemetry.ts';
import type { Telemetry } from '../helpers/telemetry.ts';
import {
  createDummyCollections,
  createNumbersCollection,
} from '../helpers/mongo-clients.ts';
import { FIXTURES_PATH } from '../helpers/test-runner-paths.ts';

const { expect } = chai;

// The error log lives in the origin private file system until the user saves
// it with "view log". Read it from there instead of driving the save picker.
async function readLatestImportErrorLog(browser: CompassBrowser) {
  return await browser.execute(async () => {
    const directory = await navigator.storage.getDirectory();
    const logs: File[] = [];
    for await (const handle of directory.values()) {
      if (handle.kind === 'file' && handle.name.startsWith('import-errors-')) {
        logs.push(await handle.getFile());
      }
    }
    logs.sort((a, b) => b.lastModified - a.lastModified);
    return logs.length > 0 ? await logs[0].text() : '';
  });
}

async function importJSONFile(browser: CompassBrowser, jsonPath: string) {
  // open the import modal
  await browser.clickVisible(Selectors.AddDataButton);
  const insertDocumentOption = browser.$(Selectors.ImportFileOption);
  await insertDocumentOption.waitForDisplayed();
  await browser.clickVisible(Selectors.ImportFileOption);

  // Select the file.
  await browser.selectFile(Selectors.ImportFileInput, jsonPath);

  // Wait for the modal to appear.
  await browser.waitForOpenModal(Selectors.ImportModal);

  // Confirm import.
  await browser.clickVisible(Selectors.ImportConfirm);

  // Wait for the modal to go away.
  await browser.waitForOpenModal(Selectors.ImportModal, {
    reverse: true,
  });

  // Wait for the done toast to appear and close it.
  const toastElement = browser.$(Selectors.ImportToast);
  await toastElement.waitForDisplayed();
  await browser
    .$(Selectors.closeToastButton(Selectors.ImportToast))
    .waitForDisplayed();
  await browser.clickVisible(Selectors.closeToastButton(Selectors.ImportToast));

  await toastElement.waitForDisplayed({ reverse: true });
}

async function selectFieldType(
  browser: CompassBrowser,
  fieldName: string,
  fieldType: string
) {
  await browser.clickVisible(
    Selectors.importPreviewFieldHeaderSelect(fieldName)
  );

  const fieldTypeSelectMenu = browser.$(
    Selectors.importPreviewFieldHeaderSelectMenu(fieldName)
  );
  await fieldTypeSelectMenu.waitForDisplayed();

  const fieldTypeSelectSpan = fieldTypeSelectMenu.$(
    `[role=option][aria-label="${fieldType}"]`
  );
  await fieldTypeSelectSpan.waitForDisplayed();
  await fieldTypeSelectSpan.scrollIntoView();

  // The column header's mixed-types warning tooltip opens while the pointer
  // rests on the select and can cover the menu options, so move it away.
  await browser.action('pointer').move({ x: 0, y: 0 }).perform();
  await browser.waitUntil(async () => {
    return !(await browser
      .$$('[role="tooltip"]')
      .some((tooltip) => tooltip.isDisplayed()));
  });

  await browser.waitForAnimations(fieldTypeSelectSpan);
  await fieldTypeSelectSpan.click();

  // Wait so that the menu animation can complete.
  // Without this clicking multiple select menus bugs out.
  await fieldTypeSelectMenu.waitForDisplayed({
    reverse: true,
  });
}

async function unselectFieldName(browser: CompassBrowser, fieldName: string) {
  const checkboxElement = browser.$(
    Selectors.importPreviewFieldHeaderCheckbox(fieldName)
  );
  const checkboxLabel = checkboxElement.parentElement();
  await checkboxLabel.waitForDisplayed();
  await checkboxLabel.scrollIntoView();
  expect(await checkboxElement.isSelected()).to.be.true;
  await checkboxLabel.click();
  expect(await checkboxElement.isSelected()).to.be.false;
}

describe('Collection import', function () {
  let compass: Compass;
  let browser: CompassBrowser;
  let telemetry: Telemetry;

  before(async function () {
    telemetry = await startTelemetryServer();
    compass = await init(this.test?.fullTitle());
    browser = compass.browser;
    await skipIfImportExportUnsupported(this, browser);
    await browser.setupDefaultConnections();
  });

  beforeEach(async function () {
    await createNumbersCollection();
    await createDummyCollections();
    await browser.disconnectAll();
    await browser.connectToDefaults();
  });

  after(async function () {
    await cleanup(compass);
    await telemetry.stop();
  });

  afterEach(async function () {
    await screenshotIfFailed(compass, this.currentTest);
  });

  it('supports single JSON objects', async function () {
    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'json-array',
      'Documents'
    );

    async function getDocumentCount() {
      const countText = await browser
        .$(Selectors.CollectionTabStats('documents'))
        .getText();
      return countText ? Number(countText) : null;
    }

    // wait for the stats to load
    await browser.waitUntil(async () => {
      const count = await getDocumentCount();
      return count !== null && !isNaN(count);
    });

    // store current document count
    const initialDocCount = await getDocumentCount();

    // browse to the "Insert to Collection" modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.InsertDocumentOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.InsertDocumentOption);

    // wait for the modal to appear
    await browser.waitForOpenModal(Selectors.InsertDialog);

    const editorTextBeforeViewSwitch = await browser.getCodemirrorEditorText(
      Selectors.InsertDocumentEditor
    );

    await browser.clickVisible(Selectors.InsertDialogJSONView);

    // Switching views is applied asynchronously and replaces the editor content
    // with the document re-serialized in the new syntax. Typing before that
    // lands gets overwritten when the switch arrives.
    await browser.waitUntil(
      async () => {
        const text = await browser.getCodemirrorEditorText(
          Selectors.InsertDocumentEditor
        );
        return text !== editorTextBeforeViewSwitch;
      },
      {
        timeoutMsg:
          'Expected the insert dialog to re-serialize the document for the JSON view',
      }
    );

    // set the text in the editor
    await browser.setCodemirrorEditorValue(
      Selectors.InsertDocumentEditor,
      '{ "foo": 10, "long": { "$numberLong": "99" } }'
    );

    // confirm
    const insertConfirm = browser.$(Selectors.InsertConfirm);
    // this selector is very brittle, so just make sure it works
    expect(await insertConfirm.isDisplayed()).to.be.true;
    expect(await insertConfirm.getText()).to.equal('Insert');
    await insertConfirm.waitForEnabled();
    await browser.clickVisible(Selectors.InsertConfirm);

    // wait for the modal to go away
    await browser.waitForOpenModal(Selectors.InsertDialog, {
      reverse: true,
    });

    // make sure the documents appear in the collection
    const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
    await browser.waitUntil(async () => {
      const text = await messageElement.getText();
      return text === '1 – 1 of 1';
    });

    const result = await browser.getFirstListDocument();

    expect(result._id).to.exist;
    delete result._id;

    expect(result).to.deep.equal({
      foo: '10',
      long: "Long('99')",
    });

    // make sure document count also updated
    await browser.waitUntil(async () => {
      const currentDocCount = await getDocumentCount();
      return (
        initialDocCount !== null && initialDocCount + 1 === currentDocCount
      );
    });
  });

  it('supports single objects in document view mode', async function () {
    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'json-array',
      'Documents'
    );

    // browse to the "Insert to Collection" modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.InsertDocumentOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.InsertDocumentOption);

    // wait for the modal to appear
    await browser.waitForOpenModal(Selectors.InsertDialog);

    // pick list view
    await browser.clickVisible(
      '[data-testid="insert-document-dialog-view-list"]'
    );

    // hover over the generated ObjectId to get the '+' for adding a new field
    await browser.hover(
      `${Selectors.InsertDialog} ${Selectors.HadronDocumentElement}`
    );
    await browser.clickVisible(
      `${Selectors.InsertDialog} ${Selectors.HadronDocumentAddElementMenuButton}`
    );

    // set the type to Date (this causes an error)
    await browser
      .$(
        `${Selectors.InsertDialog} ${Selectors.HadronDocumentElement}:last-child ${Selectors.HadronDocumentTypeEditor}`
      )
      .selectByAttribute('value', 'Date');

    // set the type to String (this clears the error)
    await browser
      .$(
        `${Selectors.InsertDialog} ${Selectors.HadronDocumentElement}:last-child ${Selectors.HadronDocumentTypeEditor}`
      )
      .selectByAttribute('value', 'String');

    // Add field data
    await browser.setValueVisible(
      `${Selectors.InsertDialog} ${Selectors.HadronDocumentElement}:last-child ${Selectors.HadronDocumentKeyEditor}`,
      'bar'
    );
    await browser.setValueVisible(
      `${Selectors.InsertDialog} ${Selectors.HadronDocumentElement}:last-child ${Selectors.HadronDocumentValueEditor}`,
      '42'
    );

    // confirm
    const insertConfirm = browser.$(Selectors.InsertConfirm);
    // this selector is very brittle, so just make sure it works
    expect(await insertConfirm.isDisplayed()).to.be.true;
    expect(await insertConfirm.getText()).to.equal('Insert');
    await insertConfirm.waitForEnabled();
    await browser.clickVisible(Selectors.InsertConfirm);

    // wait for the modal to go away
    await browser.waitForOpenModal(Selectors.InsertDialog, {
      reverse: true,
    });

    // make sure the documents appear in the collection
    const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
    await browser.waitUntil(async () => {
      const text = await messageElement.getText();
      return text === '1 – 1 of 1';
    });

    const result = await browser.getFirstListDocument();

    expect(result._id).to.exist;
    delete result._id;

    expect(result).to.deep.equal({
      bar: '"42"',
    });
  });

  it('supports JSON arrays', async function () {
    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'json-array',
      'Documents'
    );

    const array = [];
    for (let i = 0; i < 1000; ++i) {
      array.push({ n: i, n_square: i * i });
    }
    const json = JSON.stringify(array);

    // browse to the "Insert to Collection" modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.InsertDocumentOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.InsertDocumentOption);

    // wait for the modal to appear
    await browser.waitForOpenModal(Selectors.InsertDialog);

    // set the text in the editor
    await browser.setCodemirrorEditorValue(
      Selectors.InsertDocumentEditor,
      json
    );

    // confirm
    // this selector is very brittle, so just make sure it works
    expect(await browser.$(Selectors.InsertConfirm).isDisplayed()).to.be.true;
    expect(await browser.$(Selectors.InsertConfirm).getText()).to.equal(
      'Insert'
    );
    await browser.$(Selectors.InsertConfirm).waitForEnabled();
    await browser.clickVisible(Selectors.InsertConfirm);

    // wait for the modal to go away
    await browser.waitForOpenModal(Selectors.InsertDialog, {
      reverse: true,
    });

    // make sure the documents appear in the collection
    const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
    await browser.waitUntil(async () => {
      const text = await messageElement.getText();
      return text === '1 – 25 of 1000';
    });

    const result = await browser.getFirstListDocument();

    expect(result._id).to.exist;
    delete result._id;

    expect(result).to.deep.equal({
      n: '0',
      n_square: '0',
    });
  });

  it('displays an error for a malformed JSON array', async function () {
    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'json-array',
      'Documents'
    );

    const json = 'this is not valid JSON';

    // browse to the "Insert to Collection" modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.InsertDocumentOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.InsertDocumentOption);

    // wait for the modal to appear
    await browser.waitForOpenModal(Selectors.InsertDialog);

    // set the text in the editor
    await browser.setCodemirrorEditorValue(
      Selectors.InsertDocumentEditor,
      json
    );

    // make sure that there's an error and that the insert button is disabled
    const errorElement = browser.$(Selectors.InsertDialogErrorMessage);
    await errorElement.waitForDisplayed();
    const text = await errorElement.getText();
    expect(text.toLowerCase()).to.contain('unexpected token');
    const insertButton = browser.$(Selectors.InsertConfirm);
    await browser.waitForAriaDisabled(insertButton, true);

    // cancel and wait for the modal to go away
    await browser.clickVisible(Selectors.InsertCancel);
    await browser.waitForOpenModal(Selectors.InsertDialog, {
      reverse: true,
    });
  });

  it('supports JSON files', async function () {
    const jsonPath = path.resolve(FIXTURES_PATH, 'listings.json');

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'json-file',
      'Documents'
    );

    await importJSONFile(browser, jsonPath);

    const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
    await browser.waitUntil(async () => {
      const text = await messageElement.getText();
      return text === '1 – 25 of 16116';
    });

    const result = await browser.getFirstListDocument();

    expect(result._id).to.exist;
    delete result._id;

    expect(result).to.deep.equal({
      id: '2818',
      name: '"Quiet Garden View Room & Super Fast WiFi"',
      host_id: '3159',
      host_name: '"Daniel"',
      neighbourhood: '"Oostelijk Havengebied - Indische Buurt"',
      neighbourhood_group: '""',
      latitude: '52.36435',
      longitude: '4.94358',
      room_type: '"Private room"',
      price: '59',
      minimum_nights: '3',
      number_of_reviews: '280',
      last_review: '"2019-11-21"', // NOTE: wasn't automatically interpreted as a date
      reviews_per_month: '2.86',
      calculated_host_listings_count: '1',
      availability_365: '124',
      number_of_reviews_ltm: '2',
      license: '"0363 5F3A 5684 6750 D14D"',
    });
  });

  it('supports JSON files with extended json', async function () {
    const jsonPath = path.resolve(FIXTURES_PATH, 'extended-json.json');

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'extended-json-file',
      'Documents'
    );

    await importJSONFile(browser, jsonPath);

    const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
    await browser.waitUntil(async () => {
      const text = await messageElement.getText();
      return text === '1 – 1 of 1';
    });

    const result = await browser.getFirstListDocument();

    expect(result._id).to.exist;
    delete result._id;

    // Array and Object could be expanded, but this is probably good enough.
    expect(result).to.deep.equal({
      arrayField_canonical: 'Array (2)',
      arrayField_relaxed: 'Array (2)',
      dateBefore1970: "ISODate('1920-01-01T00:00:00.000+00:00')",
      dateField_canonical: "ISODate('2019-08-11T17:54:14.692+00:00')",
      dateField_relaxed: "ISODate('2019-08-11T17:54:14.692+00:00')",
      decimal128Field: "Decimal128('10.99')",
      documentField: 'Object (1)',
      doubleField_canonical: '10.5',
      doubleField_relaxed: '10.5',
      infiniteNumber: 'Infinity',
      int32field_canonical: '10',
      int32field_relaxed: '10',
      int64Field_canonical: "Long('50')",
      int64Field_relaxed: '50',
      maxKeyField: 'MaxKey()',
      minKeyField: 'MinKey()',
      regexField: '/^H/i',
      timestampField: 'Timestamp({ t: 1565545664, i: 1 })',
    });
  });

  it('displays an error for a malformed JSON file', async function () {
    const jsonPath = path.resolve(FIXTURES_PATH, 'broken-json.json');

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'extended-json-file',
      'Documents'
    );

    // open the import modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.ImportFileOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.ImportFileOption);

    // Select the file.
    await browser.selectFile(Selectors.ImportFileInput, jsonPath);
    // Wait for the modal to appear.
    await browser.waitForOpenModal(Selectors.ImportModal);

    // Confirm import.
    await browser.clickVisible(Selectors.ImportConfirm);

    // Wait for the modal to go away.
    await browser.waitForOpenModal(Selectors.ImportModal, {
      reverse: true,
    });

    // Wait for the error toast to appear and close it.
    const toastElement = browser.$(Selectors.ImportToast);
    await toastElement.waitForDisplayed();
    const errorText = await toastElement.getText();
    expect(errorText).to.include('Failed to import with the following error');
    expect(errorText).to.include('Parser has expected a value');
    await browser
      .$(Selectors.closeToastButton(Selectors.ImportToast))
      .waitForDisplayed();
    await browser.clickVisible(
      Selectors.closeToastButton(Selectors.ImportToast)
    );
    await toastElement.waitForDisplayed({ reverse: true });
  });

  context('with validation', function () {
    beforeEach(async function () {
      const FAILING_VALIDATOR =
        '{ $jsonSchema: { bsonType: "object", required: [ "abcdefgh" ] } }';
      await browser.setValidation({
        connectionName: getDefaultConnectionNames(0),
        database: 'test',
        collection: 'extended-json-file',
        validator: FAILING_VALIDATOR,
      });
    });

    afterEach(async function () {
      await browser.navigateWithinCurrentCollectionTabs('Validation');
      await browser.setValidationWithinValidationTab('{}');
    });

    it('with JSON + abort on error checked, it displays a validation error with details', async function () {
      const jsonPath = path.resolve(FIXTURES_PATH, 'three-documents.json');

      await browser.navigateWithinCurrentCollectionTabs('Documents');

      // open the import modal
      await browser.clickVisible(Selectors.AddDataButton);
      const insertDocumentOption = browser.$(Selectors.ImportFileOption);
      await insertDocumentOption.waitForDisplayed();
      await browser.clickVisible(Selectors.ImportFileOption);

      // Select the file.
      await browser.selectFile(Selectors.ImportFileInput, jsonPath);
      // Wait for the modal to appear.
      await browser.waitForOpenModal(Selectors.ImportModal);

      // Click the stop on errors checkbox.
      const stopOnErrorsCheckbox = browser.$(
        Selectors.ImportStopOnErrorsCheckbox
      );
      const stopOnErrorsLabel = stopOnErrorsCheckbox.parentElement();
      await stopOnErrorsLabel.click();

      // Confirm import.
      await browser.clickVisible(Selectors.ImportConfirm);

      // Wait for the modal to go away.
      await browser.waitForOpenModal(Selectors.ImportModal, {
        reverse: true,
      });

      // Wait for the error toast to appear
      const toastElement = browser.$(Selectors.ImportToast);
      await toastElement.waitForDisplayed();

      await browser.waitUntil(async () => {
        return (await toastElement.getText()).includes(
          'Document failed validation'
        );
      });

      // Visit error details
      await browser.clickVisible(Selectors.ImportToastErrorDetailsBtn);
      const errorDetailsJson = browser.$(Selectors.ErrorDetailsJson);
      await errorDetailsJson.waitForDisplayed();
      expect(await errorDetailsJson.getText()).to.include(
        'schemaRulesNotSatisfied'
      );
      // now click the close button
      await browser.clickVisible(Selectors.confirmationModalConfirmButton());
      // wait for the modal to go away
      await errorDetailsJson.waitForDisplayed({ reverse: true });
    });

    it('with CSV + abort on error unchecked, it includes the details in a file', async function () {
      const filename = 'array-documents.csv';
      const csvPath = path.resolve(FIXTURES_PATH, filename);

      await browser.navigateWithinCurrentCollectionTabs('Documents');

      // open the import modal
      await browser.clickVisible(Selectors.AddDataButton);
      const insertDocumentOption = browser.$(Selectors.ImportFileOption);
      await insertDocumentOption.waitForDisplayed();
      await browser.clickVisible(Selectors.ImportFileOption);

      // Select the file.
      await browser.selectFile(Selectors.ImportFileInput, csvPath);
      // Wait for the modal to appear.
      await browser.waitForOpenModal(Selectors.ImportModal);

      // Confirm import.
      await browser.clickVisible(Selectors.ImportConfirm);

      // Wait for the modal to go away.
      await browser.waitForOpenModal(Selectors.ImportModal, {
        reverse: true,
      });

      // Wait for the error toast to appear
      const toastElement = browser.$(Selectors.ImportToast);
      await toastElement.waitForDisplayed();

      await browser.waitUntil(async () => {
        const text = await toastElement.getText();
        return (
          text.includes('Document failed validation') &&
          text.includes('VIEW LOG')
        );
      });

      const logFileContent = await readLatestImportErrorLog(browser);
      expect(logFileContent).to.include('schemaRulesNotSatisfied');

      // Close the toast
      await browser
        .$(Selectors.closeToastButton(Selectors.ImportToast))
        .waitForDisplayed();
      await browser.clickVisible(
        Selectors.closeToastButton(Selectors.ImportToast)
      );
      await toastElement.waitForDisplayed({ reverse: true });
    });
  });

  it('supports CSV files', async function () {
    const csvPath = path.resolve(FIXTURES_PATH, 'listings.csv');

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'csv-file',
      'Documents'
    );

    // open the import modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.ImportFileOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.ImportFileOption);

    // Select the file.
    // Unfortunately this opens a second open dialog and the one that got
    // automatically opened when clicking on import file sticks around on top of
    // everything :(
    await browser.selectFile(Selectors.ImportFileInput, csvPath);

    // Wait for the modal to appear.
    await browser.waitForOpenModal(Selectors.ImportModal);

    // wait for it to finish analyzing
    await browser.$(Selectors.ImportConfirm).waitForDisplayed();
    await browser
      .$(Selectors.importPreviewFieldHeaderField('id'))
      .waitForDisplayed();

    // pick some types
    const typeMapping = {
      id: 'Number',
      host_id: 'Number',
      latitude: 'Double',
      longitude: 'Double',
      price: 'Number',
      minimum_nights: 'Number',
      number_of_reviews: 'Number',
      last_review: 'Date',
      reviews_per_month: 'Double',
      calculated_host_listings_count: 'Number',
      availability_365: 'Number',
      number_of_reviews_ltm: 'Number',
    };

    for (const [fieldName, fieldType] of Object.entries(typeMapping)) {
      await selectFieldType(browser, fieldName, fieldType);
    }

    // deselect a field
    await unselectFieldName(browser, 'license');

    const telemetryEntry = await browser.listenForTelemetryEvents(telemetry);

    // Confirm import.
    await browser.clickVisible(Selectors.ImportConfirm);

    // Wait for the modal to go away.
    await browser.waitForOpenModal(Selectors.ImportModal, {
      reverse: true,
    });

    // Wait for the done toast to appear and close it.
    const toastElement = browser.$(Selectors.ImportToast);
    await toastElement.waitForDisplayed();
    await browser
      .$(Selectors.closeToastButton(Selectors.ImportToast))
      .waitForDisplayed();
    await browser.clickVisible(
      Selectors.closeToastButton(Selectors.ImportToast)
    );
    await toastElement.waitForDisplayed({ reverse: true });

    const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
    await browser.waitUntil(async () => {
      const text = await messageElement.getText();
      return text === '1 – 25 of 16116';
    });

    const result = await browser.getFirstListDocument();

    // _id is different every time
    expect(result._id).to.exist;
    delete result._id;

    // The values are the text as they appear in the page, so numbers are
    // strings, strings have double-quotes inside them and the date got
    // formatted.
    expect(result).to.deep.equal({
      id: '2818',
      name: '"Quiet Garden View Room & Super Fast WiFi"',
      host_id: '3159',
      host_name: '"Daniel"',
      neighbourhood: '"Oostelijk Havengebied - Indische Buurt"',
      latitude: '52.36435',
      longitude: '4.94358',
      room_type: '"Private room"',
      price: '59',
      minimum_nights: '3',
      number_of_reviews: '280',
      last_review: "ISODate('2019-11-21T00:00:00.000+00:00')",
      reviews_per_month: '2.86',
      calculated_host_listings_count: '1',
      availability_365: '124',
      number_of_reviews_ltm: '2',
      // NOTE: no license field
    });

    const importCompletedEvent = await telemetryEntry('Import Completed');
    delete importCompletedEvent.duration; // Duration varies.
    deleteCommonVariedProperties(importCompletedEvent);
    expect(importCompletedEvent).to.deep.equal({
      delimiter: ',',
      newline: '\n',
      file_type: 'csv',
      all_fields: false,
      stop_on_error_selected: false,
      number_of_docs: 16116,
      success: true,
      ignore_empty_strings: true,
    });
    expect(telemetry.screens()).to.include('import_modal');
  });

  it('supports CSV files with arrays, objects and arrays of objects', async function () {
    const csvPath = path.resolve(FIXTURES_PATH, 'array-documents.csv');

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'array-documents',
      'Documents'
    );

    // open the import modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.ImportFileOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.ImportFileOption);

    // Select the file.
    // Unfortunately this opens a second open dialog and the one that got
    // automatically opened when clicking on import file sticks around on top of
    // everything :(
    await browser.selectFile(Selectors.ImportFileInput, csvPath);

    // Wait for the modal to appear.
    await browser.waitForOpenModal(Selectors.ImportModal);

    // wait for it to finish analyzing
    await browser.$(Selectors.ImportConfirm).waitForDisplayed();
    await browser
      .$(Selectors.importPreviewFieldHeaderField('_id'))
      .waitForDisplayed();

    // extract all the type fields and check them
    const fieldNames = await browser
      .$$(Selectors.ImportFieldLabel)
      .map((el) => el.getText());

    try {
      expect(fieldNames).to.deep.equal([
        '_id',
        'listing_url',
        'name',
        'summary',
        'space',
        'description',
        'neighborhood_overview',
        'notes',
        'transit',
        'access',
        'interaction',
        'house_rules',
        'property_type',
        'room_type',
        'bed_type',
        'minimum_nights',
        'maximum_nights',
        'cancellation_policy',
        'last_scraped',
        'calendar_last_scraped',
        'first_review',
        'last_review',
        'accommodates',
        'bedrooms',
        'beds',
        'number_of_reviews',
        'bathrooms',
        'amenities[]',
        'price',
        'weekly_price',
        'monthly_price',
        'cleaning_fee',
        'extra_people',
        'guests_included',
        'images.thumbnail_url',
        'images.medium_url',
        'images.picture_url',
        'images.xl_picture_url',
        'host.host_id',
        'host.host_url',
        'host.host_name',
        'host.host_location',
        'host.host_about',
        'host.host_response_time',
        'host.host_thumbnail_url',
        'host.host_picture_url',
        'host.host_neighbourhood',
        'host.host_response_rate',
        'host.host_is_superhost',
        'host.host_has_profile_pic',
        'host.host_identity_verified',
        'host.host_listings_count',
        'host.host_total_listings_count',
        'host.host_verifications[]',
        'address.street',
        'address.suburb',
        'address.government_area',
        'address.market',
        'address.country',
        'address.country_code',
        'address.location.type',
        'address.location.coordinates[]',
        'address.location.is_location_exact',
        'availability.availability_30',
        'availability.availability_60',
        'availability.availability_90',
        'availability.availability_365',
        'review_scores.review_scores_accuracy',
        'review_scores.review_scores_cleanliness',
        'review_scores.review_scores_checkin',
        'review_scores.review_scores_communication',
        'review_scores.review_scores_location',
        'review_scores.review_scores_value',
        'review_scores.review_scores_rating',
        'reviews[]._id',
        'reviews[].date',
        'reviews[].listing_id',
        'reviews[].reviewer_id',
        'reviews[].reviewer_name',
        'reviews[].comments',
        'security_deposit',
      ]);
    } catch (err) {
      console.log(JSON.stringify(fieldNames, null, 2));
      throw err;
    }

    // Confirm import.
    await browser.clickVisible(Selectors.ImportConfirm);

    // Wait for the modal to go away.
    await browser.waitForOpenModal(Selectors.ImportModal, {
      reverse: true,
    });

    // Wait for the done toast to appear and close it.
    const toastElement = browser.$(Selectors.ImportToast);
    await toastElement.waitForDisplayed();
    await browser
      .$(Selectors.closeToastButton(Selectors.ImportToast))
      .waitForDisplayed();
    await browser.clickVisible(
      Selectors.closeToastButton(Selectors.ImportToast)
    );
    await toastElement.waitForDisplayed({ reverse: true });

    const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
    await browser.waitUntil(async () => {
      const text = await messageElement.getText();
      return text === '1 – 3 of 3';
    });

    // show the array and object fields
    await browser.clickVisible(Selectors.ShowMoreFieldsButton);

    const result = await browser.getFirstListDocument();

    expect(result._id).to.equal('1001265');
  });

  it('supports CSV files with BOM', async function () {
    const csvPath = path.resolve(FIXTURES_PATH, 'source-with-bom.csv');

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'bom-csv-file',
      'Documents'
    );

    // open the import modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.ImportFileOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.ImportFileOption);

    // Select the file.
    await browser.selectFile(Selectors.ImportFileInput, csvPath);

    // Wait for the modal to appear.
    await browser.waitForOpenModal(Selectors.ImportModal);

    // it now autodetects the delimiter
    const importDelimiterSelectButton = browser.$(
      Selectors.ImportDelimiterSelect
    );
    expect(await importDelimiterSelectButton.getText()).to.equal('Semicolon');

    // wait for it to finish analyzing
    await browser.$(Selectors.ImportConfirm).waitForDisplayed();
    await browser
      .$(Selectors.importPreviewFieldHeaderField('amount'))
      .waitForDisplayed();

    // pick some types
    const typeMapping = {
      amount: 'Number',
      description: 'String',
      category: 'Number',
      name: 'String',
      order: 'String',
      color: 'String',
      date: 'String',
    };

    for (const [fieldName, fieldType] of Object.entries(typeMapping)) {
      await selectFieldType(browser, fieldName, fieldType);
    }

    // Confirm import.
    await browser.clickVisible(Selectors.ImportConfirm);

    // Wait for the modal to go away.
    await browser.waitForOpenModal(Selectors.ImportModal, {
      reverse: true,
    });

    // Wait for the done toast to appear and close it.
    const toastElement = browser.$(Selectors.ImportToast);
    await toastElement.waitForDisplayed();
    await browser
      .$(Selectors.closeToastButton(Selectors.ImportToast))
      .waitForDisplayed();
    await browser.clickVisible(
      Selectors.closeToastButton(Selectors.ImportToast)
    );
    await toastElement.waitForDisplayed({ reverse: true });

    const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
    await browser.waitUntil(async () => {
      const text = await messageElement.getText();
      return text === '1 – 1 of 1';
    });

    const result = await browser.getFirstListDocument();

    // _id is different every time
    expect(result._id).to.exist;
    delete result._id;

    // The values are the text as they appear in the page, so numbers are
    // strings, strings have double-quotes inside them and the date got
    // formatted.
    expect(result).to.deep.equal({
      amount: '18080',
      category: '9',
      name: '"anything"',
      order: '"9"',
      date: '"12-01-2016"',
      // NOTE: amount is a number.
    });
  });

  it('displays an error if an incompatible type is chosen for a column', async function () {
    const csvPath = path.resolve(FIXTURES_PATH, 'listings.csv');

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'csv-file',
      'Documents'
    );

    // open the import modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.ImportFileOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.ImportFileOption);

    // Select the file.
    await browser.selectFile(Selectors.ImportFileInput, csvPath);

    // Wait for the modal to appear.
    await browser.waitForOpenModal(Selectors.ImportModal);

    // wait for it to finish analyzing
    await browser.$(Selectors.ImportConfirm).waitForDisplayed();
    await browser
      .$(Selectors.importPreviewFieldHeaderField('id'))
      .waitForDisplayed();

    // pick an incompatible type
    await selectFieldType(browser, 'id', 'ObjectId');

    // Confirm import.
    await browser.clickVisible(Selectors.ImportConfirm);

    // Wait for the modal to go away.
    await browser.waitForOpenModal(Selectors.ImportModal, {
      reverse: true,
    });

    // Wait for the error toast to appear and close it.
    const toastElement = browser.$(Selectors.ImportToast);
    await toastElement.waitForDisplayed();
    await browser.waitUntil(async function () {
      const toastText = await toastElement.getText();
      return toastText.includes('"2818" is not an ObjectId');
    });
    await browser
      .$(Selectors.closeToastButton(Selectors.ImportToast))
      .waitForDisplayed();
    await browser.clickVisible(
      Selectors.closeToastButton(Selectors.ImportToast)
    );
    await toastElement.waitForDisplayed({ reverse: true });
  });

  it('allows changing the delimiter', async function () {
    const csvPath = path.resolve(FIXTURES_PATH, 'source-with-bom.csv');

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'broken-delimiter',
      'Documents'
    );

    // open the import modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.ImportFileOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.ImportFileOption);

    // select the file
    await browser.selectFile(Selectors.ImportFileInput, csvPath);

    // wait for the modal to appear
    await browser.waitForOpenModal(Selectors.ImportModal);

    // it now autodetects the delimiter correctly
    const importDelimiterSelectButton = browser.$(
      Selectors.ImportDelimiterSelect
    );
    expect(await importDelimiterSelectButton.getText()).to.equal('Semicolon');

    // but let's break it anyway
    await importDelimiterSelectButton.waitForDisplayed();
    await importDelimiterSelectButton.click();
    const importDelimiterSelectMenu = browser.$(Selectors.ImportDelimiterMenu);
    await importDelimiterSelectMenu.waitForDisplayed();
    const delimiterSelectSpan = importDelimiterSelectMenu.$('span=Comma');
    await delimiterSelectSpan.waitForDisplayed();
    await delimiterSelectSpan.click();

    // nothing to see here
    const typeMapping = {
      'amount;description;category;name;order;color;date': 'String',
    };

    for (const [fieldName, fieldType] of Object.entries(typeMapping)) {
      await selectFieldType(browser, fieldName, fieldType);
    }

    // Confirm import.
    await browser.clickVisible(Selectors.ImportConfirm);

    // Wait for the modal to go away.
    await browser.waitForOpenModal(Selectors.ImportModal, {
      reverse: true,
    });

    // Wait for the done toast to appear and close it.
    const toastElement = browser.$(Selectors.ImportToast);
    await toastElement.waitForDisplayed();
    await browser
      .$(Selectors.closeToastButton(Selectors.ImportToast))
      .waitForDisplayed();
    await browser.clickVisible(
      Selectors.closeToastButton(Selectors.ImportToast)
    );
    await toastElement.waitForDisplayed({ reverse: true });

    const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
    await browser.waitUntil(async () => {
      const text = await messageElement.getText();
      return text === '1 – 1 of 1';
    });

    const result = await browser.getFirstListDocument();

    // _id is different every time
    expect(result._id).to.exist;
    delete result._id;

    // broken as expected
    expect(result).to.deep.equal({
      'amount;description;category;name;order;color;date':
        '"18080;;9;anything;9;;12-01-2016"',
    });
  });

  it('stops on errors and displays the first error', async function () {
    const jsonPath = path.resolve(FIXTURES_PATH, 'three-documents.json');

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'import-stop-first-error',
      'Documents'
    );

    // First import it (so that the next import will conflict _ids).
    await importJSONFile(browser, jsonPath);

    // Open the import modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.ImportFileOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.ImportFileOption);

    // select the file
    await browser.selectFile(Selectors.ImportFileInput, jsonPath);

    // wait for the modal to appear
    await browser.waitForOpenModal(Selectors.ImportModal);

    // Click the stop on errors checkbox.
    const stopOnErrorsCheckbox = browser.$(
      Selectors.ImportStopOnErrorsCheckbox
    );
    const stopOnErrorsLabel = stopOnErrorsCheckbox.parentElement();
    await stopOnErrorsLabel.click();

    // Confirm import.
    await browser.clickVisible(Selectors.ImportConfirm);

    // Wait for the modal to go away.
    await browser.waitForOpenModal(Selectors.ImportModal, {
      reverse: true,
    });

    // Wait for the error toast to appear and close it.
    const toastElement = browser.$(Selectors.ImportToast);
    await toastElement.waitForDisplayed();
    const toastText = await toastElement.getText();
    expect(toastText).to.include('Failed to import with the following error:');
    expect(toastText).to.include('E11000 duplicate key error collection');

    await browser
      .$(Selectors.closeToastButton(Selectors.ImportToast))
      .waitForDisplayed();
    await browser.clickVisible(
      Selectors.closeToastButton(Selectors.ImportToast)
    );
    await toastElement.waitForDisplayed({ reverse: true });
  });

  it('shows a log file with the errors', async function () {
    const fileName = 'three-documents.json';
    const jsonPath = path.resolve(FIXTURES_PATH, fileName);

    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'import-with-errors',
      'Documents'
    );

    // First import it (so that the next import will conflict _ids).
    await importJSONFile(browser, jsonPath);

    // Open the import modal.
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.ImportFileOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.ImportFileOption);

    // Select the file.
    await browser.selectFile(Selectors.ImportFileInput, jsonPath);

    // Wait for the modal to appear.
    await browser.waitForOpenModal(Selectors.ImportModal);

    // Confirm import.
    await browser.clickVisible(Selectors.ImportConfirm);

    // Wait for the modal to go away.
    await browser.waitForOpenModal(Selectors.ImportModal, {
      reverse: true,
    });

    // Wait for the error toast to appear.
    const toastElement = browser.$(Selectors.ImportToast);
    await toastElement.waitForDisplayed();
    await browser
      .$(Selectors.closeToastButton(Selectors.ImportToast))
      .waitForDisplayed();

    // Displays first two errors in the toast and view log.
    // (It tries to display two, but it also limits the text)
    const toastText = await toastElement.getText();
    expect(toastText).to.include('Import completed 0/3 with errors:');
    expect(
      (toastText.match(/E11000 duplicate key error collection/g) || []).length
    ).to.equal(2);
    expect(toastText).to.include(
      'More errors occurred, open the error log to view.'
    );
    expect(toastText).to.include('VIEW LOG');

    const logFileContent = await readLatestImportErrorLog(browser);
    expect(
      logFileContent.match(/E11000 duplicate key error collection/g)
    ).to.have.lengthOf(3);

    // Close toast.
    await browser.clickVisible(
      Selectors.closeToastButton(Selectors.ImportToast)
    );
    await toastElement.waitForDisplayed({ reverse: true });
  });

  describe('aborting an import', function () {
    it('aborts an in progress CSV import', async function () {
      // 279712 documents, so this should take a while to import, giving us lots
      // of time to disconnect in time.
      const csvPath = path.resolve(FIXTURES_PATH, 'listings-large.csv');

      await browser.navigateToCollectionTab(
        getDefaultConnectionNames(0),
        'test',
        'compass-import-abort-e2e-test',
        'Documents'
      );

      // Open the import modal.
      await browser.clickVisible(Selectors.AddDataButton);
      const insertDocumentOption = browser.$(Selectors.ImportFileOption);
      await insertDocumentOption.waitForDisplayed();
      await browser.clickVisible(Selectors.ImportFileOption);

      // Select the file.
      await browser.selectFile(Selectors.ImportFileInput, csvPath);

      // Wait for the modal to appear.
      await browser.waitForOpenModal(Selectors.ImportModal);

      // Wait for the import button to become available because detect can take
      // a while
      await browser.$(Selectors.ImportConfirm).waitForEnabled();

      // Confirm import.
      await browser.clickVisible(Selectors.ImportConfirm);

      // Wait for the in progress toast to appear and click stop.
      const toastElement = browser.$(Selectors.ImportToast);
      await toastElement.waitForDisplayed();
      // Click the toast element. This focuses the toast, and clicking the cancel
      // button isn't consistent without it.
      await browser.clickVisible(Selectors.ImportToast);

      const importAbortButton = browser.$(Selectors.ImportToastAbort);
      await importAbortButton.waitForDisplayed();
      await browser.clickVisible(Selectors.ImportToastAbort);

      // Wait for the done toast to appear.
      await browser
        .$(Selectors.closeToastButton(Selectors.ImportToast))
        .waitForDisplayed();

      // Check it displays that the import was aborted.
      const toastText = await toastElement.getText();
      try {
        expect(toastText).to.include('Import aborted');
      } catch (err) {
        console.log(toastText);
        throw err;
      }

      // Check at least one and fewer than 16116 documents were imported.
      const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
      const documentsText = await messageElement.getText();
      expect(documentsText).to.not.equal('1 – 20 of 16116');
      expect(documentsText).to.not.include('16116');

      // Close toast.
      await browser.clickVisible(
        Selectors.closeToastButton(Selectors.ImportToast)
      );
      await toastElement.waitForDisplayed({ reverse: true });
    });

    it('aborts an in progress JSON import', async function () {
      // 279712 documents, so this should take a while to import, giving us lots
      // of time to disconnect in time.
      const jsonPath = path.resolve(FIXTURES_PATH, 'listings-large.json');

      await browser.navigateToCollectionTab(
        getDefaultConnectionNames(0),
        'test',
        'compass-import-abort-e2e-test',
        'Documents'
      );

      // Open the import modal.
      await browser.clickVisible(Selectors.AddDataButton);
      const insertDocumentOption = browser.$(Selectors.ImportFileOption);
      await insertDocumentOption.waitForDisplayed();
      await browser.clickVisible(Selectors.ImportFileOption);

      // Select the file.
      await browser.selectFile(Selectors.ImportFileInput, jsonPath);

      // Wait for the modal to appear.
      await browser.waitForOpenModal(Selectors.ImportModal);

      // Confirm import.
      await browser.clickVisible(Selectors.ImportConfirm);

      // Wait for the in progress toast to appear and click stop.
      const toastElement = browser.$(Selectors.ImportToast);
      await toastElement.waitForDisplayed();
      // Click the toast element. This focuses the toast, and clicking the cancel
      // button isn't consistent without it.
      await browser.clickVisible(Selectors.ImportToast);

      const importAbortButton = browser.$(Selectors.ImportToastAbort);
      await importAbortButton.waitForDisplayed();
      await browser.clickVisible(Selectors.ImportToastAbort);

      // Wait for the done toast to appear.
      await browser
        .$(Selectors.closeToastButton(Selectors.ImportToast))
        .waitForDisplayed();

      // Check it displays that the import was aborted.
      const toastText = await toastElement.getText();
      try {
        expect(toastText).to.include('Import aborted');
      } catch (err) {
        console.log(toastText);
        throw err;
      }

      // Check at least one and fewer than 16116 documents were imported.
      const messageElement = browser.$(Selectors.DocumentListActionBarMessage);
      const documentsText = await messageElement.getText();
      expect(documentsText).to.not.equal('1 – 20 of 16116');
      expect(documentsText).to.not.include('16116');

      // Close toast.
      await browser.clickVisible(
        Selectors.closeToastButton(Selectors.ImportToast)
      );
      await toastElement.waitForDisplayed({ reverse: true });
    });

    it('aborts when disconnected', async function () {
      // 279712 documents, so this should take a while to import, giving us lots
      // of time to disconnect in time.
      const csvPath = path.resolve(FIXTURES_PATH, 'listings-large.csv');

      await browser.navigateToCollectionTab(
        getDefaultConnectionNames(0),
        'test',
        'compass-import-abort-e2e-test',
        'Documents'
      );

      // Open the import modal.
      await browser.clickVisible(Selectors.AddDataButton);
      const insertDocumentOption = browser.$(Selectors.ImportFileOption);
      await insertDocumentOption.waitForDisplayed();
      await browser.clickVisible(Selectors.ImportFileOption);

      // Select the file.
      await browser.selectFile(Selectors.ImportFileInput, csvPath);

      // Wait for the modal to appear.
      await browser.waitForOpenModal(Selectors.ImportModal);

      // Confirm import.
      await browser.clickVisible(Selectors.ImportConfirm);
      // Wait for the in progress toast to appear.
      await browser.$(Selectors.ImportToastAbort).waitForDisplayed({
        // This is defaulted to 100, which can cause a race condition as the import could succeed.
        // So we make it quicker. This could still cause flakes, but it is less likely.
        interval: 1,
      });

      await browser.disconnectAll({ closeToasts: false });

      // Wait for the aborted toast to appear.
      await browser
        .$(Selectors.closeToastButton(Selectors.ImportToast))
        .waitForDisplayed();

      const toastElement = browser.$(Selectors.ImportToast);
      // Check it displays that the import was aborted.
      const toastText = await toastElement.getText();
      try {
        expect(toastText).to.include('Import aborted');
      } catch (err) {
        console.log(toastText);
        throw err;
      }

      // Close toast.
      await browser.clickVisible(
        Selectors.closeToastButton(Selectors.ImportToast)
      );
      await toastElement.waitForDisplayed({ reverse: true });
    });
  });
});
