import React, { useCallback, useId, useMemo, useState } from 'react';
import type {
  ConnectionInfo,
  ConnectionFavoriteOptions,
} from '@mongodb-js/connection-info';
import {
  Banner,
  BannerVariant,
  Checkbox,
  Description,
  H3,
  spacing,
  Select,
  TextInput,
  Option,
  css,
  ConfirmationModalArea,
  createGlyphComponent,
  cx,
  palette,
  useDarkMode,
  Button,
  Icon,
} from '@mongodb-js/compass-components';
import { cloneDeep } from 'lodash';
import {
  useConnectForm,
  type ConnectionPersonalizationOptions,
  type UpdateConnectionFormField,
} from '../hooks/use-connect-form';
import { validateConnectionOptionsErrors } from '../utils/validation';
import { adjustCSFLEParams } from '../utils/csfle-handler';
import { tryToParseConnectionString } from '../utils/connection-string-helpers';
import type { ConnectionFormSettings } from '../hooks/use-connect-form-settings';
import {
  ConnectionFormSettingsContext,
  useConnectionFormSetting,
} from '../hooks/use-connect-form-settings';
import { useConnectionColor } from '../hooks/use-connection-color';
import { ConnectionFormModalActions } from './connection-form-modal-actions';
import ReadPreferenceForm from './advanced-options-tabs/advanced-tab/read-preference-form';
import AdvancedConnectionOptions from './advanced-connection-options';
import ConnectionStringInput from './connection-string-input';
import FormHelp from './form-help/form-help';

const descriptionStyles = css({
  marginTop: spacing[200],
});

const formStyles = css({
  display: 'grid',
  gridTemplateAreas: `
    "header"
    "content"
    "footer"
  `,
  gridTemplateRows: 'max-content 1fr max-content',

  minHeight: 0,
  height: '100%',
});

const formHeaderStyles = css({
  gridArea: 'header',

  paddingTop: spacing[600],
  paddingLeft: spacing[600],
  paddingRight: spacing[600],
});

const formHeaderContentStyles = css({
  position: 'relative',
});

const formContentContainerStyles = css({
  gridArea: 'content',

  display: 'flex',
  gap: spacing[400],

  paddingLeft: spacing[600],
  paddingRight: spacing[600],

  overflowY: 'auto',
  scrollbarGutter: 'stable',
});

const formContentStyles = css({
  minWidth: 0,
  flex: '1 1 auto',

  // To prevent input outline being cut by the overflow
  paddingLeft: spacing[100],

  // Leaves some space after the last field when scrolled to the end. Set here
  // rather than on the last child, which can be the disconnect banner and
  // would get the padding inside it.
  paddingBottom: spacing[600],
});

const formHelpContainerStyles = css({
  position: 'sticky',
  top: 0,

  flex: '1 1 0px',
  minWidth: spacing[1600] * 4,
  maxWidth: spacing[1600] * 5,
});

const formFooterStyles = css({
  gridArea: 'footer',
});

const formFooterBorderDarkModeStyles = css({
  borderTop: `1px solid ${palette.gray.dark2}`,
});

const formFooterBorderLightModeStyles = css({
  borderTop: `1px solid ${palette.gray.light2}`,
});

const headingWithHiddenButtonStyles = css({
  button: {
    visibility: 'hidden',
  },
  '&:hover': {
    button: {
      visibility: 'visible',
    },
  },
});

const bannerStyles = css({
  marginTop: spacing[400],
  paddingRight: 0,
});
const disabledConnectedConnectionContentStyles = css({
  display: 'flex',
  gap: spacing[400],
  alignItems: 'center',
});

const connectionStringErrorStyles = css({
  marginBottom: spacing[400],
});

type CircleGlyphProps = { size?: number };

/**
 * A connection color: a solid circle with no outline. For "no color", use
 * `NoColorCircleGlyph`.
 */
export const ColorCircleGlyph = createGlyphComponent(
  'ColorCircle',
  ({
    hexColor,
    ...props
  }: { hexColor?: string } & React.SVGProps<SVGSVGElement>) => (
    <svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" {...props}>
      <circle cx="8" cy="8" r="8" fill={hexColor} />
    </svg>
  )
) as React.FunctionComponent<CircleGlyphProps & { hexColor?: string }>;

