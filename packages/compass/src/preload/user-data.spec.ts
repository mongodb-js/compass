import { expect } from 'chai';
import sinon from 'sinon';
import type { UserDataBackend } from '@mongodb-js/compass-user-data';
import { exposeUserDataBridge } from './user-data';

describe('exposeUserDataBridge', function () {
  let ipcRenderer: { invoke: sinon.SinonStub };
  let contextBridge: { exposeInMainWorld: sinon.SinonStub };

  beforeEach(function () {
    ipcRenderer = {
      invoke: sinon.stub().resolves(['{}']),
    };
    contextBridge = { exposeInMainWorld: sinon.stub() };
  });

  it('forwards bridge calls to main', async function () {
    const target = {} as Window & { compassUserData?: UserDataBackend };
    exposeUserDataBridge(target, ipcRenderer, contextBridge, false);

    const docs = await target.compassUserData?.list('Users');

    expect(docs).to.deep.equal(['{}']);
    expect(ipcRenderer.invoke).to.have.been.calledOnceWithExactly(
      'compass:user-data',
      'list',
      'Users'
    );
    expect(contextBridge.exposeInMainWorld).to.not.have.been.called;
  });

  it('exposes the bridge through the context bridge when isolated', function () {
    const target = {} as Window;
    exposeUserDataBridge(target, ipcRenderer, contextBridge, true);

    expect(contextBridge.exposeInMainWorld).to.have.been.calledOnceWith(
      'compassUserData'
    );
    expect(target).to.not.have.property('compassUserData');
  });
});
