import {
  ATLAS_SEARCH_TEMPLATES,
  ATLAS_VECTOR_SEARCH_AUTO_EMBED_TEMPLATE,
  ATLAS_VECTOR_SEARCH_TEMPLATE,
} from '@mongodb-js/mongodb-constants';
import type { AllPreferences } from '@mongodb-js/compass-preferences-model';
import { expect } from 'chai';
import sinon from 'sinon';
import type { SinonSpy } from 'sinon';
import {
  render,
  screen,
  waitFor,
  userEvent,
  wait,
  within,
  cleanup,
} from '@mongodb-js/testing-library-compass';

import React from 'react';
import {
  getCodemirrorEditorValue,
  setCodemirrorEditorValue,
} from '@mongodb-js/compass-editor';
import { BaseSearchIndexModal } from './base-search-index-modal';

function normalizedTemplateNamed(name: string) {
  const snippet =
    ATLAS_SEARCH_TEMPLATES.find((t) => t.name === name)?.snippet || '';
  // code mirror 'changes' the template placeholders, so let's do the same
  // this regexp removes `tab` markers to their default value, for example:
  // ${1:default} => default
  //
  return snippet.replace(/\${\d+:([^}]+)}/gm, '$1');
}

function normalizeSnippetPlaceholders(snippet: string) {
  return snippet.replace(/\${\d+:([^}]+)}/gm, '$1');
}

const VALID_ATLAS_SEARCH_INDEX_DEFINITION = {
  fields: [
    {
      type: 'vector',
      path: 'pineapple',
      numDimensions: 1000,
      similarity: 'cosine',
    },
  ],
};
const VALID_ATLAS_SEARCH_INDEX_DEFINITION_STRING = JSON.stringify(
  VALID_ATLAS_SEARCH_INDEX_DEFINITION
);

function renderBaseSearchIndexModal(
  props?: Partial<React.ComponentProps<typeof BaseSearchIndexModal>>,
  renderOptions?: { preferences?: Partial<AllPreferences> }
) {
  return render(
    <BaseSearchIndexModal
      namespace="test.test"
      mode="create"
      initialIndexName={'default'}
      initialIndexDefinition={'{}'}
      isVectorSearchSupported
      isModalOpen={true}
      isBusy={false}
      onSubmit={sinon.fake()}
      onClose={sinon.fake()}
      onClearError={sinon.fake()}
      error={'Invalid index definition.'}
      {...props}
    />,
    renderOptions
  );
}

