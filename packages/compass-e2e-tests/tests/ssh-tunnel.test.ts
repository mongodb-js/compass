import { once } from 'node:events';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { expect } from 'chai';
import ssh2 from 'ssh2';
import {
  cleanup,
  type Compass,
  getDefaultConnectionStrings,
  init,
  screenshotIfFailed,
  skipForWeb,
} from '../helpers/compass.ts';
import { createNumbersCollection } from '../helpers/mongo-clients.ts';
import * as Selectors from '../helpers/selectors.ts';

// Only the SSH server can resolve this destination, so a direct connection
// cannot make the test pass if Compass ignores the tunnel settings.
const remoteHost = 'mongo.invalid';
const remotePort = 27017;
const username = 'compass';
const password = 'test-password';

async function startSSHServer() {
  const target = new URL(getDefaultConnectionStrings(0));
  const hostKey = ssh2.utils.generateKeyPairSync('ed25519');
  const ssh = new ssh2.Server({ hostKeys: [hostKey.private] }, (client) => {
    client.on('error', () => client.end());
    client.on('authentication', (ctx) => {
      if (
        ctx.method === 'password' &&
        ctx.username === username &&
        ctx.password === password
      ) {
        ctx.accept();
      } else {
        ctx.reject(['password']);
      }
    });

    client.on('tcpip', (accept, reject, { destIP, destPort }) => {
      if (destIP !== remoteHost || destPort !== remotePort) {
        return reject();
      }
      const channel = accept();
      const socket = connect(Number(target.port), target.hostname);
      channel.pipe(socket).pipe(channel);
      channel.on('error', () => socket.destroy());
      channel.on('close', () => socket.destroy());
      socket.on('error', () => channel.close());
      socket.on('close', () => channel.close());
    });
  });

  // ssh2 only reports a connection after receiving the SSH header. Track TCP
  // sockets from accept so a stalled handshake cannot block server shutdown.
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    ssh.injectSocket(socket);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  return {
    port: (server.address() as AddressInfo).port,
    async stop() {
      const closed = once(server, 'close');
      server.close();
      for (const socket of sockets) {
        socket.destroy();
      }
      await closed;
    },
  };
}

describe('SSH tunnel', function () {
  let compass: Compass;
  let server: Awaited<ReturnType<typeof startSSHServer>>;

  before(async function () {
    skipForWeb(this, 'SSH tunnels are only available in desktop Compass');
    server = await startSSHServer();
    compass = await init(this.test?.fullTitle());
  });

  afterEach(async function () {
    await screenshotIfFailed(compass, this.currentTest);
  });

  after(async function () {
    try {
      await cleanup(compass);
    } finally {
      await server?.stop();
    }
  });

  it('lists databases through a password-authenticated SSH tunnel', async function () {
    await createNumbersCollection('numbers', 1);
    const { browser } = compass;
    const connectionName = 'SSH tunnel';
    await browser.connectWithConnectionForm(
      {
        connectionName,
        hosts: [`${remoteHost}:${remotePort}`],
        directConnection: true,
        proxyMethod: 'password',
        sshPasswordHost: '127.0.0.1',
        sshPasswordPort: String(server.port),
        sshPasswordUsername: username,
        sshPasswordPassword: password,
      },
      { connectionStatus: 'either' }
    );

    const error = browser.$(Selectors.ConnectionToastErrorText);
    if (await error.isDisplayed()) {
      expect.fail(await error.getText());
    }
    const id = await browser.getConnectionIdByName(connectionName);
    await browser.$(Selectors.sidebarDatabase(id, 'test')).waitForDisplayed();
  });
});
