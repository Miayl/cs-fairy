import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { PWA_UPDATE_PROMPT_COOLDOWN_MS } from '../../src/lib/pwa/update-check';

const sampleHeicFixture = fileURLToPath(new URL('../e2e/fixtures/sample.heic', import.meta.url));
const keyLegendFixture = fileURLToPath(new URL('../e2e/fixtures/key-legend.svg', import.meta.url));

type TestWindow = Window & {
  __pwaUpdateMarker?: string;
  __advanceTime?: (ms: number) => void;
};

async function waitForServiceWorkerControl(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
}

async function hasWaitingWorker(page: Page): Promise<boolean> {
  return page.evaluate(async () =>
    Boolean((await navigator.serviceWorker.getRegistration())?.waiting),
  );
}

test('serves the local manifest, registers the service worker, and works offline', async ({
  page,
  context,
  browserName,
}) => {
  test.setTimeout(180_000);
  await page.goto('/');

  const manifest = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link) throw new Error('Manifest link missing');
    const response = await fetch(link.href);
    return (await response.json()) as {
      name: string;
      short_name: string;
      display: string;
      theme_color: string;
      start_url: string;
      scope: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
    };
  });
  expect(manifest).toMatchObject({
    name: 'Cross Stitch Fairy Local',
    short_name: 'Cross Stitch Fairy Local',
    display: 'standalone',
    theme_color: '#b59cf5',
    start_url: './',
    scope: './',
  });
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ src: 'icons/local/icon-192.png', sizes: '192x192' }),
      expect.objectContaining({ src: 'icons/local/icon-512.png', sizes: '512x512' }),
      expect.objectContaining({
        src: 'icons/local/icon-maskable-512.png',
        sizes: '512x512',
        purpose: 'maskable',
      }),
    ]),
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    '/icons/local/apple-touch-icon.png',
  );

  const installButton = page.getByRole('button', { name: 'Install app', exact: true });
  await expect(installButton).toHaveClass(/button-primary/);
  await installButton.click();
  const installDialog = page.getByRole('dialog', { name: 'Install app', exact: true });
  await expect(installDialog).toBeVisible();
  if (browserName === 'firefox') {
    await expect(installDialog).toContainText('Firefox on desktop cannot install web apps.');
  } else {
    await expect(installDialog).toContainText('Open the browser menu');
  }
  await installDialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(installDialog).not.toBeVisible();

  await waitForServiceWorkerControl(page);

  const cachedPaths = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        paths.push(new URL(request.url).pathname);
      }
    }
    return paths;
  });
  expect(cachedPaths).toContain('/ocr/worker.min.js');
  expect(cachedPaths).toContain('/ocr/eng.traineddata.gz');
  expect(cachedPaths).toContain('/ocr/core/tesseract-core-simd-lstm.wasm.js');
  expect(cachedPaths.some((path) => /\/assets\/heic-to-.*\.js$/.test(path))).toBe(true);
  expect(cachedPaths).toContain('/icons/local/icon-192.png');
  expect(cachedPaths).not.toContain('/icons/cloud/icon-192.png');

  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Cross Stitch Fairy', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Project name').fill('Offline-Projekt');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Offline-Projekt' })).toBeVisible();

  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(sampleHeicFixture);
  const imageCards = page.locator('.image-card');
  await expect(imageCards).toHaveCount(1);
  await expect(imageCards.nth(0).locator('h3')).toHaveText('sample.heic');
  await expect(imageCards.nth(0).locator('.image-meta')).toContainText('96 × 72 px');
  await expect(imageCards.nth(0).locator('img')).toBeVisible();

  await page.locator('.import-panel').getByLabel('Image type').selectOption('key');
  await imageInput.setInputFiles(keyLegendFixture);
  await expect(imageCards).toHaveCount(2);
  await expect(imageCards.nth(1).locator('h3')).toHaveText('key-legend.svg');

  await page.getByRole('button', { name: 'Assignment', exact: true }).click();
  await page.getByRole('button', { name: /Extract flosses from legend/ }).click();
  const ocrDialog = page.locator('dialog.key-extraction-dialog');
  await expect(ocrDialog).toBeVisible();
  const stageBox = await ocrDialog.locator('.key-image-viewport .image-stage').boundingBox();
  expect(stageBox).not.toBeNull();
  if (!stageBox) return;
  await page.mouse.move(stageBox.x + stageBox.width * 0.03, stageBox.y + stageBox.height * 0.03);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width * 0.97, stageBox.y + stageBox.height * 0.97, {
    steps: 4,
  });
  await page.mouse.up();
  await ocrDialog.getByRole('button', { name: 'Scan legend', exact: true }).click();
  await expect(ocrDialog.locator('.key-candidate-card')).toHaveCount(4, { timeout: 90_000 });
  await ocrDialog.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(ocrDialog).not.toBeVisible();

  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^Offline-Projekt-\d{4}-\d{2}-\d{2}\.csfairy$/);
  await context.setOffline(false);
});

test('shows the update prompt and reloads only after confirmation', async ({ page }) => {
  test.setTimeout(120_000);
  const swPath = resolve('dist/sw.js');
  const originalSw = readFileSync(swPath);
  try {
    await page.goto('/');
    await waitForServiceWorkerControl(page);

    await page.evaluate(() => {
      (window as TestWindow).__pwaUpdateMarker = 'before-update';
    });
    writeFileSync(
      swPath,
      Buffer.concat([originalSw, Buffer.from(`\n// pwa-update-test-${Date.now()}\n`)]),
    );
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    });

    await expect.poll(() => hasWaitingWorker(page)).toBe(true);
    await expect(page.getByText('New version available', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as TestWindow).__pwaUpdateMarker)).toBe(
      'before-update',
    );

    await page.getByRole('button', { name: 'Later', exact: true }).click();
    await expect(page.getByText('New version available', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => (window as TestWindow).__pwaUpdateMarker)).toBe(
      'before-update',
    );

    await page.reload();
    await expect(page.getByText('New version available', { exact: true })).toBeVisible();
    await page.evaluate(() => {
      const realNow = Date.now.bind(Date);
      let offset = 0;
      (window as TestWindow).__advanceTime = (ms) => {
        offset += ms;
      };
      Date.now = () => realNow() + offset;
    });
    await page.getByRole('button', { name: 'Later', exact: true }).click();
    await expect(page.getByText('New version available', { exact: true })).toHaveCount(0);

    await page.getByLabel('Project name').fill('Update-Test');
    await page.getByRole('button', { name: 'Create project', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Update-Test' })).toBeVisible();
    await expect(page.getByText('New version available', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await expect(page.getByText('New version available', { exact: true })).toHaveCount(0);

    await page.evaluate((ms) => {
      (window as TestWindow).__advanceTime?.(ms);
    }, PWA_UPDATE_PROMPT_COOLDOWN_MS);
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Update-Test' })).toBeVisible();
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await expect(page.getByText('New version available', { exact: true })).toBeVisible();

    await page.evaluate(() => {
      (window as TestWindow).__pwaUpdateMarker = 'before-reload';
    });
    const reloaded = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Reload now', exact: true }).click();
    await reloaded;
    await expect
      .poll(() => page.evaluate(() => (window as TestWindow).__pwaUpdateMarker))
      .toBeUndefined();
    await expect.poll(() => hasWaitingWorker(page)).toBe(false);
    await expect(
      page.getByRole('heading', { name: 'Cross Stitch Fairy', exact: true }),
    ).toBeVisible();
  } finally {
    writeFileSync(swPath, originalSw);
  }
});
