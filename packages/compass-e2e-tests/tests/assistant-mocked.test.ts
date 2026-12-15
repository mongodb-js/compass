import { expect } from 'chai';

import clipboard from 'clipboardy';
import type { CompassBrowser } from '../helpers/compass-browser.ts';
import { startTelemetryServer } from '../helpers/telemetry.ts';
import type { Telemetry } from '../helpers/telemetry.ts';
import {
  init,
  cleanup,
  screenshotIfFailed,
  getDefaultConnectionNames,
  screenshotPathName,
  serverSatisfies,
} from '../helpers/compass.ts';
import type { Compass } from '../helpers/compass.ts';
import * as Selectors from '../helpers/selectors.ts';
import { startMockAtlasServiceServer } from '../helpers/mock-atlas-service.ts';
import { startMockAssistantServer } from '../helpers/assistant-service.ts';
import type { MockAssistantResponse } from '../helpers/assistant-service.ts';

import {
  context,
  isTestingWeb,
  isTestingWebAtlasCloud,
} from '../helpers/test-runner-context.ts';

describe('MongoDB Assistant (with mocked backend)', function () {
  let compass: Compass;
  let browser: CompassBrowser;
  let telemetry: Telemetry;

  let mockAtlasServer: Awaited<ReturnType<typeof startMockAtlasServiceServer>>;
  let mockAssistantServer: Awaited<ReturnType<typeof startMockAssistantServer>>;
  let sendMessage: (
    text: string,
    options?: {
      response?: MockAssistantResponse;
      expectedResult?: 'success' | 'opt-in';
    }
  ) => Promise<void>;
  let setAIOptIn: (newValue: boolean) => Promise<void>;
  let setAIFeatures: (newValue: boolean) => Promise<void>;

  const testMessage = 'What is MongoDB?';
  const testResponse = 'MongoDB is a database.';
  const dbName = 'test';
  const collectionName = 'entryPoints';

  before(async function () {
    try {
      mockAtlasServer = await startMockAtlasServiceServer();
      mockAssistantServer = await startMockAssistantServer();

      telemetry = await startTelemetryServer();
      compass = await init(this.test?.fullTitle());

      browser = compass.browser;

      await compass.browser.setEnv(
        'COMPASS_ATLAS_SERVICE_UNAUTH_BASE_URL_OVERRIDE',
        mockAtlasServer.endpoint
      );
      await compass.browser.setEnv(
        'COMPASS_CLOUD_BASE_URL_OVERRIDE',
        mockAtlasServer.endpoint
      );
      await compass.browser.setEnv(
        'COMPASS_ASSISTANT_BASE_URL_OVERRIDE',
        mockAssistantServer.endpoint
      );

      sendMessage = async (
        text: string,
        {
          response = {
            status: 200,
            body: testResponse,
          },
          expectedResult = 'success',
        }: {
          response?: MockAssistantResponse;
          expectedResult?: 'success' | 'opt-in';
        } = {}
      ) => {
        const existingMessages = await browser.getDisplayedMessages();

        mockAssistantServer.setResponse(response);
        await browser.typeInAssistantChat(text);
        await browser.clickVisible(Selectors.AssistantChatSubmitButton);

        switch (expectedResult) {
          case 'success':
            await browser.waitUntil(async () => {
              const newMessages = await browser.getDisplayedMessages();
              return (
                newMessages.length > existingMessages.length &&
                newMessages.some(
                  (message) =>
                    message.text === response?.body &&
                    message.role === 'assistant'
                ) &&
                newMessages.some(
                  (message) => message.text === text && message.role === 'user'
                )
              );
            });
            break;
          case 'opt-in':
            await browser
              .$(Selectors.AIOptInModalAcceptButton)
              .waitForDisplayed();
        }
      };

      setAIFeatures = async (newValue: boolean) => {
        await browser.setFeature('enableGenAIFeatures', newValue);
        await browser.setFeature('enableGenAISampleDocumentPassing', newValue);

        if (newValue) {
          await browser.$(Selectors.AssistantDrawerButton).waitForDisplayed();
        } else {
          await browser.$(Selectors.AssistantDrawerButton).waitForDisplayed({
            reverse: true,
          });
        }
      };

      setAIOptIn = async (newValue: boolean) => {
        await browser.setFeature('optInGenAIFeatures', newValue);
      };

      await setAIFeatures(true);

      await browser.setupDefaultConnections();
      await browser.connectToDefaults();
      await browser.selectConnectionMenuItem(
        getDefaultConnectionNames(0),
        Selectors.CreateDatabaseButton,
        false
      );
      await browser.addDatabase(dbName, collectionName);

      await browser.navigateToCollectionTab(
        getDefaultConnectionNames(0),
        dbName,
        collectionName,
        'Aggregations'
      );
    } catch (err) {
      if (browser) {
        await browser.screenshot(
          screenshotPathName('before-MongoDB-Assistant')
        );
      }
      throw err;
    }
  });

  after(async function () {
    await mockAtlasServer.stop();
    await mockAssistantServer.stop();
    await cleanup(compass);
    await telemetry.stop();
  });

  beforeEach(async function () {
    // All assistant tests are expecting the new UI that only renders when this FF is on
    await browser.setFeature('enableSkillsInAssistant', true);
  });

  afterEach(async function () {
    await screenshotIfFailed(compass, this.currentTest);
    try {
      mockAssistantServer.clearRequests();
      await browser.clearChat();
    } catch (err) {
      await browser.screenshot(
        screenshotPathName('afterEach-MongoDB-Assistant')
      );
      throw err;
    }

    // Close the drawer if open to provide a clean environment for the next test
    const drawerCloseButton = browser.$(Selectors.AssistantDrawerCloseButton);
    if (await drawerCloseButton.isDisplayed()) {
      await browser.clickVisible(drawerCloseButton);
      await drawerCloseButton.waitForDisplayed({ reverse: true });
    }
  });

  describe('drawer visibility', function () {
    it('shows the assistant drawer button when AI features are enabled', async function () {
      await setAIFeatures(true);

      const drawerButton = browser.$(Selectors.AssistantDrawerButton);
      await drawerButton.waitForDisplayed();
      expect(await drawerButton.isDisplayed()).to.be.true;
    });

    it('does not show the assistant drawer button when AI features are disabled', async function () {
      await setAIOptIn(false);
      await setAIFeatures(false);

      const drawerButton = browser.$(Selectors.AssistantDrawerButton);
      await drawerButton.waitForDisplayed({ reverse: true });

      await setAIFeatures(true);
    });

    it('can close and open the assistant drawer', async function () {
      await browser.openAssistantDrawer();

      await browser.clickVisible(Selectors.AssistantDrawerCloseButton);

      await browser.$(Selectors.AssistantDrawerCloseButton).waitForDisplayed({
        reverse: true,
      });

      await browser.clickVisible(Selectors.AssistantDrawerButton);

      await browser.$(Selectors.AssistantDrawerCloseButton).waitForDisplayed();
    });
  });

  describe('before opt-in', function () {
    before(async function () {
      await setAIOptIn(false);
    });

    it('does not send the message if the user declines the opt-in', async function () {
      await browser.openAssistantDrawer();

      await sendMessage(testMessage, { expectedResult: 'opt-in' });

      await browser.clickVisible(Selectors.AIOptInModalDeclineLink);

      await browser.waitForOpenModal(Selectors.AIOptInModal, { reverse: true });

      const chatInput = browser.$(Selectors.AssistantChatInputEditor);
      expect(await chatInput.getText()).not.to.equal(testMessage);

      expect(await browser.getDisplayedMessages()).to.deep.equal([]);

      expect(mockAssistantServer.getRequests()).to.be.empty;
    });

    describe('entry points', function () {
      it('should display opt-in modal for connection error entry point', async function () {
        if (isTestingWeb()) {
          return this.skip();
        }

        await browser.connectWithConnectionString(
          'mongodb-invalid://localhost:27017',
          { connectionStatus: 'failure' }
        );
        await browser.clickVisible(
          browser.$(Selectors.ConnectionToastErrorDebugButton)
        );

        await browser.waitForOpenModal(Selectors.AIOptInModal);

        await browser.clickVisible(Selectors.AIOptInModalDeclineLink);

        await browser.waitForOpenModal(Selectors.AIOptInModal, {
          reverse: true,
        });

        expect(
          await browser.$(Selectors.AssistantChatMessages).isDisplayed()
        ).to.equal(false);
      });

      it('should display opt-in modal for explain plan entry point', async function () {
        await useExplainPlanEntryPoint(browser, { waitForMessages: false });

        await browser.waitForOpenModal(Selectors.AIOptInModal);

        await browser.clickVisible(Selectors.AIOptInModalDeclineLink);
        await browser.waitForOpenModal(Selectors.AIOptInModal, {
          reverse: true,
        });

        expect(
          await browser.$(Selectors.AssistantChatMessages).isDisplayed()
        ).to.equal(false);
      });
    });
  });

  describe('opting in', function () {
    before(async function () {
      try {
        await setAIOptIn(false);
        await browser.openAssistantDrawer();
      } catch (err) {
        await browser.screenshot(screenshotPathName('before-opting-in'));
        throw err;
      }
    });

    it('sends the message if the user opts in', async function () {
      await sendMessage(testMessage, { expectedResult: 'opt-in' });

      await browser.waitForOpenModal(Selectors.AIOptInModal);

      await browser.clickVisible(Selectors.AIOptInModalAcceptButton);
      await browser.waitForOpenModal(Selectors.AIOptInModal, { reverse: true });

      const chatInput = browser.$(Selectors.AssistantChatInputEditor);
      expect(await chatInput.getText()).to.equal('');

      await browser.waitForMessages([
        { text: testMessage, role: 'user' },
        { text: testResponse, role: 'assistant' },
      ]);
    });
  });

  describe('after opt-in', function () {
    before(async function () {
      try {
        await setAIOptIn(true);
        await browser.openAssistantDrawer();
      } catch (err) {
        await browser.screenshot(screenshotPathName('before-after-opting-in'));
        throw err;
      }
    });

    beforeEach(async function () {
      await browser.openAssistantDrawer();
    });

    describe('clear chat button', function () {
      it('appears only after a message is sent', async function () {
        const clearChatButton = browser.$(Selectors.AssistantClearChatButton);
        expect(await clearChatButton.isDisplayed()).to.be.false;
      });

      it('should clear the chat when the user clicks the clear chat button', async function () {
        await sendMessage(testMessage);
        await sendMessage(testMessage);

        await browser.waitForMessages([
          { text: testMessage, role: 'user' },
          { text: testResponse, role: 'assistant' },
          { text: testMessage, role: 'user' },
          { text: testResponse, role: 'assistant' },
        ]);

        await browser.clearChat();

        await browser.waitForMessages([]);
      });
    });

    it('displays multiple messages correctly', async function () {
      await sendMessage(testMessage, {
        response: {
          status: 200,
          body: testResponse,
        },
      });

      await sendMessage('This is a different message', {
        response: {
          status: 200,
          body: 'This is a different response',
        },
      });

      await browser.waitForMessages([
        { text: testMessage, role: 'user' },
        { text: testResponse, role: 'assistant' },
        { text: 'This is a different message', role: 'user' },
        { text: 'This is a different response', role: 'assistant' },
      ]);
    });

    it('can copy assistant message to clipboard', async function () {
      if (context.disableClipboardUsage) {
        this.skip();
      }

      await sendMessage(testMessage);

      // sanity check
      await browser.waitUntil(async () => {
        const messages = await browser.getDisplayedMessages();
        return messages[1].text === testResponse;
      });

      const messageElements = await browser
        .$$(Selectors.AssistantChatMessage)
        .getElements();

      const assistantMessage = messageElements[1];

      await browser.clickVisible(
        assistantMessage.$('[aria-label="Copy message"]')
      );

      await browser.waitUntil(async () => {
        const text = await clipboard.read();

        const isValid = text === testResponse;
        if (!isValid) {
          console.log(text);
        }

        return isValid;
      });
    });

    it('can submit feedback with text', async function () {
      await sendMessage(testMessage);

      // Get all message elements
      const messageElements = await browser
        .$$(Selectors.AssistantChatMessage)
        .getElements();

      const assistantMessage = messageElements[1];

      const thumbsDownButton = assistantMessage.$(
        '[aria-label="Dislike this message"]'
      );
      await browser.clickVisible(thumbsDownButton);

      const feedbackTextarea = assistantMessage.$('textarea');
      await feedbackTextarea.waitForDisplayed();
      await feedbackTextarea.setValue('This is a test feedback');

      await browser.clickVisible(browser.$('button*=Submit'));

      await feedbackTextarea.waitForDisplayed({ reverse: true });

      const thumbsDownButtonAfter = assistantMessage.$(
        '[aria-label="Dislike this message"]'
      );
      expect(await thumbsDownButtonAfter.getAttribute('aria-checked')).to.equal(
        'true'
      );
    });

    describe('entry points', function () {
      describe('explain plan entry point', function () {
        before(async function () {
          try {
            await setAIOptIn(true);
            await setAIFeatures(true);

            mockAssistantServer.setResponse({
              status: 200,
              body: 'You should create an index.',
            });
          } catch (err) {
            await browser.screenshot(
              screenshotPathName('before-explain-plan-entry-point')
            );
            throw err;
          }
        });

        it('opens assistant with explain plan prompt when clicking "Interpret"', async function () {
          await useExplainPlanEntryPoint(browser);

          await browser.clickVisible('button*=Confirm');

          await browser.waitForMessages([
            {
              text: 'Interpret this explain plan output for me.',
              role: 'user',
            },
            { text: 'You should create an index.', role: 'assistant' },
          ]);

          expect(mockAssistantServer.getRequests()).to.have.lengthOf(1);
        });

        it('does not send request when user cancels confirmation', async function () {
          await useExplainPlanEntryPoint(browser);

          const chatMessages = browser.$(Selectors.AssistantChatMessages);
          await chatMessages.waitForDisplayed();
          // The confirmation is appended once the assistant tools have
          // started, so wait for it rather than reading the chat as soon as
          // the drawer opens
          await browser.waitUntil(async () =>
            (await chatMessages.getText()).includes(
              'Please confirm your request'
            )
          );

          // Click Cancel button
          await browser.clickVisible('button*=Cancel');

          await browser.waitUntil(async () =>
            (await chatMessages.getText()).includes('Request cancelled')
          );

          // Wait a bit to ensure a wrongly sent request would have been
          // recorded by the mock server by now
          await browser.pause(300);

          const finalMessages = await browser.getDisplayedMessages();
          expect(finalMessages.length).to.equal(0);

          const finalText = await chatMessages.getText();
          expect(finalText).to.include('Please confirm your request');
          expect(finalText).to.include('Request cancelled');

          // Verify no assistant request was made
          expect(mockAssistantServer.getRequests()).to.be.empty;
        });
      });

      describe('error message entry point', function () {
        before(function () {
          if (isTestingWeb()) {
            return this.skip();
          }

          mockAssistantServer.setResponse({
            status: 200,
            body: 'You should review the connection string.',
          });
        });

        it('opens assistant with error message view prompt when clicking "Debug"', async function () {
          await browser.connectWithConnectionString(
            'mongodb-invalid://localhost:27017',
            { connectionStatus: 'failure' }
          );
          await browser.clickVisible(
            browser.$(Selectors.ConnectionToastErrorDebugButton)
          );

          await browser.waitForMessages([
            {
              text: 'Diagnose why my Compass connection is failing and help me debug it.',
              role: 'user',
            },
            {
              text: 'You should review the connection string.',
              role: 'assistant',
            },
          ]);

          expect(mockAssistantServer.getRequests()).to.have.lengthOf(1);
        });
      });

      describe('rerank insight entry point', function () {
        before(async function () {
          if (!serverSatisfies('>=7.0.0') || !isTestingWebAtlasCloud()) {
            this.skip();
          }
          try {
            await setAIOptIn(true);
            await setAIFeatures(true);
            mockAssistantServer.setResponse({
              status: 200,
              body: 'You should add a search stage before $rerank.',
            });
            await browser.navigateToCollectionTab(
              getDefaultConnectionNames(0),
              dbName,
              collectionName,
              'Aggregations'
            );
            await browser.clickVisible(Selectors.CreateNewPipelineButton);
            await browser.clickVisible(Selectors.AddStageButton);
            await browser.selectStageOperator(0, '$rerank');
          } catch (err) {
            await browser.screenshot(
              screenshotPathName('before-rerank-insight-entry-point')
            );
            throw err;
          }
        });

        it('opens assistant when clicking "Tell me more" on the rerank insight', async function () {
          await browser.$(Selectors.InsightIconButton).waitForDisplayed();
          await browser.clickVisible(Selectors.InsightIconButton);
          await browser.waitForAnimations(Selectors.InsightPopoverCard);
          await browser.clickVisible(Selectors.InsightTellMeMoreButton);

          await browser.waitForMessages([
            {
              text: 'What are best practices for using $rerank?',
              role: 'user',
            },
            {
              text: 'You should add a search stage before $rerank.',
              role: 'assistant',
            },
          ]);

          expect(mockAssistantServer.getRequests()).to.have.lengthOf(1);
        });
      });
    });
  });
});

async function useExplainPlanEntryPoint(
  browser: CompassBrowser,
  { waitForMessages = true } = {}
) {
  await browser.$(Selectors.AggregationExplainButton).waitForDisplayed();
  const isDropdownVariant = await browser
    .$(Selectors.AggregationExplainDropdownButton)
    .isExisting();

  if (isDropdownVariant) {
    await browser.clickVisible(Selectors.AggregationExplainDropdownButton);
    await browser.clickVisible(
      Selectors.AggregationExplainDropdownInterpretAction
    );
  } else {
    await browser.clickVisible(Selectors.AggregationExplainLegacyButton);
    await browser.clickVisible(Selectors.ExplainPlanInterpretButton);

    await browser.waitForOpenModal(Selectors.AggregationExplainModal, {
      reverse: true,
    });
  }

  if (waitForMessages) {
    await browser.$(Selectors.AssistantChatMessages).waitForDisplayed();
  }
}
