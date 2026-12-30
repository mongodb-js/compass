import { z } from '@mongodb-js/compass-user-data';
import type {
  PreferenceDefinition,
  PreferenceState,
} from './preferences-schema';

export type FeatureFlagDefinition = {
  /**
   * Resulting preference name to be used in Compass
   */
  name: string;
  /**
   * Defines the feature flag behavior depending on its stage.
   *
   * - 'development': the feature flag is disabled by default and only shown in settings in Local Development and Dev Packages.
   * - 'preview': the feature flag is disabled by default but shown under the Feature Preview settings.
   * - 'released': the feature flag is always enabled, is not read from disk and cannot be disabled from settings.
   */
  stage: 'development' | 'preview' | 'released';
  /**
   * This field is used to specify the scope of the feature flag for
   * Atlas Cloud. When adding a new feature flag, the `feature-flag-mms-pr.yml`
   * Github Action will create a PR in the MMS repository to add the corresponding config.
   *
   * *Note*: If the feature flag is only intended to be used in Compass,
   * close that PR.
   */
  atlasCloudFeatureScope: 'group' | 'organization';
  description: {
    short: string;
    long?: string;
  };
};

export const FEATURE_FLAG_DEFINITIONS = [
  {
    name: 'enableRollingIndexes',
    stage: 'released',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable creating indexes with the rolling build in Atlas Cloud',
    },
  },

  {
    name: 'enableGlobalWrites',
    stage: 'released',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable Global Writes tab in Atlas Cloud',
    },
  },

  /**
   * Feature flag for AI Assistant.
   */
  {
    name: 'enableAIAssistant',
    stage: 'released',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable AI Assistant',
    },
  },

  /*
   * Feature flag for AI Assistant's skills feature.
   */

  {
    name: 'enableSkillsInAssistant',
    stage: 'released',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable Skills in AI Assistant',
    },
  },

  /*
   * Feature flag for AI Assistant's tool calling feature.
   */
  {
    name: 'enableToolCalling',
    stage: 'released',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable tool calling in the AI Assistant',
    },
  },

  {
    name: 'enableRestoreWorkspaces',
    stage: 'development',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable restoring previous workspace tabs on startup',
    },
  },

  {
    name: 'enableMockDataGenerator',
    stage: 'released',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable generating mock data scripts with AI',
    },
  },

  {
    name: 'enableRerank',
    stage: 'released',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable $rerank stage UI in Aggregation Pipeline Builder',
    },
  },

  /*
   * Feature flag for auto embedding public preview UI changes.
   */
  {
    name: 'enableAutoEmbeddingPublicPreview',
    stage: 'preview',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Adds UI for auto-embedded vector search indexes',
    },
  },

  /*
   * Feature flag for auto embedding private preview UI changes.
   */
  {
    name: 'enableAutoEmbeddingPrivatePreview',
    stage: 'preview',
    atlasCloudFeatureScope: 'group',
    description: {
      short:
        'Adds UI for auto-embedded vector search indexes (private preview)',
    },
  },

  /*
   * Feature flag for the auto embedding GA release.
   */
  {
    name: 'enableAutoEmbeddingGaRelease',
    stage: 'preview',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable the GA release of auto-embedded vector search indexes',
    },
  },

  /*
   * Feature flag for sorted search indexes.
   */
  {
    name: 'enableSortedSearchIndexes',
    stage: 'preview',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable sorted syntax for search indexes schema',
    },
  },

  /*
   * Feature flag for VectorX private preview support in the
   * vector search index schema.
   */
  {
    name: 'enableVectorXPrivatePreview',
    stage: 'preview',
    atlasCloudFeatureScope: 'group',
    description: {
      short:
        'Enable VectorX support for vector search indexes (private preview)',
    },
  },

  /*
   * Feature flag for auto-embedding lexical prefilter support in the
   * search index schema.
   *
   * Desktop Compass has no project-entitlement sync (that only exists in
   * Compass Web), so this is exposed under Feature Preview settings and
   * enabled manually there, matching how enableAutoEmbeddingPublicPreview
   * works on desktop.
   */
  {
    name: 'enableAutoEmbeddingLexicalPrefilter',
    stage: 'preview',
    atlasCloudFeatureScope: 'group',
    description: {
      short:
        'Enable auto-embedding lexical prefilter syntax in search index editor',
    },
  },

  {
    name: 'enableCompassWebSettings',
    stage: 'development',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Enable settings in compass web',
    },
  },

  /**
   * Temporary migration flag, selects the Assistant SDK implementation of
   * the Chat Drawer over the legacy one. Removed once the migration is
   * complete, never promoted past development.
   */
  {
    name: 'enableAiAssistantSdk',
    stage: 'development',
    atlasCloudFeatureScope: 'group',
    description: {
      short: 'Use the Assistant SDK implementation of the Chat Drawer',
    },
  },

  /**
   * Temporary migration flag, selects the Assistant SDK implementation of
   * Generate Query and Generate Aggregation over the legacy one. Removed
   * once the migration is complete, never promoted past development.
   */
  {
    name: 'enableNlToMqlSdk',
    stage: 'development',
    atlasCloudFeatureScope: 'group',
    description: {
      short:
        'Use the Assistant SDK implementation of Generate Query and Generate Aggregation',
    },
  },
] as const satisfies ReadonlyArray<FeatureFlagDefinition>;

type FeatureFlagDefinitions = typeof FEATURE_FLAG_DEFINITIONS;

export type FeatureFlags = Record<
  FeatureFlagDefinitions[number]['name'],
  boolean
>;

function isDerivedFromCloudFeatureFlag(prefState: PreferenceState) {
  return (
    prefState === 'set-cloud-org' ||
    prefState === 'set-cloud-project' ||
    prefState === 'set-cloud-user'
  );
}

// Helper to convert feature flag definitions to preference definitions
function featureFlagToPreferenceDefinition(
  featureFlag: FeatureFlagDefinitions[number]
): PreferenceDefinition<keyof FeatureFlags> {
  return {
    cli: true,
    global: true,
    ui: true,
    exposedInSettingsUI: ['desktop', 'web'],
    description: featureFlag.description,
    // Only show feature flags in 'preview' stage in --help output
    omitFromHelp: featureFlag.stage !== 'preview',
    // if a feature flag is 'released' it will always return true
    // regardless of any persisted value.
    deriveValue: (getValue, getState) => {
      if (
        featureFlag.stage === 'released' &&
        !isDerivedFromCloudFeatureFlag(getState(featureFlag.name))
      ) {
        return { value: true, state: 'hardcoded' };
      }
      return {
        value: getValue(featureFlag.name),
        state: getState(featureFlag.name),
      };
    },
    validator: z.boolean().default(false),
    type: 'boolean',
  };
}

// Preference definitions
export const FEATURE_FLAG_PREFERENCES = Object.fromEntries(
  FEATURE_FLAG_DEFINITIONS.map((definition) => {
    return [definition.name, featureFlagToPreferenceDefinition(definition)];
  })
) as Record<keyof FeatureFlags, PreferenceDefinition<keyof FeatureFlags>>;