/** The "no color" option: an outlined empty circle with a red slash. */
export const NoColorCircleGlyph = createGlyphComponent(
  'NoColorCircle',
  (props: React.SVGProps<SVGSVGElement>) => {
    const clipId = useId();
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        {...props}
      >
        <g clipPath={`url(#${clipId})`}>
          <line
            opacity="0.5"
            x1="16.3536"
            y1="-0.146447"
            x2="0.353554"
            y2="15.8536"
            stroke="#DB3030"
          />
        </g>
        <circle cx="8" cy="8" r="7.5" stroke="#889397" />
        <defs>
          <clipPath id={clipId}>
            <circle cx="8" cy="8" r="8" />
          </clipPath>
        </defs>
      </svg>
    );
  }
) as React.FunctionComponent<CircleGlyphProps>;

const personalizationSectionLayoutStyles = css({
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gridTemplateRows: 'auto',
  gridTemplateAreas: `
    'name-input color-input'
    'favorite-marker favorite-marker'
  `,
  gap: spacing[600],
  marginBottom: spacing[600],
});

const personalizationSectionWithFolderLayoutStyles = css({
  display: 'grid',
  gridTemplateColumns: '1fr 1fr 1fr',
  gridTemplateRows: 'auto',
  gridTemplateAreas: `
    'name-input color-input folder-input'
    'favorite-marker favorite-marker favorite-marker'
  `,
  gap: spacing[600],
  marginBottom: spacing[600],
});

const personalizationNameInputStyles = css({
  gridArea: 'name-input',
});

const personalizationColorInputStyles = css({
  gridArea: 'color-input',
});

const personalizationFolderInputStyles = css({
  gridArea: 'folder-input',
});

const personalizationFavoriteMarkerStyles = css({
  gridArea: 'favorite-marker',
});

const UNCATEGORIZED_FOLDER_VALUE = 'uncategorized';

export type ConnectionFormFolderOption = {
  id: string;
  name: string;
};

type ConnectionPersonalizationFormProps = {
  personalizationOptions: ConnectionPersonalizationOptions;
  updateConnectionFormField: UpdateConnectionFormField;
  folders?: ConnectionFormFolderOption[];
  folderId: string | null;
  onChangeFolderId: (folderId: string | null) => void;
};

function ConnectionPersonalizationForm({
  updateConnectionFormField,
  personalizationOptions,
  folders,
  folderId,
  onChangeFolderId,
}: ConnectionPersonalizationFormProps): React.ReactElement {
  const showFavoriteActions = useConnectionFormSetting('showFavoriteActions');

  const onChangeName = useCallback(
    (ev: React.ChangeEvent<HTMLInputElement>) => {
      updateConnectionFormField({
        type: 'update-connection-personalization',
        ...personalizationOptions,
        name: ev.target.value,
        isNameDirty: true,
      });
    },
    [updateConnectionFormField, personalizationOptions]
  );

  const onChangeColor = useCallback(
    (newValue: string) => {
      updateConnectionFormField({
        type: 'update-connection-personalization',
        ...personalizationOptions,
        color: newValue,
      });
    },
    [updateConnectionFormField, personalizationOptions]
  );

  const onChangeFavorite = useCallback(
    (ev: React.ChangeEvent<HTMLInputElement>) => {
      updateConnectionFormField({
        type: 'update-connection-personalization',
        ...personalizationOptions,
        isFavorite: ev.target.checked,
      });
    },
    [updateConnectionFormField, personalizationOptions]
  );

  const onChangeFolder = useCallback(
    (newValue: string) => {
      onChangeFolderId(
        newValue === UNCATEGORIZED_FOLDER_VALUE ? null : newValue
      );
    },
    [onChangeFolderId]
  );

  const { connectionColorToHex, connectionColorToName, connectionColorCodes } =
    useConnectionColor();

  const showFolderSelect = !!folders?.length;

  return (
    <div
      className={
        showFolderSelect
          ? personalizationSectionWithFolderLayoutStyles
          : personalizationSectionLayoutStyles
      }
    >
      <TextInput
        className={personalizationNameInputStyles}
        value={personalizationOptions.name}
        data-testid="personalization-name-input"
        onChange={onChangeName}
        label="Name"
      />
      <Select
        className={personalizationColorInputStyles}
        data-testid="personalization-color-input"
        label="Color"
        defaultValue={personalizationOptions.color || 'no-color'}
        allowDeselect={false}
        onChange={onChangeColor}
      >
        <Option glyph={<NoColorCircleGlyph />} value={'no-color'}>
          No Color
        </Option>
        {connectionColorCodes().map((colorCode) => (
          <Option
            key={colorCode}
            glyph={
              <ColorCircleGlyph hexColor={connectionColorToHex(colorCode)} />
            }
            value={colorCode}
          >
            {connectionColorToName(colorCode)}
          </Option>
        ))}
      </Select>
      {showFolderSelect && (
        <Select
          className={personalizationFolderInputStyles}
          data-testid="personalization-folder-input"
          label="Folder"
          value={folderId ?? UNCATEGORIZED_FOLDER_VALUE}
          allowDeselect={false}
          onChange={onChangeFolder}
        >
          <Option value={UNCATEGORIZED_FOLDER_VALUE}>No Folder</Option>
          {folders?.map((folder) => (
            <Option key={folder.id} value={folder.id}>
              {folder.name}
            </Option>
          ))}
        </Select>
      )}
      {showFavoriteActions && (
        <Checkbox
          className={personalizationFavoriteMarkerStyles}
          onChange={onChangeFavorite}
          data-testid="personalization-favorite-checkbox"
          checked={personalizationOptions.isFavorite}
          label={<b>Favorite this connection</b>}
          description="Favoriting a connection will pin it to the top of your list of
        connections"
        />
      )}
    </div>
  );
}

