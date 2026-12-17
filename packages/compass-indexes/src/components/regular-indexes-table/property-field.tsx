import React from 'react';
import { spacing, css, Tooltip, Body } from '@mongodb-js/compass-components';
import getIndexHelpLink from '../../utils/index-link-helper';

import type { RegularIndex } from '../../modules/regular-indexes';
import BadgeWithIconLink from '../indexes-table/badge-with-icon-link';

const containerStyles = css({
  display: 'flex',
  gap: spacing[100],
  minWidth: spacing[400] * 7,
  alignItems: 'baseline',
});

const tooltipBodyStyles = css({
  whiteSpace: 'pre-line',
});

const partialTooltip = (partialFilterExpression: unknown) => {
  return `partialFilterExpression: ${JSON.stringify(partialFilterExpression)}`;
};

const ttlTooltip = (expireAfterSeconds: string) => {
  return `expireAfterSeconds: ${expireAfterSeconds}`;
};

const collationTooltip = (collation: Record<string, unknown>) => {
  return Object.entries(collation)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join('\n');
};

const PREPARE_UNIQUE_TOOLTIP =
  'Inserts and updates that would create duplicate keys are rejected. Resolve existing duplicates before converting this index to unique. Run collMod with dryRun: true to list them.';

export const getPropertyTooltip = (
  property: string,
  extra: RegularIndex['extra']
): string | null => {
  if (property === 'ttl' && extra.expireAfterSeconds !== undefined) {
    return ttlTooltip(extra.expireAfterSeconds as unknown as string);
  }

  if (property === 'partial' && extra.partialFilterExpression !== undefined) {
    return partialTooltip(extra.partialFilterExpression);
  }

  if (
    property === 'collation' &&
    extra.collation &&
    typeof extra.collation === 'object'
  ) {
    return collationTooltip(extra.collation);
  }

  if (property === 'prepareUnique') {
    return PREPARE_UNIQUE_TOOLTIP;
  }

  return null;
};

const HIDDEN_INDEX_TEXT = 'HIDDEN';
const SHARD_KEY_INDEX_TEXT = 'SHARD KEY';
const PREPARE_UNIQUE_INDEX_TEXT = 'PREPARE UNIQUE';

export const getPropertyText = (
  property: RegularIndex['properties'][number]
): string => {
  if (property === 'shardKey') {
    return SHARD_KEY_INDEX_TEXT;
  }

  if (property === 'prepareUnique') {
    return PREPARE_UNIQUE_INDEX_TEXT;
  }

  return property;
};

const PropertyBadgeWithTooltip: React.FunctionComponent<{
  text: string;
  link: string;
  tooltip?: string | null;
}> = ({ text, link, tooltip }) => {
  return (
    <Tooltip
      enabled={!!tooltip}
      trigger={({
        children: tooltipChildren,
        ...tooltipTriggerProps
      }: React.HTMLProps<HTMLDivElement>) => (
        <div {...tooltipTriggerProps}>
          <BadgeWithIconLink link={link} text={text} />
          {tooltipChildren}
        </div>
      )}
      triggerEvent="hover"
    >
      <Body className={tooltipBodyStyles}>{tooltip}</Body>
    </Tooltip>
  );
};

type PropertyFieldProps = {
  cardinality?: RegularIndex['cardinality'];
  extra?: RegularIndex['extra'];
  properties: RegularIndex['properties'];
};

const PropertyField: React.FunctionComponent<PropertyFieldProps> = ({
  extra,
  properties,
  cardinality,
}) => {
  return (
    <div className={containerStyles}>
      {extra &&
        properties?.map((property) => {
          return (
            <PropertyBadgeWithTooltip
              key={property}
              text={getPropertyText(property)}
              link={getIndexHelpLink(property) ?? '#'}
              tooltip={getPropertyTooltip(property, extra)}
            />
          );
        })}
      {cardinality === 'compound' && (
        <PropertyBadgeWithTooltip
          text={cardinality}
          link={getIndexHelpLink(cardinality) ?? '#'}
        />
      )}
      {extra?.hidden && (
        <PropertyBadgeWithTooltip
          text={HIDDEN_INDEX_TEXT}
          link={getIndexHelpLink(HIDDEN_INDEX_TEXT) ?? '#'}
        />
      )}
    </div>
  );
};

export default PropertyField;
