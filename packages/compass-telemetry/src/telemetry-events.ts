/**
 * The Segment identify call
 *
 * @category Identify
 */
export type IdentifyEvent = {
  name: 'Identify';
  payload: {
    /**
     * Shortened version number (e.g., '1.29').
     */
    compass_version: string;

    /**
     * The full version of the Compass application, including additional identifiers
     * such as build metadata or pre-release tags (e.g., '1.29.0-beta.1').
     */
    compass_full_version: string;

    /**
     * The distribution of Compass being used.
     */
    compass_distribution: 'compass' | 'compass-readonly' | 'compass-isolated';

    /**
     * The release channel of Compass.
     * - 'stable' for the general release.
     * - 'beta' for pre-release versions intended for testing.
     * - 'dev' for development versions only distributed internally.
     */
    compass_channel: 'stable' | 'beta' | 'dev';

    /**
     * The platform on which Compass is running, derived from Node.js `os.platform()`.
     * Corresponds to the operating system (e.g., 'darwin' for macOS, 'win32' for Windows, 'linux' for Linux).
     */
    platform: string;

    /**
     * The architecture of the system's processor, derived from Node.js `os.arch()`.
     * 'x64' for 64-bit processors and 'arm' for ARM processors.
     */
    arch: string;

    /**
     * The type of operating system, including specific operating system
     * names or types (e.g., 'Linux', 'Windows_NT', 'Darwin').
     */
    os_type?: string;

    /**
     * Detailed kernel or system version information.
     * Example: 'Darwin Kernel Version 21.4.0: Fri Mar 18 00:45:05 PDT 2022; root:xnu-8020.101.4~15/RELEASE_X86_64'.
     */
    os_version?: string;

    /**
     * The architecture of the operating system, if available, which might be more specific
     * than the system's processor architecture (e.g., 'x86_64' for 64-bit architecture).
     */
    os_arch?: string;

    /**
     * The release identifier of the operating system.
     * This can provide additional details about the operating system release or
     * version (e.g. the kernel version for a specific macOS release).
     *
     * NOTE: This property helps determine the macOS version in use. The reported
     * version corresponds to the Darwin kernel version, which can be mapped
     * to the respective macOS release using the conversion table available at:
     * https://en.wikipedia.org/wiki/MacOS_version_history.
     */
    os_release?: string;

    /**
     * The Linux distribution name, if running on a Linux-based operating system,
     * derived by reading from `/etc/os-release`.
     * Examples include 'ubuntu', 'debian', or 'rhel'.
     */
    os_linux_dist?: string;

    /**
     * The version of the Linux distribution, if running on a Linux-based operating system,
     * derived by reading from `/etc/os-release`.
     * Examples include '20.04' for Ubuntu or '10' for Debian.
     */
    os_linux_release?: string;
  };
};

export type CommonEventProperties = {
  is_compass_web?: true;
};

/**
 * All events in compass
 */
type CommonEvent<E extends { payload: unknown }> = E & {
  payload: E['payload'] & CommonEventProperties;
};

export type ConnectionScopedProperties = {
  /**
   * The id of the connection associated to this event.
   */
  connection_id: string | undefined;
};

/**
 * Events that are connection scoped are associated with one connection.
 */
type ConnectionScopedEvent<E extends { payload: unknown }> = E & {
  payload: E['payload'] & CommonEventProperties & ConnectionScopedProperties;
};

/**
 * The surface of the application that triggered an Atlas sign in attempt. Used
 * to tell what the main drivers of Atlas sign in are.
 */
export type AtlasSignInEntrypoint =
  /**
   * The sign in was triggered by an assistant tool call requiring Atlas, where
   * the suffix is the name of the tool, e.g.
   * `assistant-tool-atlas-connection-error-debugger`.
   */
  | `assistant-tool-${string}`
  /**
   * The sign in was triggered by a caller that doesn't provide an entrypoint.
   */
  | 'unknown';

/**
 * This event is fired when the user is shown a prompt inviting them to sign in
 * to their Atlas account, before they decide whether to go ahead with it.
 * Paired with `Atlas Sign In Started` it tells us how often each entrypoint
 * converts.
 *
 * @category Atlas
 */
type AtlasSignInPromptShownEvent = CommonEvent<{
  name: 'Atlas Sign In Prompt Shown';
  payload: {
    /**
     * The surface of the application the prompt was shown in.
     */
    entrypoint: AtlasSignInEntrypoint;
  };
}>;

/**
 * This event is fired when a sign in attempt to an Atlas account is started,
 * before the user is taken through the sign in flow.
 *
 * @category Atlas
 */
type AtlasSignInStartedEvent = CommonEvent<{
  name: 'Atlas Sign In Started';
  payload: {
    /**
     * The surface of the application the sign in was triggered from.
     */
    entrypoint: AtlasSignInEntrypoint;
    /**
     * The current attempt of the sign in. If the attempt is bigger than 1,
     * it means the user is re-trying to sign in after a previous attempt
     * did not succeed.
     */
    attempt: number;
    /**
     * How the immediately preceding attempt ended, when this is a retry.
     * Null on the first attempt.
     */
    previousOutcome: 'timed-out' | 'canceled' | 'error' | null;
  };
}>;

/**
 * This event is fired when the user aborts the current sign in attempt.
 *
 * @category Atlas
 */
type AtlasSignInCanceledEvent = CommonEvent<{
  name: 'Atlas Sign In Canceled';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user successfully signed in to their Atlas account
 *
 * @category Atlas
 */
type AtlasSignInSuccessEvent = CommonEvent<{
  name: 'Atlas Sign In Success';
  payload: {
    /**
     * The id of the atlas user who signed in.
     */
    auid: string;
    /**
     * The time elapsed between the start of the sign in flow and its
     * completion, in milliseconds.
     */
    duration: number;
  };
}>;

/**
 * This event is fired when user failed to sign in to their Atlas account.
 *
 * @category Atlas
 */
type AtlasSignInErrorEvent = CommonEvent<{
  name: 'Atlas Sign In Error';
  payload: {
    /**
     * The error message reported on sign in.
     */
    error: string;
    /**
     * The code identifying the error reported on sign in. The `codeName` of the
     * oidc-plugin error when the failure comes from the sign in flow itself,
     * the error name otherwise.
     */
    error_code: string;
  };
}>;

/**
 * This event is fired when the user does not complete the sign in to their Atlas
 * account on time.
 *
 * @category Atlas
 */
type AtlasSignInTimedOutEvent = CommonEvent<{
  name: 'Atlas Sign In Timed Out';
  payload: {
    /**
     * The surface of the application the sign in was triggered from.
     */
    entrypoint: AtlasSignInEntrypoint;
  };
}>;

/**
 * This event is fired when user signed out from their Atlas account.
 *
 * @category Atlas
 */
type AtlasSignOutEvent = CommonEvent<{
  name: 'Atlas Sign Out';
  payload: {
    /**
     * The id of the atlas user who signed out.
     */
    auid: string;
  };
}>;

/**
 * This event is fired when user selects a use case from the aggregation panel.
 *
 * @category Aggregation Builder
 */
type AggregationUseCaseAddedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Use Case Added';
  payload: {
    /**
     * Specifies if the use case was added via drag and drop.
     */
    drag_and_drop?: boolean;
    /**
     * The name of the stage added.
     */
    stage_name?: string;
  };
}>;

/**
 * This event is fired when user adds/remove a stage or changes the stage name
 * in the stage editor view.
 *
 * @category Aggregation Builder
 */
type AggregationEditedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Edited';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages?: number;

    /**
     * The type of view used to edit the aggregation.
     */
    editor_view_type?: 'stage' | 'text' | 'focus';

    /**
     * The index of the stage being edited.
     */
    stage_index?: number;

    /**
     * The edit action being performed for stage and focus mode.
     */
    stage_action?:
      | 'stage_content_changed'
      | 'stage_renamed'
      | 'stage_added'
      | 'stage_deleted'
      | 'stage_reordered';

    /**
     * The name of the stage edited.
     */
    stage_name?: string | null;
  };
}>;

/**
 * This event is fired when user runs the aggregation.
 *
 * @category Aggregation Builder
 */
type AggregationExecutedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Executed';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages: number;

    /**
     * The type of editor view from which the aggregation has been executed.
     */
    editor_view_type: 'stage' | 'text' | 'focus';

    /**
     * The names of the stages in the pipeline being executed.
     */
    stage_operators: (string | undefined)[];
  };
}>;

/**
 * This event is fired when a user cancel a running aggregation.
 *
 * @category Aggregation Builder
 */
type AggregationCanceledEvent = ConnectionScopedEvent<{
  name: 'Aggregation Canceled';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when an aggregation times out
 *
 * @category Aggregation Builder
 */
type AggregationTimedOutEvent = ConnectionScopedEvent<{
  name: 'Aggregation Timed Out';
  payload: {
    /**
     * The max_time_ms setting of the aggregation timed out.
     */
    max_time_ms: number | null;
  };
}>;

/**
 * This event is fired when user saves aggregation pipeline as a view
 *
 * @category Aggregation Builder
 */
type AggregationSavedAsViewEvent = ConnectionScopedEvent<{
  name: 'Aggregation Saved As View';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages: number;
  };
}>;

/**
 * This event is fired when user clicks to expand focus mode.
 *
 * @category Aggregation Builder
 */
type FocusModeOpenedEvent = ConnectionScopedEvent<{
  name: 'Focus Mode Opened';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages: number;
  };
}>;

/**
 * This event is fired when user clicks to minimize focus mode.
 *
 * @category Aggregation Builder
 */
type FocusModeClosedEvent = ConnectionScopedEvent<{
  name: 'Focus Mode Closed';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages: number;

    /**
     * Time elapsed between the focus mode has been opened and then closed
     * (in milliseconds).
     */
    duration: number;
  };
}>;

/**
 * This event is fired when user changes editor type.
 *
 * @category Aggregation Builder
 */
type EditorTypeChangedEvent = ConnectionScopedEvent<{
  name: 'Editor Type Changed';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages: number;

    /**
     * The new type of view that editor was changed to.
     */
    editor_view_type: 'stage' | 'text' | 'focus';
  };
}>;

/**
 * This event is fired when users saves a completed use case form, adding
 * the stage to their pipeline.
 *
 * @category Aggregation Builder
 */
type AggregationUseCaseSavedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Use Case Saved';
  payload: {
    /**
     * The name of the stage the use case refers to.
     */
    stage_name: string | null;
  };
}>;

/**
 * This event is fired when user saves aggregation pipeline.
 *
 * @category Aggregation Builder
 */
type AggregationSavedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Saved';
  payload: {
    /**
     * A unique id for the aggregation object being saved.
     */
    id: string;

    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages?: number;

    /**
     * The type of editor view from which the aggregation is being saved.
     */
    editor_view_type: 'stage' | 'text' | 'focus';
  };
}>;

/**
 * This event is fired when user opens a previously saved aggregation pipeline.
 *
 * @category Aggregation Builder
 */
type AggregationOpenedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Opened';
  payload: {
    /**
     * A unique id for the aggregation object being opened.
     */
    id?: string;

    /**
     * The type of editor view from which the aggregation is being opened.
     */
    editor_view_type?: 'stage' | 'text' | 'focus';

    /**
     * The screen from which the aggregation is being opened.
     */
    screen?: 'my_queries' | 'aggregations';
  };
}>;

/**
 * This event is fired when user deletes a previously saved aggregation pipeline.
 *
 * @category Aggregation Builder
 */
type AggregationDeletedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Deleted';
  payload: {
    /**
     * A unique id for the aggregation object being deleted.
     */
    id?: string;

    /**
     * The type of editor view from which the aggregation has been deleted.
     */
    editor_view_type?: 'stage' | 'text' | 'focus';

    /**
     * The screen from which the aggregation has been deleted.
     */
    screen?: 'my_queries' | 'aggregations';
  };
}>;

/**
 * This event is fired when user clicks the aggregation side panel button.
 *
 * @category Aggregation Builder
 */
type AggregationSidePanelOpenedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Side Panel Opened';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages: number;
  };
}>;

/**
 * This event is fired when user updates a collection view they had opened in the agg
 * builder.
 *
 * @category Aggregation Builder
 */
type ViewUpdatedEvent = ConnectionScopedEvent<{
  name: 'View Updated';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages: number;

    /**
     * The type of editor view from which the view has been updated.
     */
    editor_view_type: 'stage' | 'text' | 'focus';
  };
}>;

/**
 * This event is fired when user runs the explain plan for an aggregation.
 *
 * @category Aggregation Builder
 */
type AggregationExplainedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Explained';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages: number;

    /**
     * Wether the explain reports that an index was used by the query.
     */
    index_used: boolean;
  };
}>;

/**
 * This event is fired when user opens the export to language dialog.
 *
 * @category Aggregation Builder
 */
type AggregationExportOpenedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Export Opened';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages?: undefined | number;
  };
}>;

/**
 * This event is fired when user copies to clipboard the aggregation to export.
 *
 * @category Aggregation Builder
 */
type AggregationExportedEvent = ConnectionScopedEvent<{
  name: 'Aggregation Exported';
  payload: {
    /**
     * The number of stages present in the aggregation at the moment when
     * the even has been fired.
     */
    num_stages?: undefined | number;

    /**
     * The language to which the query has been exported.
     */
    language?:
      | 'java'
      | 'javascript'
      | 'csharp'
      | 'python'
      | 'ruby'
      | 'go'
      | 'rust'
      | 'php';

    /**
     * Indicates that the query was exported including import statements.
     */
    with_import_statements?: boolean;

    /**
     * Indicates that the query was exported including driver syntax.
     */
    with_drivers_syntax?: boolean;

    /**
     * Indicates that the query was exported using builder syntax.
     */
    with_builders?: boolean;
  };
}>;

/**
 * This event is fired when user copied the pipeline to clipboard.
 *
 * @category Aggregation Builder
 */
