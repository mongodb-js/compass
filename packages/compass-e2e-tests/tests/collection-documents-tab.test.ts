import chai from 'chai';
import clipboard from 'clipboardy';
import { EJSON } from 'bson';
import type { ChainablePromiseElement } from 'webdriverio';
import type { LogEntry } from '@mongodb-js/compass-test-server';
import type { CompassBrowser } from '../helpers/compass-browser.ts';
import {
  deleteCommonVariedProperties,
  startTelemetryServer,
} from '../helpers/telemetry.ts';
import type { Telemetry } from '../helpers/telemetry.ts';
import {
  init,
  cleanup,
  screenshotIfFailed,
  getDefaultConnectionNames,
} from '../helpers/compass.ts';
import type { Compass } from '../helpers/compass.ts';
import * as Selectors from '../helpers/selectors.ts';
import {
  allTypesDoc,
  createNestedDocumentsCollection,
  createNumbersCollection,
  createReferencesCollection,
} from '../helpers/mongo-clients.ts';
import {
  isTestingWeb,
  isTestingWebAtlasCloud,
  context as testRunnerContext,
} from '../helpers/test-runner-context.ts';
import { tryToInsertDocument } from '../helpers/commands/try-to-insert-document.ts';
import { allowServerWarnings } from '../helpers/test-runner-global-fixtures.ts';

const { expect } = chai;

interface RecentQuery {
  [key: string]: string;
}

async function getRecentQueries(
  browser: CompassBrowser,
  expectQueries = false
): Promise<RecentQuery[]> {
  const history = browser.$(Selectors.QueryBarHistory);
  if (!(await history.isDisplayed())) {
    await browser.clickVisible(Selectors.QueryBarHistoryButton);
    await history.waitForDisplayed();
  }

  await browser.waitUntil(async () => {
    const numQueryTags = await browser.$$(
      '[data-testid="query-history-query-attributes"]'
    ).length;
    // Usually we expect to find some recents and the most common failure is
    // that we read out the queries before they are rendered.
    if (expectQueries) {
      // Keep going until we find something or timeout if we never do
      return numQueryTags > 0;
    }
    return true;
  });

  return await browser
    .$$('[data-testid="query-history-query-attributes"]')
    .map(async (queryTag: WebdriverIO.Element) => {
      const attributes: RecentQuery = {};
      await queryTag
        .$$('[data-testid="query-history-query-attribute"]')
        .map(async (attributeTag) => {
          const labelTag = attributeTag.$(
            '[data-testid="query-history-query-label"]'
          );
          const preTag = attributeTag.$('pre');
          const key = await labelTag.getText();
          const value = await preTag.getText();
          attributes[key] = value;
        });
      return attributes;
    });
}

async function navigateToTab(browser: CompassBrowser, tabName: string) {
  const tabSelector = Selectors.collectionSubTab(tabName);
  const tabSelectedSelector = Selectors.collectionSubTab(tabName, true);

  const tabSelectedSelectorElement = browser.$(tabSelectedSelector);
  // if the correct tab is already visible, do nothing
  if (await tabSelectedSelectorElement.isExisting()) {
    return;
  }

  // otherwise select the tab and wait for it to become selected
  await browser.clickVisible(tabSelector);

  await tabSelectedSelectorElement.waitForDisplayed();
}

async function waitForJSON(
  browser: CompassBrowser,
  element: ChainablePromiseElement
) {
  // Sometimes the line numbers end up in the text for some reason. Probably
  // because we get the text before the component is properly initialised.
  await browser.waitUntil(async () => {
    const text = await element.getText();
    const isJSON = text.replace(/\s+/g, ' ').startsWith('{');
    if (!isJSON) {
      console.log({ text });
    }
    return isJSON;
  });
}

async function getFormattedDocument(browser: CompassBrowser) {
  const document = browser.$(Selectors.DocumentListEntry);
  await document.waitForDisplayed();
  return (await document.getText())
    .replace(/\n/g, ' ')
    .replace(/\s+?:/g, ':')
    .replace(/\s+/g, ' ');
}

async function addItemFromField(
  browser: CompassBrowser,
  field: string,
  childTypeSelector: string
) {
  const addFieldMenuButton = browser.$(
    Selectors.hadronDocumentAddFieldButton(field)
  );

  await browser.hover(Selectors.hadronDocumentFieldRow(field));
  await addFieldMenuButton.waitForDisplayed();
  await addFieldMenuButton.click();

  const addChildButton = browser.$(childTypeSelector);
  await addChildButton.waitForDisplayed();
  await addChildButton.click();
  const footer = browser.$(Selectors.DocumentFooterMessage);
  expect(await footer.getText()).to.equal('Document modified.');
}

