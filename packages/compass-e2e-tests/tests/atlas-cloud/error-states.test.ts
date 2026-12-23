import type { Compass } from '../../helpers/compass.ts';
import { cleanup, init, screenshotIfFailed } from '../../helpers/compass.ts';
import {
  context,
  assertTestingWebAtlasCloud,
  isTestingWebAtlasCloud,
} from '../../helpers/test-runner-context.ts';

describe('Error states', function () {
  let compass: Compass;

  before(function () {
    if (!isTestingWebAtlasCloud()) {
      this.skip();
    }
  });

  afterEach(async function () {
    await compass.browser.mockRestoreAll();
    await screenshotIfFailed(compass, this.currentTest);
    await cleanup(compass);
  });

  it('should show error state if fetching connection info failed initially', async function () {
    compass = await init(this.test?.fullTitle(), {
      async onBeforeNavigate(browser) {
        assertTestingWebAtlasCloud(context);
        const mock = await browser.mock(
          `/explorer/v1/groups/${context.atlasCloudProjectId}/clusters/connectionInfo`
        );
        // Not respondOnce: an earlier prefetch of the same URL can use up the
        // mock before Compass's own request
        mock.respond('Failed to fetch', { statusCode: 500 });
      },
    });

    await compass.browser
      .$(
        '//*[contains(text(), "An error occurred while querying your MongoDB deployment")]'
      )
      .waitForDisplayed();
  });

  it('should show error state if fetching preferences failed initially', async function () {
    compass = await init(this.test?.fullTitle(), {
      skipSharedConfigOnStart: true,
      async onBeforeNavigate(browser) {
        assertTestingWebAtlasCloud(context);
        const mock = await browser.mock(
          `/explorer/v1/groups/${context.atlasCloudProjectId}/preferences`
        );
        // Abort all the requests. More reliable here than mock.respond due to prefetch
        // on cloud and compass side.
        mock.abort();
      },
    });

    await compass.browser
      .$(`//*[contains(text(), "If you're experiencing a critical issue")]`)
      .waitForDisplayed({ timeout: 30000 });
  });
});