type AggregationCopiedEvent = CommonEvent<{
  name: 'Aggregation Copied';
  payload: {
    /**
     * A unique id for the aggregation object being copied.
     */
    id: string;

    /**
     * The screen from which the aggregation has been copied.
     */
    screen: 'my-queries';
  };
}>;

/**
 * This event is fired when the shell is open
 *
 * @category Shell
 */
type OpenShellEvent = ConnectionScopedEvent<{
  name: 'Open Shell';
  payload: { entrypoint?: string };
}>;

/**
 * This is a group of events forwarded from the embedded shell.
 * Every event from the shell is forwarded adding the "Shell " prefix to the original
 * event name.
 *
 * Note: each forwarded event is exposing a different set of properties in
 * addition to the `mongosh_version` and `session_id`. Refer to the mongosh
 * tracking plan for details about single events.
 *
 * @category Shell
 */
type ShellEvent = ConnectionScopedEvent<{
  name: `Shell ${string}`;
  payload: {
    /**
     * The version of the embedded mongosh package.
     */
    mongosh_version: string;

    /**
     * The shell session_id.
     */
    session_id: string;
  };
}>;

/**
 * This event is fired when an active connection is disconnected.
 *
 * @category Connection
 */
type ConnectionDisconnectedEvent = ConnectionScopedEvent<{
  name: 'Connection Disconnected';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a new connection is saved.
 *
 * @category Connection
 */
type ConnectionCreatedEvent = ConnectionScopedEvent<{
  name: 'Connection Created';
  payload: {
    /**
     * The favorite color for the connection created.
     */
    color?: string;

    /**
     * The number of active (connected or connecting) saved connections, after the creation.
     */
    num_active_connections: number;

    /**
     * The number of inactive saved connections, after the creation.
     */
    num_inactive_connections: number;
  };
}>;

/**
 * This event is fired when a connection is removed.
 *
 * @category Connection
 */
type ConnectionRemovedEvent = ConnectionScopedEvent<{
  name: 'Connection Removed';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when users attempts to connect to a server/cluster.
 *
 * @category Connection
 */
type ConnectionAttemptEvent = ConnectionScopedEvent<{
  name: 'Connection Attempt';
  payload: {
    /**
     * Specifies if the connection is a favorite.
     */
    is_favorite: boolean;
    /**
     * Specifies if the connection is a newly created connection.
     */
    is_new: boolean;
  };
}>;

export type ExtraConnectionData = {
  /**
   * Desktop only. The authentication type used in the connection.
   */
  auth_type?: string;

  /**
   * Desktop only. The type of tunneling used in the connection.
   */
  tunnel?: string;

  /**
   * Desktop only. Specifies if SRV is used in the connection.
   */
  is_srv?: boolean;

  /**
   * Desktop only. Specifies if the connection is targeting localhost.
   */
  is_localhost?: boolean;

  /**
   * Desktop only. Specifies if the connection URL is an Atlas URL.
   */
  is_atlas_url?: boolean;

  /**
   * Desktop only. Specifies if the connection URL is a DigitalOcean URL.
   */
  is_do_url?: boolean;

  /**
   * Desktop only. Specifies if the connection is in a public cloud.
   */
  is_public_cloud?: boolean;

  /**
   * The name of the public cloud provider, if applicable.
   */
  public_cloud_name?: string;

  /**
   * Specifies if Client-Side Field Level Encryption (CSFLE) is used.
   */
  is_csfle?: boolean;

  /**
   * Specifies if CSFLE schema is present.
   */
  has_csfle_schema?: boolean;

  /**
   * Specifies the number of AWS KMS providers used.
   */
  count_kms_aws?: number;

  /**
   * Specifies the number of GCP KMS providers used.
   */
  count_kms_gcp?: number;

  /**
   * Specifies the number of KMIP KMS providers used.
   */
  count_kms_kmip?: number;

  /**
   * Specifies the number of Local KMS providers used.
   */
  count_kms_local?: number;

  /**
   * Specifies the number of Azure KMS providers used.
   */
  count_kms_azure?: number;
};

/**
 * This event is fired when user successfully connects to a new server/cluster.
 *
 * @category Connection
 */
type NewConnectionEvent = ConnectionScopedEvent<{
  name: 'New Connection';
  payload: {
    /**
     * Specifies if the connection is targeting an Atlas cluster.
     */
    is_atlas: boolean;

    /**
     * The first resolved SRV hostname in case the connection is targeting an Atlas cluster.
     */
    atlas_hostname: string | null;

    /**
     * Specifies that the connection is targeting an Atlas local deployment.
     */
    is_local_atlas: boolean;

    /**
     * Specifies that the connection is targeting an Atlas Data Federation deployment.
     */
    is_dataLake: boolean;

    /**
     * Specifies that the connection is targeting an Atlas Enterprise deployment.
     */
    is_enterprise: boolean;

    /**
     * Specifies if the connection is targeting a genuine MongoDB deployment.
     */
    is_genuine: boolean;

    /**
     * The advertised server name, in case of non-genuine deployment.
     */
    non_genuine_server_name: string;

    /**
     * The version of the connected server.
     */
    server_version: string;

    /**
     * The host architecture of the connected server.
     */
    server_arch?: string;

    /**
     * The OS family of the connected server.
     */
    server_os_family?: string;

    /**
     * The type of connected topology.
     */
    topology_type: string;

    /**
     * The number of saved active connections (doesn't include new connections
     * that are not yet fully saved, like the ones created with the "New
     * Connection" button)
     */
    num_active_connections: number;

    /**
     * The number of inactive connections.
     */
    num_inactive_connections: number;

    /**
     * The user's preferred language, as reported by the browser or Electron
     * runtime (e.g. "en-US", "fr", "zh-CN").
     */
    user_language: string;

    /**
     * The user's ordered language preferences, as
     * reported by navigator.languages (e.g. ['en-US', 'en', 'fr']).
     */
    user_languages: string[];
  } & ExtraConnectionData;
}>;

/**
 * This event is fired when a connection attempt fails.
 *
 * @category Connection
 */
type ConnectionFailedEvent = ConnectionScopedEvent<{
  name: 'Connection Failed';
  payload: {
    /**
     * The error code (if available).
     */
    error_code: string | number | undefined;

    /**
     * The error name.
     */
    error_name: string;

    /**
     * The error codes (or code names) from the error's cause chain.
     * The driver and the OIDC library we use are two places that use cause chains.
     */
    error_code_cause_chain: (string | number)[] | undefined;
  } & ExtraConnectionData;
}>;

/**
 * This event is fired when connections export initiated from either UI or CLI.
 *
 * @category Connection
 */
type ConnectionExportedEvent = CommonEvent<{
  name: 'Connection Exported';
  payload: {
    /**
     * Number of connections exported.
     */
    count: number;
  };
}>;

/**
 * This event is fired when connections import initiated from either UI or CLI.
 *
 * @category Connection
 */
type ConnectionImportedEvent = CommonEvent<{
  name: 'Connection Imported';
  payload: {
    /**
     * Number of connections imported.
     */
    count: number;
  };
}>;

/**
 * This event is fired when the user collapses all connections in the sidebar.
 *
 * @category Sidebar
 */
type SidebarConnectionsCollapsedAllEvent = CommonEvent<{
  name: 'Sidebar Connections Collapsed All';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when the user toggles the 'active connections only' filter in the sidebar.
 *
 * @category Sidebar
 */
type SidebarConnectionsActiveConnectionsFilterEvent = CommonEvent<{
  name: 'Sidebar Connections Active Connections Filter Toggled';
  payload: {
    active_only: boolean;
  };
}>;

type FolderCreationEntrypoint =
  | 'connection_context_menu'
  | 'connection_actions'
  | 'connection_form'
  | 'sidebar_icon';
// TODO(COMPASS-11306): Fire FolderCreationFormOpenedEvent and FolderCreationFormCancelledEvent when appropriate.
/**
 * This event is fired when the creation of a new folder is started.
 *
 * @category ConnectionFolder
 */
type FolderCreationFormOpenedEvent = CommonEvent<{
  name: 'Folder Creation Form Opened';
  payload: {
    source: FolderCreationEntrypoint;
  };
}>;

/**
 * This event is fired when the creation of a new folder is cancelled.
 *
 * @category ConnectionFolder
 */
type FolderCreationFormCancelledEvent = CommonEvent<{
  name: 'Folder Creation Form Cancelled';
  payload: {
    source: FolderCreationEntrypoint;
  };
}>;

/**
 * This event is fired when a new folder is created.
 *
 * @category ConnectionFolder
 */
type FolderCreatedEvent = CommonEvent<{
  name: 'Folder Created';
  payload: {
    num_folders_after: number;
    source: FolderCreationEntrypoint;
  };
}>;

/**
 * This event is fired when a new folder is deleted.
 *
 * @category ConnectionFolder
 */
type FolderDeletedEvent = CommonEvent<{
  name: 'Folder Deleted';
  payload: {
    num_folders_after: number;
    connections_moved: number;
  };
}>;

/**
 * This event is fired when a folder is renamed.
 *
 * @category ConnectionFolder
 */
type FolderRenamedEvent = CommonEvent<{
  name: 'Folder Renamed';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a color is assigned to a folder (or cleared).
 *
 * @category ConnectionFolder
 */
type FolderColorAssignedEvent = CommonEvent<{
  name: 'Folder Color Assigned';
  payload: {
    applied_to_connections: boolean;
  };
}>;

/**
 * This event is fired when a connection is moved to a folder.
 *
 * @category ConnectionFolder
 */
type ConnectionsFolderChangeEvent = CommonEvent<{
  name: 'Connections Folder Change';
  payload: {
    source:
      | 'connection_context_menu'
      | 'connection_actions'
      | 'drag_and_drop'
      | 'connection_form'
      | 'create_folder_form'
      | 'manage_connections_form';
    from: 'folder' | 'uncategorized' | 'mixed';
    to: 'folder' | 'uncategorized';
    num_moved: number;
    num_connections_in_folders: number;
    num_connections_uncategorized: number;
    max_connections_in_folders: number;
  };
}>;

/**
 * This event is fired when user copies a document to the clipboard.
 *
 * @category Documents
 */
type DocumentCopiedEvent = ConnectionScopedEvent<{
  name: 'Document Copied';
  payload: {
    /**
     * The view used to copy the document.
     */
    mode: 'list' | 'json' | 'table';
    /**
     * The format used to copy the document.
     */
    format: 'ejson' | 'shell-syntax';
  };
}>;

/**
 * This event is fired when user deletes a document.
 *
 * @category Documents
 */
type DocumentDeletedEvent = ConnectionScopedEvent<{
  name: 'Document Deleted';
  payload: {
    /**
     * The view used to delete the document.
     */
    mode: 'list' | 'json' | 'table';
  };
}>;

/**
 * This event is fired when user updates a document
 *
 * @category Documents
 */
type DocumentUpdatedEvent = ConnectionScopedEvent<{
  name: 'Document Updated';
  payload: {
    /**
     * The view used to update the document.
     */
    mode: 'list' | 'json' | 'table';
  };
}>;

/**
 * This event is fired when user clones a document.
 *
 * @category Documents
 */
type DocumentClonedEvent = ConnectionScopedEvent<{
  name: 'Document Cloned';
  payload: {
    /**
     * The view used to clone the document.
     */
    mode: 'list' | 'json' | 'table';
  };
}>;

/**
 * This event is fired when user adds a field to a document, either at the
 * top level or nested inside an array/document.
 *
 * @category Documents
 */
type DocumentFieldAddedEvent = ConnectionScopedEvent<{
  name: 'Document Field Added';
  payload: {
    /**
     * Whether the field was added to the top level of the document or
     * inside an array or document.
     */
    added_to: 'top_level' | 'array' | 'document';

    /**
     * The view in which the field was added.
     */
    mode: 'list' | 'table' | 'insert';
  };
}>;

/**
 * This event is fired when user removes a field from a document.
 *
 * @category Documents
 */
type DocumentFieldRemovedEvent = ConnectionScopedEvent<{
  name: 'Document Field Removed';
  payload: {
    /**
     * The BSON type of the removed field.
     */
    type: string;

    /**
     * The view in which the field was removed.
     */
    mode: 'list' | 'table' | 'insert';
  };
}>;

/**
 * This event is fired when user cancels editing of a document.
 *
 * @category Documents
 */
type DocumentUpdateCancelledEvent = ConnectionScopedEvent<{
  name: 'Document Update Cancelled';
  payload: {
    /**
     * The view used to edit the document.
     */
    mode: 'list' | 'json' | 'table';
  };
}>;

/**
 * This event is fired when user inserts documents.
 *
 * @category Documents
 */
type DocumentInsertedEvent = ConnectionScopedEvent<{
  name: 'Document Inserted';
  payload: {
    /**
     * The view used to insert documents.
     */
    mode?: string;

    /**
     * Specifies if the user inserted multiple documents.
     */
    multiple?: boolean;
  };
}>;

/**
 * This event is fired when user cancels the insert document dialog without
 * inserting.
 *
 * @category Documents
 */
type DocumentInsertCancelledEvent = ConnectionScopedEvent<{
  name: 'Document Insert Cancelled';
  payload: {
    /**
     * The view used in the insert document dialog.
     */
    mode: 'json' | 'shell' | 'field-by-field';
  };
}>;

/**
 * This event is fired when user fails to insert a document.
 *
 * @category Documents
 */
type DocumentInsertFailedEvent = ConnectionScopedEvent<{
  name: 'Document Insert Failed';
  payload: {
    /**
     * The view used in the insert document dialog.
     */
    mode: 'json' | 'shell' | 'field-by-field';

    /**
     * Specifies if the user attempted to insert multiple documents.
     */
    multiple?: boolean;
  };
}>;

/**
 * This event is fired when user switches between the List, JSON, and Table
 * document views in the CRUD toolbar.
 *
 * @category Documents
 */
type DocumentViewChangedEvent = ConnectionScopedEvent<{
  name: 'Document View Changed';
  payload: {
    /**
     * The view that was switched to.
     */
    view: 'list' | 'json' | 'table';
  };
}>;

/**
 * This event is fired when a user converts Extended JSON to shell syntax from
 * the banner in the insert document dialog.
 *
 * @category Documents
 */
type ExtendedJSONConversionAttemptedEvent = ConnectionScopedEvent<{
  name: 'Extended JSON Conversion Attempted';
  payload: {
    /**
     * The conversion attempt result.
     */
    success: boolean;
  };
}>;

/**
 * This event is fired when user explains a query.
 *
 * @category Explain
 */
type ExplainPlanExecutedEvent = ConnectionScopedEvent<{
  name: 'Explain Plan Executed';
  payload: {
    /**
     * Specifies if a filter was set.
     */
    with_filter: boolean;

    /**
     * Specifies if the explain reports that an index was used by the query.
     */
    index_used: boolean;
  };
}>;

/**
 * This event is fired when a user opens the bulk update modal.
 *
 * @category Bulk Operations
 */
type BulkUpdateOpenedEvent = ConnectionScopedEvent<{
  name: 'Bulk Update Opened';
  payload: {
    /**
     * Specifies if update preview was supported (the update preview runs inside a transaction.)
     */
    isUpdatePreviewSupported: boolean;
  };
}>;

/**
 * This event is fired when a user runs a bulk update operation.
 *
 * @category Bulk Operations
 */
type BulkUpdateExecutedEvent = ConnectionScopedEvent<{
  name: 'Bulk Update Executed';
  payload: {
    /**
     * Specifies if update preview was supported (the update preview runs inside a transaction.)
     */
    isUpdatePreviewSupported: boolean;
    /** Specifies if a filter was set in the query */
    has_filter: boolean;
  };
}>;

/**
 * This event is fired when a user opens the bulk delete modal.
 *
 * @category Bulk Operations
 */
type BulkDeleteOpenedEvent = ConnectionScopedEvent<{
  name: 'Bulk Delete Opened';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a user runs a bulk delete operation.
 *
 * @category Bulk Operations
 */
type BulkDeleteExecutedEvent = ConnectionScopedEvent<{
  name: 'Bulk Delete Executed';
  payload: {
    /** Specifies if a filter was set in the query */
    has_filter: boolean;
  };
}>;

/**
 * This event is fired when a user runs a bulk update operation is added to
 * favorites.
 *
 * @category Bulk Operations
 */
type BulkUpdateFavoritedEvent = ConnectionScopedEvent<{
  name: 'Bulk Update Favorited';
  payload: { isUpdatePreviewSupported: boolean };
}>;

/**
 * NOTE: NOT IMPLEMENTED YET.
 * This event is fired when the export to language dialog is open for an update operation.
 * TODO: https://jira.mongodb.org/browse/COMPASS-7334
 *
 * @category Bulk Operations
 */
type UpdateExportOpenedEvent = ConnectionScopedEvent<{
  name: 'Update Export Opened';
  payload: Record<string, never>;
}>;

/**
 * NOTE: NOT IMPLEMENTED YET.
 * This event is fired when the export to language dialog is open for a delete operation.
 * TODO: https://jira.mongodb.org/browse/COMPASS-7334
 *
 * @category Bulk Operations
 */
type DeleteExportOpenedEvent = ConnectionScopedEvent<{
  name: 'Delete Export Opened';
  payload: Record<string, never>;
}>;

/**
 * NOTE: NOT IMPLEMENTED YET.
 * This event is fired when user copies to clipboard the update query to export
 * TODO: https://jira.mongodb.org/browse/COMPASS-7334
 *
 * @category Bulk Operations
 */
type UpdateExportedEvent = ConnectionScopedEvent<{
  name: 'Update Exported';
  payload: {
    language?:
      | 'java'
      | 'javascript'
      | 'csharp'
      | 'python'
      | 'ruby'
      | 'go'
      | 'rust'
      | 'php';
    with_import_statements?: boolean;
    with_drivers_syntax?: boolean;
    with_builders?: boolean;
  };
}>;

/**
 * NOTE: NOT IMPLEMENTED YET.
 * This event is fired when user copies to clipboard the delete query to export
 * TODO: https://jira.mongodb.org/browse/COMPASS-7334
 *
 * @category Bulk Operations
 */
type DeleteExportedEvent = ConnectionScopedEvent<{
  name: 'Delete Exported';
  payload: {
    language?:
      | 'java'
      | 'javascript'
      | 'csharp'
      | 'python'
      | 'ruby'
      | 'go'
      | 'rust'
      | 'php';
    with_import_statements?: boolean;
    with_drivers_syntax?: boolean;
    with_builders?: boolean;
  };
}>;

/**
 * This event is fired when user opens the export dialog.
 *
 * @category Import/Export
 */
type ExportOpenedEvent = ConnectionScopedEvent<{
  name: 'Export Opened';
  payload: {
    /**
     * The type of query for which the export has been open. (query = find query).
     */
    type: 'aggregation' | 'query';

    /**
     * The trigger location for the export.
     */
    origin: 'menu' | 'crud-toolbar' | 'empty-state' | 'aggregations-toolbar';
  };
}>;

/**
 * This event is fired when a data export completes.
 *
 * @category Import/Export
 */
type ExportCompletedEvent = ConnectionScopedEvent<{
  name: 'Export Completed';
  payload: {
    /**
     * The type of query for the completed export. (query = find query).
     */
    type: 'aggregation' | 'query';

    /**
     * Indicates whether the export was for all documents in the collection.
     */
    all_docs?: boolean;

    /**
     * Indicates whether the export query included a projection (a subset of fields).
     */
    has_projection?: boolean;

    /**
     * Specifies whether all fields were exported or only selected fields.
     */
    field_option?: 'all-fields' | 'select-fields';

    /**
     * The file type of the exported data, either CSV or JSON.
     */
    file_type: 'csv' | 'json';

    /**
     * Specifies the format of the JSON file if the file_type is 'json'.
     */
    json_format?: 'default' | 'relaxed' | 'canonical';

    /**
     * For exports with field selection, this is the number of fields that were present
     * in the list of available fields and that were selected for export.
     */
    field_count?: number;

    /**
     * For exports with field selection, this is the number of fields that has been added
     * manually by the user.
     */
    fields_added_count?: number;

    /**
     * For exports with field selection, this is the number of fields that were present
     * in the list of available fields, but that were not selected for export.
     */
    fields_not_selected_count?: number;

    /**
     * The total number of documents exported.
     */
    number_of_docs?: number;

    /**
     * Indicates whether the export operation was successful.
     */
    success: boolean;

    /**
     * Indicates whether the export operation was stopped before completion.
     */
    stopped: boolean;

    /**
     * The duration of the export operation in milliseconds.
     */
    duration: number;
  };
}>;

/**
 * This event is fired when a data import completes.
 *
 * @category Import/Export
 */
type ImportCompletedEvent = ConnectionScopedEvent<{
  name: 'Import Completed';
  payload: {
    /**
     * The duration of the import operation in milliseconds.
     */
    duration?: number;

    /**
     * The delimiter used in the imported file. It could be a comma, tab,
     * semicolon, or space.
     * This field is optional and only applicable if the file_type is 'csv'.
     */
    delimiter?: ',' | '\t' | ';' | ' ';

    /**
     * The newline character(s) used in the imported file.
     */
    newline?: '\r\n' | '\n';

    /**
     * The type of the imported file, such as CSV or JSON.
     */
    file_type?: '' | 'csv' | 'json';

    /**
     * Indicates whether all fields in the documents were included in the import.
     * If true, all fields in each document were imported; if false, only
     * selected fields were imported.
     */
    all_fields?: boolean;

    /**
     * Indicates whether the "Stop on Error" option was selected during the import.
     * If true, the import process stops upon encountering an error.
     */
    stop_on_error_selected?: boolean;

    /**
     * The total number of documents imported.
     */
    number_of_docs?: number;

    /**
     * Indicates whether the import operation was successful.
     */
    success?: boolean;

    /**
     * Indicates whether the import operation was aborted before completion.
     */
    aborted?: boolean;

    /**
     * Indicates whether empty strings in the imported file were ignored.
     * If true, fields with empty strings were not included in the imported documents.
     */
    ignore_empty_strings?: boolean;
  };
}>;

/**
 * This event is fired when a user clicks the link to open the error log after
 * receiving import errors.
 *
 * @category Import/Export
 */
type ImportErrorLogOpenedEvent = ConnectionScopedEvent<{
  name: 'Import Error Log Opened';
  payload: {
    /**
     * Number of import errors present in the log.
     */
    errorCount: number;
  };
}>;

/**
 * This event is fired when user opens the import dialog.
 *
 * @category Import/Export
 */
type ImportOpenedEvent = ConnectionScopedEvent<{
  name: 'Import Opened';
  payload: {
    /**
     * The trigger location for the import.
     */
    origin: 'menu' | 'crud-toolbar' | 'empty-state';
  };
}>;

/**
 * This event is fired when user opens create index dialog.
 *
 * @category Indexes
 */
type IndexCreateOpenedEvent = ConnectionScopedEvent<{
  name: 'Index Create Opened';
  payload: {
    /**
     * Specifies if the index creation dialog open is for an Atlas Search index.
     */
    atlas_search?: boolean;
  };
}>;

type CreateIndexEventPayload = {
  /**
   * Indicates whether the index is unique.
   */
  unique?: boolean;

  /**
   * Specifies the time-to-live (TTL) setting for the index.
   */
  ttl?: boolean;

  /**
   * Indicates whether the index is a columnstore index.
   */
  columnstore_index?: boolean;

  /**
   * Indicates if the index has a columnstore projection.
   */
  has_columnstore_projection?: boolean;

  /**
   * Indicates if the index has a partial filter expression.
   */
  has_partial_filter_expression?: boolean;

  /**
   * Indicates if the index includes a wildcard projection.
   */
  has_wildcard_projection?: boolean;

  /**
   * Specifies if the index uses a custom collation.
   */
  custom_collation?: boolean;

  /**
   * Indicates whether the index is a geospatial index.
   */
  geo?: boolean;

  /**
   * Indicates whether the index is an Atlas Search index.
   */
  atlas_search?: boolean;

  /**
   * Specifies the type of the index.
   */
  type?: string;
};

/**
 * This event is fired when user creates an index.
 *
 * @category Indexes
 */
type IndexCreatedEvent = ConnectionScopedEvent<{
  name: 'Index Created';
  payload: CreateIndexEventPayload;
}>;

/**
 * This event is fired when user creates an index and it fails.
 *
 * @category Indexes
 */
type IndexCreateFailedEvent = ConnectionScopedEvent<{
  name: 'Index Create Failed';
  payload: CreateIndexEventPayload;
}>;

/**
 * This event is fired when user updates an index.
 *
 * @category Indexes
 */
type IndexEditedEvent = ConnectionScopedEvent<{
  name: 'Index Edited';
  payload: {
    /**
     * Indicates whether the index is an Atlas Search index.
     */
    atlas_search: boolean;
  };
}>;

/**
 * This event is fired when user drops an index.
 *
 * @category Indexes
 */
type IndexDroppedEvent = ConnectionScopedEvent<{
  name: 'Index Dropped';
  payload: {
    /**
     * Indicates whether the index is an Atlas Search index.
     */
    atlas_search?: boolean;
  };
}>;

/**
 * This event is fired when user opens a drawer section. Either by switching
 * to it via the drawer toolbar or by opening the drawer and the first tab is
 * this drawer section.
 *
 * @category Drawer
 */
type DrawerSectionOpenedEvent = CommonEvent<{
  name: 'Drawer Section Opened';
  payload: {
    sectionId: string;
  };
}>;

/**
 * This event is fired when user closes a drawer section. Either by switching
 * to another tab via the drawer toolbar or by closing the drawer when the
 * active tab is this drawer section.
 *
 * @category Drawer
 */
type DrawerSectionClosedEvent = CommonEvent<{
  name: 'Drawer Section Closed';
  payload: {
    sectionId: string;
  };
}>;

/**
 * This event is fired when user enters a prompt in the assistant chat
 * and hits "enter".
 *
 * @category Assistant
 */
type AssistantPromptSubmittedEvent = ConnectionScopedEvent<{
  name: 'Assistant Prompt Submitted';
  payload: {
    /**
     * Identifies the assistant conversation the event belongs to. It is
     * regenerated when the chat is cleared.
     */
    thread_id?: string;
    user_input_length?: number;
    request_id?: string;
  };
}>;

/**
 * This event is fired when a user clicks one of the suggested prompts shown in
 * an empty assistant chat.
 *
 * @category Assistant
 */
type AssistantSuggestedPromptSelectedEvent = CommonEvent<{
  name: 'Assistant Suggested Prompt Selected';
  payload: {
    /**
     * Stable identifier of the suggested prompt, independent of its text.
     */
    suggested_prompt_id: string;

    /**
     * Identifies the assistant conversation the event belongs to. It is
     * regenerated when the chat is cleared.
     */
    thread_id?: string;
  };
}>;

/**
 * This event is fired when a user uses an assistant entry point.
 *
 * @category Assistant
 */
type AssistantEntryPointUsedEvent = ConnectionScopedEvent<{
  name: 'Assistant Entry Point Used';
  payload: {
    /**
     * Identifies the assistant conversation the event belongs to. It is
     * regenerated when the chat is cleared.
     */
    thread_id?: string;
    source:
      | 'explain plan'
      | 'performance insights'
      | 'connection error'
      | 'follow-up prompt'
      | 'analyze output'
      | 'search stage error'
      | 'search stage diagnose';
    request_id?: string;
  };
}>;

/**
 * This event is fired when a user submits feedback for the assistant.
 *
 * @category Assistant
 */
type AssistantFeedbackSubmittedEvent = ConnectionScopedEvent<{
  name: 'Assistant Feedback Submitted';
  payload: {
    /**
     * Identifies the assistant conversation the event belongs to. It is
     * regenerated when the chat is cleared.
     */
    thread_id?: string;
    feedback: 'positive' | 'negative';
    text: string | undefined;
    request_id?: string;
    source: AssistantEntryPointUsedEvent['payload']['source'] | 'chat response';
    skills_used?: string[];
  };
}>;

/**
 * This event is fired when a user confirms a confirmation message in the assistant chat.
 *
 * @category Assistant
 */
type AssistantConfirmationSubmittedEvent = ConnectionScopedEvent<{
  name: 'Assistant Confirmation Submitted';
  payload: {
    /**
     * Identifies the assistant conversation the event belongs to. It is
     * regenerated when the chat is cleared.
     */
    thread_id?: string;
    status: 'confirmed' | 'rejected';
    source: AssistantEntryPointUsedEvent['payload']['source'] | 'chat response';
    request_id?: string;
  };
}>;

/**
 * This event is fired when the AI response is generated.
 *
 * @category Assistant
 */
type AssistantResponseGeneratedEvent = ConnectionScopedEvent<{
  name: 'Assistant Response Generated';
  payload: {
    /**
     * Identifies the assistant conversation the event belongs to. It is
     * regenerated when the chat is cleared.
     */
    thread_id?: string;
    request_id?: string;
  };
}>;

/**
 * This event is fired when the AI response encounters an error.
 *
 * @category Assistant
 */
type AssistantResponseFailedEvent = ConnectionScopedEvent<{
  name: 'Assistant Response Failed';
  payload: {
    /**
     * Identifies the assistant conversation the event belongs to. It is
     * regenerated when the chat is cleared.
     */
    thread_id?: string;
    error_name?: string;
    request_id?: string;
  };
}>;

/**
 * This event is fired when the AI fails due to any error.
 *
 * @category Assistant
 */
type AssistantFailedEvent = CommonEvent<{
  name: 'Assistant Failed';
  payload: {
    error_name?: string;
  };
}>;

/*
 * This event is fired when a tool call was either approved or rejected by the
 * user.
 *
 * @category Assistant
 */
type AssistantToolCallApprovalEvent = ConnectionScopedEvent<{
  name: 'Assistant Tool Call Approval';
  payload: {
    /**
     * Identifies the assistant conversation the event belongs to. It is
     * regenerated when the chat is cleared.
     */
    thread_id?: string;
    type: string;
    approved: boolean;
    approval_id: string;
    request_id?: string;
  };
}>;

/**
 * This event is fired when the Atlas connection troubleshooting has completed.
 *
 * @category Assistant
 */
type AtlasConnectionErrorTroubleshootingSuccessEvent = CommonEvent<{
  name: 'Atlas Connection Troubleshooting Success';
  payload: {
    /**
     * The state of the cluster the user tried to connect to, as reported by
     * Atlas, or `Unknown` when the cluster could not be found.
     */
    cluster_state: string;
    /**
     * Whether we could confirm that the user's IP address is allowed by the
     * project's IP access list.
     */
    ip_access_status?: string;
    duration: number;
  };
}>;

/**
 * This event is fired when the Atlas connection troubleshooting has failed.
 *
 * @category Assistant
 */
type AtlasConnectionErrorTroubleshootingFailedEvent = CommonEvent<{
  name: 'Atlas Connection Troubleshooting Failed';
  payload: {
    error_name: string;
    error_code: string;
  };
}>;

/**
 * This event is fired when a user submits feedback for a query generation.
 *
 * @category Gen AI
 */
type AiQueryFeedbackEvent = ConnectionScopedEvent<{
  name: 'AI Query Feedback';
  payload: {
    feedback: 'positive' | 'negative';
    text: string;
    request_id: string | null;
  };
}>;

/**
 * This event is fired when a query generation request fails with an error.
 *
 * @category Gen AI
 */
type AiResponseFailedEvent = ConnectionScopedEvent<{
  name: 'AI Response Failed';
  payload: {
    /**
     * The type of view used to generate the query.
     */
    editor_view_type: 'text' | 'stages' | 'find';
    error_code?: string;
    status_code?: number;
    error_name?: string;
    request_id?: string;
  };
}>;

/**
 * This event is fired when user enters a prompt in the generative AI textbox
 * and hits "enter".
 *
 * @category Gen AI
 */
type AiPromptSubmittedEvent = ConnectionScopedEvent<{
  name: 'AI Prompt Submitted';
  payload: {
    /**
     * The type of view used to generate the query.
     */
    editor_view_type: 'text' | 'stages' | 'find';
    user_input_length?: number;
    request_id?: string;
    has_sample_documents?: boolean;
  };
}>;

/**
 * This event is fired when AI query or aggregation generated and successfully
 * rendered in the UI.
 *
 * @category Gen AI
 */
type AiResponseGeneratedEvent = ConnectionScopedEvent<{
  name: 'AI Response Generated';
  payload: {
    /**
     * The type of view used to generate the query.
     */
    editor_view_type: 'text' | 'stages' | 'find';
    syntax_errors?: boolean;
    query_shape?: (string | null)[];
    request_id?: string;
  };
}>;

/**
 * This event is fired when the AI Opt-In Modal is shown to the user.
 *
 * @category Gen AI
 */
type AiOptInModalShownEvent = CommonEvent<{
  name: 'AI Opt In Modal Shown';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when the AI Opt-In Modal is dismissed by the user.
 *
 * @category Gen AI
 */
type AiOptInModalDismissedEvent = CommonEvent<{
  name: 'AI Opt In Modal Dismissed';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a user clicks the Generate Query / Aggregation entry point.
 *
 * @category Gen AI
 */
type AiGenerateQueryClickedEvent = CommonEvent<{
  name: 'AI Generate Query Clicked';
  payload: {
    /**
     * The type of query being generated.
     */
    type: 'aggregation' | 'query';
  };
}>;

/**
 * This event is fired when a user closes the Generate Query / Aggregation
 * panel, whether via the close button, Escape, or by cancelling a request.
 *
 * @category Gen AI
 */
type AiGenerateQueryClosedEvent = CommonEvent<{
  name: 'AI Generate Query Closed';
  payload: {
    /**
     * The type of query that was being generated.
     */
    type: 'aggregation' | 'query';
  };
}>;

/**
 * This event is fired when a user submits feedback for a pipeline generation.
 *
 * @category Gen AI
 */
type PipelineAiFeedbackEvent = ConnectionScopedEvent<{
  name: 'PipelineAI Feedback';
  payload: {
    /**
     * Wether the feedback was positive or negative.
     */
    feedback: 'positive' | 'negative';

    /**
     * The id of the request related to this feedback. Useful to correlate
     * feedback to potential error lines in the logs.
     */
    request_id: string | null;

    /**
     * The feedback comment left by the user.
     */
    text: string;
  };
}>;

/**
 * This event is fired when user filters queries using db / coll filter.
 *
 * @category My Queries
 */
type MyQueriesFilterEvent = CommonEvent<{
  name: 'My Queries Filter';
  payload: {
    /**
     * The filter that was changed.
     */
    type?: 'database' | 'collection';
  };
}>;

/**
 * This event is fired when user sorts items in the list using one of the
 * sort options.
 *
 * @category My Queries
 */
type MyQueriesSortEvent = CommonEvent<{
  name: 'My Queries Sort';
  payload: {
    /**
     * The criterion by which the queries are sorted.
     */
    sort_by:
      | 'name'
      | 'id'
      | 'type'
      | 'database'
      | 'collection'
      | 'lastModified'
      | null;

    /**
     * The order of the sorting.
     */
    order: 'ascending' | 'descending';
  };
}>;

/**
 * This event is fired when user filters queries using search
 * input (fires only on input blur).
 *
 * @category My Queries
 */
type MyQueriesSearchEvent = CommonEvent<{
  name: 'My Queries Search';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user copies to clipboard the query to export.
 *
 * @category Find Queries
 */
type QueryExportedEvent = ConnectionScopedEvent<{
  name: 'Query Exported';
  payload: {
    /**
     * The language to which the query has been exported.
     */
    language?:
      | 'java'
      | 'javascript'
      | 'csharp'
      | 'python'
      | 'ruby'
      | 'go'
      | 'rust'
      | 'php';

    /**
     * Indicates that the query was exported including import statements.
     */
    with_import_statements?: boolean;

    /**
     * Indicates that the query was exported including driver syntax.
     */
    with_drivers_syntax?: boolean;

    /**
     * Indicates that the query was exported using builder syntax.
     */
    with_builders?: boolean;
  };
}>;

/**
 * This event is fired when user opens the export to language dialog.
 *
 * @category Find Queries
 */
type QueryExportOpenedEvent = ConnectionScopedEvent<{
  name: 'Query Export Opened';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user executes a query
 *
 * @category Find Queries
 */
type QueryExecutedEvent = ConnectionScopedEvent<{
  name: 'Query Executed';
  payload: {
    /**
     * Indicates whether the query includes a filter.
     */
    has_filter: boolean;

    /**
     * Indicates whether the query includes a projection.
     */
    has_projection: boolean;

    /**
     * Indicates whether the query includes a skip operation.
     */
    has_skip: boolean;

    /**
     * Indicates whether the query includes a sort operation.
     */
    has_sort: boolean;

    /**
     * Indicates which default sort was set in settings
     */
    default_sort: 'natural' | '_id' | 'none';

    /**
     * Indicates whether the query includes a limit operation.
     */
    has_limit: boolean;

    /**
     * Indicates whether the query includes a collation.
     */
    has_collation: boolean;

    /**
     * Indicates whether the maxTimeMS option was modified for the query.
     */
    changed_maxtimems: boolean;

    /**
     * The type of the collection on which the query was executed.
     */
    collection_type: string;

    /**
     * Indicates whether the query used a regular expression.
     */
    used_regex: boolean;

    /**
     * The view used to run the query.
     */
    mode: 'list' | 'json' | 'table';
  };
}>;

/**
 * This event is fired when user clicks the refresh button in the UI to refresh
 * the query results.
 *
 * @category Find Queries
 */
type QueryResultsRefreshedEvent = ConnectionScopedEvent<{
  name: 'Query Results Refreshed';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user opens query history panel.
 *
 * @category Find Queries
 */
type QueryHistoryOpenedEvent = ConnectionScopedEvent<{
  name: 'Query History Opened';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user closes query history panel
 *
 * @category Find Queries
 */
type QueryHistoryClosedEvent = ConnectionScopedEvent<{
  name: 'Query History Closed';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user selects a favorite query to put it in the query bar.
 *
 * @category Find Queries
 */
type QueryHistoryFavoriteUsedEvent = ConnectionScopedEvent<{
  name: 'Query History Favorite Used';
  payload: {
    /**
     * The unique identifier of the query history favorite that was used.
     */
    id?: string;

    /**
     * The screen from which the query history favorite was loaded.
     */
    screen?: 'documents' | 'my-queries';

    /**
     * Indicates whether the loaded query was an update query.
     */
    isUpdateQuery?: boolean;
  };
}>;

/**
 * This event is fired when user removes query from favorites.
 *
 * @category Find Queries
 */
type QueryHistoryFavoriteRemovedEvent = ConnectionScopedEvent<{
  name: 'Query History Favorite Removed';
  payload: {
    /**
     * The unique identifier of the query history favorite that was removed.
     */
    id?: string;

    /**
     * The screen from which the query history favorite was removed.
     */
    screen?: 'documents' | 'my-queries';

    /**
     * Indicates whether the removed query was an update query.
     */
    isUpdateQuery?: boolean;
  };
}>;

/**
 * This event is fired when user selects "favorites" in query history panel.
 *
 * @category Find Queries
 */
type QueryHistoryFavoritesEvent = ConnectionScopedEvent<{
  name: 'Query History Favorites';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user selects "recent" in query history panel.
 *
 * @category Find Queries
 */
type QueryHistoryRecentEvent = ConnectionScopedEvent<{
  name: 'Query History Recent';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user selects a recent query to put it in the query bar.
 *
 * @category Find Queries
 */
type QueryHistoryRecentUsedEvent = ConnectionScopedEvent<{
  name: 'Query History Recent Used';
  payload: { isUpdateQuery: boolean };
}>;

/**
 * This event is fired when user favorites a recent query.
 *
 * @category Find Queries
 */
type QueryHistoryFavoriteAddedEvent = ConnectionScopedEvent<{
  name: 'Query History Favorite Added';
  payload: {
    /**
     * Indicates whether the query was an update query.
     */
    isUpdateQuery: boolean;
  };
}>;

/**
 * This event is fired when a user edits a query.
 *
 * @category Find Queries
 */
type QueryEditedEvent = ConnectionScopedEvent<{
  name: 'Query Edited';
  payload: {
    /**
     * The name of the edited field.
     */
    option_name:
      | 'maxTimeMS'
      | 'filter'
      | 'project'
      | 'collation'
      | 'sort'
      | 'skip'
      | 'limit'
      | 'hint';
  };
}>;

/**
 * This event is fired when a user clicks reset button on a query.
 *
 * @category Find Queries
 */
type QueryResetClickedEvent = ConnectionScopedEvent<{
  name: 'Query Reset Clicked';
  payload: {
    /**
     * Where does the reset originated: CRUD or Schema view
     */
    source: string;
  };
}>;

/**
 * This event is fired when user copied query to clipboard.
 *
 * @category Find Queries
 */
type QueryHistoryFavoriteCopiedEvent = CommonEvent<{
  name: 'Query History Favorite Copied';
  payload: {
    /**
     * The unique identifier of the query history favorite that was copied.
     */
    id: string;

    /**
     * The screen from which the query history favorite was copied.
     */
    screen: 'my_queries';
  };
}>;

/**
 * This event is fired when user edits validation rules (without saving them).
 *
 * @category Schema Validation
 */
type SchemaValidationEditedEvent = ConnectionScopedEvent<{
  name: 'Schema Validation Edited';
  payload: {
    /**
     * Indicates wether the validation rule uses $jsonSchema.
     */
    json_schema: boolean;
  };
}>;

/**
 * This event is fired when user saves validation rules.
 *
 * @category Schema Validation
 */
type SchemaValidationUpdatedEvent = ConnectionScopedEvent<{
  name: 'Schema Validation Updated';
  payload: {
    /**
     * The validation action passed to the driver.
     */
    validation_action: 'error' | 'warn' | 'errorAndLog';

    /**
     * The level of schema validation passed to the driver.
     */
    validation_level: 'off' | 'moderate' | 'strict' | 'constraint';
  };
}>;

/**
 * This event is fired when user generates validation rules.
 *
 * @category Schema Validation
 */
type SchemaValidationGeneratedEvent = ConnectionScopedEvent<{
  name: 'Schema Validation Generated';
  payload: {
    /* The count of fields with multiple types in a given schema (not counting undefined).
     * This is only calculated for the top level fields, not nested fields and arrays.
     */
    variable_type_count: number;

    /**
     * The count of fields that don't appear on all documents.
     * This is only calculated for the top level fields, not nested fields and arrays.
     */
    optional_field_count: number;
  };
}>;

/**
 * This event is fired when user adds validation rules.
 *
 * @category Schema Validation
 */
type SchemaValidationAddedEvent = ConnectionScopedEvent<{
  name: 'Schema Validation Added';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when the schema analysis is started
 *
 * @category Schema
 */
type SchemaAnalysisStartedEvent = ConnectionScopedEvent<{
  name: 'Schema Analysis Started';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user analyzes the schema.
 *
 * @category Schema
 */
type SchemaAnalyzedEvent = ConnectionScopedEvent<{
  name: 'Schema Analyzed';
  payload: {
    /**
     * Indicates whether a filter was applied during the schema analysis.
     */
    with_filter: boolean;

    /**
     * The number of fields at the top level.
     */
    schema_width: number;

    /**
     * Key/value pairs of bsonType and count.
     */
    field_types: {
      [bsonType: string]: number;
    };

    /**
     * The count of fields with multiple types in a given schema (not counting undefined).
     * This is only calculated for the top level fields, not nested fields and arrays.
     */
    variable_type_count: number;

    /**
     * The count of fields that don't appear on all documents.
     * This is only calculated for the top level fields, not nested fields and arrays.
     */
    optional_field_count: number;

    /**
     * The number of nested levels.
     */
    schema_depth: number;

    /**
     * Indicates whether the schema contains geospatial data.
     */
    geo_data: boolean;

    /**
     * The total count of distinct fields across all nesting levels in the schema,
     * including fields nested within documents and arrays of documents.
     */
    distinct_field_count: number;

    /**
     * The time taken to analyze the schema, in milliseconds.
     */
    analysis_time_ms: number;
  };
}>;

/**
 * This event is fired when schema analysis fails due to a query timeout or a general error.
 *
 * @category Schema
 */
type SchemaAnalysisFailedEvent = ConnectionScopedEvent<{
  name: 'Schema Analysis Failed';
  payload: {
    /**
     * The category of error that caused the failure.
     */
    error_type: 'timeout' | 'general';

    /**
     * Indicates whether a filter was applied during the schema analysis.
     */
    with_filter: boolean;

    /**
     * The time taken when analyzing the schema, before it failed, in milliseconds.
     */
    analysis_time_ms: number;
  };
}>;

/**
 * This event is fired when user cancels the schema analysis.
 *
 * @category Schema
 */
type SchemaAnalysisCancelledEvent = ConnectionScopedEvent<{
  name: 'Schema Analysis Cancelled';
  payload: {
    /**
     * Indicates whether a filter was applied during the schema analysis.
     */
    with_filter: boolean;

    /**
     * The time taken when analyzing the schema, before being cancelled, in milliseconds.
     */
    analysis_time_ms: number;
  };
}>;

/**
 * This event is fired when user shares the schema.
 *
 * @category Schema
 */
type SchemaExportedEvent = ConnectionScopedEvent<{
  name: 'Schema Exported';
  payload: {
    /**
     * Indicates whether the schema was analyzed before sharing.
     */
    has_schema: boolean;

    format: 'standardJSON' | 'mongoDBJSON' | 'expandedJSON' | 'legacyJSON';

    source: 'app_menu' | 'schema_tab';

    /**
     * The number of fields at the top level.
     */
    schema_width: number;

    /**
     * The number of nested levels.
     */
    schema_depth: number;

    /**
     * Indicates whether the schema contains geospatial data.
     */
    geo_data: boolean;
  };
}>;

/**
 * This event is fired when user shares the schema.
 *
 * @category Schema
 */
type SchemaExportFailedEvent = ConnectionScopedEvent<{
  name: 'Schema Export Failed';
  payload: {
    /**
     * Indicates whether the schema was analyzed before sharing.
     */
    has_schema: boolean;

    schema_length: number;

    format: 'standardJSON' | 'mongoDBJSON' | 'expandedJSON' | 'legacyJSON';

    stage: string;
  };
}>;

/**
 * This event is fired when a user clicks to show the details of an operation.
 *
 * @category Performance Tab
 */
type CurrentOpShowOperationDetailsEvent = ConnectionScopedEvent<{
  name: 'CurrentOp showOperationDetails';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a user clicks to hide the details of an operation.
 *
 * @category Performance Tab
 */
type DetailViewHideOperationDetailsEvent = ConnectionScopedEvent<{
  name: 'DetailView hideOperationDetails';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a user clicks to kill an operation.
 *
 * @category Performance Tab
 */
type DetailViewKillOpEvent = ConnectionScopedEvent<{
  name: 'DetailView killOp';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a user resumes a paused performance screen.
 *
 * @category Performance Tab
 */
type PerformanceResumedEvent = ConnectionScopedEvent<{
  name: 'Performance Resumed';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a user pauses the performance screen.
 *
 * @category Performance Tab
 */
type PerformancePausedEvent = ConnectionScopedEvent<{
  name: 'Performance Paused';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a guide cue is shown to the user.
 *
 * @category Guide Cues
 */
type GuideCueShownEvent = CommonEvent<{
  name: 'Guide Cue Shown';
  payload: {
    /**
     * The unique identifier of the group of guide cues to which this cue belongs.
     * This field is only set for guide cues belonging to a group.
     */
    groupId?: string;

    /**
     * The unique identifier of the specific guide cue that was shown.
     */
    cueId: string;

    /**
     * The step number within the guide cue sequence that was shown.
     */
    step: number;
  };
}>;

/**
 * This event is fired when a user clicks the action like
 * "next" or "got it" on a guide cue.
 *
 * @category Guide Cues
 */
type GuideCueDismissedEvent = CommonEvent<{
  name: 'Guide Cue Dismissed';
  payload: {
    /**
     * The unique identifier of the group of guide cues to which this cue belongs.
     * This field is only set for guide cues belonging to a group.
     */
    groupId?: string;

    /**
     * The unique identifier of the specific guide cue that was dismissed.
     */
    cueId: string;

    /**
     * The step number within the guide cue sequence where the user clicked "next".
     */
    step: number;
  };
}>;

/**
 * This event is fired when a user clicks "next" on the last guide cue of a
 * guide cue group.
 *
 * @category Guide Cues
 */
type GuideCueGroupDismissedEvent = CommonEvent<{
  name: 'Guide Cue Group Dismissed';
  payload: {
    /**
     * The unique identifier of the group of guide cues that was dismissed.
     */
    groupId: string;

    /**
     * The unique identifier of the specific guide cue that was the last one in the group.
     */
    cueId: string;

    /**
     * The step number within the guide cue sequence where the user clicked "next".
     */
    step: number;
  };
}>;

/**
 * This event is fired when signal icon badge is rendered on the screen visible to the user.
 *
 * @category Proactive Performance Insights
 */
type SignalShownEvent = CommonEvent<{
  name: 'Signal Shown';
  payload: {
    /**
     * A unique identifier for the type of the signal.
     */
    id: string;
  };
}>;

/**
 * This event is fired when signal badge is clicked and popup is opened.
 *
 * @category Proactive Performance Insights
 */
type SignalOpenedEvent = CommonEvent<{
  name: 'Signal Opened';
  payload: {
    /**
     * A unique identifier for the type of the signal.
     */
    id: string;
  };
}>;

/**
 * This event is fired when Action button for the signal is clicked inside the popup.
 *
 * @category Proactive Performance Insights
 */
type SignalActionButtonClickedEvent = CommonEvent<{
  name: 'Signal Action Button Clicked';
  payload: {
    /**
     * A unique identifier for the type of the signal.
     */
    id: string;
  };
}>;

/**
 * This event is fired when "Learn more" link is clicked inside the signal popup.
 *
 * @category Proactive Performance Insights
 */
type SignalLinkClickedEvent = CommonEvent<{
  name: 'Signal Link Clicked';
  payload: {
    /**
     * A unique identifier for the type of the signal.
     */
    id: string;
  };
}>;

/**
 * This event is fired when user clicked the close button or outside the signal and closed the popup.
 *
 * @category Proactive Performance Insights
 */
type SignalClosedEvent = CommonEvent<{
  name: 'Signal Closed';
  payload: {
    /**
     * A unique identifier for the type of the signal.
     */
    id: string;
  };
}>;
/**
 * This event is fired when the "Update available" popup is shown and the user accepts the update.
 *
 * @category Auto-updates
 */
type AutoupdateAcceptedEvent = CommonEvent<{
  name: 'Autoupdate Accepted';
  payload: {
    /**
     * The version of the update that was accepted.
     */
    update_version?: string;

    /**
     * Indicates whether the update was initiated manually by the user.
     */
    manual_update?: boolean;

    /**
     * Indicates whether the update was downloaded manually by the user.
     */
    manual_download?: boolean;
  };
}>;

/**
 * This event is fired when the user accepts to restart the application from the update popup.
 *
 * @category Auto-updates
 */
type ApplicationRestartAcceptedEvent = CommonEvent<{
  name: 'Application Restart Accepted';
  payload: Record<string, never>;
}>;

/**
 * This event is fired from the main process when a renderer process
 * terminates unexpectedly (crash, OOM, killed, etc.).
 * Normal clean exits are excluded.
 *
 * @category Application
 */
type RenderProcessGoneEvent = CommonEvent<{
  name: 'Render Process Gone';
  payload: {
    /**
     * The reason the renderer process terminated.
     */
    reason:
      | 'abnormal-exit'
      | 'killed'
      | 'crashed'
      | 'oom'
      | 'launch-failed'
      | 'integrity-failure'
      | 'memory-eviction';

    /**
     * The exit code of the process, or a platform-specific launch failure
     * error code if reason is 'launch-failed'.
     */
    exit_code: number;
  };
}>;

/**
 * This event is fired when the auto-update feature is enabled.
 *
 * @category Auto-updates
 */
type AutoupdateEnabledEvent = CommonEvent<{
  name: 'Autoupdate Enabled';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when the auto-update feature is disabled.
 *
 * @category Auto-updates
 */
type AutoupdateDisabledEvent = CommonEvent<{
  name: 'Autoupdate Disabled';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when the "Update available" popup is shown and the user rejects the update.
 *
 * @category Auto-updates
 */
type AutoupdateDismissedEvent = CommonEvent<{
  name: 'Autoupdate Dismissed';
  payload: {
    /**
     * The version of the update that was dismissed.
     */
    update_version: string;
  };
}>;

/**
 * This event is fired when the user changes the items view type in the database and collection list between "list" and "grid".
 *
 * @category Database / Collection List
 */
type SwitchViewTypeEvent = ConnectionScopedEvent<{
  name: 'Switch View Type';
  payload: {
    /**
     * The type of view that the user switched to.
     */
    view_type: 'grid' | 'list';

    /**
     * The type of item being viewed, either 'collection' or 'database'.
     */
    item_type: 'collection' | 'database';
  };
}>;

/**
 * This event is fired when a collection is created.
 *
 * @category Database / Collection List
 */
type CollectionCreatedEvent = ConnectionScopedEvent<{
  name: 'Collection Created';
  payload: {
    /**
     * Indicates whether the collection has a custom collation.
     */
    has_collation: boolean;

    /**
     * Indicates whether the collection is a time series collection.
     */
    is_timeseries: boolean;

    /**
     * Indicates whether the collection is clustered.
     */
    is_clustered: boolean;

    /**
     * Indicates whether the collection is encrypted using FLE2 (Field-Level Encryption 2).
     */
    is_fle2: boolean;

    /**
     * Indicates whether the collection has an expiration (TTL index).
     */
    expires: boolean;
  };
}>;

/**
 * This event is fired when a collection is successfully dropped.
 *
 * @category Database / Collection List
 */
type CollectionDroppedEvent = ConnectionScopedEvent<{
  name: 'Collection Dropped';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a collection is successfully renamed.
 *
 * @category Database / Collection List
 */
type CollectionRenamedEvent = ConnectionScopedEvent<{
  name: 'Collection Renamed';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a database is successfully dropped.
 *
 * @category Database / Collection List
 */
type DatabaseDroppedEvent = ConnectionScopedEvent<{
  name: 'Database Dropped';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a database is created.
 *
 * @category Database / Collection List
 */
type DatabaseCreatedEvent = ConnectionScopedEvent<{
  name: 'Database Created';
  payload: {
    /**
     * Indicates whether the first collection in the database has a custom collation.
     */
    has_collation: boolean;

    /**
     * Indicates whether the first collection in the database is a time series collection.
     */
    is_timeseries: boolean;

    /**
     * Indicates whether the first collection in the database is clustered.
     */
    is_clustered: boolean;

    /**
     * Indicates whether the first collection in the database is encrypted using FLE2 (Field-Level Encryption 2).
     */
    is_fle2: boolean;

    /**
     * Indicates whether the first collection in the database has an expiration (TTL index).
     */
    expires: boolean;
  };
}>;

/**
 * This event is fired when a user toggles a setting in the settings modal.
 *
 * @category Settings
 */
type SettingChangedEvent = CommonEvent<{
  name: 'Setting Changed';
  payload: {
    /**
     * The name of the setting that was changed.
     */
    setting: string;
  };
}>;

/**
 * This event is fired when a user changes the theme.
 *
 * @category Settings
 */
type ThemeChangedEvent = CommonEvent<{
  name: 'Theme Changed';
  payload: {
    /**
     * The theme selected by the user. It can be 'DARK', 'LIGHT', or 'OS_THEME'.
     */
    theme: 'DARK' | 'LIGHT' | 'OS_THEME';
  };
}>;

/**
 * This event is fired at startup to report the First Contentful Paint metric.
 * See: https://web.dev/articles/vitals.
 *
 * @category Web Vitals
 */
type FirstContentfulPaintEvent = CommonEvent<{
  name: 'First Contentful Paint';
  payload: {
    /**
     * The reported metric value.
     */
    value: number;
  };
}>;

/**
 * This event is fired at startup to report the Largest Contentful Paint metric.
 * See: https://web.dev/articles/vitals.
 *
 * @category Web Vitals
 */
type LargestContentfulPaintEvent = CommonEvent<{
  name: 'Largest Contentful Paint';
  payload: {
    /**
     * The reported metric value.
     */
    value: number;
  };
}>;

/**
 * This event is fired at startup to report the First Input Delay metric.
 * See: https://web.dev/articles/vitals.
 *
 * @category Web Vitals
 */
type FirstInputDelayEvent = CommonEvent<{
  name: 'First Input Delay';
  payload: {
    /**
     * The reported metric value.
     */
    value: number;
  };
}>;

/**
 * This event is fired at startup to report the Cumulative Layout Shift metric.
 * See: https://web.dev/articles/vitals.
 *
 * @category Web Vitals
 */
type CumulativeLayoutShiftEvent = CommonEvent<{
  name: 'Cumulative Layout Shift';
  payload: {
    /**
     * The reported metric value.
     */
    value: number;
  };
}>;

/**
 * This event is fired at startup to report the Time to First Byte metric.
 * See: https://web.dev/articles/vitals.
 *
 * @category Web Vitals
 */
type TimeToFirstByteEvent = CommonEvent<{
  name: 'Time to First Byte';
  payload: {
    /**
     * The reported metric value.
     */
    value: number;
  };
}>;
/**
 * This event is fired when a user clicks on the Atlas CTA.
 *
 * @category Other
 */
type AtlasLinkClickedEvent = CommonEvent<{
  name: 'Atlas Link Clicked';
  payload: {
    /**
     * The screen from which the Atlas CTA was clicked.
     */
    screen?: 'agg_builder' | 'connect';
  };
}>;

/**
 * This event is fired when the application launch is initiated.
 *
 * @category Other
 */
type ApplicationLaunchedEvent = CommonEvent<{
  name: 'Application Launched';
  payload: {
    /**
     * The context from which the application was launched.
     * (NOT whether it is used as a CLI-only tool or not)
     */
    context: 'terminal' | 'desktop_app';

    /**
     * Whether Compass was instructed to automatically connect
     * to a specific cluster using a connection string on the command line,
     * a JSON file containing an exported connection on the command line,
     * or not at all.
     */
    launch_connection: 'string' | 'JSON_file' | 'none';

    /**
     * Whether the `protectConnectionStrings` preference was set at launch.
     */
    protected?: boolean;

    /**
     * Whether the `readOnly` preference was set at launch (including the
     * compass-readonly distribution).
     */
    readOnly: boolean;

    /**
     * Whether Atlas sign in is enabled at launch. Can only be disabled through
     * the global configuration file, so this indicates a managed installation
     * that opted out of Atlas sign in.
     */
    enableAtlasSignIn: boolean;

    /**
     * The value of the `maxTimeMS` preference at launch.
     */
    maxTimeMS?: number;

    /**
     * Whether any preferences were specified in the global configuration file.
     */
    global_config: boolean;

    /**
     * Whether any preferences were specified using CLI arguments.
     */
    cli_args: boolean;
  };
}>;

/**
 * This event is fired when we fail to track another event due to an exception
 * while building the attributes.
 *
 * @category Other
 */
type ErrorFetchingAttributesEvent = CommonEvent<{
  name: 'Error Fetching Attributes';
  payload: {
    /**
     * The name of the event for which attributes could not be fetched.
     */
    event_name: string;
  };
}>;

/**
 * This event is fired when a user activates (i.e., navigates to) a screen.
 *
 * @category Other
 */
type ScreenEvent = ConnectionScopedEvent<{
  name: 'Screen';
  payload: {
    /**
     * The name of the screen that was activated.
     */
    name?:
      | 'aggregations'
      | 'collections'
      | 'databases'
      | 'documents'
      | 'indexes'
      | 'globalwrites'
      | 'my_queries'
      | 'performance'
      | 'schema'
      | 'validation'
      | 'confirm_new_pipeline_modal'
      | 'create_collection_modal'
      | 'create_database_modal'
      | 'drop_collection_modal'
      | 'drop_database_modal'
      | 'create_index_modal'
      | 'create_search_index_modal'
      | 'create_view_modal'
      | 'csfle_connection_modal'
      | 'delete_pipeline_modal'
      | 'drop_index_modal'
      | 'export_modal'
      | 'export_to_language_modal'
      | 'import_modal'
      | 'insert_document_modal'
      | 'non_genuine_mongodb_modal'
      | 'rename_collection_modal'
      | 'restore_pipeline_modal'
      | 'save_pipeline_modal'
      | 'shell_info_modal'
      | 'update_search_index_modal'
      | 'end_of_life_mongodb_modal'
      | 'export_diagram_modal'
      | 'indexes_list_drawer'
      | 'create_search_index_drawer'
      | 'edit_search_index_drawer';
  };
}>;

/**
 * This event is fired when a user clicks on the Performance Advisor CTA.
 *
 * @category Other
 */
type PerformanceAdvisorClickedEvent = ConnectionScopedEvent<{
  name: 'Performance Advisor Clicked';
  payload: Record<string, never>;
}>;

/**
 * This event is fired at startup when we detect that the application is running on
 * a system that doesn't offer a suitable secret storage backend.
 *
 * @category Other
 */
type SecretStorageNotAvailableEvent = CommonEvent<{
  name: 'Secret Storage Not Available';
  payload: Record<string, never>;
}>;

type ExperimentViewedEvent = CommonEvent<{
  name: 'Experiment Viewed';
  payload: { test_name: string };
}>;

export type CreateIndexModalContext = 'Create Index Modal';

type CreateIndexButtonClickedEvent = CommonEvent<{
  name: 'Create Index Button Clicked';
  payload: {
    context: CreateIndexModalContext;
  };
}>;

type UUIDEncounteredEvent = CommonEvent<{
  name: 'UUID Encountered';
  payload: {
    subtype: 3 | 4;
    count: number;
  };
}>;

type CreateIndexNewFieldAdded = CommonEvent<{
  name: 'New Index Field Added';
  payload: {
    context: CreateIndexModalContext;
  };
}>;

type CreateIndexOptionsClicked = CommonEvent<{
  name: 'Options Clicked';
  payload: {
    context: CreateIndexModalContext;
  };
}>;

type CreateIndexModalClosed = CommonEvent<{
  name: 'Create Index Modal Closed';
  payload: {
    context: CreateIndexModalContext;
  };
}>;

type CreateIndexModalCancelled = CommonEvent<{
  name: 'Cancel Button Clicked';
  payload: {
    context: CreateIndexModalContext;
  };
}>;

/**
 * This event is fired when user adds a collection in a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramCollectionAdded = CommonEvent<{
  name: 'Data Modeling Collection Added';
  payload: {
    source: 'toolbar';
  };
}>;

/**
 * This event is fired when user removes a collection in a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramCollectionRemoved = CommonEvent<{
  name: 'Data Modeling Collection Removed';
  payload: {
    source: 'side_panel';
  };
}>;

/**
 * This event is fired when user renames a collection in a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramCollectionRenamed = CommonEvent<{
  name: 'Data Modeling Collection Renamed';
  payload: {
    source: 'side_panel';
  };
}>;

/**
 * This event is fired when the modal to create a new data modeling diagram is opened
 *
 * @category Data Modeling
 */
type DataModelingCreateDiagramModalOpened = CommonEvent<{
  name: 'Data Modeling Create Diagram Modal Opened';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when a new data modeling diagram creation is started
 *
 * @category Data Modeling
 */
type DataModelingDiagramCreationStarted = ConnectionScopedEvent<{
  name: 'Data Modeling Diagram Creation Started';
  payload: {
    num_collections: number;
    automatically_infer_relations: boolean;
    sample_size: number | 'all_documents';
  };
}>;

/**
 * This event is fired when the collections are analyzed and the relationship inferral is started
 *
 * @category Data Modeling
 */
type DataModelingDiagramCreationRelationshipInferralStarted =
  ConnectionScopedEvent<{
    name: 'Data Modeling Diagram Creation Relationship Inferral Started';
    payload: {
      num_collections: number;
      sample_size: number | 'all_documents';
    };
  }>;

/**
 * This event is fired when a new data modeling diagram is created
 * analysis_time_ms is the total time taken to sample collections, build schemas and infer relationships, if applicable.
 * relationship_inference_phase_ms is the time taken for just the relationship inference phase, if applicable.
 * The first two phases overlap.
 *
 * @category Data Modeling
 */
type DataModelingDiagramCreated = ConnectionScopedEvent<{
  name: 'Data Modeling Diagram Created';
  payload: {
    num_collections: number;
    num_relations_inferred?: number;
    analysis_time_ms: number;
    relationship_inference_phase_ms?: number;
    sample_size: number | 'all_documents';
  };
}>;

/**
 * This event is fired when a new data modeling diagram creation is cancelled
 *
 * @category Data Modeling
 */
type DataModelingDiagramCreationCancelled = ConnectionScopedEvent<{
  name: 'Data Modeling Diagram Creation Cancelled';
  payload: {
    num_collections: number;
    automatically_infer_relations: boolean;
    analysis_time_ms: number;
    relationship_inference_phase_ms?: number;
    sample_size: number | 'all_documents';
  };
}>;

/**
 * This event is fired when a new data modeling diagram creation has failed
 *
 * @category Data Modeling
 */
type DataModelingDiagramCreationFailed = ConnectionScopedEvent<{
  name: 'Data Modeling Diagram Creation Failed';
  payload: {
    num_collections: number;
    automatically_infer_relations: boolean;
    analysis_time_ms: number;
    relationship_inference_phase_ms?: number;
    sample_size: number | 'all_documents';
  };
}>;

/**
 * This event is fired when the modal to add DB collections to an existing data modeling diagram is opened
 *
 * @category Data Modeling
 */
type DataModelingAddDBCollectionsModalOpened = CommonEvent<{
  name: 'Data Modeling Add DB Collections Modal Opened';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when new collections from the database are to be added to an existing data modeling diagram
 *
 * @category Data Modeling
 */
type DataModelingAddDBCollectionsStarted = ConnectionScopedEvent<{
  name: 'Data Modeling Add DB Collections Started';
  payload: {
    num_collections: number;
    automatically_infer_relations: boolean;
    sample_size: number | 'all_documents';
  };
}>;

/**
 * This event is fired when adding new collections from the database has succeeded
 * analysis_time_ms is the total time taken to sample collections, build schemas and infer relationships, if applicable.
 * relationship_inference_phase_ms is the time taken for just the relationship inference phase, if applicable.
 * The first two phases overlap.
 *
 * @category Data Modeling
 */
type DataModelingAddDBCollectionsSucceeded = ConnectionScopedEvent<{
  name: 'Data Modeling Add DB Collections Succeeded';
  payload: {
    num_collections: number;
    num_relations_inferred?: number;
    analysis_time_ms: number;
    relationship_inference_phase_ms?: number;
    sample_size: number | 'all_documents';
  };
}>;

/**
 * This event is fired when adding new collections from the database has failed
 *
 * @category Data Modeling
 */
type DataModelingAddDBCollectionsFailed = ConnectionScopedEvent<{
  name: 'Data Modeling Add DB Collections Failed';
  payload: {
    num_collections: number;
    automatically_infer_relations: boolean;
    analysis_time_ms: number;
    relationship_inference_phase_ms?: number;
    sample_size: number | 'all_documents';
  };
}>;

/**
 * This event is fired when adding new collections from the database has been cancelled
 *
 * @category Data Modeling
 */
type DataModelingAddDBCollectionsCancelled = ConnectionScopedEvent<{
  name: 'Data Modeling Add DB Collections Cancelled';
  payload: {
    num_collections: number;
    automatically_infer_relations: boolean;
    analysis_time_ms: number;
    relationship_inference_phase_ms?: number;
    sample_size: number | 'all_documents';
  };
}>;

/**
 * This event is fired when user exports data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramExported = CommonEvent<{
  name: 'Data Modeling Diagram Exported';
  payload: {
    format: 'png' | 'json' | 'diagram';
  };
}>;

/**
 * This event is fired when user removes a field in a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramFieldRemoved = CommonEvent<{
  name: 'Data Modeling Field Removed';
  payload: {
    source: 'side_panel';
  };
}>;

/**
 * This event is fired when user adds a field in a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramFieldAdded = CommonEvent<{
  name: 'Data Modeling Field Added';
  payload: {
    source: 'side_panel' | 'diagram';
  };
}>;

/**
 * This event is fired when user renames a field in a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramFieldRenamed = CommonEvent<{
  name: 'Data Modeling Field Renamed';
  payload: {
    source: 'side_panel' | 'diagram';
  };
}>;

/**
 * This event is fired when user changes a field type in a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramFieldTypeChanged = CommonEvent<{
  name: 'Data Modeling Field Type Changed';
  payload: {
    source: 'side_panel' | 'diagram';
    from?: string;
    to?: string;
  };
}>;

/**
 * This event is fired when user imports data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramImported = CommonEvent<{
  name: 'Data Modeling Diagram Imported';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user adds a new relationship to a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramRelationshipAdded = CommonEvent<{
  name: 'Data Modeling Relationship Added';
  payload: {
    num_relationships: number;
  };
}>;

/**
 * This event is fired when user edits a relationship in a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramRelationshipEdited = CommonEvent<{
  name: 'Data Modeling Relationship Form Opened';
  payload: Record<string, never>;
}>;

/**
 * This event is fired when user deletes a relationship from a data modeling diagram.
 *
 * @category Data Modeling
 */
type DataModelingDiagramRelationshipDeleted = CommonEvent<{
  name: 'Data Modeling Relationship Deleted';
  payload: {
    num_relationships: number;
  };
}>;

/**
 * This event is fired when the context menu is opened.
 *
 * @category Context Menu
 */
type ContextMenuOpened = CommonEvent<{
  name: 'Context Menu Opened';
  payload: {
    item_groups: string[];
  };
}>;

/**
 * This event is fired when a context menu item is clicked.
 *
 * @category Context Menu
 */
type ContextMenuItemClicked = CommonEvent<{
  name: 'Context Menu Item Clicked';
  payload: {
    item_group: string;
    item_label: string;
  };
}>;

// Types for the Mock Data Generator events
type MockDataGeneratorScreen =
  'SCHEMA_CONFIRMATION' | 'PREVIEW_AND_DOC_COUNT' | 'SCRIPT_RESULT';
type MockDataScriptStep =
  'install fakerjs' | 'create js file' | 'mongosh script';

/**
 * This event is fired when the Mock Data Generator CTA button is viewed.
 *
 * @category Mock Data Generator
 */
type MockDataGeneratorCtaButtonViewedEvent = CommonEvent<{
  name: 'Mock Data Generator CTA Button Viewed';
  payload: {
    button_enabled: boolean;
    gen_ai_features_enabled: boolean;
    send_sample_values_enabled: boolean;
  };
}>;

/**
 * This event is fired when the user selects "Generate mock data script" from Add Data,
 * before checking AI feature access.
 *
 * @category Mock Data Generator
 */
type MockDataGeneratorClickedEvent = CommonEvent<{
  name: 'Mock Data Generator Clicked';
  payload: {
    /** Whether the user has opted into AI features at the time of the click. */
    ai_opted_in: boolean;
  };
}>;

/**
 * This event is fired when the user views a screen in the Mock Data Generator modal.
 *
 * @category Mock Data Generator
 */
type MockDataGeneratorScreenViewedEvent = CommonEvent<{
  name: 'Mock Data Generator Screen Viewed';
  payload: {
    screen: MockDataGeneratorScreen;
  };
}>;

/**
 * This event is fired when the user proceeds to the next screen or finishes the mock data generator modal.
 *
 * @category Mock Data Generator
 */
type MockDataGeneratorScreenProceededEvent = CommonEvent<{
  name: 'Mock Data Generator Screen Proceeded';
  payload: {
    from_screen: MockDataGeneratorScreen;
    to_screen: MockDataGeneratorScreen | 'finish';
  };
}>;

/**
 * This event is fired when the user closes the mock data generator modal.
 *
 * @category Mock Data Generator
 */
type MockDataGeneratorDismissedEvent = CommonEvent<{
  name: 'Mock Data Generator Dismissed';
  payload: {
    screen: MockDataGeneratorScreen;
    gen_ai_features_enabled: boolean;
    send_sample_values_enabled: boolean;
  };
}>;

/**
 * This event is fired when the user changes the document count for the mock data generator modal.
 *
 * @category Mock Data Generator
 */
type MockDataDocumentCountChangedEvent = CommonEvent<{
  name: 'Mock Data Document Count Changed';
  payload: {
    document_count: number;
  };
}>;

/**
 * This event is fired when the user generates a script in the mock data generator modal.
 *
 * @category Mock Data Generator
 */
type MockDataScriptGeneratedEvent = CommonEvent<{
  name: 'Mock Data Script Generated';
  payload: {
    field_count: number;
    output_docs_count: number;
  };
}>;

/**
 * This event is fired when the user copies the mongosh script in the script screen of the mock data generator modal.
 *
 * @category Mock Data Generator
 */
type MockDataScriptCopiedEvent = CommonEvent<{
  name: 'Mock Data Script Copied';
  payload: {
    step: MockDataScriptStep;
  };
}>;

/**
 * This event is fired when a user clicks the link to Atlas Search in the Indexes tab for a view.
 *
 * @category Indexes
 */
type AtlasSearchIndexesForViewLinkClickedEvent = CommonEvent<{
  name: 'Atlas Search Indexes for View Link Clicked';
  payload: {
    /**
     * The context/screen from which the link was clicked.
     */
    context: 'Indexes Tab';
  };
}>;

/**
 * This event is fired when a user clicks the "Manage your search indexes" link
 * in the Indexes toolbar to navigate to Atlas Search.
 *
 * @category Indexes
 */
type ManageSearchIndexesLinkClickedEvent = CommonEvent<{
  name: 'Manage Search Indexes Link Clicked';
  payload: {
    /**
     * The context/screen from which the link was clicked.
     */
    context: 'Indexes Tab';
  };
}>;

/**
 * This event is fired when a user clicks the button to create a search index for a view.
 *
 * @category Indexes
 */
type CreateSearchIndexForViewClickedEvent = CommonEvent<{
  name: 'Create Search Index for View Clicked';
  payload: {
    /**
     * The context/screen from which the link was clicked.
     */
    context: 'Indexes Tab';
  };
}>;

export type SearchIndexesTelemetryContext =
  | 'Server Error Banner'
  | 'Search Index Does Not Exist Banner'
  | 'Search Index Stale Results Banner'
  | 'Stage Toolbar'
  | 'Indexes List Drawer View'
  | 'Create Search Index Drawer View'
  | 'Edit Search Index Drawer View'
  | 'Search Indexes Drawer Table'
  | 'Indexes Tab';

/**
 * This event is fired when user clicks the "Edit Search Index" link in the
 * server error banner.
 *
 * @category Search Indexes
 */
type SearchIndexEditLinkClickedEvent = CommonEvent<{
  name: 'Search Index Edit Link Clicked';
  payload: {
    /** The context/screen from which the link was clicked. */
    context: SearchIndexesTelemetryContext;
  };
}>;

/**
 * This event is fired when user clicks the "View Search Indexes" link in the
 * search index does not exist banner.
 *
 * @category Search Indexes
 */
type SearchIndexViewIndexesLinkClickedEvent = CommonEvent<{
  name: 'Search Index View Indexes Link Clicked';
  payload: {
    /** The context/screen from which the link was clicked. */
    context: SearchIndexesTelemetryContext;
  };
}>;

/**
 * This event is fired when user clicks the "Create a New Index" link in the
 * search index does not exist banner.
 *
 * @category Search Indexes
 */
type SearchIndexCreateLinkClickedEvent = CommonEvent<{
  name: 'Search Index Create Link Clicked';
  payload: {
    /** The context/screen from which the link was clicked. */
    context: SearchIndexesTelemetryContext;
    /** The type of index being created. */
    index_type: string;
  };
}>;

/**
 * This event is fired when user clicks the "View Index Definition" link in the
 * stale results banner.
 *
 * @category Search Indexes
 */
type SearchIndexViewDefinitionLinkClickedEvent = CommonEvent<{
  name: 'Search Index View Definition Link Clicked';
  payload: {
    /** The context/screen from which the link was clicked. */
    context: SearchIndexesTelemetryContext;
  };
}>;

/**
 * This event is fired when user clicks the "View Indexes" button in the stage toolbar.
 *
 * @category Search Indexes
 */
type SearchIndexViewIndexesButtonClickedEvent = CommonEvent<{
  name: 'Search Index View Indexes Button Clicked';
  payload: {
    /** The context/screen from which the button was clicked. */
    context: SearchIndexesTelemetryContext;
  };
}>;

/**
 * This event is fired when user clicks a create action in the indexes drawer
 * (e.g. "Standard Index", "Search Index", "Vector Search Index").
 *
 * @category Indexes
 */
type IndexCreateActionClickedEvent = CommonEvent<{
  name: 'Index Create Action Clicked';
  payload: {
    /** The context/screen from which the action was clicked. */
    context: SearchIndexesTelemetryContext;
    /** The type of index being created. */
    index_type: string;
  };
}>;

/**
 * This event is fired when user clicks the edit action on a search index.
 *
 * @category Indexes
 */
type IndexEditActionClickedEvent = CommonEvent<{
  name: 'Index Edit Action Clicked';
  payload: {
    /** The context/screen from which the action was clicked. */
    context: SearchIndexesTelemetryContext;
    /** The type of index being edited. */
    index_type: string;
  };
}>;

/**
 * This event is fired when user clicks the drop action on a search index.
 *
 * @category Indexes
 */
type IndexDropActionClickedEvent = CommonEvent<{
  name: 'Index Drop Action Clicked';
  payload: {
    /** The context/screen from which the action was clicked. */
    context: SearchIndexesTelemetryContext;
    /** The type of index being dropped. */
    index_type: string;
  };
}>;

/**
 * This event is fired when user clicks the refresh button in the indexes drawer.
 *
 * @category Indexes
 */
type IndexRefreshClickedEvent = CommonEvent<{
  name: 'Index Refresh Clicked';
  payload: {
    /** The context/screen from which the button was clicked. */
    context: SearchIndexesTelemetryContext;
  };
}>;

/**
 * This event is fired when user submits the create search index form in the drawer.
 *
 * @category Search Indexes
 */
type SearchIndexCreateSubmittedEvent = CommonEvent<{
  name: 'Search Index Create Submitted';
  payload: {
    /** The context/screen from which the form was submitted. */
    context: SearchIndexesTelemetryContext;
    /** The type of index being created. */
    index_type: string;
  };
}>;

/**
 * This event is fired when user cancels creating a search index in the drawer.
 *
 * @category Search Indexes
 */
type SearchIndexCreateCancelledEvent = CommonEvent<{
  name: 'Search Index Create Cancelled';
  payload: {
    /** The context/screen from which the cancel button was clicked. */
    context: SearchIndexesTelemetryContext;
    /** The type of index that was being created. */
    index_type: string;
  };
}>;

/**
 * This event is fired when user submits the edit search index form in the drawer.
 *
 * @category Search Indexes
 */
type SearchIndexEditSubmittedEvent = CommonEvent<{
  name: 'Search Index Edit Submitted';
  payload: {
    /** The context/screen from which the form was submitted. */
    context: SearchIndexesTelemetryContext;
    /** The type of index being edited. */
    index_type: string;
  };
}>;

/**
 * This event is fired when user cancels editing a search index in the drawer.
 *
 * @category Search Indexes
 */
type SearchIndexEditCancelledEvent = CommonEvent<{
  name: 'Search Index Edit Cancelled';
  payload: {
    /** The context/screen from which the cancel button was clicked. */
    context: SearchIndexesTelemetryContext;
    /** The type of index that was being edited. */
    index_type: string;
  };
}>;

/**
 * This event is fired when user clicks the "View Status Details by Node" link
 * in the index build failed toast.
 *
 * @category Search Indexes
 */
type SearchIndexStatusDetailsLinkClickedEvent = CommonEvent<{
  name: 'Search Index Status Details Link Clicked';
  payload: {
    /** The type of the index. */
    index_type: string;
  };
}>;

export type RerankTelemetryContext =
  | 'Rerank Not Enabled Banner'
  | 'Rerank Version Warning Banner'
  | 'Rerank First Stage Banner'
  | 'Rerank Insight'
  | 'Stage Toolbar'
  | 'Focus Mode';

/**
 * This event is fired when the "rerank not enabled" server error banner is
 * shown to the user in the pipeline results workspace.
 *
 * @category Aggregation Builder
 */
type RerankNotEnabledBannerShownEvent = CommonEvent<{
  name: 'Rerank Not Enabled Banner Shown';
  payload: {
    /** The context/screen from which the banner was shown. */
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the rerank server version warning banner is shown
 * to the user, indicating the cluster must be upgraded to use $rerank.
 *
 * @category Aggregation Builder
 */
type RerankVersionWarningBannerShownEvent = CommonEvent<{
  name: 'Rerank Version Warning Banner Shown';
  payload: {
    /** The context/screen from which the banner was shown. */
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the user dismisses the $rerank first-stage
 * insight banner.
 *
 * @category Aggregation Builder
 */
type RerankFirstStageBannerDismissedEvent = CommonEvent<{
  name: 'Rerank First Stage Banner Dismissed';
  payload: {
    /** The context/screen from which the banner was dismissed. */
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the user clicks the "Learn more" button in the
 * $rerank first-stage insight banner.
 *
 * @category Aggregation Builder
 */
type RerankFirstStageBannerLearnMoreClickedEvent = CommonEvent<{
  name: 'Rerank First Stage Banner Learn More Clicked';
  payload: {
    /** The context/screen from which the button was clicked. */
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the user clicks the "Add $search stage" button
 * in the $rerank insight popover.
 *
 * @category Aggregation Builder
 */
type RerankAddSearchStageButtonClickedEvent = CommonEvent<{
  name: 'Rerank Add Search Stage Button Clicked';
  payload: {
    /** The context/screen from which the button was clicked. */
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the user clicks the "Learn about search" button
 * in the $rerank insight popover.
 *
 * @category Aggregation Builder
 */
type RerankLearnAboutSearchButtonClickedEvent = CommonEvent<{
  name: 'Rerank Learn About Search Button Clicked';
  payload: {
    /** The context/screen from which the button was clicked. */
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the user clicks the "Tell me more" assistant
 * button in the $rerank insight popover.
 *
 * @category Aggregation Builder
 */
type RerankTellMeMoreButtonClickedEvent = CommonEvent<{
  name: 'Rerank Tell Me More Button Clicked';
  payload: {
    /** The context/screen from which the button was clicked. */
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the user clicks the "Upgrade Cluster" button in
 * the rerank version warning banner.
 *
 * @category Aggregation Builder
 */
type RerankUpgradeClusterButtonClickedEvent = CommonEvent<{
  name: 'Rerank Upgrade Cluster Button Clicked';
  payload: {
    /** The context/screen from which the button was clicked. */
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the user clicks the "Project Settings" button in
 * the rerank not enabled banner.
 *
 * @category Aggregation Builder
 */
type RerankProjectSettingsButtonClickedEvent = CommonEvent<{
  name: 'Rerank Project Settings Button Clicked';
  payload: {
    /** The context/screen from which the button was clicked. */
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the user clicks the "View $rerank Usage and Rate
 * Limits" link in the stage toolbar or focus mode header.
 *
 * @category Aggregation Builder
 */
type RerankViewUsageAndRateLimitsLinkClickedEvent = CommonEvent<{
  name: 'Rerank View Usage And Rate Limits Link Clicked';
  payload: {
    context: RerankTelemetryContext;
  };
}>;

/**
 * This event is fired when the search extension rate limit exceeded banner
 * is shown to the user.
 *
 * @category Aggregation Builder
 */
type SearchExtensionRateLimitBannerShownEvent = CommonEvent<{
  name: 'Search Extension Rate Limit Banner Shown';
  payload: {
    /** The context/screen from which the banner was shown. */
    context: 'Search Extension Rate Limit Banner';
    /** The search extension type that triggered the rate limit. */
    search_extension_type: string | null;
    /** The type of rate limit that was exceeded. */
    rate_limit_type: 'billing' | 'rpm' | 'tpm';
  };
}>;

/**
 * This event is fired when the user clicks the billing link in the search
 * extension rate limit banner.
 *
 * @category Aggregation Builder
 */
type SearchExtensionRateLimitBillingLinkClickedEvent = CommonEvent<{
  name: 'Search Extension Rate Limit Billing Link Clicked';
  payload: {
    /** The context/screen from which the link was clicked. */
    context: 'Search Extension Rate Limit Banner';
    /** The search extension type that triggered the rate limit. */
    search_extension_type: string | null;
  };
}>;

/**
 * This event is fired when the user clicks the "View Rate Limit" link in the
 * search extension rate limit banner.
 *
 * @category Aggregation Builder
 */
type SearchExtensionRateLimitPageLinkClickedEvent = CommonEvent<{
  name: 'Search Extension Rate Limit Page Link Clicked';
  payload: {
    /** The context/screen from which the link was clicked. */
    context: 'Search Extension Rate Limit Banner';
    /** The search extension type that triggered the rate limit. */
    search_extension_type: string | null;
    /** Whether the rate limit is requests-per-minute or tokens-per-minute. */
    rate_limit_type: 'rpm' | 'tpm';
  };
}>;

/**
 * This event is fired when a user applies the safe integer fix using
 * codemirror annotation.
 *
 * @category Other
 */
type SafeIntegerFixAppliedEvent = CommonEvent<{
  name: 'Safe Integer Fix Applied';
  payload: {
    source:
      | 'pipeline-editor'
      | 'stage-editor'
      | 'insert-document-editor-json'
      | 'insert-document-editor-shell'
      | 'document-json-editor'
      | 'query-bar-editor'
      | 'bulk-update-editor';
  };
}>;

export type TelemetryEvent =
  | AggregationCanceledEvent
  | AggregationCopiedEvent
  | AggregationDeletedEvent
  | AggregationEditedEvent
  | AggregationExecutedEvent
  | AggregationExplainedEvent
  | AggregationExportedEvent
  | AggregationExportOpenedEvent
  | AggregationOpenedEvent
  | AggregationSavedAsViewEvent
  | AggregationSavedEvent
  | AggregationSidePanelOpenedEvent
  | AggregationTimedOutEvent
  | AggregationUseCaseAddedEvent
  | AggregationUseCaseSavedEvent
  | AssistantPromptSubmittedEvent
  | AssistantSuggestedPromptSelectedEvent
  | AssistantResponseFailedEvent
  | AssistantFailedEvent
  | AssistantFeedbackSubmittedEvent
  | AssistantEntryPointUsedEvent
  | AssistantConfirmationSubmittedEvent
  | AssistantResponseGeneratedEvent
  | AtlasConnectionErrorTroubleshootingSuccessEvent
  | AtlasConnectionErrorTroubleshootingFailedEvent
  | AiOptInModalShownEvent
  | AiOptInModalDismissedEvent
  | AiGenerateQueryClickedEvent
  | AiGenerateQueryClosedEvent
  | AiPromptSubmittedEvent
  | AiQueryFeedbackEvent
  | AiResponseFailedEvent
  | AiResponseGeneratedEvent
  | ApplicationLaunchedEvent
  | AtlasLinkClickedEvent
  | AtlasSearchIndexesForViewLinkClickedEvent
  | AtlasSignInCanceledEvent
  | AtlasSignInErrorEvent
  | AtlasSignInTimedOutEvent
  | AtlasSignInPromptShownEvent
  | AtlasSignInStartedEvent
  | AtlasSignInSuccessEvent
  | AtlasSignOutEvent
  | AutoupdateAcceptedEvent
  | AutoupdateDismissedEvent
  | ApplicationRestartAcceptedEvent
  | AutoupdateEnabledEvent
  | AutoupdateDisabledEvent
  | BulkDeleteExecutedEvent
  | BulkDeleteOpenedEvent
  | BulkUpdateExecutedEvent
  | BulkUpdateFavoritedEvent
  | BulkUpdateOpenedEvent
  | CollectionCreatedEvent
  | CollectionDroppedEvent
  | CollectionRenamedEvent
  | ConnectionAttemptEvent
  | ConnectionCreatedEvent
  | ConnectionDisconnectedEvent
  | ConnectionExportedEvent
  | ConnectionFailedEvent
  | ConnectionImportedEvent
  | ConnectionRemovedEvent
  | CreateSearchIndexForViewClickedEvent
  | CurrentOpShowOperationDetailsEvent
  | DatabaseCreatedEvent
  | DatabaseDroppedEvent
  | DataModelingDiagramCollectionAdded
  | DataModelingDiagramCollectionRemoved
  | DataModelingDiagramCollectionRenamed
  | DataModelingCreateDiagramModalOpened
  | DataModelingDiagramCreationStarted
  | DataModelingDiagramCreationRelationshipInferralStarted
  | DataModelingDiagramCreated
  | DataModelingDiagramCreationCancelled
  | DataModelingDiagramCreationFailed
  | DataModelingAddDBCollectionsModalOpened
  | DataModelingAddDBCollectionsStarted
  | DataModelingAddDBCollectionsSucceeded
  | DataModelingAddDBCollectionsFailed
  | DataModelingAddDBCollectionsCancelled
  | DataModelingDiagramExported
  | DataModelingDiagramFieldAdded
  | DataModelingDiagramFieldRemoved
  | DataModelingDiagramFieldRenamed
  | DataModelingDiagramFieldTypeChanged
  | DataModelingDiagramImported
  | DataModelingDiagramRelationshipAdded
  | DataModelingDiagramRelationshipEdited
  | DataModelingDiagramRelationshipDeleted
  | DeleteExportedEvent
  | DeleteExportOpenedEvent
  | DetailViewHideOperationDetailsEvent
  | DetailViewKillOpEvent
  | DocumentClonedEvent
  | DocumentCopiedEvent
  | DocumentDeletedEvent
  | DocumentFieldAddedEvent
  | DocumentFieldRemovedEvent
  | DocumentInsertCancelledEvent
  | DocumentInsertFailedEvent
  | DocumentInsertedEvent
  | DocumentUpdateCancelledEvent
  | DocumentUpdatedEvent
  | DocumentViewChangedEvent
  | DrawerSectionOpenedEvent
  | DrawerSectionClosedEvent
  | EditorTypeChangedEvent
  | ErrorFetchingAttributesEvent
  | ExplainPlanExecutedEvent
  | ExportCompletedEvent
  | ExportOpenedEvent
  | ExtendedJSONConversionAttemptedEvent
  | FocusModeClosedEvent
  | FocusModeOpenedEvent
  | GuideCueShownEvent
  | GuideCueDismissedEvent
  | GuideCueGroupDismissedEvent
  | IdentifyEvent
  | ImportCompletedEvent
  | ImportErrorLogOpenedEvent
  | ImportOpenedEvent
  | IndexCreatedEvent
  | IndexCreateFailedEvent
  | IndexCreateOpenedEvent
  | IndexDroppedEvent
  | IndexEditedEvent
  | MyQueriesFilterEvent
  | MyQueriesSearchEvent
  | MyQueriesSortEvent
  | NewConnectionEvent
  | OpenShellEvent
  | PerformanceAdvisorClickedEvent
  | PerformancePausedEvent
  | PerformanceResumedEvent
  | PipelineAiFeedbackEvent
  | AssistantToolCallApprovalEvent
  | QueryEditedEvent
  | QueryResetClickedEvent
  | QueryExecutedEvent
  | QueryExportedEvent
  | QueryExportOpenedEvent
  | QueryHistoryClosedEvent
  | QueryHistoryFavoriteAddedEvent
  | QueryHistoryFavoriteCopiedEvent
  | QueryHistoryFavoriteRemovedEvent
  | QueryHistoryFavoritesEvent
  | QueryHistoryFavoriteUsedEvent
  | QueryHistoryOpenedEvent
  | QueryHistoryRecentEvent
  | QueryHistoryRecentUsedEvent
  | QueryResultsRefreshedEvent
  | SchemaAnalysisStartedEvent
  | SchemaAnalysisFailedEvent
  | SchemaAnalysisCancelledEvent
  | SchemaAnalyzedEvent
  | SchemaExportedEvent
  | SchemaExportFailedEvent
  | SchemaValidationAddedEvent
  | SchemaValidationEditedEvent
  | SchemaValidationUpdatedEvent
  | SchemaValidationGeneratedEvent
  | ScreenEvent
  | ShellEvent
  | SignalActionButtonClickedEvent
  | SignalClosedEvent
  | SignalLinkClickedEvent
  | SignalOpenedEvent
  | SignalShownEvent
  | SettingChangedEvent
  | SwitchViewTypeEvent
  | ThemeChangedEvent
  | UpdateExportedEvent
  | UpdateExportOpenedEvent
  | ViewUpdatedEvent
  | SecretStorageNotAvailableEvent
  | FirstContentfulPaintEvent
  | LargestContentfulPaintEvent
  | FirstInputDelayEvent
  | CumulativeLayoutShiftEvent
  | TimeToFirstByteEvent
  | ExperimentViewedEvent
  | CreateIndexButtonClickedEvent
  | CreateIndexModalCancelled
  | CreateIndexModalClosed
  | CreateIndexNewFieldAdded
  | CreateIndexOptionsClicked
  | UUIDEncounteredEvent
  | ContextMenuOpened
  | ContextMenuItemClicked
  | MockDataGeneratorCtaButtonViewedEvent
  | MockDataGeneratorClickedEvent
  | MockDataGeneratorScreenViewedEvent
  | MockDataGeneratorScreenProceededEvent
  | MockDataGeneratorDismissedEvent
  | MockDataDocumentCountChangedEvent
  | MockDataScriptGeneratedEvent
  | MockDataScriptCopiedEvent
  | SearchIndexEditLinkClickedEvent
  | SearchIndexViewIndexesLinkClickedEvent
  | SearchIndexCreateLinkClickedEvent
  | SearchIndexViewDefinitionLinkClickedEvent
  | SearchIndexViewIndexesButtonClickedEvent
  | IndexCreateActionClickedEvent
  | IndexEditActionClickedEvent
  | IndexDropActionClickedEvent
  | IndexRefreshClickedEvent
  | SearchIndexCreateSubmittedEvent
  | SearchIndexCreateCancelledEvent
  | SearchIndexEditSubmittedEvent
  | SearchIndexEditCancelledEvent
  | SidebarConnectionsCollapsedAllEvent
  | SidebarConnectionsActiveConnectionsFilterEvent
  | FolderCreationFormOpenedEvent
  | FolderCreationFormCancelledEvent
  | FolderCreatedEvent
  | FolderDeletedEvent
  | FolderRenamedEvent
  | FolderColorAssignedEvent
  | ConnectionsFolderChangeEvent
  | ManageSearchIndexesLinkClickedEvent
  | RenderProcessGoneEvent
  | SearchIndexStatusDetailsLinkClickedEvent
  | RerankNotEnabledBannerShownEvent
  | RerankVersionWarningBannerShownEvent
  | RerankFirstStageBannerDismissedEvent
  | RerankFirstStageBannerLearnMoreClickedEvent
  | RerankAddSearchStageButtonClickedEvent
  | RerankLearnAboutSearchButtonClickedEvent
  | RerankTellMeMoreButtonClickedEvent
  | RerankUpgradeClusterButtonClickedEvent
  | RerankProjectSettingsButtonClickedEvent
  | RerankViewUsageAndRateLimitsLinkClickedEvent
  | SearchExtensionRateLimitBannerShownEvent
  | SearchExtensionRateLimitBillingLinkClickedEvent
  | SearchExtensionRateLimitPageLinkClickedEvent
  | SafeIntegerFixAppliedEvent;