describe('Collection documents tab', function () {
  let compass: Compass;
  let browser: CompassBrowser;
  let telemetry: Telemetry;
  let maxTimeMSBefore: string;
  let unsubscribeAllowTimeoutWarningsFilter: () => void;

  before(async function () {
    telemetry = await startTelemetryServer();
    compass = await init(this.test?.fullTitle());
    browser = compass.browser;
    await browser.setupDefaultConnections();

    // Relaxing error `23798` by having it on the root before/after hook for any query
    // pattern that is expected to timeout or be canceled. This includes queries with
    // sleep(), maxTimeMS expiration, and manual cancellation. By restricting this filter
    // to nested context blocks, as `after` hook runs up, clean up of warning filters
    // happens and sometimes logs can show up late and cause the tests to fail if they
    // are not filtered out.
    unsubscribeAllowTimeoutWarningsFilter = allowServerWarnings(
      (l: LogEntry) => {
        return (
          l.id === 23798 &&
          ['MaxTimeMSExpired', 'ClientDisconnect'].includes(
            l.attr?.error?.codeName
          )
        );
      }
    );
  });

  beforeEach(async function () {
    await createNumbersCollection();
    await createNestedDocumentsCollection('nestedDocs', 10);
    await createReferencesCollection();
    await browser.disconnectAll();
    await browser.connectToDefaults();
    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'numbers',
      'Documents'
    );

    maxTimeMSBefore = (await browser.getFeature('maxTimeMS')) as string;
  });

  after(async function () {
    unsubscribeAllowTimeoutWarningsFilter?.();
    await cleanup(compass);
    await telemetry.stop();
  });

  afterEach(async function () {
    await browser.setFeature('maxTimeMS', maxTimeMSBefore);
    await screenshotIfFailed(compass, this.currentTest);
  });

  it('supports simple find operations', async function () {
    const telemetryEntry = await browser.listenForTelemetryEvents(telemetry);
    await browser.runFindOperation('Documents', '{ i: 5 }');

    const documentListActionBarMessageElement = browser.$(
      Selectors.DocumentListActionBarMessage
    );
    const text = await documentListActionBarMessageElement.getText();
    expect(text).to.equal('1 – 1 of 1');

    // Check the telemetry
    const queryExecutedEvent = await telemetryEntry('Query Executed');

    deleteCommonVariedProperties(queryExecutedEvent);

    expect(queryExecutedEvent).to.deep.equal({
      changed_maxtimems: false,
      collection_type: 'collection',
      has_collation: false,
      has_filter: true,
      has_limit: false,
      has_projection: false,
      has_skip: false,
      has_sort: false,
      default_sort: 'none',
      mode: 'list',
      used_regex: false,
    });

    if (!isTestingWeb()) {
      // no query history in compass-web yet
      const queries = await getRecentQueries(browser, true);
      expect(queries).to.deep.include.members([{ Filter: '{\n  i: 5\n}' }]);
    }
  });

  it('supports advanced find operations', async function () {
    const telemetryEntry = await browser.listenForTelemetryEvents(telemetry);
    await browser.runFindOperation('Documents', '{ i: { $gt: 5 } }', {
      project: '{ _id: 0 }',
      sort: '{ i: -1 }',
      skip: '5',
      limit: '50',
    });

    const documentListActionBarMessageElement = browser.$(
      Selectors.DocumentListActionBarMessage
    );
    const text = await documentListActionBarMessageElement.getText();
    expect(text).to.equal('1 – 25 of 50');

    // Check the telemetry
    const queryExecutedEvent = await telemetryEntry('Query Executed');

    deleteCommonVariedProperties(queryExecutedEvent);

    expect(queryExecutedEvent).to.deep.equal({
      changed_maxtimems: false,
      collection_type: 'collection',
      has_collation: false,
      has_filter: true,
      has_limit: true,
      has_projection: true,
      has_sort: true,
      default_sort: 'none',
      has_skip: true,
      mode: 'list',
      used_regex: false,
    });

    if (!isTestingWeb()) {
      // no query history in compass-web yet
      const queries = await getRecentQueries(browser, true);
      expect(queries).to.deep.include.members([
        {
          Filter: '{\n  i: {\n    $gt: 5\n  }\n}',
          Limit: '50',
          Project: '{\n  _id: 0\n}',
          Skip: '5',
          Sort: '{\n  i: -1\n}',
        },
      ]);
    }
  });

  context('cancel and maxTimeMS', function () {
    let unsubscribeAllowWarningsFilter: () => void | undefined;

    before(function () {
      if (isTestingWebAtlasCloud()) {
        // No $where on the free tier, so we're skipping these.
        return this.skip();
      }

      unsubscribeAllowWarningsFilter = allowServerWarnings(
        8996500 // allow "$where is deprecated" warnings
      );
    });

    after(function () {
      unsubscribeAllowWarningsFilter?.();
    });

    it('supports cancelling a find and then running another query', async function () {
      // execute a query that will take a long time
      await browser.runFindOperation(
        'Documents',
        '{ $where: function() { return sleep(10000) || true; } }',
        {
          waitForResult: false,
        }
      );

      // stop it
      const documentListFetchingElement = browser.$(
        Selectors.DocumentListFetching
      );
      await documentListFetchingElement.waitForDisplayed();

      await browser.clickVisible(Selectors.DocumentListFetchingStopButton);

      const documentListErrorElement = browser.$(Selectors.DocumentListError);
      await documentListErrorElement.waitForDisplayed();

      const errorText = await documentListErrorElement.getText();
      expect(errorText).to.equal('This operation was aborted');

      // execute another (small, fast) query
      await browser.runFindOperation('Documents', '{ i: 5 }');
      const documentListActionBarMessageElement = browser.$(
        Selectors.DocumentListActionBarMessage
      );

      const displayText = await documentListActionBarMessageElement.getText();
      expect(displayText).to.equal('1 – 1 of 1');

      if (!isTestingWeb()) {
        // no query history in compass-web yet
        const queries = await getRecentQueries(browser, true);
        expect(queries).to.deep.include.members([
          {
            Filter:
              "{\n  $where: 'function() { return sleep(10000) || true; }'\n}",
          },
        ]);
      }
    });

    for (const maxTimeMSMode of ['ui', 'preference'] as const) {
      it(`supports maxTimeMS (set via ${maxTimeMSMode})`, async function () {
        if (maxTimeMSMode === 'preference') {
          if (isTestingWeb()) {
            await browser.setFeature('maxTimeMS', 1);
          } else {
            await browser.openSettingsModal();
            await browser.waitForOpenModal(Selectors.SettingsModal);
            await browser.clickVisible(Selectors.GeneralSettingsButton);

            await browser.setValueVisible(
              Selectors.SettingsInputElement('maxTimeMS'),
              '1'
            );
            await browser.clickVisible(Selectors.SaveSettingsButton);
            await browser.waitForOpenModal(Selectors.SettingsModal, {
              reverse: true,
            });
          }
        }

        // execute a query that will take a long time, but set a maxTimeMS shorter than that
        await browser.runFindOperation(
          'Documents',
          '{ $where: function() { return sleep(10000) || true; } }',
          {
            ...(maxTimeMSMode === 'ui' ? { maxTimeMS: '1' } : {}),
            waitForResult: false,
          }
        );

        const documentListErrorElement = browser.$(Selectors.DocumentListError);
        await documentListErrorElement.waitForDisplayed();

        const errorText = await documentListErrorElement.getText();
        expect(errorText).to.include(
          'Operation exceeded time limit. Please try increasing the maxTimeMS for the query in the expanded filter options.'
        );
      });
    }
  });

  it('keeps the query when navigating to schema', async function () {
    await browser.runFindOperation('Documents', '{ i: 5 }');

    const documentListActionBarMessageElement = browser.$(
      Selectors.DocumentListActionBarMessage
    );
    const documentsMessage =
      await documentListActionBarMessageElement.getText();
    expect(documentsMessage).to.equal('1 – 1 of 1');

    await navigateToTab(browser, 'Schema');

    // will have to re-run the query because either the schema hasn't been
    // analyzed yet or it might be outdated
    await browser.runFind('Schema', true);

    // if the schema tab only matched one document, then it is presumably the same query
    const schemaAnalysisMessageElement = browser.$(Selectors.AnalysisMessage);
    const analysisMessage = await schemaAnalysisMessageElement.getText();
    expect(analysisMessage.replace(/\s/g, ' ')).to.equal(
      'This report is based on a sample of 1 document.'
    );

    await navigateToTab(browser, 'Documents');
  });

  it('can export to language', async function () {
    await navigateToTab(browser, 'Documents'); // just in case the previous test failed before it could clean up

    await browser.runFindOperation('Documents', '{ i: 5 }');

    await browser.clickVisible(
      Selectors.queryBarExportToLanguageButton('Documents')
    );

    const text = await browser.exportToLanguage('Java', {
      includeImportStatements: true,
      includeDriverSyntax: true,
      useBuilders: true,
    });

    // In logged in Atlas tests the connection string changes each run.
    const onAtlasCloud = isTestingWebAtlasCloud();
    const connectionString = onAtlasCloud
      ? '<connectionString>'
      : 'mongodb://127.0.0.1:27091/test';
    const normalizedText = onAtlasCloud
      ? text.replace(/"mongodb(?:\+srv)?:\/\/[^"]*"/, `"${connectionString}"`)
      : text;

    expect(normalizedText).to
      .equal(`import static com.mongodb.client.model.Filters.eq;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import org.bson.conversions.Bson;
import java.util.concurrent.TimeUnit;
import org.bson.Document;
import com.mongodb.client.FindIterable;
/*
 * Requires the MongoDB Java Driver.
 * https://mongodb.github.io/mongo-java-driver
 */
Bson filter = eq("i", 5L);
MongoClient mongoClient = MongoClients.create(
    "${connectionString}"
);
MongoDatabase database = mongoClient.getDatabase("test");
MongoCollection<Document> collection = database.getCollection("numbers");
FindIterable<Document> result = collection.find(filter)
    .maxTime(60000L, TimeUnit.MILLISECONDS);`);
  });

  it('supports view/edit via list view', async function () {
    await browser.runFindOperation('Documents', '{ i: 31 }');
    const document = browser.$(Selectors.DocumentListEntry);
    await document.waitForDisplayed();
    expect(await getFormattedDocument(browser)).to.match(
      /^_id: ObjectId\('[a-f0-9]{24}'\) i: 31 j: 0$/
    );

    const valueElement = document.$(
      `${Selectors.HadronDocumentElement}:last-child ${Selectors.HadronDocumentClickableValue}`
    );
    await valueElement.doubleClick();

    const input = document.$(
      `${Selectors.HadronDocumentElement}:last-child ${Selectors.HadronDocumentValueEditor}`
    );
    await browser.setValueVisible(input, '42');

    const footer = document.$(Selectors.DocumentFooterMessage);
    expect(await footer.getText()).to.equal('Document modified.');

    const button = document.$(Selectors.UpdateDocumentButton);
    await button.click();
    await footer.waitForDisplayed({ reverse: true });

    await browser.runFindOperation('Documents', '{ i: 31 }');
    const modifiedDocument = browser.$(Selectors.DocumentListEntry);
    await modifiedDocument.waitForDisplayed();
    expect(await getFormattedDocument(browser)).to.match(
      /^_id: ObjectId\('[a-f0-9]{24}'\) i: 31 j: 42$/
    );
  });

  it('supports view/edit via json view', async function () {
    await browser.runFindOperation('Documents', '{ i: 32 }');
    await browser.clickVisible(Selectors.SelectJSONView);

    const document = browser.$(Selectors.DocumentJSONEntry);
    await document.waitForDisplayed();

    await waitForJSON(browser, document);

    const json = await browser.getCodemirrorEditorText(
      Selectors.DocumentJSONEntry
    );
    expect(json.replace(/\s+/g, ' ')).to.match(
      /^\{ "_id": \{ "\$oid": "[a-f0-9]{24}" \}, "i": 32, "j": 0 \}$/
    );

    await browser.hover(Selectors.JSONDocumentCard);
    await browser.clickVisible(Selectors.JSONEditDocumentButton);

    const newjson = JSON.stringify({ ...JSON.parse(json), j: 1234 });

    await browser.setCodemirrorEditorValue(
      Selectors.DocumentJSONEntry,
      newjson
    );

    const footer = document.$(Selectors.DocumentFooterMessage);
    expect(await footer.getText()).to.equal('Document modified.');

    const button = document.$(Selectors.UpdateDocumentButton);
    await button.click();
    await footer.waitForDisplayed({ reverse: true });

    await browser.runFindOperation('Documents', '{ i: 32 }');
    await browser.clickVisible(Selectors.SelectJSONView);

    const modifiedDocument = browser.$(Selectors.DocumentJSONEntry);
    await modifiedDocument.waitForDisplayed();

    await waitForJSON(browser, modifiedDocument);

    expect(
      (
        await browser.getCodemirrorEditorText(Selectors.DocumentJSONEntry)
      ).replace(/\s+/g, ' ')
    ).to.match(
      /^\{ "_id": \{ "\$oid": "[a-f0-9]{24}" \}, "i": 32, "j": 1234 \}$/
    );
  });

  it('supports view/edit for Int64 values via json view', async function () {
    await browser.runFindOperation('Documents', '{ i: 123 }');
    await browser.clickVisible(Selectors.SelectJSONView);

    const document = browser.$(Selectors.DocumentJSONEntry);
    await document.waitForDisplayed();

    await waitForJSON(browser, document);

    const json = await browser.getCodemirrorEditorText(
      Selectors.DocumentJSONEntry
    );
    expect(json.replace(/\s+/g, ' ')).to.match(
      /^\{ "_id": \{ "\$oid": "[a-f0-9]{24}" \}, "i": 123, "j": 0 \}$/
    );

    await browser.hover(Selectors.JSONDocumentCard);
    await browser.clickVisible(Selectors.JSONEditDocumentButton);

    const newjson = JSON.stringify({
      ...JSON.parse(json),
      j: { $numberLong: '12345' },
    });

    await browser.setCodemirrorEditorValue(
      Selectors.DocumentJSONEntry,
      newjson
    );

    const footer = document.$(Selectors.DocumentFooterMessage);
    expect(await footer.getText()).to.equal('Document modified.');

    const button = document.$(Selectors.UpdateDocumentButton);
    await button.click();
    await footer.waitForDisplayed({ reverse: true });

    await browser.runFindOperation('Documents', '{ i: 123 }');
    await browser.clickVisible(Selectors.SelectJSONView);

    const modifiedDocument = browser.$(Selectors.DocumentJSONEntry);
    await modifiedDocument.waitForDisplayed();

    await waitForJSON(browser, modifiedDocument);

    expect(
      (
        await browser.getCodemirrorEditorText(Selectors.DocumentJSONEntry)
      ).replace(/\s+/g, ' ')
    ).to.match(
      /^\{ "_id": \{ "\$oid": "[a-f0-9]{24}" \}, "i": 123, "j": \{.+?\} \}$/
    );
  });

  it('shows error for unsafe integer values and action to fix them in json view', async function () {
    await browser.runFindOperation('Documents', '{ i: 123 }');
    await browser.clickVisible(Selectors.SelectJSONView);

    const document = browser.$(Selectors.DocumentJSONEntry);
    await document.waitForDisplayed();

    await waitForJSON(browser, document);

    const json = await browser.getCodemirrorEditorText(
      Selectors.DocumentJSONEntry
    );
    expect(json.replace(/\s+/g, ' ')).to.match(
      /^\{ "_id": \{ "\$oid": "[a-f0-9]{24}" \}, "i": 123, "j": 0 \}$/
    );

    await browser.hover(Selectors.JSONDocumentCard);
    await browser.clickVisible(Selectors.JSONEditDocumentButton);

    const newjson = JSON.stringify({
      ...JSON.parse(json),
      j: Number.MAX_SAFE_INTEGER + 1,
    });

    await browser.setCodemirrorEditorValue(
      Selectors.DocumentJSONEntry,
      newjson
    );

    const footer = document.$(Selectors.DocumentFooterMessage);
    await browser.waitUntil(async () => {
      return (await footer.getText()).includes(
        'Number exceeds the safe integer range.'
      );
    });

    await document.$(Selectors.DocumentFooterFixSafeIntegerLink).click();

    const updatedJson = await browser.getCodemirrorEditorText(
      Selectors.DocumentJSONEntry
    );
    expect(updatedJson.replace(/\s+/g, ' ')).to.contain(
      `"j":{"$numberLong": "${Number.MAX_SAFE_INTEGER + 1}"}`
    );

    const button = document.$(Selectors.UpdateDocumentButton);
    await button.click();
    await footer.waitForDisplayed({ reverse: true });

    await browser.runFindOperation('Documents', '{ i: 123 }');
    await browser.clickVisible(Selectors.SelectJSONView);

    const modifiedDocument = browser.$(Selectors.DocumentJSONEntry);
    await modifiedDocument.waitForDisplayed();

    await waitForJSON(browser, modifiedDocument);

    expect(
      (
        await browser.getCodemirrorEditorText(Selectors.DocumentJSONEntry)
      ).replace(/\s+/g, ' ')
    ).to.match(
      /^\{ "_id": \{ "\$oid": "[a-f0-9]{24}" \}, "i": 123, "j": { "\$numberLong": "[0-9]{16}" } \}$/
    );
  });

  it('supports view/edit via table view', async function () {
    await browser.runFindOperation('Documents', '{ i: 33 }');
    await browser.clickVisible(Selectors.SelectTableView);

    const document = browser.$('.ag-grid-scrolling-container .ag-row-first');
    expect(await document.$('[col-id="_id"]').getText()).to.match(
      /^ObjectId\('[a-f0-9]{24}('\))?$/ // ') now gets cut off. sometimes.
    );
    expect(await document.$('[col-id="i"]').getText()).to.equal('33');
    expect(await document.$('[col-id="j"]').getText()).to.equal('0');

    const value = document.$('[col-id="j"] .element-value');
    await value.doubleClick();

    const input = document.$(
      '[col-id="j"] [data-testid="table-view-cell-editor-value-input"]'
    );
    await browser.setValueVisible(input, '-100');

    const footer = browser.$(Selectors.DocumentFooterMessage);
    expect(await footer.getText()).to.equal('Document modified.');

    const button = browser.$(Selectors.UpdateDocumentButton);
    await button.click();
    await footer.waitForDisplayed({ reverse: true });

    await browser.runFindOperation('Documents', '{ i: 33 }');
    await browser.clickVisible(Selectors.SelectTableView);

    const modifiedDocument = browser.$(
      '.ag-grid-scrolling-container .ag-row-first'
    );
    expect(await modifiedDocument.$('[col-id="i"]').getText()).to.equal('33');
    expect(await modifiedDocument.$('[col-id="j"]').getText()).to.equal('-100');
  });

  it('can copy a document from the contextual toolbar', async function () {
    if (testRunnerContext.disableClipboardUsage) {
      this.skip();
    }

    await browser.runFindOperation('Documents', '{ i: 34 }');

    async function navigateToDocumentView(
      view: 'list' | 'json',
      onNavigate: () => Promise<void>
    ) {
      const tabSelector =
        view === 'list' ? Selectors.SelectListView : Selectors.SelectJSONView;
      const documentSelector =
        view === 'list'
          ? Selectors.DocumentListEntry
          : Selectors.DocumentJSONEntry;
      const copyButtonSelector =
        view === 'list'
          ? Selectors.CopyDocumentButton
          : Selectors.JSONCopyDocumentButton;
      await browser.clickVisible(tabSelector);
      const document = browser.$(documentSelector);
      await document.waitForDisplayed();
      await browser.hover(documentSelector);
      await browser.clickVisible(copyButtonSelector);
      await onNavigate();
      // Hide the tooltip that appears when copying a document
      // by clicking on the document again.
      await browser.clickVisible(documentSelector);
      // On Firefox the tooltip can still be covering the view tabs when the
      // next view is selected, so wait for it to go away.
      await browser.waitUntil(
        async () => {
          for await (const tooltip of browser.$$('[role="tooltip"]')) {
            if (await tooltip.isDisplayed()) {
              return false;
            }
          }
          return true;
        },
        { timeoutMsg: 'Expected the copy tooltip to be hidden' }
      );
    }

    // Currently in list view, we copy in shell-syntax
    // and in json view, we copy in ejson format.
    await navigateToDocumentView('list', async () => {
      await browser.waitUntil(
        async () => {
          return !!/^\{ _id: ObjectId\('[a-f0-9]{24}'\), i: NumberInt\('34'\), j: NumberInt\('0'\) \}$/.exec(
            (await clipboard.read()).replace(/\s+/g, ' ').replace(/\n/g, '')
          );
        },
        { timeoutMsg: 'Expected copy to clipboard to work in list view' }
      );
    });

    await navigateToDocumentView('json', async () => {
      await browser.waitUntil(
        async () => {
          return !!/^\{ "_id": \{ "\$oid": "[a-f0-9]{24}" \}, "i": 34, "j": 0 \}$/.exec(
            (await clipboard.read()).replace(/\s+/g, ' ').replace(/\n/g, '')
          );
        },
        { timeoutMsg: 'Expected copy to clipboard to work in json view' }
      );
    });
  });

  it('can clone and delete a document from the contextual toolbar', async function () {
    await browser.runFindOperation('Documents', '{ i: 35 }');

    const document = browser.$(Selectors.DocumentListEntry);
    await document.waitForDisplayed();

    await browser.hover(Selectors.DocumentListEntry);
    await browser.clickVisible(Selectors.CloneDocumentButton);

    // wait for the modal to appear
    await browser.waitForOpenModal(Selectors.InsertDialog);

    // set the text in the editor and insert the document
    await browser.setCodemirrorEditorValue(
      Selectors.InsertDocumentEditor,
      '{ "i": 10042 }'
    );
    const insertConfirm = browser.$(Selectors.InsertConfirm);
    await insertConfirm.waitForEnabled();
    await browser.clickVisible(Selectors.InsertConfirm);
    await browser.waitForOpenModal(Selectors.InsertDialog, { reverse: true });

    await browser.runFindOperation('Documents', '{ i: 10042 }');

    expect(await getFormattedDocument(browser)).to.match(
      /^_id: ObjectId\('[a-f0-9]{24}'\) i: 10042$/
    );

    await browser.hover(Selectors.DocumentListEntry);
    await browser.clickVisible(Selectors.DeleteDocumentButton);
    await browser.clickVisible(Selectors.ConfirmDeleteDocumentButton);

    await browser.runFindOperation('Documents', '{ i: 10042 }');
    const noDocuments = browser.$('[data-testid="document-list-zero-state"]');
    await noDocuments.waitForDisplayed();
  });

  it('opens a document referenced by an ObjectId', async function () {
    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'references',
      'Documents'
    );

    await browser.hover(Selectors.hadronDocumentFieldRow('numberId'));
    await browser.clickVisible(Selectors.HadronDocumentOpenReferenceButton);

    await browser
      .$(Selectors.workspaceTab({ namespace: 'test.numbers', active: true }))
      .waitForDisplayed();
    // Any other document coming first would mean that the tab is not filtered
    expect(await getFormattedDocument(browser)).to.include('i: 5 j: 0');
  });

  it('shows insight for the unindexed query', async function () {
    await browser.runFindOperation('Documents', '{ i: 35 }');
    await browser.clickVisible(Selectors.InsightIconButton);
    await browser.waitForAnimations(Selectors.InsightPopoverCard);
    const unindexedQuerySignal = browser.$(
      'strong=Query executed without index'
    );
    // Looks redundant, but selector above can return a special webdriver
    // non-existing element, so we try to get some text so that it will actually
    // throw if not found in DOM
    expect(await unindexedQuerySignal.getText()).to.eq(
      'Query executed without index'
    );
  });

  describe('expanding and collapsing of documents', function () {
    beforeEach(async function () {
      await browser.navigateToCollectionTab(
        getDefaultConnectionNames(0),
        'test',
        'nestedDocs',
        'Documents'
      );
    });

    it('expands and collapses all fields in a document', async function () {
      await browser.runFindOperation(
        'Documents',
        '{ "names.firstName": "1-firstName" }'
      );
      const document = browser.$(Selectors.DocumentListEntry);
      await document.waitForDisplayed();

      await browser.hover(Selectors.DocumentListEntry);
      await browser.clickVisible(Selectors.DocumentExpandButton);
      const numExpandedHadronElements = await browser.$$(
        Selectors.HadronDocumentElement
      ).length;
      expect(numExpandedHadronElements).to.equal(14);

      await browser.hover(Selectors.DocumentListEntry);
      await browser.clickVisible(Selectors.DocumentExpandButton);
      const numCollapsedHadronElements = await browser.$$(
        Selectors.HadronDocumentElement
      ).length;
      expect(numCollapsedHadronElements).to.equal(4);
    });

    it('preserves the expanded state of a document when switching between tabs', async function () {
      await browser.runFindOperation(
        'Documents',
        '{ "names.firstName": "1-firstName" }'
      );
      const document = browser.$(Selectors.DocumentListEntry);
      await document.waitForDisplayed();

      await browser.hover(Selectors.DocumentListEntry);
      await browser.clickVisible(Selectors.DocumentExpandButton);
      const numExpandedHadronElements = await browser.$$(
        Selectors.HadronDocumentElement
      ).length;
      expect(numExpandedHadronElements).to.equal(14);

      await browser.navigateWithinCurrentCollectionTabs('Aggregations');
      await browser.navigateWithinCurrentCollectionTabs('Documents');

      const numExpandedHadronElementsPostSwitch = await browser.$$(
        Selectors.HadronDocumentElement
      ).length;
      expect(numExpandedHadronElementsPostSwitch).to.equal(14);
    });
  });

  context('with existing validation rule', function () {
    const REQUIRE_PHONE_VALIDATOR =
      '{ $jsonSchema: { bsonType: "object", required: [ "phone" ] } }';
    beforeEach(async function () {
      await browser.setValidation({
        connectionName: getDefaultConnectionNames(0),
        database: 'test',
        collection: 'numbers',
        validator: REQUIRE_PHONE_VALIDATOR,
      });
    });

    it('Shows error info when inserting', async function () {
      await browser.navigateToCollectionTab(
        getDefaultConnectionNames(0),
        'test',
        'numbers',
        'Documents'
      );
      await tryToInsertDocument(browser, '{}');

      const errorElement = browser.$(Selectors.InsertDialogErrorMessage);
      await errorElement.waitForDisplayed();

      await browser.waitUntil(async () => {
        return (await errorElement.getText()).includes(
          'Document failed validation'
        );
      });

      // enter details
      const errorDetailsBtn = browser.$(Selectors.InsertDialogErrorDetailsBtn);
      await errorElement.waitForDisplayed();
      await errorDetailsBtn.click();

      await browser.$(Selectors.ErrorDetailsJson).waitForDisplayed();

      // now click the close button
      await browser.clickVisible(Selectors.confirmationModalConfirmButton());
      // wait for the modal to go away
      await browser.$(Selectors.ErrorDetailsJson).waitForDisplayed({
        reverse: true,
      });
    });

    describe('Error info when editing', function () {
      let unsubscribeAllowWarningsFilter: () => void;

      before(function () {
        unsubscribeAllowWarningsFilter = allowServerWarnings((l: LogEntry) => {
          return (
            !!l.id &&
            [7267501, 23802].includes(l.id) &&
            ['DocumentValidationFailure'].includes(l.attr?.error?.codeName)
          );
        });
      });

      after(function () {
        unsubscribeAllowWarningsFilter();
      });

      beforeEach(async function () {
        await browser.navigateWithinCurrentCollectionTabs('Documents');
        await tryToInsertDocument(browser, `{ "phone": 12345 }`);
        await browser.runFindOperation('Documents', '{ "phone": 12345 }');
      });

      it('shows error info when editing via list view', async function () {
        const document = browser.$(Selectors.DocumentListEntry);
        await document.waitForDisplayed();

        // enter edit mode
        await browser.hover(Selectors.DocumentListEntry);
        await browser.clickVisible(Selectors.EditDocumentButton);

        // rename the required field
        const input = document.$(
          `${Selectors.HadronDocumentElement}:last-child ${Selectors.HadronDocumentKeyEditor}`
        );
        await browser.setValueVisible(input, 'somethingElse');

        // confirm update
        const footer = document.$(Selectors.DocumentFooterMessage);
        expect(await footer.getText()).to.equal('Document modified.');

        const button = document.$(Selectors.UpdateDocumentButton);
        await button.click();

        const errorMessage = browser.$(Selectors.DocumentFooterMessage);
        await errorMessage.waitForDisplayed();

        await browser.waitUntil(async () => {
          return (await errorMessage.getText()).includes(
            'Document failed validation'
          );
        });

        // enter details
        const errorDetailsBtn = browser.$(
          Selectors.DocumentFooterErrorDetailsButton
        );
        await errorDetailsBtn.waitForDisplayed();
        await errorDetailsBtn.click();

        await browser.$(Selectors.ErrorDetailsJson).waitForDisplayed();

        // exit details
        await browser.clickVisible(Selectors.confirmationModalConfirmButton());
        await browser.$(Selectors.ErrorDetailsJson).waitForDisplayed({
          reverse: true,
        });
      });

      it('shows error info when editing via json view', async function () {
        await browser.clickVisible(Selectors.SelectJSONView);

        const document = browser.$(Selectors.DocumentJSONEntry);
        await document.waitForDisplayed();

        await waitForJSON(browser, document);

        // enter edit mode
        await browser.hover(Selectors.JSONDocumentCard);
        await browser.clickVisible(Selectors.JSONEditDocumentButton);

        // remove the required field
        await browser.setCodemirrorEditorValue(
          Selectors.DocumentJSONEntry,
          `{}`
        );

        // confirm update
        const footer = document.$(Selectors.DocumentFooterMessage);
        expect(await footer.getText()).to.equal('Document modified.');

        const button = document.$(Selectors.UpdateDocumentButton);
        await button.click();

        const errorMessage = browser.$(Selectors.DocumentFooterMessage);
        await errorMessage.waitForDisplayed();

        await browser.waitUntil(async () => {
          return (await errorMessage.getText()).includes(
            'Document failed validation'
          );
        });

        // enter details
        const errorDetailsBtn = browser.$(
          Selectors.DocumentFooterErrorDetailsButton
        );
        await errorDetailsBtn.waitForDisplayed();
        await errorDetailsBtn.click();

        await browser.$(Selectors.ErrorDetailsJson).waitForDisplayed();

        // exit details
        await browser.clickVisible(Selectors.confirmationModalConfirmButton());
        await browser.$(Selectors.ErrorDetailsJson).waitForDisplayed({
          reverse: true,
        });
      });

      it('shows error info when editing via table view', async function () {
        await browser.clickVisible(Selectors.SelectTableView);
        await browser.$(Selectors.DocumentTableContainer).waitForDisplayed();

        const document = browser.$(
          '.ag-grid-scrolling-container .ag-row-first'
        );
        await document.waitForDisplayed();

        // enter edit mode
        const value = document.$('[col-id="phone"] .element-value');
        await value.doubleClick();

        // remove the required field
        await browser.clickVisible(
          '[data-testid="table-view-cell-editor-remove-field-button"]'
        );

        // confirm update
        const footer = browser.$(Selectors.DocumentFooterMessage);
        expect(await footer.getText()).to.equal('Document modified.');

        const button = browser.$(Selectors.UpdateDocumentButton);
        await button.click();

        const errorMessage = browser.$(Selectors.DocumentFooterMessage);
        await errorMessage.waitForDisplayed();

        await browser.waitUntil(async () => {
          return (await errorMessage.getText()).includes(
            'Document failed validation'
          );
        });

        // enter details
        const errorDetailsBtn = browser.$(
          Selectors.DocumentFooterErrorDetailsButton
        );
        await errorDetailsBtn.waitForDisplayed();
        await errorDetailsBtn.click();

        await browser.$(Selectors.ErrorDetailsJson).waitForDisplayed();

        // exit details
        await browser.clickVisible(Selectors.confirmationModalConfirmButton());
        await browser.$(Selectors.ErrorDetailsJson).waitForDisplayed({
          reverse: true,
        });
      });
    });
  });

  context('supports editing document in list view', function () {
    beforeEach(async function () {
      await browser.navigateToCollectionTab(
        getDefaultConnectionNames(0),
        'test',
        'nestedDocs',
        'Documents'
      );
      await browser.runFindOperation(
        'Documents',
        '{ "names.firstName": "1-firstName" }'
      );
      const document = browser.$(Selectors.DocumentListEntry);
      await document.waitForDisplayed();

      await browser.hover(Selectors.DocumentListEntry);
      await browser.clickVisible(Selectors.EditDocumentButton);
    });

    it('adds an item within an array', async function () {
      await addItemFromField(
        browser,
        'addresses',
        Selectors.HadronDocumentAddChildButton
      );

      // Addresses is a string array with 2 items
      const newValueInput = browser.$(
        `${Selectors.hadronDocumentFieldRow('2')} ${
          Selectors.HadronDocumentValueEditor
        }`
      );
      await newValueInput.waitForDisplayed();
      await browser.setValueVisible(newValueInput, 'berlin');

      const footer = browser.$(Selectors.DocumentFooterMessage);
      const button = browser.$(Selectors.UpdateDocumentButton);
      await button.click();
      await footer.waitForDisplayed({ reverse: true });

      await browser.runFindOperation(
        'Documents',
        '{ "names.firstName": "1-firstName" }'
      );

      const expandButton = browser.$(
        Selectors.hadronDocumentExpandRowButton('addresses')
      );
      await expandButton.waitForDisplayed();
      await browser.clickVisible(expandButton);
      await browser.$(Selectors.hadronDocumentFieldRow('2')).waitForDisplayed();
    });

    it('adds a field after an array', async function () {
      await addItemFromField(
        browser,
        'addresses',
        Selectors.HadronDocumentAddSibling
      );

      const newFieldInput = browser.$(
        `${Selectors.hadronDocumentFieldRow('')} ${
          Selectors.HadronDocumentKeyEditor
        }`
      );
      await newFieldInput.waitForDisplayed();
      await browser.setValueVisible(newFieldInput, 'newFieldAfterArray');

      const newValueInput = browser.$(
        `${Selectors.hadronDocumentFieldRow('newFieldAfterArray')} ${
          Selectors.HadronDocumentValueEditor
        }`
      );
      await newValueInput.waitForDisplayed();
      await browser.setValueVisible(newValueInput, 'newValue');

      const footer = browser.$(Selectors.DocumentFooterMessage);
      const button = browser.$(Selectors.UpdateDocumentButton);
      await button.click();
      await footer.waitForDisplayed({ reverse: true });

      await browser.runFindOperation(
        'Documents',
        '{ "names.firstName": "1-firstName" }'
      );

      await browser
        .$(Selectors.hadronDocumentFieldRow('newFieldAfterArray'))
        .waitForDisplayed();
    });

    it('adds a field in an object', async function () {
      await addItemFromField(
        browser,
        'names',
        Selectors.HadronDocumentAddChildButton
      );

      const newFieldInput = browser.$(
        `${Selectors.hadronDocumentFieldRow('')} ${
          Selectors.HadronDocumentKeyEditor
        }`
      );
      await newFieldInput.waitForDisplayed();
      await browser.setValueVisible(newFieldInput, 'newField');

      const newValueInput = browser.$(
        `${Selectors.hadronDocumentFieldRow('newField')} ${
          Selectors.HadronDocumentValueEditor
        }`
      );
      await newValueInput.waitForDisplayed();
      await browser.setValueVisible(newValueInput, 'newValue');

      const footer = browser.$(Selectors.DocumentFooterMessage);
      const button = browser.$(Selectors.UpdateDocumentButton);
      await button.click();
      await footer.waitForDisplayed({ reverse: true });

      await browser.runFindOperation(
        'Documents',
        '{ "names.firstName": "1-firstName" }'
      );

      const expandButton = browser.$(
        Selectors.hadronDocumentExpandRowButton('names')
      );
      await expandButton.waitForDisplayed();
      await browser.clickVisible(expandButton);
      await browser
        .$(Selectors.hadronDocumentFieldRow('newField'))
        .waitForDisplayed();
    });

    it('adds a field after an object', async function () {
      await addItemFromField(
        browser,
        'names',
        Selectors.HadronDocumentAddSibling
      );

      const newFieldInput = browser.$(
        `${Selectors.hadronDocumentFieldRow('')} ${
          Selectors.HadronDocumentKeyEditor
        }`
      );
      await newFieldInput.waitForDisplayed();
      await browser.setValueVisible(newFieldInput, 'newFieldFromObject');

      const newValueInput = browser.$(
        `${Selectors.hadronDocumentFieldRow('newFieldFromObject')} ${
          Selectors.HadronDocumentValueEditor
        }`
      );
      await newValueInput.waitForDisplayed();
      await browser.setValueVisible(newValueInput, 'newValue');

      const footer = browser.$(Selectors.DocumentFooterMessage);
      const button = browser.$(Selectors.UpdateDocumentButton);
      await button.click();
      await footer.waitForDisplayed({ reverse: true });

      await browser.runFindOperation(
        'Documents',
        '{ "names.firstName": "1-firstName" }'
      );

      await browser
        .$(Selectors.hadronDocumentFieldRow('newFieldFromObject'))
        .waitForDisplayed();
    });
  });

  it('handles unsafe integer values when inserting a document in json view', async function () {
    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'numbers',
      'Documents'
    );

    // browse to the "Insert to Collection" modal
    await browser.clickVisible(Selectors.AddDataButton);
    const insertDocumentOption = browser.$(Selectors.InsertDocumentOption);
    await insertDocumentOption.waitForDisplayed();
    await browser.clickVisible(Selectors.InsertDocumentOption);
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

    await browser.setCodemirrorEditorValue(
      Selectors.InsertDocumentEditor,
      `{ "i": ${Number.MAX_SAFE_INTEGER + 1} }`
    );

    const banner = browser.$(Selectors.InsertDialogErrorMessage);
    await banner.waitForDisplayed();

    await browser.waitUntil(async () => {
      return (await banner.getText()).includes(
        'Number exceeds the safe integer range.'
      );
    });

    // Fix the error
    const errorDetailsBtn = browser.$(Selectors.InsertDialogErrorDetailsBtn);
    await banner.waitForDisplayed();
    await errorDetailsBtn.click();

    // Banner should be gone now
    await banner.waitForDisplayed({ reverse: true });

    const updatedJson = await browser.getCodemirrorEditorText(
      Selectors.InsertDocumentEditor
    );
    expect(updatedJson.replace(/\s+/g, ' ')).to.include(
      `"i": {"$numberLong": "${Number.MAX_SAFE_INTEGER + 1}"}`
    );

    const insertConfirm = browser.$(Selectors.InsertConfirm);
    await insertConfirm.waitForEnabled();
    await browser.clickVisible(Selectors.InsertConfirm);
    await browser.waitForOpenModal(Selectors.InsertDialog, { reverse: true });

    await browser.runFindOperation(
      'Documents',
      `{ "i": Int64("${Number.MAX_SAFE_INTEGER + 1}") }`
    );
    const document = browser.$(Selectors.DocumentListEntry);
    await document.waitForDisplayed();
  });

  it('inserts a document using shell syntax', async function () {
    // Browse to the "Insert to Collection" modal.
    await browser.clickVisible(Selectors.AddDataButton);
    await browser.clickVisible(Selectors.InsertDocumentOption);
    await browser.waitForOpenModal(Selectors.InsertDialog);

    await browser.clickVisible(Selectors.InsertDialogShellView);

    // First we show an invalid entry, and look for the error.
    await browser.setCodemirrorEditorValue(
      Selectors.InsertDocumentEditor,
      '{ i: ObjectId( }'
    );
    const errorBanner = browser.$(Selectors.InsertDialogErrorMessage);
    await errorBanner.waitForDisplayed();

    // Now we enter a valid document.
    await browser.setCodemirrorEditorValue(
      Selectors.InsertDocumentEditor,
      `{
        i: 10142,
        _id: ObjectId(),
        long: Long('9223372036854775807'),
        decimal: Decimal128('123.45'),
        date: ISODate('2023-01-01T00:00:00.000Z'),
        regex: /foo.*bar/i,
        ts: Timestamp(1234, 5),
        uuid: UUID('79a4a7c6-1c1f-4d5e-9f8a-1b2c3d4e5f60'),
        min: MinKey(),
        nested: { a: 1, b: { c: 2 } },
        arr: [1, 2, 3]
      }`
    );

    // No validation error for valid shell syntax.
    const banner = browser.$(Selectors.InsertDialogErrorMessage);
    await banner.waitForDisplayed({ reverse: true });

    const insertConfirm = browser.$(Selectors.InsertConfirm);
    await insertConfirm.waitForEnabled();
    await browser.clickVisible(Selectors.InsertConfirm);
    await browser.waitForOpenModal(Selectors.InsertDialog, { reverse: true });

    await browser.runFindOperation('Documents', '{ i: 10142 }');
    const doc = await getFormattedDocument(browser);
    expect(doc).to.match(/^_id: ObjectId\('[a-f0-9]{24}'\)/);
    expect(doc).to.include('i: 10142');
    expect(doc).to.include("long: Long('9223372036854775807')");
    expect(doc).to.include("decimal: Decimal128('123.45')");
    expect(doc).to.include("date: ISODate('2023-01-01T00:00:00.000+00:00')");
    expect(doc).to.include('regex: /foo.*bar/i');
    expect(doc).to.include('ts: Timestamp({ t: 1234, i: 5 })');
    expect(doc).to.include(
      "uuid: UUID('79a4a7c6-1c1f-4d5e-9f8a-1b2c3d4e5f60')"
    );
    expect(doc).to.include('min: MinKey()');
    expect(doc).to.include('nested: Object (2)');
    expect(doc).to.include('arr: Array (3)');
  });

  it('converts Extended JSON to shell syntax, keeping the BSON types', async function () {
    // Browse to the "Insert to Collection" modal.
    await browser.clickVisible(Selectors.AddDataButton);
    await browser.clickVisible(Selectors.InsertDocumentOption);
    await browser.waitForOpenModal(Selectors.InsertDialog);

    await browser.clickVisible(Selectors.InsertDialogShellView);

    await browser.setCodemirrorEditorValue(
      Selectors.InsertDocumentEditor,
      EJSON.stringify(allTypesDoc, { relaxed: false }, 2)
    );

    const conversionBanner = browser.$(
      Selectors.InsertDialogEJSONConversionBanner
    );
    await conversionBanner.waitForDisplayed();
    expect(await conversionBanner.getText()).to.include('$numberDouble');

    await browser.clickVisible(Selectors.InsertDialogEJSONConversionBtn);
    await conversionBanner.waitForDisplayed({ reverse: true });

    // The full type-by-type mapping is covered by the compass-crud unit tests
    // for convertEJSONToShellSyntax, here we only check that the editor picked
    // the conversion up.
    const converted = (
      await browser.getCodemirrorEditorText(Selectors.InsertDocumentEditor)
    ).replace(/\s+/g, ' ');
    expect(converted).to.include(
      `objectId: ObjectId('642d766c7300158b1f22e975')`
    );
    expect(converted).to.include(`'long': Long('123456789123456789')`);
    expect(converted).to.not.include('$numberLong');

    const insertConfirm = browser.$(Selectors.InsertConfirm);
    await insertConfirm.waitForEnabled();
    await browser.clickVisible(Selectors.InsertConfirm);
    await browser.waitForOpenModal(Selectors.InsertDialog, { reverse: true });

    // Converting in relaxed mode would have rounded this to the nearest
    // double, so the document would not be found by its exact value.
    await browser.runFindOperation(
      'Documents',
      `{ long: Long('123456789123456789') }`
    );
    expect(
      await browser.$(Selectors.DocumentListActionBarMessage).getText()
    ).to.equal('1 – 1 of 1');
  });

  it('handles unsafe integer values when querying a document', async function () {
    await browser.navigateToCollectionTab(
      getDefaultConnectionNames(0),
      'test',
      'numbers',
      'Documents'
    );

    await browser.runFindOperation(
      'Documents',
      `{ "i": ${Number.MAX_SAFE_INTEGER + 1} }`
    );

    await browser.waitUntil(async () => {
      return browser.$(Selectors.CodemirrorLintErrorIcon).isDisplayed();
    });

    // query.filter field is invalid and run button should be disabled
    const runButton = browser.$(
      Selectors.queryBarApplyFilterButton('Documents')
    );
    await browser.waitUntil(async () => {
      return (await runButton.getAttribute('aria-disabled')) === 'true';
    });

    await browser.hover(Selectors.CodemirrorLintErrorIcon);

    await browser.waitUntil(async () => {
      return browser.$(Selectors.CodemirrorLintTooltip).isDisplayed();
    });

    await browser.clickVisible(Selectors.CodemirrorLintAction);

    const query = await browser.getCodemirrorEditorText(
      Selectors.queryBarOptionInputFilter('Documents')
    );
    expect(query.replace(/\s+/g, ' ')).to.include(
      `"i": Long("${Number.MAX_SAFE_INTEGER + 1}")`
    );

    await browser.waitUntil(async () => {
      return (await runButton.getAttribute('aria-disabled')) === 'false';
    });
  });
});
