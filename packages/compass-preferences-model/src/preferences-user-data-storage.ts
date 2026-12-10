import {
  type UserDataBackend,
  type z,
  UserData,
} from '@mongodb-js/compass-user-data';
import { createLogger } from '@mongodb-js/compass-logging';
import {
  getDefaultsForStoredPreferences,
  getPreferencesValidator,
  listEncryptedStoredPreferences,
} from './preferences-schema';
import type {
  AllPreferences,
  StoredPreferences,
  StoredPreferencesValidator,
} from './preferences-schema';
import type { PreferencesStorage } from './preferences-storage';

const { log, mongoLogId } = createLogger('COMPASS-PREFERENCES');

export type PreferencesSafeStorage = {
  // ~ partial Electron.SafeStorage
  decryptString(encrypted: Buffer): string;
  encryptString(plainText: string): Buffer;
};

export type UserDataPreferencesStorageOptions = {
  /**
   * Encrypts the secret parts of preferences. Without it secrets are stored
   * as they are, which is right where the storage encrypts them itself (the
   * Atlas user-data service does)
   */
  safeStorage?: PreferencesSafeStorage;
  overrides?: Partial<AllPreferences>;
};

type StoredInput = z.input<StoredPreferencesValidator>;

/**
 * Stored preferences in either environment. Preferences that cannot be read
 * are replaced by the defaults (see `loadError`), and the next change
 * overwrites what is stored, so a broken document never locks the user out.
 */
export class UserDataPreferencesStorage implements PreferencesStorage {
  private readonly defaultPreferences = getDefaultsForStoredPreferences();
  private readonly validator = getPreferencesValidator();
  private readonly userData: UserData<
    StoredPreferencesValidator,
    'AppPreferences'
  >;
  private readonly safeStorage?: PreferencesSafeStorage;
  private readonly overrides: Partial<AllPreferences>;
  private preferences: StoredPreferences = getDefaultsForStoredPreferences();
  loadError?: Error;

  constructor(
    backend: UserDataBackend,
    { safeStorage, overrides = {} }: UserDataPreferencesStorageOptions = {}
  ) {
    this.userData = new UserData(this.validator, 'AppPreferences', backend);
    this.safeStorage = safeStorage;
    this.overrides = overrides;
  }

  async setup() {
    try {
      this.preferences =
        (await this.readPreferences()) ?? this.defaultPreferences;
      this.loadError = undefined;
    } catch (error) {
      this.loadError = error as Error;
      log.error(
        mongoLogId(1_001_000_467),
        'Preferences',
        'Failed to load stored preferences, using the defaults',
        { error: this.loadError.message }
      );
    }
  }

  private encryptSecrets(preferences: StoredInput): StoredInput {
    const { safeStorage } = this;
    if (!safeStorage) return preferences;
    const copy = { ...preferences } as Record<string, unknown>;
    for (const [key, { extract }] of listEncryptedStoredPreferences()) {
      if (copy[key]) {
        // The PreferenceDefinition typing ensures that only string properties can be encrypted
        const extracted = extract(copy[key] as string);
        copy[key] = JSON.stringify({
          remainder: extracted.remainder,
          secrets: safeStorage
            .encryptString(extracted.secrets)
            .toString('base64'),
        });
      }
    }
    return copy as StoredInput;
  }

  private decryptSecrets(preferences: StoredPreferences): StoredPreferences {
    const { safeStorage } = this;
    if (!safeStorage) return preferences;
    const copy = { ...preferences } as Record<string, unknown>;
    for (const [key, { merge }] of listEncryptedStoredPreferences()) {
      if (!copy[key]) continue;
      try {
        const stored = JSON.parse(copy[key] as string);
        copy[key] = merge({
          remainder: stored.remainder,
          secrets: safeStorage.decryptString(
            Buffer.from(stored.secrets, 'base64')
          ),
        });
      } catch (error) {
        // Only this preference is lost, rather than all of them
        delete copy[key];
        log.error(
          mongoLogId(1_001_000_468),
          'Preferences',
          'Failed to decrypt a stored preference',
          { key, error: (error as Error).message }
        );
      }
    }
    return copy as StoredPreferences;
  }

  private async readPreferences(): Promise<StoredPreferences | undefined> {
    const stored = await this.userData.readOne({ ignoreErrors: false });
    return stored && this.decryptSecrets(stored);
  }

  getPreferences(): StoredPreferences {
    return {
      ...this.defaultPreferences,
      ...this.preferences,
      ...this.overrides,
    };
  }

  async updatePreferences(attributes: Partial<StoredInput>) {
    // Read again so changes saved elsewhere since setup are kept; what cannot
    // be read is overwritten
    const current =
      (await this.readPreferences().catch(() => undefined)) ?? this.preferences;
    const updated = { ...current, ...attributes };
    if (!(await this.userData.write(this.encryptSecrets(updated)))) {
      throw new Error('Failed to save preferences');
    }
    this.preferences = this.validator.parse(updated);
    this.loadError = undefined;
  }
}