describe('Base Search Index Modal', function () {
  describe('when rendered', function () {
    let onSubmitSpy: SinonSpy;
    let onCloseSpy: SinonSpy;

    beforeEach(function () {
      onSubmitSpy = sinon.spy();
      onCloseSpy = sinon.spy();

      renderBaseSearchIndexModal({
        onSubmit: onSubmitSpy,
        onClose: onCloseSpy,
      });
    });

    describe('default behaviour', function () {
      it('uses the initial index name as the default index name', function () {
        const inputText: HTMLInputElement = screen.getByRole<HTMLInputElement>(
          'textbox',
          {
            name: 'Name of Search Index',
          }
        );

        expect(inputText).to.not.be.null;
        expect(inputText?.value).to.equal('default');
      });

      it('uses a dynamic mapping as the default index definition', function () {
        const defaultIndexDef = getCodemirrorEditorValue(
          'definition-of-search-index'
        );

        expect(defaultIndexDef).to.not.be.null;
        expect(defaultIndexDef).to.equal('{}');
      });

      it('shows vector search radio option', function () {
        expect(screen.getByText('Vector Search')).to.be.visible;
      });

      it('does not show vector template dropdown when auto-embedding preview flag is off', async function () {
        await waitFor(() => {
          // Wait for the editor to render the blank content.
          expect(
            getCodemirrorEditorValue('definition-of-search-index')
          ).to.equal('{}');
        });
        const button = screen.getByRole('radio', {
          name: 'Vector Search',
        }).parentElement;
        if (!button) {
          throw new Error(
            'Could not find radio button for vector search option'
          );
        }
        userEvent.click(button);
        const modal = screen.getByTestId('search-index-modal');
        expect(within(modal).queryByTestId('vector-search-index-template')).to
          .be.null;
        expect(within(modal).queryByTestId('auto-embedding-cost-banner')).to.be
          .null;
      });
    });

    describe('form validation', function () {
      it('shows an error when the index name is empty', async function () {
        const inputText: HTMLInputElement = screen.getByRole<HTMLInputElement>(
          'textbox',
          {
            name: 'Name of Search Index',
          }
        );

        userEvent.clear(inputText);
        expect(await screen.findByText('Please enter the name of the index.'))
          .to.exist;
      });

      it('shows server errors', async function () {
        expect(await screen.findByText('Invalid index definition.')).to.exist;
      });

      it('marks the parse error location in the editor', async function () {
        expect(document.querySelector('.cm-lint-marker-error')).to.be.null;

        await setCodemirrorEditorValue(
          'definition-of-search-index',
          '{\n  mappings: {\n    dynamic: true\n    fields: {}\n  }\n}'
        );

        await waitFor(() => {
          expect(document.querySelector('.cm-lint-marker-error')).to.exist;
        });
      });
    });

    describe('form behaviour', function () {
      it('closes the modal on cancel', function () {
        userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onCloseSpy).to.have.been.calledOnce;
      });

      it('submits the modal on create search index', async function () {
        userEvent.click(
          screen.getByRole('button', { name: 'Create Search Index' })
        );
        await waitFor(() => {
          expect(onSubmitSpy).to.have.been.calledOnceWithExactly({
            name: 'default',
            definition: '{}',
            type: 'search',
          });
        });
      });

      it('submits the modal with the correct type on create search index', async function () {
        userEvent.click(
          screen.getByRole('radio', { name: 'Vector Search' }),
          undefined,
          {
            // leafygreen adds pointer-events: none on actually clickable elements
            skipPointerEventsCheck: true,
          }
        );
        await waitFor(() => {
          const indexDef = getCodemirrorEditorValue(
            'definition-of-search-index'
          );
          // Just check that the editor is not empty, test-electron has issues
          // with snippet application otherwise
          expect(indexDef.length).to.be.gt(0);
        });

        // Set the value to something where the create index button is enabled.
        await setCodemirrorEditorValue(
          'definition-of-search-index',
          VALID_ATLAS_SEARCH_INDEX_DEFINITION_STRING
        );
        userEvent.click(
          screen.getByRole('button', { name: 'Create Search Index' })
        );
        await waitFor(() => {
          expect(onSubmitSpy).to.have.been.calledOnceWithExactly({
            name: 'vector_index',
            definition: VALID_ATLAS_SEARCH_INDEX_DEFINITION_STRING,
            type: 'vectorSearch',
          });
        });
      });

      // TODO(COMPASS-7557): super flaky even on mac
      it.skip('resets the template on type switch', async function () {
        userEvent.click(
          screen.getByRole('radio', { name: 'Vector Search' }),
          undefined,
          {
            // leafygreen adds pointer-events: none on actually clickable elements
            skipPointerEventsCheck: true,
          }
        );

        await waitFor(() => {
          const indexDef = getCodemirrorEditorValue(
            'definition-of-search-index'
          );
          expect(indexDef).to.equal(ATLAS_VECTOR_SEARCH_TEMPLATE.snippet);
        });

        userEvent.click(
          screen.getByRole('radio', { name: 'Search' }),
          undefined,
          {
            // leafygreen adds pointer-events: none on actually clickable elements
            skipPointerEventsCheck: true,
          }
        );

        await waitFor(() => {
          const indexDef = getCodemirrorEditorValue(
            'definition-of-search-index'
          );
          expect(indexDef).to.equal(
            normalizedTemplateNamed('Dynamic field mappings')
          );
        });
        const submitButton = screen.getByRole('button', {
          name: 'Create Search Index',
        });
        await waitFor(() => {
          // Wait for the button to re-enable (base vector search index has submit disabled by default).
          expect(submitButton.getAttribute('aria-disabled')).to.equal('false');
        });
        userEvent.click(submitButton);
        // Ensure the state is updated when the index type and snippet change.
        expect(onSubmitSpy).to.have.been.calledOnceWithExactly({
          name: 'default',
          definition: normalizedTemplateNamed('Dynamic field mappings'),
          type: 'search',
        });
      });

      it('changes index name from "default" to "vector_index" when switching to vector search', function () {
        const inputText: HTMLInputElement = screen.getByRole<HTMLInputElement>(
          'textbox',
          {
            name: 'Name of Search Index',
          }
        );

        // Initially the index name should be 'default'
        expect(inputText.value).to.equal('default');

        // Switch to vector search
        userEvent.click(
          screen.getByRole('radio', { name: 'Vector Search' }),
          undefined,
          {
            skipPointerEventsCheck: true,
          }
        );

        // Index name should change to 'vector_index'
        expect(inputText.value).to.equal('vector_index');
      });

      it.skip('changes index name from "vector_index" to "default" when switching back to search', async function () {
        const inputText: HTMLInputElement = screen.getByRole<HTMLInputElement>(
          'textbox',
          {
            name: 'Name of Search Index',
          }
        );

        // Switch to vector search first
        userEvent.click(
          screen.getByRole('radio', { name: 'Vector Search' }),
          undefined,
          {
            skipPointerEventsCheck: true,
          }
        );

        await waitFor(() => {
          expect(inputText.value).to.equal('vector_index');
        });

        // Wait for the editor to reflect the type switch
        await waitFor(() => {
          const indexDef = getCodemirrorEditorValue(
            'definition-of-search-index'
          );
          expect(indexDef).to.equal(ATLAS_VECTOR_SEARCH_TEMPLATE.snippet);
        });

        // We do scheduled dispatches on codemirror, this makes the test flaky
        // Wait a bit before switching back to ensure code mirror is settled
        await wait(500);

        // Switch back to search
        userEvent.click(
          screen.getByRole('radio', { name: 'Search' }),
          undefined,
          {
            skipPointerEventsCheck: true,
          }
        );

        // Index name should change back to 'default'
        await waitFor(() => {
          expect(inputText.value).to.equal('default');
        });
      });

      it('does not change index name when switching to vector search if name is not "default"', function () {
        const inputText: HTMLInputElement = screen.getByRole<HTMLInputElement>(
          'textbox',
          {
            name: 'Name of Search Index',
          }
        );

        // Change the index name to something custom
        userEvent.clear(inputText);
        userEvent.type(inputText, 'A');

        expect(inputText.value).to.equal('A');

        // Switch to vector search
        userEvent.click(
          screen.getByRole('radio', { name: 'Vector Search' }),
          undefined,
          {
            skipPointerEventsCheck: true,
          }
        );

        // Index name should remain unchanged
        expect(inputText.value).to.equal('A');
      });

      it.skip('does not change index name when switching to search if name is not "vector_index"', async function () {
        const inputText: HTMLInputElement = screen.getByRole<HTMLInputElement>(
          'textbox',
          {
            name: 'Name of Search Index',
          }
        );

        // Switch to vector search first
        userEvent.click(
          screen.getByRole('radio', { name: 'Vector Search' }),
          undefined,
          {
            skipPointerEventsCheck: true,
          }
        );

        await waitFor(() => {
          expect(inputText.value).to.equal('vector_index');
        });

        // Wait for the editor to reflect the type switch
        await waitFor(() => {
          const indexDef = getCodemirrorEditorValue(
            'definition-of-search-index'
          );
          expect(indexDef).to.equal(ATLAS_VECTOR_SEARCH_TEMPLATE.snippet);
        });

        // Change the index name to something custom
        userEvent.clear(inputText);
        userEvent.type(inputText, 'my_vector_index');

        expect(inputText.value).to.equal('my_vector_index');

        // Switch back to search
        userEvent.click(
          screen.getByRole('radio', { name: 'Search' }),
          undefined,
          {
            skipPointerEventsCheck: true,
          }
        );

        // Index name should remain unchanged
        expect(inputText.value).to.equal('my_vector_index');
      });
    });

    describe('templates', function () {
      before(function () {
        // TODO(COMPASS-7557): these tests don't work anywhere but on macos
        if (process.env.PLATFORM !== 'darwin') {
          this.skip();
        }
      });

      it('replaces the contents of the index editor when a template is selected', async function () {
        userEvent.click(screen.getByRole('button', { name: 'Template' }));
        userEvent.click(
          screen.getByRole('option', { name: 'Static field mappings' })
        );

        await waitFor(() => {
          const indexDef = getCodemirrorEditorValue(
            'definition-of-search-index'
          );
          expect(indexDef).to.equal(
            normalizedTemplateNamed('Static field mappings')
          );
        });
      });

      it('does not show the KNN vector field mapping template when vector search is supported', function () {
        userEvent.click(screen.getByRole('button', { name: 'Template' }));

        expect(
          screen.queryByRole('option', { name: 'KNN Vector field mapping' })
        ).to.not.exist;
      });
    });
  });

  describe('server error clearing', function () {
    afterEach(function () {
      cleanup();
    });

    it('clears the server error when the definition is edited', async function () {
      const onClearErrorSpy = sinon.spy();
      renderBaseSearchIndexModal({
        error: 'Invalid index definition.',
        onClearError: onClearErrorSpy,
      });

      expect(await screen.findByText('Invalid index definition.')).to.exist;

      await setCodemirrorEditorValue(
        'definition-of-search-index',
        VALID_ATLAS_SEARCH_INDEX_DEFINITION_STRING
      );

      await waitFor(() => {
        expect(onClearErrorSpy).to.have.been.called;
      });
    });
  });

  describe('when rendered with the auto-embedding preview flag on', function () {
    beforeEach(function () {
      renderBaseSearchIndexModal(
        {},
        { preferences: { enableAutoEmbeddingPublicPreview: true } }
      );
    });
    it.skip('shows vector template dropdown', async function () {
      await waitFor(() => {
        // Wait for the editor to render the blank content.
        expect(getCodemirrorEditorValue('definition-of-search-index')).to.equal(
          '{}'
        );
      });
      const button = screen.getByRole('radio', {
        name: 'Vector Search',
      }).parentElement;
      if (!button) {
        throw new Error('Could not find radio button for vector search option');
      }
      userEvent.click(button);
      const modal = screen.getByTestId('search-index-modal');
      expect(within(modal).getByTestId('vector-search-index-template')).to.be
        .visible;
      await waitFor(() => {
        expect(getCodemirrorEditorValue('definition-of-search-index')).to.equal(
          normalizeSnippetPlaceholders(
            ATLAS_VECTOR_SEARCH_AUTO_EMBED_TEMPLATE.snippet
          )
        );
      });
      const costBanner = within(modal).getByTestId(
        'auto-embedding-cost-banner'
      );
      expect(costBanner).to.be.visible;
      expect(costBanner.textContent).to.include(
        'Automated Embedding uses embedding models, which incur usage-based costs'
      );
    });
  });

  describe('update mode auto-embed edit restriction banner', function () {
    const autoEmbedDefinitionString = JSON.stringify({
      fields: [{ type: 'autoEmbed', path: 'content' }],
    });

    it('shows the restriction banner when preview flag is on, GA flag is off, and index is auto-embed', async function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        {
          preferences: {
            enableAutoEmbeddingPublicPreview: true,
            enableAutoEmbeddingGaRelease: false,
          },
        }
      );
      const banner = await screen.findByTestId(
        'auto-embed-edit-restricted-banner'
      );
      expect(banner).to.be.visible;
      expect(banner.textContent).to.include(
        'You cannot edit an autoEmbed field'
      );
    });

    it('does not show the restriction banner when the GA flag is on', function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        {
          preferences: {
            enableAutoEmbeddingPublicPreview: true,
            enableAutoEmbeddingGaRelease: true,
          },
        }
      );
      expect(screen.queryByTestId('auto-embed-edit-restricted-banner')).to.not
        .exist;
    });

    it('does not show the restriction banner when preview flag is off', function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        { preferences: { enableAutoEmbeddingPublicPreview: false } }
      );
      expect(screen.queryByTestId('auto-embed-edit-restricted-banner')).to.not
        .exist;
    });

    it('does not show the restriction banner when index is not auto-embed', function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: VALID_ATLAS_SEARCH_INDEX_DEFINITION_STRING,
          initialIndexType: 'vectorSearch',
        },
        { preferences: { enableAutoEmbeddingPublicPreview: true } }
      );
      expect(screen.queryByTestId('auto-embed-edit-restricted-banner')).to.not
        .exist;
    });

    it('shows the restriction banner in create mode', async function () {
      renderBaseSearchIndexModal(
        {
          mode: 'create',
          initialIndexName: 'default',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        { preferences: { enableAutoEmbeddingPublicPreview: true } }
      );
      const banner = await screen.findByTestId(
        'auto-embed-edit-restricted-banner'
      );
      expect(banner).to.be.visible;
      expect(banner.textContent).to.include(
        'You cannot edit an autoEmbed field'
      );
    });

    it('shows the cost banner instead of the restriction banner when both preview and GA flags are on', async function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        {
          preferences: {
            enableAutoEmbeddingPublicPreview: true,
            enableAutoEmbeddingGaRelease: true,
          },
        }
      );
      expect(await screen.findByTestId('auto-embed-edit-cost-banner')).to.be
        .visible;
      expect(screen.queryByTestId('auto-embed-edit-restricted-banner')).to.not
        .exist;
    });
  });

  describe('update mode auto-embed edit cost banner', function () {
    const autoEmbedDefinitionString = JSON.stringify({
      fields: [{ type: 'autoEmbed', path: 'content' }],
    });

    it('shows the cost banner when GA is on and index is auto-embed', async function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        { preferences: { enableAutoEmbeddingGaRelease: true } }
      );
      const banner = await screen.findByTestId('auto-embed-edit-cost-banner');
      expect(banner).to.be.visible;
      expect(banner.textContent).to.match(/trigger new embedding calls/);
    });

    it('does not show the cost banner when GA is off', function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        {
          preferences: {
            enableAutoEmbeddingPublicPreview: true,
            enableAutoEmbeddingGaRelease: false,
          },
        }
      );
      expect(screen.queryByTestId('auto-embed-edit-cost-banner')).to.not.exist;
    });

    it('does not show the cost banner when index is not auto-embed', function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: VALID_ATLAS_SEARCH_INDEX_DEFINITION_STRING,
          initialIndexType: 'vectorSearch',
        },
        { preferences: { enableAutoEmbeddingGaRelease: true } }
      );
      expect(screen.queryByTestId('auto-embed-edit-cost-banner')).to.not.exist;
    });

    it('does not show the cost banner in create mode', function () {
      renderBaseSearchIndexModal(
        {
          mode: 'create',
          initialIndexName: 'default',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        {
          preferences: {
            enableAutoEmbeddingPublicPreview: true,
            enableAutoEmbeddingGaRelease: true,
          },
        }
      );
      expect(screen.queryByTestId('auto-embed-edit-cost-banner')).to.not.exist;
    });

    it('replaces the generic resources note rather than stacking with it', async function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        { preferences: { enableAutoEmbeddingGaRelease: true } }
      );
      expect(await screen.findByTestId('auto-embed-edit-cost-banner')).to.be
        .visible;
      expect(screen.queryByText(/consume additional resources/)).to.not.exist;
    });

    it('keeps the generic resources note for non-auto-embed indexes', function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: VALID_ATLAS_SEARCH_INDEX_DEFINITION_STRING,
          initialIndexType: 'vectorSearch',
        },
        { preferences: { enableAutoEmbeddingGaRelease: true } }
      );
      expect(screen.queryByTestId('auto-embed-edit-cost-banner')).to.not.exist;
      expect(screen.queryByText(/consume additional resources/)).to.exist;
    });

    it('falls back to the generic resources note when the definition cannot be parsed', function () {
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: '{ not valid json or bson',
          initialIndexType: 'vectorSearch',
        },
        { preferences: { enableAutoEmbeddingGaRelease: true } }
      );
      expect(screen.queryByTestId('auto-embed-edit-cost-banner')).to.not.exist;
      expect(screen.queryByText(/consume additional resources/)).to.exist;
    });
  });

  describe('update mode Save button', function () {
    const indexDefinitionString = JSON.stringify(
      VALID_ATLAS_SEARCH_INDEX_DEFINITION
    );

    const modifiedIndexDefinition = {
      fields: [
        {
          type: 'vector',
          path: 'pineapple',
          numDimensions: 500,
          similarity: 'cosine',
        },
      ],
    };

    function renderUpdateModal(onSubmitSpy: SinonSpy) {
      renderBaseSearchIndexModal({
        mode: 'update',
        initialIndexName: 'idx',
        initialIndexDefinition: indexDefinitionString,
        initialIndexType: 'search',
        onSubmit: onSubmitSpy,
        // Exercise the button behaviour without an inherited server error.
        error: undefined,
      });
    }

    it('disables the Save button until the index definition is modified', async function () {
      renderUpdateModal(sinon.spy());
      const submitButton = screen.getByRole('button', { name: 'Save' });

      expect(submitButton.getAttribute('aria-disabled')).to.equal('true');

      await setCodemirrorEditorValue(
        'definition-of-search-index',
        JSON.stringify({
          fields: [
            {
              type: 'vector',
              path: 'pineapple',
              numDimensions: 500,
              similarity: 'cosine',
            },
          ],
        })
      );

      await waitFor(() => {
        expect(submitButton.getAttribute('aria-disabled')).to.equal('false');
      });
    });

    it('submits the modified definition when Save is clicked', async function () {
      const onSubmitSpy = sinon.spy();
      renderUpdateModal(onSubmitSpy);

      const newDefinition = {
        fields: [
          {
            type: 'vector',
            path: 'pineapple',
            numDimensions: 500,
            similarity: 'cosine',
          },
        ],
      };
      await setCodemirrorEditorValue(
        'definition-of-search-index',
        JSON.stringify(newDefinition)
      );

      const submitButton = screen.getByRole('button', { name: 'Save' });
      await waitFor(() => {
        expect(submitButton.getAttribute('aria-disabled')).to.equal('false');
      });
      userEvent.click(submitButton);
      await waitFor(() => {
        expect(onSubmitSpy).to.have.been.calledOnceWithExactly({
          name: 'idx',
          definition: JSON.stringify(newDefinition),
          type: 'search',
        });
      });
    });

    it('re-disables the Save button when the definition is reverted to its original value', async function () {
      renderUpdateModal(sinon.spy());
      const submitButton = screen.getByRole('button', { name: 'Save' });

      await setCodemirrorEditorValue(
        'definition-of-search-index',
        JSON.stringify(modifiedIndexDefinition)
      );
      await waitFor(() => {
        expect(submitButton.getAttribute('aria-disabled')).to.equal('false');
      });

      await setCodemirrorEditorValue(
        'definition-of-search-index',
        indexDefinitionString
      );
      await waitFor(() => {
        expect(submitButton.getAttribute('aria-disabled')).to.equal('true');
      });
    });

    it('keeps the Save button disabled for a formatting-only edit', async function () {
      renderUpdateModal(sinon.spy());
      const submitButton = screen.getByRole('button', { name: 'Save' });

      // Same definition, different formatting (pretty-printed instead of compact).
      const reformatted = JSON.stringify(
        VALID_ATLAS_SEARCH_INDEX_DEFINITION,
        null,
        2
      );
      await setCodemirrorEditorValue('definition-of-search-index', reformatted);

      await waitFor(() => {
        expect(getCodemirrorEditorValue('definition-of-search-index')).to.equal(
          reformatted
        );
      });
      expect(submitButton.getAttribute('aria-disabled')).to.equal('true');
    });

    it('does not submit when the disabled Save button is clicked', function () {
      const onSubmitSpy = sinon.spy();
      renderUpdateModal(onSubmitSpy);
      const submitButton = screen.getByRole('button', { name: 'Save' });

      expect(submitButton.getAttribute('aria-disabled')).to.equal('true');
      userEvent.click(submitButton);
      expect(onSubmitSpy).to.not.have.been.called;
    });

    it('shows the updated resource-usage note copy', function () {
      renderUpdateModal(sinon.spy());
      expect(
        screen.getByText(
          'Note: Updating the index definition will consume additional resources on your cluster.'
        )
      ).to.be.visible;
    });
  });

  describe('auto-embedding cost banner', function () {
    it('does not show in update mode (only create mode shows it)', function () {
      const autoEmbedDefinitionString = JSON.stringify({
        fields: [{ type: 'autoEmbed', path: 'content' }],
      });
      renderBaseSearchIndexModal(
        {
          mode: 'update',
          initialIndexName: 'idx',
          initialIndexDefinition: autoEmbedDefinitionString,
          initialIndexType: 'vectorSearch',
        },
        { preferences: { enableAutoEmbeddingPublicPreview: true } }
      );
      expect(screen.queryByTestId('auto-embedding-cost-banner')).to.not.exist;
    });
  });

  describe('when rendered and isVectorSearchSupported is false', function () {
    let onSubmitSpy: SinonSpy;

    beforeEach(function () {
      onSubmitSpy = sinon.spy();

      renderBaseSearchIndexModal({
        onSubmit: onSubmitSpy,
        isVectorSearchSupported: false,
      });
    });

    it('does not show the vector search option', function () {
      expect(screen.queryByText('Vector Search')).to.not.exist;
    });

    it('shows the KNN vector field mapping template', function () {
      userEvent.click(screen.getByRole('button', { name: 'Template' }));
      expect(screen.getByRole('option', { name: 'KNN Vector field mapping' }))
        .to.be.visible;
    });
  });
});
