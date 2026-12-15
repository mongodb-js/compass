import { expect } from 'chai';
import sinon from 'sinon';
import { createFakeDirectory, createFakeFileHandle } from '../../test/files';
import { overrideProperty } from '../../test/override-property';
import { createImportErrorLog } from './import-error-log';

const DAY = 24 * 60 * 60 * 1000;

describe('createImportErrorLog', function () {
  let fakeDirectory: ReturnType<typeof createFakeDirectory>;
  let showSaveFilePicker: sinon.SinonStub;
  let restoreStorage: () => void;
  let restorePicker: () => void;

  beforeEach(function () {
    fakeDirectory = createFakeDirectory();
    restoreStorage = overrideProperty(navigator, 'storage', {
      getDirectory: () => Promise.resolve(fakeDirectory.directory),
    });
    showSaveFilePicker = sinon.stub();
    restorePicker = overrideProperty(
      window,
      'showSaveFilePicker',
      showSaveFilePicker
    );
  });

  afterEach(function () {
    restorePicker();
    restoreStorage();
  });

  it('save every written error as a JSON line', async function () {
    const target = createFakeFileHandle('import-test.csv.log');
    showSaveFilePicker.resolves(target.handle);
    const log = await createImportErrorLog();

    log.write({ name: 'Error', message: 'first' });
    log.write({ name: 'Error', message: 'second' });
    await log.close();
    await log.save('import-test.csv.log');

    expect(showSaveFilePicker).to.have.been.calledOnceWith({
      suggestedName: 'import-test.csv.log',
    });
    expect(target.state.closed).to.equal(true);
    expect(target.text()).to.equal(
      '{"name":"Error","message":"first"}\n' +
        '{"name":"Error","message":"second"}\n'
    );
  });

  it('remove the previous log and stale logs but keep recent ones', async function () {
    const first = await createImportErrorLog();
    await first.close();
    fakeDirectory.addFile('import-errors-stale.log', Date.now() - 2 * DAY);
    fakeDirectory.addFile('import-errors-other-window.log', Date.now());
    fakeDirectory.addFile('unrelated.log', Date.now() - 2 * DAY);

    const second = await createImportErrorLog();
    await second.close();

    expect(fakeDirectory.created).to.have.lengthOf(2);
    expect(fakeDirectory.names()).to.have.members([
      'import-errors-other-window.log',
      'unrelated.log',
      fakeDirectory.created[1],
    ]);
  });

  it('reject with AbortError when the user closes the save picker', async function () {
    showSaveFilePicker.rejects(
      new DOMException('The user aborted a request.', 'AbortError')
    );
    const log = await createImportErrorLog();
    await log.close();

    const error = await log.save('import-test.csv.log').catch((e) => e);

    expect(error).to.have.property('name', 'AbortError');
  });
});
