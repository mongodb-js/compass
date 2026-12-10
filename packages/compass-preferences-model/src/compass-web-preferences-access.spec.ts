import { expect } from 'chai';
import Sinon from 'sinon';
import {
  AtlasUserDataBackend,
  type AtlasServiceLike,
} from '@mongodb-js/compass-user-data';
import { CompassWebPreferencesAccess } from './compass-web-preferences-access';
import { UserDataPreferencesStorage } from './preferences-user-data-storage';

describe('CompassWebPreferencesAccess', function () {
  let sandbox: Sinon.SinonSandbox;

  beforeEach(function () {
    sandbox = Sinon.createSandbox();
  });

  afterEach(function () {
    sandbox.restore();
  });

  it('persists user-controlled preferences to the Atlas storage on save', async function () {
    const atlasService: AtlasServiceLike = {
      userDataEndpoint: () => 'https://example.com/ui/userData/AppPreferences',
      userScopedUserDataEndpoint: () =>
        'https://example.com/ui/userData/AppPreferences',
      authenticatedFetch: sandbox.stub(),
    };
    const storage = new UserDataPreferencesStorage(
      new AtlasUserDataBackend(atlasService)
    );
    const updatePreferencesStub = sandbox
      .stub(storage, 'updatePreferences')
      .resolves();

    const access = new CompassWebPreferencesAccess(
      {},
      undefined,
      'atlas',
      storage
    );

    await access.savePreferences({ maxTimeMS: 1000 });

    expect(updatePreferencesStub).to.have.been.calledOnceWith({
      maxTimeMS: 1000,
    });
  });

  it('does not touch the Atlas storage when there is nothing to save', async function () {
    const atlasService: AtlasServiceLike = {
      userDataEndpoint: () => 'https://example.com/ui/userData/AppPreferences',
      userScopedUserDataEndpoint: () =>
        'https://example.com/ui/userData/AppPreferences',
      authenticatedFetch: sandbox.stub(),
    };
    const storage = new UserDataPreferencesStorage(
      new AtlasUserDataBackend(atlasService)
    );
    const updatePreferencesStub = sandbox
      .stub(storage, 'updatePreferences')
      .resolves();

    const access = new CompassWebPreferencesAccess(
      {},
      undefined,
      'atlas',
      storage
    );

    await access.savePreferences({});

    expect(updatePreferencesStub).to.not.have.been.called;
  });

  it('propagates the running environment to the sandbox it creates', async function () {
    const access = new CompassWebPreferencesAccess(undefined, undefined, 'web');
    const sandboxAccess = await access.createSandbox();

    const settingsFor = async (value: CompassWebPreferencesAccess) =>
      Object.keys(await value.getSettingsUIPreferences()).sort();

    expect(await settingsFor(sandboxAccess)).to.deep.equal(
      await settingsFor(access)
    );
  });

  it('keeps role-derived preferences non-editable in the sandbox it creates', async function () {
    const access = new CompassWebPreferencesAccess(undefined, {
      atlasCloudUser: { readOnly: true, timezone: 'UTC' },
    });
    const sandboxAccess = await access.createSandbox();

    const states = await sandboxAccess.getPreferenceStates();

    expect(states).to.include({ readOnly: 'set-cloud-user' });
    // Value seeds like timezone stay editable.
    expect(states).to.not.have.property('timezone');
  });
});
