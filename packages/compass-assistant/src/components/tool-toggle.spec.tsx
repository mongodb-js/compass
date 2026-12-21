import React from 'react';
import {
  render,
  screen,
  userEvent,
  waitFor,
} from '@mongodb-js/testing-library-compass';
import { getAvailableTools } from '@mongodb-js/compass-generative-ai';
import { expect } from 'chai';
import sinon from 'sinon';
import { renderWithProvider } from '../../test/utils';
import { ToolToggle } from './tool-toggle';

describe('ToolToggle', function () {
  describe('rendering', function () {
    it('shows disabled icon when tool calling is disabled', function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: true,
        enableGenAIToolCalling: false,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      // The button should have a disabled bolt icon (gray color)
      const icon = button.querySelector('svg path[fill="#C1C7C6"]');
      expect(icon).to.exist;
    });

    it('shows active icon when tool calling is enabled', function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: true,
        enableGenAIToolCalling: true,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      // The button should have an active bolt icon (green color)
      const icon = button.querySelector('svg path[fill="#00A35C"]');
      expect(icon).to.exist;
    });
  });

  describe('popover behavior', function () {
    it('opens popover when button is clicked', async function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: true,
        enableGenAIToolCalling: false,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      expect(button.getAttribute('aria-expanded')).to.equal('false');

      userEvent.click(button);

      await waitFor(() => {
        expect(button.getAttribute('aria-expanded')).to.equal('true');
      });
    });

    it('displays the toggle switch in the popover', async function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: true,
        enableGenAIToolCalling: false,
      });
      expect(screen.queryByRole('switch', { name: 'Read-only tools' })).to.not
        .exist;

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
        expect(toggle).to.exist;
      });
    });

    it('displays the Learn more link', async function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: true,
        enableGenAIToolCalling: false,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const link = screen.getByRole('link', { name: /Learn more/i });
        expect(link).to.exist;
        expect(link).to.have.attribute(
          'href',
          'https://www.mongodb.com/docs/compass/query-with-natural-language/compass-ai-assistant/'
        );
        expect(link).to.have.attribute('target', '_blank');
      });
    });
    it('displays all available tools in the list', async function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: true,
        enableGenAIToolCalling: false,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        // Check that all tools from getAvailableTools are displayed
        const availableTools = getAvailableTools({
          enableAtlasConnectionErrorDebuggerTool: true,
        });
        for (const tool of availableTools) {
          expect(screen.getByText(tool.name)).to.exist;
          expect(screen.getByText(tool.description)).to.exist;
        }
      });
    });

    it('displays the correct count of available tools', async function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: true,
        enableGenAIToolCalling: false,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const availableTools = getAvailableTools({
          enableAtlasConnectionErrorDebuggerTool: true,
        });
        const countText = screen.getByText(`(${availableTools.length})`, {
          exact: false,
        });
        expect(countText).to.exist;
      });
    });
  });

  describe('description text based on enableGenAIToolCallingAtlasProject', function () {
    it('shows "currently enabled and require approval" text when both preferences are enabled', async function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: true,
        enableGenAIToolCalling: true,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        expect(
          screen.getByText(/These are currently enabled and require approval/i)
        ).to.exist;
      });
    });

    it('shows "currently disabled" text when enableGenAIToolCalling is false', async function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: true,
        enableGenAIToolCalling: false,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        expect(screen.getByText(/These are currently disabled/i)).to.exist;
      });
    });

    it('shows "currently disabled" text when enableGenAIToolCallingAtlasProject is false', async function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: false,
        enableGenAIToolCalling: true,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        expect(screen.getByText(/These are currently disabled/i)).to.exist;
      });
    });

    it('shows "currently disabled" when both preferences are false', async function () {
      renderWithProvider(<ToolToggle />, {
        enableGenAIToolCallingAtlasProject: false,
        enableGenAIToolCalling: false,
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        expect(screen.getByText(/These are currently disabled/i)).to.exist;
      });
    });
  });

  describe('preference toggling', function () {
    it('toggle switch is disabled if enableGenAIToolCallingAtlasProject is false', async function () {
      render(<ToolToggle />, {
        preferences: {
          enableGenAIToolCallingAtlasProject: false,
          enableGenAIToolCalling: true,
        },
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
        expect(toggle).to.exist;
        expect(toggle.getAttribute('aria-disabled')).to.equal('true');

        // and also unchecked even though enableGenAIToolCalling is true
        expect(toggle.getAttribute('aria-checked')).to.equal('false');
      });
    });

    it('toggle switch reflects current preference state - disabled', async function () {
      render(<ToolToggle />, {
        preferences: {
          enableGenAIToolCallingAtlasProject: true,
          enableGenAIToolCalling: false,
        },
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
        expect(toggle).to.exist;
        expect(toggle.getAttribute('aria-checked')).to.equal('false');
      });
    });

    it('toggle switch reflects current preference state - enabled', async function () {
      render(<ToolToggle />, {
        preferences: {
          enableGenAIToolCallingAtlasProject: true,
          enableGenAIToolCalling: true,
        },
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
        expect(toggle).to.exist;
        expect(toggle.getAttribute('aria-checked')).to.equal('true');
      });
    });

    it('clicking toggle switch enables tool calling when disabled', async function () {
      const { preferences } = render(<ToolToggle />, {
        preferences: {
          enableGenAIToolCallingAtlasProject: true,
          enableGenAIToolCalling: false,
        },
      });

      const savePreferencesSpy = sinon.spy(preferences, 'savePreferences');

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
        expect(toggle).to.exist;
      });

      const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
      userEvent.click(toggle);

      await waitFor(() => {
        expect(savePreferencesSpy).to.have.been.calledOnce;
        expect(savePreferencesSpy).to.have.been.calledWith({
          enableGenAIToolCalling: true,
        });
      });
    });

    it('clicking toggle switch disables tool calling when enabled', async function () {
      const { preferences } = render(<ToolToggle />, {
        preferences: {
          enableGenAIToolCallingAtlasProject: true,
          enableGenAIToolCalling: true,
        },
      });

      const savePreferencesSpy = sinon.spy(preferences, 'savePreferences');

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
        expect(toggle).to.exist;
      });

      const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
      userEvent.click(toggle);

      await waitFor(() => {
        expect(savePreferencesSpy).to.have.been.calledOnce;
        expect(savePreferencesSpy).to.have.been.calledWith({
          enableGenAIToolCalling: false,
        });
      });
    });

    it('updates button icon after preference is toggled', async function () {
      const { preferences } = render(<ToolToggle />, {
        preferences: {
          enableGenAIToolCallingAtlasProject: true,
          enableGenAIToolCalling: false,
        },
      });

      const savePreferencesSpy = sinon.spy(preferences, 'savePreferences');

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });

      // Initially should have disabled icon
      let disabledIcon = button.querySelector('svg path[fill="#C1C7C6"]');
      expect(disabledIcon).to.exist;

      userEvent.click(button);

      await waitFor(() => {
        const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
        expect(toggle).to.exist;
      });

      const toggle = screen.getByRole('switch', { name: 'Read-only tools' });
      userEvent.click(toggle);

      await waitFor(() => {
        expect(savePreferencesSpy).to.have.been.calledOnce;
      });

      // Wait for the preference to be updated and UI to reflect the change
      await waitFor(() => {
        // Should now have active icon
        const activeIcon = button.querySelector('svg path[fill="#00A35C"]');
        expect(activeIcon).to.exist;
        disabledIcon = button.querySelector('svg path[fill="#C1C7C6"]');
        expect(disabledIcon).to.not.exist;
      });
    });
  });

  describe('shows Data Explorer link when projectId is provided', function () {
    it('shows Atlas docs link when projectId is provided', async function () {
      renderWithProvider(<ToolToggle />, undefined, {
        projectId: 'test-project-id',
      });

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const link = screen.getByRole('link', { name: /Learn more/i });
        expect(link).to.exist;
        expect(link).to.have.attribute(
          'href',
          'https://www.mongodb.com/docs/atlas/atlas-ui/query-with-natural-language/data-explorer-ai-assistant/'
        );
      });
    });

    it('shows Compass docs link when projectId is not provided', async function () {
      renderWithProvider(<ToolToggle />);

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        const link = screen.getByRole('link', { name: /Learn more/i });
        expect(link).to.exist;
        expect(link).to.have.attribute(
          'href',
          'https://www.mongodb.com/docs/compass/query-with-natural-language/compass-ai-assistant/'
        );
      });
    });

    it('shows disabled message with Project Settings link when projectId is provided but enableGenAIToolCallingAtlasProject is false', async function () {
      const projectId = 'test-project-id';

      renderWithProvider(
        <ToolToggle />,
        {
          enableGenAIToolCallingAtlasProject: false,
          enableGenAIToolCalling: false,
        },
        { projectId }
      );

      const button = screen.getByRole('button', {
        name: 'Configure tool calling',
      });
      userEvent.click(button);

      await waitFor(() => {
        expect(
          screen.getByText(
            /These are disabled for project users with data access/i
          )
        ).to.exist;
      });

      // Check that the Project Settings link is present with correct URL
      const projectSettingsLink = screen.getByRole('link', {
        name: /Project Settings/i,
      });
      expect(projectSettingsLink).to.exist;
      const href = projectSettingsLink.getAttribute('href');
      expect(href).to.match(
        new RegExp(`/v2/${projectId}#/settings/groupSettings$`)
      );
    });
  });
});
