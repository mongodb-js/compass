import type { CompassBrowser } from '../compass-browser.ts';

export async function expandAccordion(
  browser: CompassBrowser,
  selector: string
): Promise<boolean> {
  // selector matches <summary>; the open state lives on its parent <details>
  const summary = browser.$(selector);
  await summary.waitForDisplayed();
  const details = summary.$('..');

  if ((await details.getAttribute('open')) === null) {
    await summary.click();
    await browser.waitUntil(async () => {
      return (await details.getAttribute('open')) !== null;
    });
    return false; // it was collapsed and had to expand
  }

  return true; // it was expanded already
}
