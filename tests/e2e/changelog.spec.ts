import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const { version: packageVersion } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { version: string };
const escapedVersion = packageVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('opens the bundled changelog from the footer and remembers seen versions', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('cs-fairy.language', 'de');
    localStorage.setItem('cs-fairy.changelog.seen-version', '1.4.1');
  });
  const externalRequests: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && !url.startsWith('http://localhost:5174/')) {
      externalRequests.push(url);
    }
  });

  await page.goto('/');
  const versionButton = page.locator('.page-footer .app-version');
  await expect(versionButton).toBeVisible();
  await expect(versionButton).toHaveAttribute(
    'aria-label',
    new RegExp(`^Version ${escapedVersion} · Commit .+ – neue Änderungen anzeigen$`),
  );
  await expect(versionButton.locator('.app-version-new-dot')).toBeVisible();

  await versionButton.click();
  const deDialog = page.getByRole('dialog', { name: 'Was ist neu?' });
  await expect(deDialog).toBeVisible();
  await expect(deDialog).toContainText('Diese Version');
  await expect(deDialog).toContainText('Garne im Bereich Markieren mit einer Raute parken');

  const releaseCards = deDialog.locator('details.release-card');
  await expect(releaseCards.first()).toHaveAttribute('open', '');
  await expect(releaseCards.nth(1)).not.toHaveAttribute('open', '');
  await releaseCards.nth(1).locator('summary').click();
  await expect(releaseCards.nth(1)).toHaveAttribute('open', '');
  await expect(deDialog.getByRole('link', { name: 'Alle Releases auf GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/Miayl/cs-fairy/releases',
  );
  expect(await page.evaluate(() => localStorage.getItem('cs-fairy.changelog.seen-version'))).toBe(
    packageVersion,
  );

  await page.keyboard.press('Escape');
  await expect(deDialog).not.toBeVisible();
  await expect(versionButton).toBeFocused();
  await expect(versionButton.locator('.app-version-new-dot')).toHaveCount(0);

  await page
    .getByRole('group', { name: 'Sprache', exact: true })
    .getByRole('button', { name: 'English', exact: true })
    .click();
  await expect(versionButton).toHaveAttribute(
    'aria-label',
    new RegExp(`^Version ${escapedVersion} · Commit .+ – show changes$`),
  );
  await versionButton.click();
  const enDialog = page.getByRole('dialog', { name: "What's new?" });
  await expect(enDialog).toBeVisible();
  await expect(enDialog).toContainText('This version');
  await expect(enDialog).toContainText('Park flosses in Marking with a diamond marker');
  await enDialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(enDialog).not.toBeVisible();
  expect(externalRequests).toEqual([]);
});

test('keeps the changelog dialog usable on narrow viewports', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'en'));
  await page.goto('/');
  await page.locator('.page-footer .app-version').click();

  const dialog = page.getByRole('dialog', { name: "What's new?" });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      overflowX: element.scrollWidth > element.clientWidth + 1,
    };
  });
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth);
  expect(bounds.top).toBeGreaterThanOrEqual(0);
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportHeight);
  expect(bounds.overflowX).toBe(false);
  await expect(dialog.getByRole('button', { name: 'Close', exact: true }).last()).toBeVisible();
});
