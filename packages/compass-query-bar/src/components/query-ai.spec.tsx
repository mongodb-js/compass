import React from 'react';
import type { ComponentProps } from 'react';
import {
  render,
  screen,
  waitFor,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import sinon from 'sinon';
import type { SinonSpy } from 'sinon';

import type { PreferencesAccess } from '@mongodb-js/compass-preferences-model';
import { createSandboxFromDefaultPreferences } from '@mongodb-js/compass-preferences-model';
import { PreferencesProvider } from '@mongodb-js/compass-preferences-model/provider';
import {
  LoggerProvider,
  createNoopLogger,
} from '@mongodb-js/compass-logging/provider';
import { TelemetryProvider } from '@mongodb-js/compass-telemetry/provider';
import type { QueryBarExtraArgs } from '../stores/query-bar-store';
import { configureStore } from '../stores/query-bar-store';
import {
  AIQueryActionTypes,
  changeAIPromptText,
} from '../stores/ai-query-reducer';
import { DEFAULT_FIELD_VALUES } from '../constants/query-bar-store';
import { mapQueryToFormFields } from '../utils/query';
import { Provider } from '../stores/context';
import { QueryAI } from './query-ai';

const noop = () => {
  /* no op */
};

const feedbackPopoverTextAreaName = 'Provide Feedback';
const thumbsUpId = 'ai-feedback-thumbs-up';

describe('QueryAI Component', function () {
  let preferences: PreferencesAccess;
  let store: ReturnType<typeof configureStore>;
  let trackingEvents: any[] = [];
  const track = (event: any, properties: any) => {
    trackingEvents.push({
      event,
      properties: typeof properties === 'function' ? properties() : properties,
    });
  };

  const renderQueryAI = ({
    ...props
  }: Partial<ComponentProps<typeof QueryAI>> = {}) => {
    const store = configureStore({}, {
      preferences,
    } as Partial<QueryBarExtraArgs> as QueryBarExtraArgs);

    render(
      // TODO(COMPASS-7415): use default values instead of updating values
      <PreferencesProvider value={preferences}>
        <LoggerProvider
          value={{
            createLogger() {
              return createNoopLogger();
            },
          }}
        >
          <TelemetryProvider
            options={{
              sendTrack: track,
            }}
          >
            <Provider store={store}>
              <QueryAI onClose={noop} show {...props} />
            </Provider>
          </TelemetryProvider>
        </LoggerProvider>
      </PreferencesProvider>
    );
    return store;
  };

  beforeEach(async function () {
    preferences = await createSandboxFromDefaultPreferences();
  });

  afterEach(function () {
    trackingEvents = [];
    sinon.restore();
  });

  describe('when rendered', function () {
    let onCloseSpy: SinonSpy;
    beforeEach(function () {
      onCloseSpy = sinon.spy();
      store = renderQueryAI({
        onClose: onCloseSpy,
      });
    });

    it('calls to close robot button is clicked', function () {
      expect(onCloseSpy.called).to.be.false;
      const closeButton = screen.getByRole('button', {
        name: 'Close AI Helper',
      });
      expect(closeButton).to.be.visible;
      closeButton.click();
      expect(onCloseSpy.calledOnce).to.be.true;
    });
  });

  describe('when rendered with text', function () {
    beforeEach(function () {
      store = renderQueryAI();
      store.dispatch(changeAIPromptText('test'));
    });

    it('calls to clear the text when the X is clicked', async function () {
      expect(store.getState().aiQuery.aiPromptText).to.equal('test');

      const clearTextButton = await screen.findByTestId('ai-text-clear-prompt');
      expect(clearTextButton).to.be.visible;
      userEvent.click(clearTextButton);

      expect(store.getState().aiQuery.aiPromptText).to.equal('');
    });
  });

  describe('Query AI Feedback', function () {
    describe('usage statistics enabled', function () {
      beforeEach(async function () {
        // Elements will render only if `trackUsageStatistics` is true
        await preferences.savePreferences({ trackUsageStatistics: true });
        store = renderQueryAI();
      });

      it('should log a telemetry event with the entered text on submit', async function () {
        // No feedback popover is shown yet.
        expect(
          screen.queryByRole('textbox', { name: feedbackPopoverTextAreaName })
        ).to.not.exist;
        expect(screen.queryByTestId(thumbsUpId)).to.not.exist;

        store.dispatch({
          type: AIQueryActionTypes.AIQuerySucceeded,
          fields: await mapQueryToFormFields({}, DEFAULT_FIELD_VALUES),
          requestId: 'pineapple',
        });

        expect(
          screen.queryByRole('textbox', { name: feedbackPopoverTextAreaName })
        ).to.not.exist;
        const thumbsUpButton = await screen.findByTestId(thumbsUpId);
        expect(thumbsUpButton).to.be.visible;
        userEvent.click(thumbsUpButton);

        const textArea = await screen.findByRole('textbox', {
          name: feedbackPopoverTextAreaName,
        });
        expect(textArea).to.be.visible;
        userEvent.type(textArea, 'this is the query I was looking for');

        userEvent.click(screen.getByText('Submit'));

        await waitFor(
          () => {
            // No feedback popover is shown.
            expect(
              screen.queryByRole('textbox', {
                name: feedbackPopoverTextAreaName,
              })
            ).to.not.exist;
            expect(trackingEvents).to.deep.equal([
              {
                event: 'AI Query Feedback',
                properties: {
                  feedback: 'positive',
                  request_id: 'pineapple',
                  text: 'this is the query I was looking for',
                  connection_id: 'TEST',
                },
              },
            ]);
          },
          { interval: 10 }
        );
      });
    });

    describe('usage statistics disabled', function () {
      beforeEach(async function () {
        await preferences.savePreferences({
          trackUsageStatistics: false,
        });
        store = renderQueryAI();
      });

      it('should not show the feedback items', async function () {
        expect(screen.queryByTestId(thumbsUpId)).to.not.exist;

        store.dispatch({
          type: AIQueryActionTypes.AIQuerySucceeded,
          fields: await mapQueryToFormFields({}, DEFAULT_FIELD_VALUES),
        });

        // No feedback popover is shown.
        expect(screen.queryByTestId(thumbsUpId)).to.not.exist;
      });
    });
  });
});
