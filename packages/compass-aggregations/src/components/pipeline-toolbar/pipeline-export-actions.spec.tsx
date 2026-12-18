import React from 'react';
import {
  cleanup,
  screen,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import { spy } from 'sinon';
import type { SinonSpy } from 'sinon';

import { createSandboxFromDefaultPreferences } from '@mongodb-js/compass-preferences-model';
import { PreferencesProvider } from '@mongodb-js/compass-preferences-model/provider';
import { renderWithStore } from '../../../test/configure-store';
import { PipelineExportActions } from './pipeline-export-actions';

describe('PipelineExportActions', function () {
  describe('basic functionality', function () {
    let onExportDataSpy: SinonSpy;
    beforeEach(async function () {
      onExportDataSpy = spy();
      await renderWithStore(
        <PipelineExportActions
          isExportDataEnabled={true}
          onExportData={onExportDataSpy}
        />
      );
    });

    afterEach(cleanup);

    it('calls onExportData callback when export data button is clicked', function () {
      const button = screen.getByText('Export Data');
      expect(button).to.be.visible;

      userEvent.click(button);

      expect(onExportDataSpy.calledOnce).to.be.true;
    });
  });

  describe('export data button visibility', function () {
    afterEach(cleanup);

    it('hides export data button when enableImportExport preference is disabled', async function () {
      const preferences = await createSandboxFromDefaultPreferences();
      await preferences.savePreferences({
        enableImportExport: false,
      });

      await renderWithStore(
        <PreferencesProvider value={preferences}>
          <PipelineExportActions
            isExportDataEnabled={true}
            onExportData={() => {}}
          />
        </PreferencesProvider>
      );

      expect(screen.queryByTestId('pipeline-toolbar-export-data-button')).to.not
        .exist;
    });

    it('shows export data button when enableImportExport preference is enabled', async function () {
      const preferences = await createSandboxFromDefaultPreferences();
      await preferences.savePreferences({
        enableImportExport: true,
      });

      await renderWithStore(
        <PreferencesProvider value={preferences}>
          <PipelineExportActions
            isExportDataEnabled={true}
            onExportData={() => {}}
          />
        </PreferencesProvider>
      );

      expect(screen.getByTestId('pipeline-toolbar-export-data-button')).to
        .exist;
    });
  });

  describe('export data button disabled state', function () {
    afterEach(cleanup);

    it('should hide export data button when isMergeOrOutPipeline is true', async function () {
      const preferences = await createSandboxFromDefaultPreferences();
      await preferences.savePreferences({
        enableImportExport: true,
      });

      await renderWithStore(
        <PreferencesProvider value={preferences}>
          <PipelineExportActions
            isExportDataEnabled={false}
            isMergeOrOutPipeline
            onExportData={() => {}}
          />
        </PreferencesProvider>
      );

      // Button should not be rendered when isExportDataEnabled is false
      expect(screen.queryByTestId('pipeline-toolbar-export-data-button')).to.not
        .exist;
    });

    it('should disable export data button when isExportDataEnabled is false', async function () {
      const preferences = await createSandboxFromDefaultPreferences();
      await preferences.savePreferences({
        enableImportExport: true,
      });

      await renderWithStore(
        <PreferencesProvider value={preferences}>
          <PipelineExportActions
            isExportDataEnabled={false}
            onExportData={() => {}}
          />
        </PreferencesProvider>
      );

      const button = screen.getByTestId('pipeline-toolbar-export-data-button');
      expect(button.getAttribute('aria-disabled')).to.equal('true');
    });
  });
});
