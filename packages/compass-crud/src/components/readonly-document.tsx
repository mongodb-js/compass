import React from 'react';
import { DocumentList, css, spacing } from '@mongodb-js/compass-components';
import type Document from '@mongodb-js/hadron-document';
import type { TypeCastMap } from '@mongodb-js/hadron-type-checker';
import { DocumentEvents } from '@mongodb-js/hadron-document';
import { getInsightsForDocument } from '../utils';
import type { CopyDocumentFormat } from '../stores/crud-store';

type BSONObject = TypeCastMap['Object'];

export const documentStyles = css({
  position: 'relative',
  textOverflow: 'ellipsis',
  maxWidth: '100%',
  borderRadius: 'inherit',

  '&::-webkit-scrollbar': {
    display: 'none',
  },
});

export const documentContentStyles = css({
  paddingTop: spacing[400],
  paddingBottom: spacing[400],
});

export type ReadonlyDocumentProps = {
  copyToClipboard?: (doc: Document, format: CopyDocumentFormat) => void;
  openInsertDocumentDialog?: (doc: BSONObject, cloned: boolean) => void;
  doc: Document;
  onUpdateQuery?: (field: string, value: unknown) => void;
  query?: Record<string, unknown>;
};

type ReadonlyDocumentState = {
  expanded: boolean;
};

/**
 * Component for a single readonly document in a list of documents.
 */
class ReadonlyDocument extends React.Component<
  ReadonlyDocumentProps,
  ReadonlyDocumentState
> {
  constructor(props: ReadonlyDocumentProps) {
    super(props);
    this.state = {
      expanded: props.doc.expanded,
    };
  }

  /**
   * Subscribe to the update store on mount.
   */
  componentDidMount() {
    this.subscribeToDocumentEvents(this.props.doc);
  }

  /**
   * Refreshing the list updates the doc in the props so we should update the
   * document on the instance.
   */
  componentDidUpdate(prevProps: ReadonlyDocumentProps) {
    if (prevProps.doc !== this.props.doc) {
      this.unsubscribeFromDocumentEvents(prevProps.doc);
      this.subscribeToDocumentEvents(this.props.doc);
    }
  }

  /**
   * Unsubscribe from the update store on unmount.
   */
  componentWillUnmount() {
    this.unsubscribeFromDocumentEvents(this.props.doc);
  }

  /**
   * Subscribe to the document events.
   */
  subscribeToDocumentEvents(doc: Document) {
    doc.on(DocumentEvents.Expanded, this.handleExpanded);
    doc.on(DocumentEvents.Collapsed, this.handleCollapsed);
  }

  /**
   * Unsubscribe from the document events.
   *
   * Keep this symmetric with subscribeToDocumentEvents: the same events, with
   * every .on paired with an .off. Otherwise the document keeps a reference to
   * the unmounted component.
   */
  unsubscribeFromDocumentEvents(doc: Document) {
    doc.off(DocumentEvents.Expanded, this.handleExpanded);
    doc.off(DocumentEvents.Collapsed, this.handleCollapsed);
  }

  handleExpanded = () => {
    this.setState({ expanded: true });
  };

  handleCollapsed = () => {
    this.setState({ expanded: false });
  };

  handleClone = () => {
    const clonedDoc = this.props.doc.generateObject({
      excludeInternalFields: true,
    });
    this.props.openInsertDocumentDialog?.(clonedDoc, true);
  };

  /**
   * Handle copying JSON to clipboard of the document.
   */
  handleCopy = () => {
    this.props.copyToClipboard?.(this.props.doc, 'shell-syntax');
  };

  /**
   * Handle clicking the expand all button.
   */
  handleExpandAll = () => {
    const { doc } = this.props;
    // Update the doc directly - the components internal state will update via events
    if (doc.expanded) {
      doc.collapse();
    } else {
      doc.expand();
    }
  };

  /**
   * Get the elements for the document.
   *
   * @returns {Array} The elements.
   */
  renderElements() {
    return (
      <>
        <DocumentList.Document
          value={this.props.doc}
          // Provide extra whitespace for the expand button
          extraGutterWidth={spacing[900]}
          onUpdateQuery={this.props.onUpdateQuery}
          query={this.props.query}
        />
      </>
    );
  }

  renderActions() {
    const expandProps =
      this.props.doc.elements.size > 0
        ? { onExpand: this.handleExpandAll, expanded: this.state.expanded }
        : {};
    return (
      <DocumentList.DocumentActionsGroup
        onCopy={this.props.copyToClipboard ? this.handleCopy : undefined}
        onClone={
          this.props.openInsertDocumentDialog ? this.handleClone : undefined
        }
        {...expandProps}
        insights={getInsightsForDocument(this.props.doc)}
      />
    );
  }

  /**
   * Render a single document list item.
   *
   * @returns {React.Component} The component.
   */
  render() {
    return (
      <div className={documentStyles} data-testid="readonly-document">
        <div className={documentContentStyles}>
          {this.renderElements()}
          {this.renderActions()}
        </div>
      </div>
    );
  }

  static displayName = 'ReadonlyDocument';
}

export default ReadonlyDocument;
