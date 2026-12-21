import lodash from 'lodash';
import type { CompassBrowser } from '../../compass-browser.ts';
import {
  ATLAS_CLOUD_TEST_UTILS,
  CLOUD_URLS,
  getCloudUrlsForEnvironment,
} from '../../test-runner-context.ts';
import type { AtlasEnvironment } from '../../test-runner-context.ts';

const { template } = lodash;

export async function isAtlasCloudPage(
  browser: CompassBrowser,
  cloudBaseUrl: string,
  projectId: string = ''
) {
  return (await browser.getUrl()).startsWith(`${cloudBaseUrl}/v2/${projectId}`);
}

export async function getProjectIdFromPageUrl(
  browser: CompassBrowser,
  cloudBaseUrl: string
) {
  await browser.waitUntil(() => {
    return isAtlasCloudPage(browser, cloudBaseUrl);
  });
  const [, , projectId] = new URL(await browser.getUrl()).pathname.split('/');
  return projectId;
}

type AtlasHost = 'cloud' | 'account';

async function assertAtlasPage(
  browser: CompassBrowser,
  host: AtlasHost,
  route: string
) {
  const url = await browser.getUrl();
  const hosts = Object.values(CLOUD_URLS).map((urls) =>
    host === 'cloud' ? urls.cloudUrl : urls.accountUrl
  );
  if (!hosts.some((h) => url.startsWith(h))) {
    throw new Error(
      `${route} must be called from an Atlas ${host} page, browser is at ${url}`
    );
  }
}

export async function doCloudFetch<T = any>(
  browser: CompassBrowser,
  url: string,
  init?: Omit<RequestInit, 'body'>,
  body?:
    | { json: Record<string, unknown> | Array<unknown>; form?: never }
    | { json?: never; form: Record<string, string> },
  host: AtlasHost = 'cloud'
): Promise<T> {
  await assertAtlasPage(browser, host, url);
  return browser.execute(
    async (url, init, body) => {
      const csrfHeaders = (() => {
        const token = document.querySelector<HTMLMetaElement>(
          'meta[name=csrf-token]'
        )?.content;
        const time = document.querySelector<HTMLMetaElement>(
          'meta[name=csrf-time]'
        )?.content;
        return token && time
          ? { 'X-CSRF-Token': token, 'X-CSRF-Time': time }
          : null;
      })();
      const res = await fetch(url, {
        ...init,
        ...(body && {
          body: body.json
            ? JSON.stringify(body.json)
            : body.form
              ? new URLSearchParams(body.form)
              : '',
        }),
        headers: {
          ...csrfHeaders,
          ...(body?.json && { 'Content-Type': 'application/json' }),
          ...init?.headers,
        },
      });
      if (!res.ok) {
        const details = {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
          body: await res.text().catch(() => '<could not get response body>'),
        };
        const errorMessage = `Failed to fetch ${url}:\n\n${JSON.stringify(
          details
        )}`;

        throw new Error(errorMessage);
      }
      return res.json().catch((err) => {
        // Easier to continue here than to deal with exceptions: if something
        // really went wrong, any subsequent steps in testing will most
        // definitely fail
        console.error('Failed to parse ok response as json:', err);
        return {};
      });
    },
    url,
    init,
    body
  );
}

export function doAccountFetch<T = any>(
  ...[browser, url, init, body]: Parameters<typeof doCloudFetch>
): Promise<T> {
  return doCloudFetch<T>(browser, url, init, body, 'account');
}

/**
 * Atlas revokes the user's sessions on delete, so close every browser signed in
 * as them first: an open Atlas page would log back in through OIDC and fail
 * with CANNOT_REGISTER_ACCOUNT_BEING_DELETED.
 */
export async function deleteAtlasUser(username: string, env: AtlasEnvironment) {
  const { cloudUrl } = getCloudUrlsForEnvironment(env);
  await fetch(
    new URL(
      template(ATLAS_CLOUD_TEST_UTILS.deleteUser)({ username }),
      cloudUrl
    ),
    { method: 'DELETE' }
  );
}