type ConnectionFormPropsWithoutSettings = {
  darkMode?: boolean;
  initialConnectionInfo: ConnectionInfo;
  connectionErrorMessage?: string | null;
  disableEditingConnectedConnection?: boolean;
  onDisconnectClicked?: () => void;
  onAdvancedOptionsToggle?: (newState: boolean) => void;
  openSettingsModal?: (tab?: string) => void;

  // The folders the connection can be filed into, in display order. Leave
  // unset to hide the folder picker (e.g. when there are no folders, or the
  // feature is disabled).
  folders?: ConnectionFormFolderOption[];
  initialFolderId?: string | null;

  // form action buttons:

  onCancel?: () => void;

  // If onSaveClicked is specified, a Save button will show up. It will be the
  // primary button if there is no onSaveAndConnectClick.
  onSaveClicked?: (
    connectionInfo: ConnectionInfo,
    folderId: string | null
  ) => Promise<void>;

  // If onConnectClicked is specified, a Connect button will show up.
  onConnectClicked?: (
    connectionInfo: ConnectionInfo,
    folderId: string | null
  ) => void;

  // If onSaveAndConnectClicked is specified, a button will show up with
  // its label set to the value of the setting saveAndConnectLabel. It will be
  // the primary button if specified. If onConnectClicked is specified, the test
  // id will be save-and-connect-button, otherwise it will be connect-button.
  // For historical/backwards compatible reasons.
  onSaveAndConnectClicked?: (
    connectionInfo: ConnectionInfo,
    folderId: string | null
  ) => void;
};

export type ConnectionFormProps = ConnectionFormPropsWithoutSettings &
  Partial<ConnectionFormSettings>;

