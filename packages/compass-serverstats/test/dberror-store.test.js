'use strict';
const { expect } = require('chai');
const DBErrorStore = require('../src/stores/dberror-store');

describe('DBErrorStore', function () {
  describe('#shouldStopPolling', function () {
    it('does not stop polling for killOp errors alone', function () {
      expect(DBErrorStore.shouldStopPolling([{ ops: 'killOp' }])).to.equal(
        false
      );
    });

    it('stops polling when a polled command has an error', function () {
      for (const ops of ['top', 'currentOp', 'serverStatus']) {
        expect(
          DBErrorStore.shouldStopPolling([{ ops: 'killOp' }, { ops }])
        ).to.equal(true);
      }
    });
  });
});