function ConnectionForm({
  initialConnectionInfo,
  connectionErrorMessage,
  disableEditingConnectedConnection = false,
  folders,
  initialFolderId,
  onSaveAndConnectClicked,
  onSaveClicked,
  onConnectClicked,
  onDisconnectClicked,
  onCancel,
  onAdvancedOptionsToggle,
  openSettingsModal,
}: ConnectionFormPropsWithoutSettings): React.ReactElement {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const isDarkMode = useDarkMode();
  const isAtlas = !!initialConnectionInfo.atlasMetadata;

  const onAdvancedChange = useCallback(
    (newState: boolean) => {
      setAdvancedOpen(newState);
      onAdvancedOptionsToggle?.(newState);
    },
    [onAdvancedOptionsToggle]
  );

  const [
    {
      enableEditingConnectionString: _enableEditingConnectionString,
      errors,
      warnings: _warnings,
      connectionOptions,
      allowEditingIfProtected,
      personalizationOptions,
      folderId,
    },
    {
      setEnableEditingConnectionString,
      updateConnectionFormField,
      setErrors,
      setFolderId,
    },
  ] = useConnectForm(
    initialConnectionInfo,
    connectionErrorMessage,
    initialFolderId
  );

  const protectConnectionStrings =
    !!useConnectionFormSetting('protectConnectionStrings') &&
    !allowEditingIfProtected;
  const enableEditingConnectionString =
    _enableEditingConnectionString && !protectConnectionStrings;

  const forceConnectionOptions = useConnectionFormSetting(
    'forceConnectionOptions'
  );
  const warnings = useMemo(() => {
    if (!forceConnectionOptions?.length) return _warnings;
    const overriddenKeys = forceConnectionOptions.map(([key]) => key);
    return [
      ..._warnings,
      // Do not include values here, only keys, since values might contain sensitive information/credentials
      {
        message: `Some connection options have been overridden through settings: ${overriddenKeys.join(
          ', '
        )}`,
      },
    ];
  }, [_warnings, forceConnectionOptions]);

  const connectionStringInvalidError = errors.find(
    (error) => error.fieldName === 'connectionString'
  );

  const [connectionStringUrl] = useMemo(
    () => tryToParseConnectionString(connectionOptions.connectionString),
    [connectionOptions.connectionString]
  );

  const getConnectionInfoToSave = useCallback(
    async (
      favoriteInfo?: ConnectionFavoriteOptions
    ): Promise<ConnectionInfo> => ({
      ...cloneDeep(initialConnectionInfo),
      // Encrypted field maps typed in the form are only parsed here
      connectionOptions: await adjustCSFLEParams(connectionOptions),
      savedConnectionType: personalizationOptions.isFavorite
        ? 'favorite'
        : 'recent',
      favorite: {
        ...(favoriteInfo || {}),
        name: personalizationOptions.name,
        color: personalizationOptions.color,
      },
    }),
    [initialConnectionInfo, connectionOptions, personalizationOptions]
  );

  const callOnSaveConnectionClickedAndStoreErrors = useCallback(
    async (connectionInfo: ConnectionInfo): Promise<void> => {
      try {
        await onSaveClicked?.(connectionInfo, folderId);
      } catch (err) {
        // save errors are already handled as toast notifications,
        // keeping so we don't rely too much on far-away code and leave errors
        // uncaught in case that code would change
        setErrors([
          {
            message: `Unable to save connection: ${(err as Error).message}`,
          },
        ]);
      }
    },
    [onSaveClicked, setErrors, folderId]
  );
  const onSubmitForm = useCallback(
    async (intendedAction?: 'connect' | 'save-and-connect') => {
      const connectionInfoToSave = await getConnectionInfoToSave();
      const updatedConnectionOptions = connectionInfoToSave.connectionOptions;
      // TODO: this method throws on malformed connection strings instead of
      // returning errors
      const formErrors = validateConnectionOptionsErrors(
        updatedConnectionOptions,
        undefined,
        { isAtlas }
      );
      if (formErrors.length) {
        setErrors(formErrors);
        return;
      }
      if (intendedAction === 'connect') {
        // The user explicitly clicked connect, so we use that.
        onConnectClicked?.(
          {
            ...initialConnectionInfo,
            ...connectionInfoToSave,
          },
          folderId
        );
      } else {
        if (onSaveAndConnectClicked) {
          // If there is a save&connect button, we use that action by default.
          onSaveAndConnectClicked?.(
            {
              ...initialConnectionInfo,
              ...connectionInfoToSave,
            },
            folderId
          );
        } else {
          // If there isn't a save&connect button then the next default action
          // should be to save.
          void callOnSaveConnectionClickedAndStoreErrors?.(
            connectionInfoToSave
          );
        }
      }
    },
    [
      setErrors,
      onConnectClicked,
      initialConnectionInfo,
      getConnectionInfoToSave,
      callOnSaveConnectionClickedAndStoreErrors,
      onSaveAndConnectClicked,
      folderId,
      isAtlas,
    ]
  );

  const showPersonalisationForm = useConnectionFormSetting(
    'showPersonalisationForm'
  );

  const showHelpCardsInForm = useConnectionFormSetting('showHelpCardsInForm');

  /*
  To test onSubmit on a form (ie. what happens when you press {enter} and not
  what happens when you click a submit button) you have to use submit() which only
  works with role="form", but eslint doesn't like that because role="form"
  should be redundant.
  https://stackoverflow.com/questions/59362804/pressing-enter-to-submit-form-in-react-testing-library-does-not-work
  */
  /* eslint-disable jsx-a11y/no-redundant-roles */
  return (
    <ConfirmationModalArea>
      <form
        role="form"
        className={formStyles}
        onSubmit={(e) => {
          // Prevent default html page refresh.
          e.preventDefault();
          void onSubmitForm();
        }}
        // Prevent default html tooltip popups.
        noValidate
      >
        <div className={formHeaderStyles}>
          <div className={formHeaderContentStyles}>
            <H3 className={headingWithHiddenButtonStyles}>
              {isAtlas
                ? 'Edit Connection'
                : (initialConnectionInfo.favorite?.name ?? 'New Connection') ||
                  'Edit Connection'}
            </H3>
            <Description className={descriptionStyles}>
              {isAtlas
                ? 'Manage your connection settings. Changes are not preserved across sessions.'
                : 'Manage your connection settings'}
            </Description>
          </div>
        </div>

        <div className={formContentContainerStyles}>
          <div className={formContentStyles}>
            {disableEditingConnectedConnection && onDisconnectClicked && (
              <Banner
                data-testid="disabled-connected-connection-banner"
                className={bannerStyles}
              >
                <div className={disabledConnectedConnectionContentStyles}>
                  <div>
                    {isAtlas
                      ? 'To change the read preference, you must first disconnect.'
                      : "While connected, you may only personalize your connection's name, color or favorite status. To fully configure it, you must first disconnect."}{' '}
                    Beware that disconnecting might cause work in progress to be
                    lost.
                  </div>
                  <div>
                    <Button
                      size="small"
                      leftGlyph={<Icon glyph="Disconnect" />}
                      onClick={onDisconnectClicked}
                    >
                      Disconnect
                    </Button>
                  </div>
                </div>
              </Banner>
            )}
            {isAtlas ? (
              !disableEditingConnectedConnection &&
              connectionStringUrl && (
                <ReadPreferenceForm
                  errors={errors}
                  connectionStringUrl={connectionStringUrl}
                  updateConnectionFormField={updateConnectionFormField}
                />
              )
            ) : (
              <>
                {protectConnectionStrings &&
                  !disableEditingConnectedConnection && (
                    <Banner
                      data-testid="protect-connection-strings-banner"
                      className={bannerStyles}
                    >
                      Advanced Connection Options are hidden while the
                      &quot;Protect Connection String Secrets&quot; setting is
                      enabled. Disable the setting to configure Advanced
                      Connection Options or edit your connection string.
                    </Banner>
                  )}
                <ConnectionStringInput
                  connectionString={connectionOptions.connectionString}
                  enableEditingConnectionString={enableEditingConnectionString}
                  disableEditingConnectedConnection={
                    !!disableEditingConnectedConnection
                  }
                  setEnableEditingConnectionString={
                    setEnableEditingConnectionString
                  }
                  onSubmit={() => void onSubmitForm()}
                  updateConnectionFormField={updateConnectionFormField}
                  protectConnectionStrings={protectConnectionStrings}
                />
                {connectionStringInvalidError && (
                  <Banner
                    className={connectionStringErrorStyles}
                    variant={BannerVariant.Danger}
                  >
                    {connectionStringInvalidError.message}
                  </Banner>
                )}
                {showPersonalisationForm && (
                  <ConnectionPersonalizationForm
                    personalizationOptions={personalizationOptions}
                    updateConnectionFormField={updateConnectionFormField}
                    folders={folders}
                    folderId={folderId}
                    onChangeFolderId={setFolderId}
                  />
                )}
                {!(
                  protectConnectionStrings || disableEditingConnectedConnection
                ) && (
                  <AdvancedConnectionOptions
                    open={advancedOpen}
                    setOpen={onAdvancedChange}
                    errors={connectionStringInvalidError ? [] : errors}
                    disabled={
                      !!(
                        connectionStringInvalidError ||
                        disableEditingConnectedConnection
                      )
                    }
                    updateConnectionFormField={updateConnectionFormField}
                    connectionOptions={connectionOptions}
                    openSettingsModal={openSettingsModal}
                  />
                )}
              </>
            )}
          </div>

          {showHelpCardsInForm && (
            <div className={formHelpContainerStyles}>
              <FormHelp />
            </div>
          )}
        </div>

        <div
          className={cx(
            formFooterStyles,
            isDarkMode
              ? formFooterBorderDarkModeStyles
              : formFooterBorderLightModeStyles
          )}
        >
          <ConnectionFormModalActions
            errors={connectionStringInvalidError ? [] : errors}
            warnings={connectionStringInvalidError ? [] : warnings}
            onCancel={onCancel}
            onSave={
              onSaveClicked && !isAtlas
                ? () =>
                    void getConnectionInfoToSave().then(
                      callOnSaveConnectionClickedAndStoreErrors
                    )
                : undefined
            }
            onConnect={
              onConnectClicked && !isAtlas
                ? () => void onSubmitForm('connect')
                : undefined
            }
            onSaveAndConnect={
              onSaveAndConnectClicked
                ? () => void onSubmitForm('save-and-connect')
                : undefined
            }
          />
        </div>
      </form>
    </ConfirmationModalArea>
  );
  /* eslint-enable jsx-a11y/no-redundant-roles */
}

// Atlas connections come from the Atlas API and only last for the session, so
// read preference is the only thing users can change and there is nothing to
// name, favorite or save.
const atlasConnectionSettings: Partial<ConnectionFormSettings> = {
  showPersonalisationForm: false,
  showFavoriteActions: false,
  showHelpCardsInForm: false,
  saveAndConnectLabel: 'Connect',
};

const ConnectionFormWithSettings: React.FunctionComponent<
  ConnectionFormPropsWithoutSettings & Partial<ConnectionFormSettings>
> = ({
  showFavoriteActions,
  showHelpCardsInForm,
  showPersonalisationForm,
  protectConnectionStrings,
  forceConnectionOptions,
  showKerberosPasswordField,
  showOIDCDeviceAuthFlow,
  enableOidc,
  enableDebugUseCsfleSchemaMap,
  protectConnectionStringsForNewConnections,
  showOIDCAuth,
  showKerberosAuth,
  showCSFLE,
  showProxySettings,
  saveAndConnectLabel,
  ...rest
}) => {
  const isAtlas = !!rest.initialConnectionInfo.atlasMetadata;
  const value = useMemo(
    () => ({
      showFavoriteActions,
      showHelpCardsInForm,
      showPersonalisationForm,
      protectConnectionStrings,
      forceConnectionOptions,
      showKerberosPasswordField,
      showOIDCDeviceAuthFlow,
      enableOidc,
      enableDebugUseCsfleSchemaMap,
      protectConnectionStringsForNewConnections,
      showOIDCAuth,
      showKerberosAuth,
      showCSFLE,
      showProxySettings,
      saveAndConnectLabel,
      ...(isAtlas && atlasConnectionSettings),
    }),
    [
      showFavoriteActions,
      showHelpCardsInForm,
      showPersonalisationForm,
      protectConnectionStrings,
      forceConnectionOptions,
      showKerberosPasswordField,
      showOIDCDeviceAuthFlow,
      enableOidc,
      enableDebugUseCsfleSchemaMap,
      protectConnectionStringsForNewConnections,
      showOIDCAuth,
      showKerberosAuth,
      showCSFLE,
      showProxySettings,
      saveAndConnectLabel,
      isAtlas,
    ]
  );

  return (
    <ConnectionFormSettingsContext.Provider value={value}>
      <ConnectionForm {...rest} />
    </ConnectionFormSettingsContext.Provider>
  );
};

export default ConnectionFormWithSettings;
