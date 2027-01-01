import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { unzipSync, unzlibSync } from 'fflate';

function getPdfContentStreams(bytes: Uint8Array): string[] {
  const text = Buffer.from(bytes).toString('latin1');
  const refs = new Set<string>();
  for (const match of text.matchAll(/\/Type \/Page\b[^\n]*?\/Contents (\d+) 0 R/g)) {
    if (match[1]) refs.add(match[1]);
  }
  const streams: string[] = [];
  for (const ref of refs) {
    const objectStart = text.indexOf(`\n${ref} 0 obj\n`);
    if (objectStart < 0) continue;
    const headerEnd = text.indexOf('>>\nstream\n', objectStart);
    if (headerEnd < 0) continue;
    const streamStart = headerEnd + '>>\nstream\n'.length;
    const streamEnd = text.indexOf('\nendstream', streamStart);
    if (streamEnd < 0) continue;
    const header = text.slice(objectStart, streamStart);
    const raw = Buffer.from(text.slice(streamStart, streamEnd), 'latin1');
    const decoded = header.includes('/Filter /FlateDecode') ? Buffer.from(unzlibSync(raw)) : raw;
    streams.push(decoded.toString('latin1'));
  }
  return streams;
}

const chartFixture = fileURLToPath(new URL('./fixtures/chart.svg', import.meta.url));
const rasterChartFixture = fileURLToPath(
  new URL('../../public/icons/local/icon-192.png', import.meta.url),
);
const gridChartFixture = fileURLToPath(new URL('./fixtures/chart-grid.svg', import.meta.url));
const chartColoredFixture = fileURLToPath(new URL('./fixtures/chart-colored.svg', import.meta.url));
const keyLegendFixture = fileURLToPath(new URL('./fixtures/key-legend.svg', import.meta.url));
const keyLegendDiscardFixture = fileURLToPath(
  new URL('./fixtures/key-legend-discard.svg', import.meta.url),
);
const keyLegendRotatedFixture = fileURLToPath(
  new URL('./fixtures/key-legend-rotated.svg', import.meta.url),
);
const keyLegendPhotoFixture = fileURLToPath(
  new URL('./fixtures/key-legend-photo.jpg', import.meta.url),
);
const keyLegendSidewaysFixture = fileURLToPath(
  new URL('./fixtures/key-legend-sideways.svg', import.meta.url),
);
const keyLegendStackedFixture = fileURLToPath(
  new URL('./fixtures/key-legend-stacked.svg', import.meta.url),
);
const sampleHeicFixture = fileURLToPath(new URL('./fixtures/sample.heic', import.meta.url));

async function createProjectWithImage(
  page: Page,
  name: string,
  fixture: string,
  kind: 'chart' | 'key' = 'chart',
): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Projektname').fill(name);
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  if (kind === 'key') await page.getByLabel('Bildtyp').selectOption('key');
  await imageInput.setInputFiles(fixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();
}

async function createProjectWithChart(page: Page, name: string): Promise<void> {
  await createProjectWithImage(page, name, chartFixture);
}

async function normalizedCellPoints(locator: Locator, columns = 20, rows = 15): Promise<string[]> {
  return locator.evaluateAll(
    (elements, dims) =>
      elements.map((element) => {
        const viewBox = element.ownerSVGElement?.viewBox.baseVal;
        if (!viewBox) return '';
        const cellWidth = viewBox.width / dims.columns;
        const cellHeight = viewBox.height / dims.rows;
        return (element.getAttribute('points') ?? '')
          .trim()
          .split(/\s+/)
          .map((entry) => entry.split(',').map(Number))
          .map(
            ([x = 0, y = 0]) =>
              `${Number((x / cellWidth).toFixed(4))},${Number((y / cellHeight).toFixed(4))}`,
          )
          .join(' ');
      }),
    { columns, rows },
  );
}

async function normalizedCellRect(
  locator: Locator,
  columns = 20,
  rows = 15,
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return locator.evaluate(
    (element, dims) => {
      const viewBox = element.ownerSVGElement?.viewBox.baseVal;
      if (!viewBox) return null;
      const cellWidth = viewBox.width / dims.columns;
      const cellHeight = viewBox.height / dims.rows;
      return {
        x: Number(element.getAttribute('x')) / cellWidth,
        y: Number(element.getAttribute('y')) / cellHeight,
        width: Number(element.getAttribute('width')) / cellWidth,
        height: Number(element.getAttribute('height')) / cellHeight,
      };
    },
    { columns, rows },
  );
}

interface StoredRectifiedSummary {
  imageId: string;
  gridKey: string;
  size: number;
  type: string;
}

async function getStoredRectifiedSummaries(page: Page): Promise<StoredRectifiedSummary[]> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cs-fairy');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Database open failed'));
    });
    try {
      const records = await new Promise<Array<{ imageId: string; gridKey: string; blob: Blob }>>(
        (resolve, reject) => {
          const transaction = database.transaction('rectifiedImages', 'readonly');
          const request = transaction.objectStore('rectifiedImages').getAll();
          request.onsuccess = () =>
            resolve(request.result as Array<{ imageId: string; gridKey: string; blob: Blob }>);
          request.onerror = () => reject(request.error ?? new Error('Record read failed'));
        },
      );
      return records.map((record) => ({
        imageId: record.imageId,
        gridKey: record.gridKey,
        size: record.blob.size,
        type: record.blob.type,
      }));
    } finally {
      database.close();
    }
  });
}

async function replaceStoredRectifiedBlob(
  page: Page,
  width: number,
  height: number,
): Promise<void> {
  await page.evaluate(
    async ({ targetWidth, targetHeight }) => {
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.fillStyle = '#cc0000';
      context.fillRect(0, 0, targetWidth, targetHeight);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((value) => {
          if (value) resolve(value);
          else reject(new Error('Blob creation failed'));
        }, 'image/png');
      });

      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('cs-fairy');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Database open failed'));
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction('rectifiedImages', 'readwrite');
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error ?? new Error('Transaction failed'));
          transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted'));
          const store = transaction.objectStore('rectifiedImages');
          const request = store.getAll();
          request.onsuccess = () => {
            const records = request.result as Array<{
              imageId: string;
              gridKey: string;
              blob: Blob;
              createdAt: string;
            }>;
            const record = records[0];
            if (!record) {
              reject(new Error('No rectified image record found'));
              return;
            }
            store.put({ ...record, blob });
          };
          request.onerror = () => reject(request.error ?? new Error('Record read failed'));
        });
      } finally {
        database.close();
      }
    },
    { targetWidth: width, targetHeight: height },
  );
}

async function readStageImageInfo(page: Page) {
  return page.locator('.image-stage img').evaluate((element) => {
    const image = element as HTMLImageElement;
    return { src: image.src, width: image.naturalWidth, height: image.naturalHeight };
  });
}

async function placeFourCorners(page: Page): Promise<void> {
  const image = page.locator('.image-stage img');
  await image.scrollIntoViewIfNeeded();
  const imageBox = await image.boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;

  const points: Array<[number, number]> = [
    [0.2, 0.25],
    [0.8, 0.28],
    [0.78, 0.75],
    [0.22, 0.72],
  ];

  for (const [nx, ny] of points) {
    await page.mouse.click(imageBox.x + imageBox.width * nx, imageBox.y + imageBox.height * ny);
  }
}

async function pointOnMajorLine(line: Locator): Promise<{ x: number; y: number } | null> {
  return line.evaluate((element) => {
    const geometry = element as SVGGeometryElement;
    const point = geometry.getPointAtLength(geometry.getTotalLength() / 2);
    const matrix = geometry.getScreenCTM();
    if (!matrix) return null;
    return {
      x: matrix.a * point.x + matrix.c * point.y + matrix.e,
      y: matrix.b * point.x + matrix.d * point.y + matrix.f,
    };
  });
}

async function ensurePointInViewport(page: Page, x: number, y: number): Promise<void> {
  const viewport = page.viewportSize();
  if (!viewport) return;
  if (x < 8 || x > viewport.width - 8 || y < 8 || y > viewport.height - 8) {
    await page.evaluate(async (targetY) => {
      window.scrollBy(0, targetY - window.innerHeight / 2);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    }, y);
  }
}

async function clickMajorLine(page: Page, line: Locator): Promise<void> {
  let point = await pointOnMajorLine(line);
  expect(point).not.toBeNull();
  if (!point) return;
  await ensurePointInViewport(page, point.x, point.y);
  point = await pointOnMajorLine(line);
  expect(point).not.toBeNull();
  if (!point) return;
  await page.mouse.click(point.x, point.y);
}

async function enableMoveMode(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Verschieben', exact: true });
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-language-touched')) {
      localStorage.setItem('cs-fairy.language', 'de');
    }
  });
});

test('closes the compact display menu when switching from desktop to a narrow layout', async ({
  page,
}) => {
  await page.goto('/');
  const menu = page.locator('.display-menu');
  const panel = menu.locator('.display-menu-panel');
  const selectors = menu.locator('.display-selectors');
  await expect(panel).toBeVisible();
  await expect(selectors).not.toBeVisible();
  await expect(menu.getByRole('button', { name: 'Anzeige', exact: true })).toHaveCount(0);

  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(selectors).toBeVisible();
  await expect(panel).not.toBeVisible();
  const languageTrigger = menu.locator('.display-selector-button').first();
  await expect(languageTrigger).toHaveAccessibleName(/^Sprache: /);
  await languageTrigger.click();
  const language = menu.getByRole('group', { name: 'Sprache', exact: true });
  await expect(language).toBeVisible();
  await page.locator('.projects-page h1').click();
  await expect(language).not.toBeVisible();

  await page.setViewportSize({ width: 1400, height: 1000 });
  await expect(selectors).not.toBeVisible();
  await expect(panel).toBeVisible();
});

test('defaults to English and switches between English and German', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-language-test-initialized')) {
      localStorage.removeItem('cs-fairy.language');
      sessionStorage.setItem('e2e-language-test-initialized', '1');
    }
    sessionStorage.setItem('e2e-language-touched', '1');
  });
  await page.goto('/');
  await expect(page).toHaveTitle('Cross Stitch Fairy');
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create project', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Install app', exact: true })).toBeVisible();
  const language = page.getByRole('group', { name: 'Language', exact: true });
  await expect(language.getByRole('button', { name: 'English', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(language.getByRole('button', { name: 'Deutsch', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(language.locator('.language-flag svg')).toHaveCount(2);
  const englishColorScheme = page.getByRole('group', { name: 'Color scheme', exact: true });
  await expect(
    englishColorScheme.getByRole('button', { name: 'Dark', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    englishColorScheme.getByRole('button', { name: 'Light', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: /^Synchronization: / }).click();
  await expect(page.getByRole('heading', { name: 'Cloud synchronization' })).toBeVisible();
  await page.getByRole('button', { name: 'Close synchronization settings', exact: true }).click();

  await page.getByLabel('Project name', { exact: true }).fill('E2E-Language');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E2E-Language' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Assignment', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Marking', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Statistics', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();

  await page
    .getByRole('group', { name: 'Language', exact: true })
    .getByRole('button', { name: 'Deutsch', exact: true })
    .click();
  await expect(
    page
      .getByRole('group', { name: 'Sprache', exact: true })
      .getByRole('button', { name: 'Deutsch', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  const colorScheme = page.getByRole('group', { name: 'Farbschema', exact: true });
  await expect(colorScheme.getByRole('button', { name: 'Dunkel', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Zuordnung', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Markieren', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Statistiken', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exportieren', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rückgängig', exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Neues Projekt' })).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: 'Sprache', exact: true })
      .getByRole('button', { name: 'Deutsch', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page
    .getByRole('group', { name: 'Sprache', exact: true })
    .getByRole('button', { name: 'English', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: 'Language', exact: true })
      .getByRole('button', { name: 'English', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('defaults to dark theme and switches persistently between light and dark', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Neues Projekt' })).toBeVisible();

  const readAppearance = () =>
    page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return {
        theme: document.documentElement.dataset.theme,
        colorScheme: root.colorScheme,
        background: root.getPropertyValue('--color-bg').trim(),
      };
    });

  const colorScheme = page.getByRole('group', { name: 'Farbschema', exact: true });
  const lightButton = colorScheme.getByRole('button', { name: 'Hell', exact: true });
  const darkButton = colorScheme.getByRole('button', { name: 'Dunkel', exact: true });
  await expect(darkButton).toHaveAttribute('aria-pressed', 'true');
  await expect(lightButton).toHaveAttribute('aria-pressed', 'false');
  await expect(colorScheme.locator('svg[data-icon]')).toHaveCount(2);
  expect(await readAppearance()).toEqual({
    theme: 'dark',
    colorScheme: 'dark',
    background: '#191817',
  });

  await lightButton.click();
  await expect(lightButton).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(readAppearance)
    .toEqual({ theme: 'light', colorScheme: 'light', background: '#f4f2ee' });
  expect(await page.evaluate(() => localStorage.getItem('cs-fairy.theme'))).toBe('light');

  await page.getByLabel('Projektname').fill('E2E-Theme');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E2E-Theme' })).toBeVisible();
  const editorColorScheme = page
    .locator('.editor-header')
    .getByRole('group', { name: 'Farbschema', exact: true });
  await expect(
    editorColorScheme.getByRole('button', { name: 'Hell', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Neues Projekt' })).toBeVisible();
  await expect
    .poll(readAppearance)
    .toEqual({ theme: 'light', colorScheme: 'light', background: '#f4f2ee' });
  await expect(colorScheme.getByRole('button', { name: 'Hell', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E2E-Theme' })).toBeVisible();

  const editorDarkButton = page
    .locator('.editor-header')
    .getByRole('button', { name: 'Dunkel', exact: true });
  await editorDarkButton.click();
  await expect
    .poll(readAppearance)
    .toEqual({ theme: 'dark', colorScheme: 'dark', background: '#191817' });
  expect(await page.evaluate(() => localStorage.getItem('cs-fairy.theme'))).toBe('dark');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Neues Projekt' })).toBeVisible();
  await expect
    .poll(readAppearance)
    .toEqual({ theme: 'dark', colorScheme: 'dark', background: '#191817' });
  await expect(colorScheme.getByRole('button', { name: 'Dunkel', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('keeps language and theme controls visible across editor step switches', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-DisplayHeader');
  const header = page.locator('.editor-header');
  const language = header.getByRole('group', { name: 'Sprache', exact: true });
  const colorScheme = header.getByRole('group', { name: 'Farbschema', exact: true });
  await expect(language).toBeVisible();
  await expect(colorScheme).toBeVisible();

  for (const step of ['Raster', 'Zuordnung', 'Markieren', 'Statistiken', 'Exportieren', 'Bilder']) {
    await page.getByRole('button', { name: step, exact: true }).click();
    await expect(language).toBeVisible();
    await expect(colorScheme).toBeVisible();
  }

  await page.locator('.images-step .step-header-hint').click();
  await expect(language).toBeVisible();
  await expect(colorScheme).toBeVisible();
  await language.getByRole('button', { name: 'English', exact: true }).click();
  const englishLanguage = header.getByRole('group', { name: 'Language', exact: true });
  const englishColorScheme = header.getByRole('group', { name: 'Color scheme', exact: true });
  await expect(englishLanguage).toBeVisible();
  await englishColorScheme.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(englishLanguage).toBeVisible();
  await expect(
    englishColorScheme.getByRole('button', { name: 'Light', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('links to the GitHub repository and shows the build version in projects and editor views', async ({
  page,
}) => {
  const packageVersion = (
    JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      version: string;
    }
  ).version;
  const escapedVersion = packageVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const versionPattern = new RegExp(
    `^\\s*v${escapedVersion} · (?:[0-9a-f]{7}(?:-dirty)?|local)\\s*$`,
  );

  await page.goto('/');
  const projectLink = page.getByRole('link', { name: 'Quellcode auf GitHub', exact: true });
  await expect(projectLink).toHaveAttribute('href', 'https://github.com/Miayl/cs-fairy/');
  await expect(projectLink).toHaveAttribute('target', '_blank');
  await expect(projectLink).toHaveAttribute('rel', 'noopener noreferrer');
  const projectVersion = page.locator('.page-footer .app-version');
  await expect(projectVersion).toHaveText(versionPattern);
  await expect(projectVersion).toHaveAttribute(
    'title',
    new RegExp(`^Version ${escapedVersion} · Commit `),
  );
  const projectVersionText = (await projectVersion.textContent()) ?? '';
  expect(await projectVersion.evaluate((element) => element.tagName)).toBe('BUTTON');
  await projectVersion.click();
  const changelogDialog = page.getByRole('dialog', { name: 'Was ist neu?' });
  await expect(changelogDialog).toBeVisible();
  const commitLink = changelogDialog.locator('.changelog-build-info a');
  if ((await commitLink.count()) > 0) {
    await expect(commitLink).toHaveAttribute(
      'href',
      /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/commit\/[0-9a-f]{40}$/,
    );
    await expect(commitLink).toHaveAttribute('target', '_blank');
    await expect(commitLink).toHaveAttribute('rel', 'noopener noreferrer');
  }
  await page.keyboard.press('Escape');
  await expect(changelogDialog).not.toBeVisible();

  await createProjectWithChart(page, 'E2E-GitHubLink');
  const editorLink = page.getByRole('link', { name: 'Quellcode auf GitHub', exact: true });
  await expect(editorLink).toHaveAttribute('href', 'https://github.com/Miayl/cs-fairy/');
  await expect(editorLink).toHaveAttribute('target', '_blank');
  const editorVersion = page.locator('.editor-footer .app-version');
  await expect(editorVersion).toHaveText(versionPattern);
  await expect(editorVersion).toHaveText(projectVersionText);
  expect(await editorVersion.evaluate((element) => element.tagName)).toBe('BUTTON');
});

test('links context-aware user guides from projects and every editor step', async ({ page }) => {
  await page.goto('/');
  const startGuide = page.getByRole('link', { name: 'Benutzerhandbuch öffnen', exact: true });
  await expect(startGuide).toHaveAttribute(
    'href',
    'https://github.com/Miayl/cs-fairy/wiki/User-de',
  );
  await expect(startGuide).toHaveAttribute('title', 'Benutzerhandbuch öffnen');
  await expect(startGuide).toHaveAttribute('target', '_blank');
  await expect(startGuide).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(startGuide.locator('svg[data-icon="help"]')).toBeVisible();
  await expect(startGuide).toHaveText('');

  await page
    .getByRole('group', { name: 'Sprache', exact: true })
    .getByRole('button', { name: 'English', exact: true })
    .click();
  const englishStartGuide = page.getByRole('link', { name: 'Open user guide', exact: true });
  await expect(englishStartGuide).toHaveAttribute(
    'href',
    'https://github.com/Miayl/cs-fairy/wiki/User',
  );
  await expect(englishStartGuide).toHaveAttribute('title', 'Open user guide');
  await page
    .getByRole('group', { name: 'Language', exact: true })
    .getByRole('button', { name: 'Deutsch', exact: true })
    .click();

  await createProjectWithChart(page, 'E2E-UserGuideLinks');
  const editorGuide = page.locator('.editor-header a.guide-link');
  const steps = [
    ['Bilder', 'Benutzerhandbuch zu Bilder öffnen', 'User-Images-de'],
    ['Raster', 'Benutzerhandbuch zu Raster öffnen', 'User-Grid-de'],
    ['Zuordnung', 'Benutzerhandbuch zu Zuordnung öffnen', 'User-Assignment-de'],
    ['Markieren', 'Benutzerhandbuch zu Markieren öffnen', 'User-Marking-de'],
    ['Statistiken', 'Benutzerhandbuch zu Statistiken öffnen', 'User-Statistics-de'],
    ['Exportieren', 'Benutzerhandbuch zu Exportieren öffnen', 'User-Export-de'],
  ] as const;
  for (const [step, label, pageName] of steps) {
    if (step !== 'Bilder') {
      await page.getByRole('button', { name: step, exact: true }).click();
    }
    await expect(editorGuide).toHaveAttribute(
      'href',
      `https://github.com/Miayl/cs-fairy/wiki/${pageName}`,
    );
    await expect(editorGuide).toHaveAccessibleName(label);
    await expect(editorGuide).toHaveAttribute('title', label);
  }

  await page
    .locator('.editor-header')
    .getByRole('group', { name: 'Sprache', exact: true })
    .getByRole('button', { name: 'English', exact: true })
    .click();
  await expect(editorGuide).toHaveAttribute(
    'href',
    'https://github.com/Miayl/cs-fairy/wiki/User-Export',
  );
  await expect(editorGuide).toHaveAccessibleName('Open user guide for Export');
});

test('renames an image and stores a description with undo and persistence', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-ImageDetails', chartFixture);
  const imageCard = page.locator('.image-card').first();
  await expect(imageCard.locator('h3')).toHaveText('chart.svg');
  await imageCard.getByRole('button', { name: 'Bild bearbeiten', exact: true }).click();
  const editDialog = page.locator('dialog.image-edit-dialog');
  await expect(editDialog).toBeVisible();
  await editDialog.getByLabel('Anzeigename (optional)', { exact: true }).fill('  Cover chart  ');
  await editDialog
    .getByLabel('Beschreibung / Kommentar (optional)', { exact: true })
    .fill('  Front page\nCheck colors  ');
  await editDialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(editDialog).not.toBeVisible();
  await expect(imageCard.locator('h3')).toHaveText('Cover chart');
  await expect(imageCard.locator('.image-description')).toContainText('Front page');
  await expect(imageCard.locator('.image-description')).toContainText('Check colors');

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(imageCard.locator('h3')).toHaveText('chart.svg');
  await expect(imageCard.locator('.image-description')).toHaveCount(0);
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expect(imageCard.locator('h3')).toHaveText('Cover chart');
  await expect(imageCard.locator('.image-description')).toContainText('Front page');

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Stickvorlage' }).locator('option')).toHaveText(
    'Cover chart',
  );
  await page.getByRole('button', { name: 'Bilder', exact: true }).click();
  await expect(page.getByText('Gespeichert')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(imageCard.locator('h3')).toHaveText('Cover chart');
  await expect(imageCard.locator('.image-description')).toContainText('Check colors');

  await imageCard.getByTitle('Vollbild').click();
  const lightbox = page.locator('dialog.lightbox');
  await expect(lightbox).toBeVisible();
  await expect(lightbox.getByRole('heading', { name: 'Cover chart' })).toBeVisible();
  await expect(lightbox.locator('.lightbox-description')).toContainText('Front page');
  await lightbox.getByRole('button', { name: 'Schließen', exact: true }).click();

  await imageCard.getByRole('button', { name: 'Bild bearbeiten', exact: true }).click();
  await expect(editDialog).toBeVisible();
  await editDialog.getByLabel('Anzeigename (optional)', { exact: true }).fill('');
  await editDialog.getByLabel('Beschreibung / Kommentar (optional)', { exact: true }).fill('');
  await editDialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(editDialog).not.toBeVisible();
  await expect(imageCard.locator('h3')).toHaveText('chart.svg');
  await expect(imageCard.locator('.image-description')).toHaveCount(0);
  await expect(page.getByText('Gespeichert')).toBeVisible();
});

test('rotates images from the card and lightbox with undo, persistence and grid alignment', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-ImageRotation', chartFixture);
  const imageCard = page.locator('.image-card').first();
  const meta = imageCard.locator('.image-meta');
  const previewImage = imageCard.locator('.preview-image');
  const readRotation = (locator: Locator) =>
    locator.evaluate((element) => {
      const transform = getComputedStyle(element).transform;
      if (transform === 'none') return 0;
      const matrix = new DOMMatrixReadOnly(transform);
      return Math.round(((Math.atan2(matrix.b, matrix.a) * 180) / Math.PI + 360) % 360);
    });

  await expect(meta).toContainText('320 × 240 px');
  expect(await readRotation(previewImage)).toBe(0);

  await imageCard
    .getByRole('button', { name: 'chart.svg nach rechts drehen', exact: true })
    .click();
  await expect(meta).toContainText('240 × 320 px');
  await expect.poll(() => readRotation(previewImage)).toBe(90);

  const previewBox = await previewImage.boundingBox();
  const previewButtonBox = await imageCard.locator('.preview-button').boundingBox();
  expect(previewBox).not.toBeNull();
  expect(previewButtonBox).not.toBeNull();
  if (previewBox && previewButtonBox) {
    expect(previewBox.x).toBeGreaterThanOrEqual(previewButtonBox.x - 1);
    expect(previewBox.y).toBeGreaterThanOrEqual(previewButtonBox.y - 1);
    expect(previewBox.x + previewBox.width).toBeLessThanOrEqual(
      previewButtonBox.x + previewButtonBox.width + 1,
    );
    expect(previewBox.y + previewBox.height).toBeLessThanOrEqual(
      previewButtonBox.y + previewButtonBox.height + 1,
    );
  }

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(meta).toContainText('320 × 240 px');
  await expect.poll(() => readRotation(previewImage)).toBe(0);
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expect(meta).toContainText('240 × 320 px');
  await expect.poll(() => readRotation(previewImage)).toBe(90);

  await imageCard.getByTitle('Vollbild').click();
  const lightbox = page.locator('dialog.lightbox');
  await expect(lightbox).toBeVisible();
  const stageImage = lightbox.locator('.image-stage img');
  await expect.poll(() => readRotation(stageImage)).toBe(90);
  await lightbox.getByRole('button', { name: 'Bild nach links drehen', exact: true }).click();
  await expect.poll(() => readRotation(stageImage)).toBe(0);
  await lightbox.getByRole('button', { name: 'Bild nach rechts drehen', exact: true }).click();
  await lightbox.getByRole('button', { name: 'Bild nach rechts drehen', exact: true }).click();
  await expect.poll(() => readRotation(stageImage)).toBe(180);
  await lightbox.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(meta).toContainText('320 × 240 px');

  await imageCard.getByRole('button', { name: 'chart.svg nach links drehen', exact: true }).click();
  await expect(meta).toContainText('240 × 320 px');
  await expect.poll(() => readRotation(previewImage)).toBe(90);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();
  await expect.poll(() => readRotation(page.locator('.image-stage img'))).toBe(90);
  const stageBox = await page.locator('.image-stage').boundingBox();
  expect(stageBox).not.toBeNull();
  if (stageBox) expect(stageBox.height).toBeGreaterThan(stageBox.width);

  await page.getByRole('button', { name: 'Bilder', exact: true }).click();
  await expect(page.locator('.image-card .preview-image')).toHaveCount(1);
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  const restoredCard = page.locator('.image-card').first();
  await expect(restoredCard.locator('.image-meta')).toContainText('240 × 320 px');
  await expect.poll(() => readRotation(restoredCard.locator('.preview-image'))).toBe(90);

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect.poll(() => readRotation(page.locator('.image-stage img'))).toBe(90);
  const original = await readStageImageInfo(page);
  expect(original).toMatchObject({ width: 320, height: 240 });
  await placeFourCorners(page);
  await page.getByRole('button', { name: 'Begradigen', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Begradigung zurücksetzen', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction((previousSource) => {
    const image = document.querySelector('.image-stage img');
    return (
      image instanceof HTMLImageElement &&
      image.src !== previousSource &&
      image.complete &&
      image.naturalWidth > 0
    );
  }, original.src);
  const rectified = await readStageImageInfo(page);
  expect(rectified.width).toBeLessThan(rectified.height);
});

test('imports HEIC images as PNG under the app CSP', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await createProjectWithImage(page, 'E2E-HeicImport', sampleHeicFixture);
  const card = page.locator('.image-card');
  await expect(card).toHaveCount(1);
  await expect(card.locator('h3')).toHaveText('sample.heic');
  await expect(card.locator('.image-meta')).toContainText('96 × 72 px');
  await expect(card.locator('img')).toBeVisible();
  expect(
    consoleErrors.filter((message) => /Content Security Policy|unsafe-eval|HEIC/i.test(message)),
  ).toEqual([]);
});

test('remembers the selected chart image per step across tab switches and reloads', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-ChartSelection', chartFixture);
  await page.locator('input[type="file"][accept*="image"]').setInputFiles(gridChartFixture);
  const cards = page.locator('.image-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0).locator('h3')).toHaveText('chart.svg');
  await expect(cards.nth(1).locator('h3')).toHaveText('chart-grid.svg');

  await cards.nth(1).locator('.preview-button').click();
  const lightbox = page.locator('dialog.lightbox');
  await expect(lightbox).toBeVisible();
  await lightbox.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(cards.nth(1)).toHaveClass(/selected/);

  const chartSelect = () => page.getByRole('combobox', { name: 'Stickvorlage' });
  const expectSecondSelected = async () => {
    await expect(chartSelect().locator('option:checked')).toHaveText('chart-grid.svg');
  };

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await chartSelect().selectOption({ label: 'chart-grid.svg' });
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await chartSelect().selectOption({ label: 'chart-grid.svg' });
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await chartSelect().selectOption({ label: 'chart-grid.svg' });

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expectSecondSelected();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expectSecondSelected();
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expectSecondSelected();
  await page.getByRole('button', { name: 'Bilder', exact: true }).click();
  await expect(cards.nth(1)).toHaveClass(/selected/);

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(cards.nth(1)).toHaveClass(/selected/);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expectSecondSelected();
});

test('arranges chart images in the visual XSD layout dialog', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-XsdLayout', chartFixture);
  await page.locator('input[type="file"][accept*="image"]').setInputFiles(gridChartFixture);
  await expect(page.locator('.image-card')).toHaveCount(2);
  const layoutPreview = page.locator('.xsd-layout-preview');
  await expect(layoutPreview).toBeVisible();
  await expect(layoutPreview.locator('.xsd-preview-cell.occupied')).toHaveCount(2);
  expect(
    await layoutPreview.evaluate((element) => element.style.getPropertyValue('--preview-columns')),
  ).toBe('1');

  await page.getByRole('button', { name: 'Layout ändern', exact: true }).click();
  const dialog = page.locator('dialog.xsd-layout-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'XSD-Layout', exact: true })).toBeVisible();
  const firstTile = dialog.getByRole('button', {
    name: 'chart.svg, Zeile 1, Spalte 1',
    exact: true,
  });
  const secondTile = dialog.getByRole('button', {
    name: 'chart-grid.svg, Zeile 2, Spalte 1',
    exact: true,
  });
  await expect(firstTile).toBeVisible();
  await expect(secondTile).toBeVisible();
  await expect(dialog.locator('.xsd-layout-cell.occupied')).toHaveCount(2);

  await secondTile.click();
  await expect(secondTile).toHaveAttribute('aria-pressed', 'true');
  await dialog
    .getByRole('button', { name: 'Leeres Kästchen, Zeile 1, Spalte 2', exact: true })
    .click();
  const movedSecondTile = dialog.getByRole('button', {
    name: 'chart-grid.svg, Zeile 1, Spalte 2',
    exact: true,
  });
  await expect(movedSecondTile).toBeVisible();
  await expect(movedSecondTile).toHaveAttribute('aria-pressed', 'false');

  await dialog.getByRole('button', { name: 'chart.svg, Zeile 1, Spalte 1', exact: true }).click();
  await movedSecondTile.click();
  await expect(
    dialog.getByRole('button', { name: 'chart-grid.svg, Zeile 1, Spalte 1', exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'chart.svg, Zeile 1, Spalte 2', exact: true }),
  ).toBeVisible();

  await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText('Gespeichert')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  const appliedPreview = page.locator('.xsd-layout-preview');
  await expect(appliedPreview).toBeVisible();
  expect(
    await appliedPreview.evaluate((element) => element.style.getPropertyValue('--preview-columns')),
  ).toBe('2');
  await expect(appliedPreview.locator('.xsd-preview-cell.occupied')).toHaveCount(2);
  await expect(appliedPreview).toHaveAttribute('aria-label', /chart-grid\.svg \(1\/1\)/);
  await page.getByRole('button', { name: 'Layout ändern', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'chart-grid.svg, Zeile 1, Spalte 1', exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'chart.svg, Zeile 1, Spalte 2', exact: true }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).not.toBeVisible();
});

test('exports a project as .csfairy and imports it back', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-Archiv');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();

  const downloadPromise = page.waitForEvent('download');
  await page
    .locator('.project-card')
    .first()
    .getByRole('button', { name: 'Exportieren', exact: true })
    .click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^E2E-Archiv-\d{4}-\d{2}-\d{2}\.csfairy$/);
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  if (!downloadPath) return;
  const archiveEntries = Object.keys(unzipSync(new Uint8Array(readFileSync(downloadPath))));
  expect(archiveEntries).toContain('project.json');
  expect(archiveEntries).not.toContain('history.json');
  await expect(page.locator('.status-message')).toContainText('wurde exportiert');

  await page.getByRole('button', { name: 'Projekt E2E-Archiv löschen', exact: true }).click();
  const deleteDialog = page.locator('dialog.delete-dialog');
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.locator('.project-card')).toHaveCount(0);

  await page.getByLabel('Projektdatei auswählen').setInputFiles(downloadPath);
  await expect(page.locator('.status-message')).toContainText('wurde importiert');
  await expect(page.locator('.project-card')).toHaveCount(1);
  await expect(page.locator('.project-card h3')).toHaveText('E2E-Archiv');

  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  const archivedFloss = page.locator('.floss-item');
  await expect(archivedFloss).toContainText('Kreuz · 2');
  await expect(archivedFloss).not.toContainText('Fäden');
  await expect(archivedFloss.getByRole('img', { name: '2 Fäden' })).toBeVisible();
  await expect(archivedFloss.locator('svg[data-icon="strands"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rückgängig', exact: true })).toBeDisabled();
});

test('handles project import conflicts with copy and confirmed replace', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-Konflikt');
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();

  const downloadPromise = page.waitForEvent('download');
  await page
    .locator('.project-card')
    .first()
    .getByRole('button', { name: 'Exportieren', exact: true })
    .click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  if (!downloadPath) return;

  const importInput = page.getByLabel('Projektdatei auswählen');
  const dialog = page.locator('dialog.import-dialog');
  const cards = page.locator('.project-card');

  await importInput.setInputFiles(downloadPath);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading')).toHaveText('Projekt bereits vorhanden');
  await dialog.getByRole('button', { name: 'Ersetzen', exact: true }).click();
  await expect(dialog.getByRole('heading')).toHaveText('Projekt wirklich ersetzen?');
  await expect(dialog).toContainText('Bist du dir wirklich sicher?');
  await dialog.getByRole('button', { name: 'Zurück', exact: true }).click();
  await expect(dialog.getByRole('heading')).toHaveText('Projekt bereits vorhanden');
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(cards).toHaveCount(1);

  await importInput.setInputFiles(downloadPath);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Als Kopie importieren', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(cards).toHaveCount(2);
  expect((await cards.locator('h3').allTextContents()).sort()).toEqual([
    'E2E-Konflikt',
    'E2E-Konflikt (2)',
  ]);
  await expect(page.locator('.status-message')).toContainText('als Kopie importiert');

  await importInput.setInputFiles(downloadPath);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Ersetzen', exact: true }).click();
  await expect(dialog.getByRole('heading')).toHaveText('Projekt wirklich ersetzen?');
  await dialog.getByRole('button', { name: 'Ja, endgültig ersetzen', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(cards).toHaveCount(2);
  expect((await cards.locator('h3').allTextContents()).sort()).toEqual([
    'E2E-Konflikt',
    'E2E-Konflikt (2)',
  ]);
  await expect(page.locator('.status-message')).toContainText('wurde importiert');
});

test('shows remaining trash days and warns shortly before permanent deletion', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TrashExpiry');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E2E-TrashExpiry' })).toBeVisible();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  await page.getByRole('button', { name: 'Projekt E2E-TrashExpiry löschen', exact: true }).click();
  const deleteDialog = page.locator('dialog.delete-dialog');
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Löschen', exact: true }).click();

  const trashSection = page.locator('section.trash-section');
  const trashItem = trashSection.locator('.trash-item').filter({ hasText: 'E2E-TrashExpiry' });
  await expect(trashSection).toContainText('E2E-TrashExpiry');
  await expect(trashItem).toContainText('Noch 30 Tage bis zur endgültigen Löschung');
  await expect(trashItem).not.toHaveClass(/trash-item-expiring/);

  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cs-fairy');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Database open failed'));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('projectTrash', 'readwrite');
        const store = transaction.objectStore('projectTrash');
        const request = store.getAll();
        request.onsuccess = () => {
          const entry = (request.result as Array<{ id: string; deletedAt: string }>)[0];
          if (!entry) {
            reject(new Error('Trash entry missing'));
            return;
          }
          entry.deletedAt = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString();
          store.put(entry);
        };
        request.onerror = () => reject(request.error ?? new Error('Trash read failed'));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error('Transaction failed'));
      });
    } finally {
      database.close();
    }
  });

  await page.reload();
  await expect(trashItem).toContainText('Läuft bald ab');
  await expect(trashItem).toContainText('Noch 2 Tage bis zur endgültigen Löschung');
  await expect(trashItem).toHaveClass(/trash-item-expiring/);

  await page
    .getByRole('group', { name: 'Sprache', exact: true })
    .getByRole('button', { name: 'English', exact: true })
    .click();
  await expect(trashItem).toContainText('Expires soon');
  await expect(trashItem).toContainText('2 days left until permanent deletion');
});

test('keeps project names unique on creation and rename', async ({ page }) => {
  await page.goto('/');
  const nameInput = page.getByLabel('Projektname');
  const createButton = page.getByRole('button', { name: 'Projekt anlegen', exact: true });
  await expect(createButton.locator('svg[data-icon="plus"]')).toBeVisible();
  await expect(createButton).toContainText('Anlegen');

  await nameInput.fill('E2E-Eindeutig');
  await createButton.click();
  await expect(page.getByRole('button', { name: 'Projekte', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  await expect(page.locator('.project-card')).toHaveCount(1);

  await nameInput.fill('e2e-eindeutig');
  await createButton.click();
  await expect(page.locator('.page-message.error')).toHaveText(
    'Ein Projekt mit dem Namen „e2e-eindeutig“ existiert bereits.',
  );
  await expect(page.locator('.project-card')).toHaveCount(1);

  await nameInput.fill('Zweites Projekt');
  await createButton.click();
  await page.getByRole('button', { name: 'Projekt umbenennen', exact: true }).click();
  const renameInput = page.locator('#rename-project');
  await renameInput.fill('E2E-Eindeutig');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.locator('.rename-error')).toHaveText(
    'Ein Projekt mit dem Namen „E2E-Eindeutig“ existiert bereits.',
  );
  await page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(page.locator('.project-title h1')).toHaveText('Zweites Projekt');

  await page.getByRole('button', { name: 'Projekt umbenennen', exact: true }).click();
  await renameInput.fill('Umbenannt');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.locator('.project-title h1')).toHaveText('Umbenannt');
});

test('sets grid corners and supports overlay, loupe, marker dragging and zoom in Raster', async ({
  page,
}) => {
  await createProjectWithChart(page, 'E2E-Raster');

  await expect(page.locator('.floss-sidebar')).toHaveCount(0);
  await expect(page.locator('.images-step .step-header-hint')).not.toContainText('HEIC/HEIF');

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const image = page.locator('.image-stage img');
  await expect(image).toBeVisible();
  await expect(page.locator('.size-field svg[data-icon="columns"]')).toBeVisible();
  await expect(page.locator('.size-field svg[data-icon="rows"]')).toBeVisible();
  await expect(page.locator('.size-field .size-label')).toHaveText(['Spalten', 'Zeilen']);
  await expect(page.locator('.floss-sidebar')).toHaveCount(0);
  await expect(page.locator('.gridding-step .hint')).not.toContainText(
    'Jede Änderung wird sofort gespeichert.',
  );
  await expect(page.locator('.gridding-step .hint')).toContainText('Raster-Ecken');
  await expect(page.locator('.gridding-step .hint')).not.toContainText('Grid');

  const imageBox = await image.boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;

  const firstX = imageBox.x + imageBox.width * 0.2;
  const firstY = imageBox.y + imageBox.height * 0.25;
  await page.mouse.click(firstX, firstY);
  await expect(page.locator('.corner-marker')).toHaveCount(1);
  await expect(page.locator('.canvas-hint')).toContainText('Ecke 2 von 4');

  await page.mouse.move(imageBox.x + imageBox.width * 0.5, imageBox.y + imageBox.height * 0.5);
  await expect(page.locator('.corner-loupe')).toBeVisible();
  const loupeStyle = await page.locator('.corner-loupe').getAttribute('style');
  expect(loupeStyle).toContain('background-size');

  for (const [nx, ny] of [
    [0.8, 0.28],
    [0.78, 0.75],
    [0.22, 0.72],
  ] as Array<[number, number]>) {
    let currentBox = await image.boundingBox();
    expect(currentBox).not.toBeNull();
    if (!currentBox) return;
    const targetX = currentBox.x + currentBox.width * nx;
    const targetY = currentBox.y + currentBox.height * ny;
    await ensurePointInViewport(page, targetX, targetY);
    currentBox = await image.boundingBox();
    expect(currentBox).not.toBeNull();
    if (!currentBox) return;
    await page.mouse.click(
      currentBox.x + currentBox.width * nx,
      currentBox.y + currentBox.height * ny,
    );
  }

  await expect(page.locator('.corner-marker')).toHaveCount(4);
  await expect(page.locator('.corner-bracket')).toHaveCount(4);
  await expect(page.locator('.canvas-hint')).toContainText('Alle 4 Ecken gesetzt');
  await expect(page.locator('.grid-line')).toHaveCount(22);
  await expect(page.locator('.grid-svg clipPath')).toHaveCount(0);
  await expect(page.locator('.grid-line').first()).not.toHaveAttribute('clip-path', /.*/);
  await expect(page.locator('.canvas-actions-primary > button').nth(1)).toContainText('Horizontal');
  await expect(page.locator('.canvas-actions-primary > button').nth(2)).toContainText('Vertikal');
  const moveButton = page.getByRole('button', { name: 'Verschieben', exact: true });
  await expect(moveButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.corner-marker.interactive')).toHaveCount(4);
  await moveButton.click();
  await expect(moveButton).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.corner-marker.interactive')).toHaveCount(0);

  const firstMarker = page.locator('.corner-marker').first();
  const markerStyleBefore = await firstMarker.getAttribute('style');
  const markerBoxBeforeMove = await firstMarker.boundingBox();
  expect(markerBoxBeforeMove).not.toBeNull();
  if (markerBoxBeforeMove) {
    const startX = markerBoxBeforeMove.x + markerBoxBeforeMove.width / 2;
    const startY = markerBoxBeforeMove.y + markerBoxBeforeMove.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 40, startY + 30, { steps: 4 });
    await page.mouse.up();
  }
  await expect(firstMarker).toHaveAttribute('style', markerStyleBefore ?? '');

  await enableMoveMode(page);
  await expect(page.locator('.corner-marker.interactive')).toHaveCount(4);
  const interactiveMarker = page.locator('.corner-marker.interactive').first();
  const interactiveStyleBefore = await interactiveMarker.getAttribute('style');
  const markerBox = await interactiveMarker.boundingBox();
  expect(markerBox).not.toBeNull();
  if (markerBox) {
    const startX = markerBox.x + markerBox.width / 2;
    const startY = markerBox.y + markerBox.height / 2;
    // First interaction selects the corner without moving it.
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await expect(page.locator('.corner-loupe')).toBeVisible();
    await page.mouse.move(startX + 40, startY + 30, { steps: 4 });
    await page.mouse.up();
    await expect(interactiveMarker).toHaveClass(/selected/);
    await expect(interactiveMarker).toHaveAttribute('style', interactiveStyleBefore ?? '');
    await expect(page.locator('.canvas-hint')).toContainText('Ecke ausgewählt');
    // The loupe stays attached to the selected corner while the pointer moves.
    await page.mouse.move(startX + 6, startY + 4);
    await expect(page.locator('.corner-loupe')).toBeVisible();

    // Dragging the selected corner moves it.
    const selectedBox = await interactiveMarker.boundingBox();
    expect(selectedBox).not.toBeNull();
    if (selectedBox) {
      await page.mouse.move(
        selectedBox.x + selectedBox.width / 2,
        selectedBox.y + selectedBox.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(
        imageBox.x + imageBox.width * 0.32,
        imageBox.y + imageBox.height * 0.36,
        {
          steps: 4,
        },
      );
      await page.mouse.up();
    }
    await expect(interactiveMarker).not.toHaveAttribute('style', interactiveStyleBefore ?? '');
  }

  const beforeToggleBox = await image.boundingBox();
  await expect(page.getByRole('button', { name: 'Ausblenden', exact: true })).toHaveAttribute(
    'title',
    'Rasterhilfe ausblenden',
  );
  await page.getByRole('button', { name: 'Ausblenden' }).click();
  await expect(page.locator('.grid-overlay')).toHaveCount(0);
  await expect(page.locator('.corner-marker')).toHaveCount(0);
  await expect(page.locator('.canvas-hint')).toContainText('Rasterhilfe ist ausgeblendet.');
  await expect(page.getByRole('button', { name: 'Einblenden', exact: true })).toHaveAttribute(
    'title',
    'Rasterhilfe einblenden',
  );
  await expect(page.getByRole('button', { name: 'Verschieben', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Einblenden' }).click();
  await expect(page.locator('.grid-overlay')).toHaveCount(1);
  await expect(page.locator('.corner-marker')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Verschieben', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.corner-marker.interactive.selected')).toHaveCount(1);
  const afterToggleBox = await image.boundingBox();
  expect(beforeToggleBox).not.toBeNull();
  expect(afterToggleBox).not.toBeNull();
  if (beforeToggleBox && afterToggleBox) {
    expect(afterToggleBox.x).toBeCloseTo(beforeToggleBox.x, 0);
    expect(afterToggleBox.y).toBeCloseTo(beforeToggleBox.y, 0);
    expect(afterToggleBox.width).toBeCloseTo(beforeToggleBox.width, 0);
    expect(afterToggleBox.height).toBeCloseTo(beforeToggleBox.height, 0);
  }

  await page.mouse.move(imageBox.x + imageBox.width * 0.5, imageBox.y + imageBox.height * 0.5);
  const thinLineWidth = async () =>
    Number.parseFloat(
      await page
        .locator('.grid-line:not(.major)')
        .first()
        .evaluate((element) => getComputedStyle(element).strokeWidth),
    );
  const thickLineWidth = async () =>
    Number.parseFloat(
      await page
        .locator('.grid-line.major')
        .first()
        .evaluate((element) => getComputedStyle(element).strokeWidth),
    );
  const thinBeforeZoom = await thinLineWidth();
  const thickBeforeZoom = await thickLineWidth();
  const layoutWidthBeforeZoom = await image.evaluate((element) => element.offsetWidth);
  await page.mouse.wheel(0, -200);
  await expect(page.locator('.zoom-value')).toHaveText('120 %');
  expect(await thinLineWidth()).toBeGreaterThan(thinBeforeZoom);
  expect(await thickLineWidth()).toBeGreaterThan(thickBeforeZoom);
  expect(await image.evaluate((element) => element.offsetWidth)).toBe(layoutWidthBeforeZoom);
  expect(await image.evaluate((element) => (element as HTMLElement).style.transform)).toContain(
    'scale(1.2)',
  );

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const markerCenters = [...document.querySelectorAll('.corner-marker')].map((element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        });
        const bracketCenters = [...document.querySelectorAll('.corner-bracket')].map((element) => {
          const polyline = element as SVGPolylineElement;
          const point = polyline.points.getItem(1);
          const matrix = polyline.getScreenCTM();
          if (!matrix) return { x: Number.NaN, y: Number.NaN };
          return {
            x: matrix.a * point.x + matrix.c * point.y + matrix.e,
            y: matrix.b * point.x + matrix.d * point.y + matrix.f,
          };
        });
        if (markerCenters.length !== 4 || bracketCenters.length !== 4)
          return Number.POSITIVE_INFINITY;
        return Math.max(
          ...markerCenters.flatMap((marker, index) => {
            const bracket = bracketCenters[index];
            if (!bracket) return Number.POSITIVE_INFINITY;
            return [Math.abs(marker.x - bracket.x), Math.abs(marker.y - bracket.y)];
          }),
        );
      }),
    )
    .toBeLessThan(2);
});

test('hides the selected corner loupe while the corner is outside the visible viewport', async ({
  page,
}) => {
  await createProjectWithChart(page, 'E2E-LoupeScroll');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeFourCorners(page);
  await enableMoveMode(page);

  await page.getByRole('button', { name: 'Vergrößern', exact: true }).click();
  await page.getByRole('button', { name: 'Vergrößern', exact: true }).click();
  await expect(page.locator('.zoom-value')).toHaveText('200 %');

  const marker = page.locator('.corner-marker.interactive').first();
  await marker.scrollIntoViewIfNeeded();
  const markerBox = await marker.boundingBox();
  expect(markerBox).not.toBeNull();
  if (!markerBox) return;
  await page.mouse.click(markerBox.x + markerBox.width / 2, markerBox.y + markerBox.height / 2);
  await expect(marker).toHaveClass(/selected/);
  await expect(page.locator('.corner-loupe')).toBeVisible();

  const viewport = page.locator('.image-viewport');
  await viewport.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(page.locator('.corner-loupe')).toHaveCount(0);

  await viewport.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(page.locator('.corner-loupe')).toBeVisible();
});

test('hides selected warp point loupes while they are outside the visible viewport', async ({
  page,
}) => {
  await createProjectWithChart(page, 'E2E-WarpLoupeScroll');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');
  await placeFourCorners(page);
  await expect(page.locator('.major-line-handle.vertical')).toHaveCount(2);
  await selectGridPhase(page, '3 Kreuzungen');

  await page.getByRole('button', { name: 'Vergrößern', exact: true }).click();
  await page.getByRole('button', { name: 'Vergrößern', exact: true }).click();
  await expect(page.locator('.zoom-value')).toHaveText('200 %');

  const viewport = page.locator('.image-viewport');
  const intersection = page.locator('.intersection-handle').first();
  await intersection.scrollIntoViewIfNeeded();
  const intersectionBox = await intersection.boundingBox();
  expect(intersectionBox).not.toBeNull();
  if (!intersectionBox) return;
  await page.mouse.click(
    intersectionBox.x + intersectionBox.width / 2,
    intersectionBox.y + intersectionBox.height / 2,
  );
  await expect(intersection).toHaveClass(/selected/);
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await viewport.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(page.locator('.corner-loupe')).toHaveCount(0);
  await intersection.scrollIntoViewIfNeeded();
  await expect(page.locator('.corner-loupe')).toBeVisible();

  await page.getByRole('button', { name: 'Ansicht', exact: true }).click();
  await expect(page.locator('.zoom-value')).toHaveText('100 %');
  await selectGridPhase(page, '4 Wellenpunkte');
  await clickMajorLine(page, page.locator('.major-line-handle.vertical').first());
  const waveHandle = page.locator('.wave-handle').first();
  await expect(waveHandle).toHaveClass(/selected/);
  await expect(page.locator('.corner-loupe')).toBeVisible();

  for (let step = 0; step < 6; step += 1) {
    await page.getByRole('button', { name: 'Vergrößern', exact: true }).click();
  }
  await expect(page.locator('.zoom-value')).toHaveText('400 %');
  await waveHandle.scrollIntoViewIfNeeded();
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await viewport.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(page.locator('.corner-loupe')).toHaveCount(0);
});

test('redraws grid lines when grid size input changes', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-GridRepaint');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeFourCorners(page);
  await expect(page.locator('.grid-line')).toHaveCount(22);

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await expect.poll(() => page.locator('.grid-line').count()).toBeGreaterThan(22);
});

test('shows the grid overlay and sidebar in Zuordnung and Markieren', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-Overlay');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();
  await placeFourCorners(page);
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.chart-overlay-viewer')).toBeVisible();
  await expect(page.locator('.floss-sidebar')).toBeVisible();
  await expect(page.locator('.corner-marker')).toHaveCount(4);
  await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
  await expect(page.locator('.corner-marker')).toHaveCount(0);
  await page.getByRole('button', { name: 'Einblenden', exact: true }).click();
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expect(page.locator('.chart-overlay-viewer')).toBeVisible();
  await expect(page.locator('.floss-sidebar')).toBeVisible();
  await expect(page.locator('.corner-marker')).toHaveCount(4);
});

test('moves thick grid lines, supports undo/redo and persists them', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-MajorLines');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');

  await placeFourCorners(page);
  await expect(page.locator('.corner-marker')).toHaveCount(4);
  await expect(page.locator('.major-line-handle.vertical')).toHaveCount(2);
  await expect(page.locator('.major-line-handle.horizontal')).toHaveCount(2);

  const imageBox = await page.locator('.image-stage img').boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;

  const firstVerticalLine = page.locator('.major-line-handle.vertical').first();
  await expect(firstVerticalLine).toHaveAttribute('aria-valuenow', '0.4');

  const gridPoint = (u: number, v: number): { x: number; y: number } => {
    const lerp = (
      a: { x: number; y: number },
      b: { x: number; y: number },
      t: number,
    ): { x: number; y: number } => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const topLeft = { x: 0.2, y: 0.25 };
    const topRight = { x: 0.8, y: 0.28 };
    const bottomRight = { x: 0.78, y: 0.75 };
    const bottomLeft = { x: 0.22, y: 0.72 };
    const top = lerp(topLeft, topRight, u);
    const bottom = lerp(bottomLeft, bottomRight, u);
    return lerp(top, bottom, v);
  };

  const startPoint = gridPoint(10 / 25, 0.5);
  const targetPoint = gridPoint(8 / 25, 0.5);
  // Grab the line slightly off-centre within its hit area; relative dragging
  // must compensate for the grab offset instead of snapping to the pointer.
  const grabOffsetX = 6;
  const startX = imageBox.x + imageBox.width * startPoint.x + grabOffsetX;
  const startY = imageBox.y + imageBox.height * startPoint.y;
  const targetX = imageBox.x + imageBox.width * targetPoint.x + grabOffsetX;
  const targetY = imageBox.y + imageBox.height * targetPoint.y;
  const moveButton = page.getByRole('button', { name: 'Verschieben', exact: true });
  await expect(moveButton).toHaveAttribute('aria-pressed', 'true');
  await moveButton.click();
  await expect(moveButton).toHaveAttribute('aria-pressed', 'false');

  // Without move mode, dragging near a thick line does nothing.
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(targetX, targetY, { steps: 5 });
  await page.mouse.up();
  await expect(firstVerticalLine).toHaveAttribute('aria-valuenow', '0.4');

  await enableMoveMode(page);
  await page.mouse.move(startX, startY);
  await expect(page.locator('.corner-loupe')).toBeVisible();
  // First drag selects the line without moving it.
  await page.mouse.down();
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.move(targetX, targetY, { steps: 5 });
  await page.mouse.up();
  await expect(firstVerticalLine).toHaveAttribute('aria-valuenow', '0.4');
  await expect(firstVerticalLine).toHaveClass(/selected/);
  await expect(page.locator('.canvas-hint')).toContainText('Dicke Linie ausgewählt');

  // Dragging the selected line moves it.
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(targetX, targetY, { steps: 5 });
  await expect(page.locator('.major-line-badge')).toHaveText(
    /^Spalte (?:7,9\d|8(?:,\d{2})?) von 25$/,
  );
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.up();
  const readLinePosition = async (line: typeof firstVerticalLine) =>
    Number(await line.getAttribute('aria-valuenow'));
  const expectLineNear = async (line: typeof firstVerticalLine, expected: number) => {
    await expect
      .poll(async () => {
        const position = await readLinePosition(line);
        return Math.abs(position - expected) < 0.01;
      })
      .toBe(true);
  };
  await expectLineNear(firstVerticalLine, 8 / 25);

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(firstVerticalLine).toHaveAttribute('aria-valuenow', '0.4');
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expectLineNear(firstVerticalLine, 8 / 25);
  await expect(page.getByText('Gespeichert')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();
  await expectLineNear(page.locator('.major-line-handle.vertical').first(), 8 / 25);

  // Lines stay draggable when zoomed in.
  const zoomBox = await page.locator('.image-stage img').boundingBox();
  expect(zoomBox).not.toBeNull();
  if (!zoomBox) return;
  await page.mouse.move(zoomBox.x + zoomBox.width / 2, zoomBox.y + zoomBox.height / 2);
  for (const expectedZoom of ['120 %', '144 %', '173 %', '208 %']) {
    await page.mouse.wheel(0, -100);
    await expect(page.locator('.zoom-value')).toHaveText(expectedZoom);
  }

  const getLineMidpoints = () =>
    page.evaluate(() => {
      const viewport = document.querySelector('.image-viewport');
      const lines = Array.from(document.querySelectorAll('.major-line-handle.vertical'));
      const midpoint = (line: Element) => {
        const geometry = line as SVGGeometryElement;
        const point = geometry.getPointAtLength(geometry.getTotalLength() / 2);
        const matrix = geometry.getScreenCTM();
        if (!matrix) return { x: point.x, y: point.y };
        return {
          x: matrix.a * point.x + matrix.c * point.y + matrix.e,
          y: matrix.b * point.x + matrix.d * point.y + matrix.f,
        };
      };
      if (viewport && lines[1]) {
        const target = midpoint(lines[1]);
        const rect = viewport.getBoundingClientRect();
        viewport.scrollLeft += target.x - (rect.left + viewport.clientWidth / 2);
        viewport.scrollTop += target.y - (rect.top + viewport.clientHeight / 2);
      }
      return {
        first: lines[0] ? midpoint(lines[0]) : null,
        second: lines[1] ? midpoint(lines[1]) : null,
      };
    });
  await getLineMidpoints();
  await page.waitForTimeout(100);
  const linePoints = await getLineMidpoints();
  expect(linePoints.first).not.toBeNull();
  expect(linePoints.second).not.toBeNull();
  if (!linePoints.first || !linePoints.second) return;
  const stepX = (linePoints.first.x - linePoints.second.x) / 10;
  const stepY = (linePoints.first.y - linePoints.second.y) / 10;
  await enableMoveMode(page);
  await page.mouse.click(linePoints.second.x, linePoints.second.y);
  await expect(page.locator('.major-line-handle.vertical').nth(1)).toHaveClass(/selected/);
  await page.mouse.move(linePoints.second.x, linePoints.second.y);
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.down();
  await page.mouse.move(linePoints.second.x + stepX, linePoints.second.y + stepY, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const position = Number(
        await page.locator('.major-line-handle.vertical').nth(1).getAttribute('aria-valuenow'),
      );
      return Math.abs(position - 19 / 25) < 0.01;
    })
    .toBe(true);
});

test('adds extra vertical and horizontal thick lines with preview and loupe', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-AddMajorLines');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');
  await placeFourCorners(page);
  await expect(page.locator('.major-line-handle.vertical')).toHaveCount(2);
  await expect(page.locator('.major-line-handle.horizontal')).toHaveCount(2);

  const getGridPoint = async (u: number, v: number): Promise<{ x: number; y: number }> => {
    const imageBox = await page.locator('.image-stage img').boundingBox();
    if (!imageBox) throw new Error('Image is not visible');
    const lerp = (
      a: { x: number; y: number },
      b: { x: number; y: number },
      t: number,
    ): { x: number; y: number } => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const top = lerp({ x: 0.2, y: 0.25 }, { x: 0.8, y: 0.28 }, u);
    const bottom = lerp({ x: 0.22, y: 0.72 }, { x: 0.78, y: 0.75 }, u);
    const point = lerp(top, bottom, v);
    return {
      x: imageBox.x + imageBox.width * point.x,
      y: imageBox.y + imageBox.height * point.y,
    };
  };

  await page.getByRole('button', { name: 'Vertikal' }).click();
  await expect(page.getByRole('button', { name: 'Vertikal' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const verticalPoint = await getGridPoint(0.5, 0.5);
  await page.mouse.move(verticalPoint.x, verticalPoint.y);
  await expect(page.locator('.major-line-preview')).toHaveCount(1);
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.click(verticalPoint.x, verticalPoint.y);
  await expect(page.locator('.major-line-handle.vertical')).toHaveCount(3);
  await expect(page.locator('.major-line-preview')).toHaveCount(0);
  const verticalPositions = await page
    .locator('.major-line-handle.vertical')
    .evaluateAll((lines) => lines.map((line) => Number(line.getAttribute('aria-valuenow'))));
  expect(verticalPositions.some((position) => Math.abs(position - 0.5) < 0.01)).toBe(true);

  await page.getByRole('button', { name: 'Horizontal' }).click();
  const horizontalPoint = await getGridPoint(0.5, 0.25);
  await page.mouse.move(horizontalPoint.x, horizontalPoint.y);
  await expect(page.locator('.major-line-preview')).toHaveCount(1);
  await page.mouse.click(horizontalPoint.x, horizontalPoint.y);
  await expect(page.locator('.major-line-handle.horizontal')).toHaveCount(3);
  const horizontalPositions = await page
    .locator('.major-line-handle.horizontal')
    .evaluateAll((lines) => lines.map((line) => Number(line.getAttribute('aria-valuenow'))));
  expect(horizontalPositions.some((position) => Math.abs(position - 0.25) < 0.01)).toBe(true);

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.locator('.major-line-handle.horizontal')).toHaveCount(2);
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expect(page.locator('.major-line-handle.horizontal')).toHaveCount(3);

  const currentHorizontalPositions = await page
    .locator('.major-line-handle.horizontal')
    .evaluateAll((lines) => lines.map((line) => Number(line.getAttribute('aria-valuenow'))));
  const extraHorizontal =
    currentHorizontalPositions.find((position) => Math.abs(position - 0.25) < 0.05) ?? 0.25;
  await page.getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByRole('button', { name: 'Löschen' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const horizontalDeletePoint = await getGridPoint(0.65, extraHorizontal);
  await page.mouse.move(horizontalDeletePoint.x, horizontalDeletePoint.y);
  await page.mouse.click(horizontalDeletePoint.x, horizontalDeletePoint.y);
  await expect(page.locator('.major-line-handle.horizontal')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Löschen' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.locator('.major-line-handle.horizontal')).toHaveCount(3);

  await page.getByRole('button', { name: 'Löschen' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Löschen' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  await page.getByRole('button', { name: 'Horizontal' }).click();
  await expect(page.getByRole('button', { name: 'Horizontal' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Horizontal' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('adds local wave points on thick lines and supports undo/redo, reset and persistence', async ({
  page,
}) => {
  await createProjectWithChart(page, 'E2E-Waves');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');
  await placeFourCorners(page);

  const verticalLines = page.locator('.major-line-handle.vertical');
  await expect(verticalLines).toHaveCount(2);
  await expect(page.locator('.grid-line')).toHaveCount(48);
  const firstLine = verticalLines.nth(0);
  const secondLine = verticalLines.nth(1);
  const initialFirst = await firstLine.getAttribute('points');
  const initialSecond = await secondLine.getAttribute('points');

  await selectGridPhase(page, '4 Wellenpunkte');
  await expect(page.getByRole('button', { name: 'Wellenmodus', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Kreuzungen', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Kurven (pro Seite)' })).toHaveCount(0);
  await expect(page.locator('.wave-handle')).toHaveCount(0);
  await expect(page.locator('.intersection-handle')).toHaveCount(0);
  await expect(page.locator('.curve-handle')).toHaveCount(0);
  await expect(page.locator('.corner-marker.interactive')).toHaveCount(0);

  await clickMajorLine(page, firstLine);
  await expect(page.locator('.wave-handle')).toHaveCount(1);
  await expect(page.locator('.wave-handle')).toHaveCSS('background-color', 'rgb(0, 114, 178)');
  const waveHandle = page.getByRole('button', {
    name: 'Wellenpunkt vertikal 1 Nr. 1 verschieben',
  });
  await expect(waveHandle).toHaveClass(/selected/);
  await expect(waveHandle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.corner-loupe')).toBeVisible();
  const waveImageBox = await page.locator('.image-stage img').boundingBox();
  expect(waveImageBox).not.toBeNull();
  if (waveImageBox) {
    await page.mouse.move(
      waveImageBox.x + waveImageBox.width * 0.5,
      waveImageBox.y + waveImageBox.height * 0.5,
    );
    await expect(page.locator('.corner-loupe')).toBeVisible();
  }

  await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
  await expect(page.locator('.wave-handle')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Wellenmodus' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Einblenden', exact: true }).click();
  await expect(page.locator('.wave-handle')).toHaveCount(1);
  await expect(waveHandle).toHaveClass(/selected/);

  // Dragging the selected wave point moves it.
  const selectedBox = await waveHandle.boundingBox();
  expect(selectedBox).not.toBeNull();
  if (!selectedBox) return;
  const selectedX = selectedBox.x + selectedBox.width / 2;
  const selectedY = selectedBox.y + selectedBox.height / 2;
  await page.mouse.move(selectedX, selectedY);
  await page.mouse.down();
  await expect(page.locator('.corner-loupe')).toBeVisible();
  const selectedLoupeStyle = await page.locator('.corner-loupe').getAttribute('style');
  expect(selectedLoupeStyle).not.toContain('NaN');
  expect(selectedLoupeStyle).toMatch(/background-position: -?\d+(?:\.\d+)?px -?\d+(?:\.\d+)?px/);
  await page.mouse.move(selectedX + 28, selectedY, { steps: 5 });
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.up();

  await expect(firstLine).not.toHaveAttribute('points', initialFirst ?? '');
  await expect(secondLine).toHaveAttribute('points', initialSecond ?? '');
  await expect(page.locator('.grid-line')).toHaveCount(48);
  const wavedPoints = await firstLine.getAttribute('points');

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(firstLine).toHaveAttribute('points', initialFirst ?? '');
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expect(firstLine).toHaveAttribute('points', wavedPoints ?? '');

  await waveHandle.dblclick();
  await expect(page.locator('.wave-handle')).toHaveCount(0);
  await expect(firstLine).toHaveAttribute('points', initialFirst ?? '');
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.locator('.wave-handle')).toHaveCount(1);
  await expect(firstLine).toHaveAttribute('points', wavedPoints ?? '');

  await expect(page.getByText('Gespeichert')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();
  await expect(page.locator('.major-line-handle.vertical').nth(0)).toHaveAttribute(
    'points',
    wavedPoints ?? '',
  );
  await selectGridPhase(page, '4 Wellenpunkte');
  await expect(page.locator('.wave-handle')).toHaveCount(1);

  await page.getByRole('button', { name: 'Zurücksetzen', exact: true }).click();
  await expect(page.locator('.wave-handle')).toHaveCount(0);
  await expect(page.locator('.major-line-handle.vertical').nth(0)).toHaveAttribute(
    'points',
    initialFirst ?? '',
  );
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toBeDisabled();

  await page.keyboard.press('Escape');
  await expect(
    page
      .getByRole('group', { name: 'Raster-Phasen' })
      .getByRole('button', { name: '4 Wellenpunkte', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Wellenmodus' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toHaveCount(0);
});

test('adds wave points on horizontal lines including the bottommost', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-HorizontalWaves');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');
  await placeFourCorners(page);

  const horizontalLines = page.locator('.major-line-handle.horizontal');
  await expect(horizontalLines).toHaveCount(2);
  const bottomLine = horizontalLines.nth(1);
  const initialBottom = await bottomLine.getAttribute('points');

  await selectGridPhase(page, '4 Wellenpunkte');
  await clickMajorLine(page, bottomLine);
  await expect(page.locator('.wave-handle')).toHaveCount(1);
  const waveHandle = page.getByRole('button', {
    name: 'Wellenpunkt horizontal 2 Nr. 1 verschieben',
  });
  await expect(waveHandle).toHaveClass(/selected/);
  await expect(waveHandle).toHaveAttribute('aria-pressed', 'true');
  const box = await waveHandle.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX, centerY + 22, { steps: 5 });
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.up();
  await expect(bottomLine).not.toHaveAttribute('points', initialBottom ?? '');

  await page.getByRole('button', { name: 'Zurücksetzen', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Wellenmodus' })).toHaveCount(0);
  await enableMoveMode(page);
  await clickMajorLine(page, bottomLine);
  await bottomLine.focus();
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press('Shift+ArrowDown');
  }
  await expect(bottomLine).toHaveAttribute('aria-valuenow', '0.9995');
  await selectGridPhase(page, '4 Wellenpunkte');
  await clickMajorLine(page, bottomLine);
  await expect(page.locator('.wave-handle')).toHaveCount(1);
});

test('adds blue wave points on the outer grid boundary and supports undo/redo, delete and reset', async ({
  page,
}) => {
  await createProjectWithChart(page, 'E2E-BoundaryWaves');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');
  await placeFourCorners(page);

  await expect(page.locator('.grid-line')).toHaveCount(48);
  const bottomBoundary = page.locator('.grid-line').last();
  const initialBoundary = await bottomBoundary.getAttribute('points');

  await selectGridPhase(page, '4 Wellenpunkte');
  const image = page.locator('.image-stage img');
  let imageBox = await image.boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;
  await ensurePointInViewport(
    page,
    imageBox.x + imageBox.width * 0.5,
    imageBox.y + imageBox.height * 0.735,
  );
  imageBox = await image.boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;
  await page.mouse.click(imageBox.x + imageBox.width * 0.5, imageBox.y + imageBox.height * 0.735);

  const waveHandle = page.getByRole('button', {
    name: 'Wellenpunkt Rahmen unten Nr. 1 verschieben',
  });
  await expect(waveHandle).toBeVisible();
  await expect(waveHandle).toHaveClass(/selected/);
  await expect(waveHandle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.corner-loupe')).toBeVisible();
  const clickedBoundary = await bottomBoundary.getAttribute('points');

  const box = await waveHandle.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.move(centerX, centerY - 24, { steps: 5 });
  await page.mouse.up();
  await expect(bottomBoundary).not.toHaveAttribute('points', clickedBoundary ?? '');
  const draggedBoundary = await bottomBoundary.getAttribute('points');
  const parsePoints = (value: string | null) => (value ?? '').trim().split(/\s+/);
  const clickedPoints = parsePoints(clickedBoundary);
  const draggedPoints = parsePoints(draggedBoundary);
  expect(draggedPoints.length).toBe(clickedPoints.length);
  const changedIndices = draggedPoints
    .map((point, index) => (point === clickedPoints[index] ? -1 : index))
    .filter((index) => index >= 0);
  expect(changedIndices.length).toBeGreaterThan(0);
  expect(
    changedIndices.every(
      (index) => index > clickedPoints.length * 0.35 && index < clickedPoints.length * 0.65,
    ),
  ).toBe(true);

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(bottomBoundary).toHaveAttribute('points', clickedBoundary ?? '');
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expect(bottomBoundary).toHaveAttribute('points', draggedBoundary ?? '');

  await waveHandle.dblclick();
  await expect(page.locator('.wave-handle')).toHaveCount(0);
  await expect(bottomBoundary).toHaveAttribute('points', initialBoundary ?? '');
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(waveHandle).toBeVisible();
  await expect(bottomBoundary).toHaveAttribute('points', draggedBoundary ?? '');

  await page.getByRole('button', { name: 'Zurücksetzen', exact: true }).click();
  await expect(page.locator('.wave-handle')).toHaveCount(0);
  await expect(bottomBoundary).toHaveAttribute('points', initialBoundary ?? '');
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toBeDisabled();
});

test('shows cell counts above vertical and left of horizontal thick lines', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-MajorLineCounts');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');
  await placeFourCorners(page);

  await expect(page.locator('.major-line-count.vertical')).toHaveText(['10', '20']);
  await expect(page.locator('.major-line-count.horizontal')).toHaveText(['10', '20']);
  await expect(page.locator('.major-line-count.vertical').first()).toHaveAttribute(
    'title',
    '10 Kästchen von links',
  );
  await expect(page.locator('.major-line-count.horizontal').last()).toHaveAttribute(
    'title',
    '20 Kästchen von oben',
  );

  const firstVerticalLine = page.locator('.major-line-handle.vertical').first();
  await enableMoveMode(page);
  await clickMajorLine(page, firstVerticalLine);
  await firstVerticalLine.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(firstVerticalLine).toHaveAttribute('aria-valuenow', '0.48');
  await expect(page.locator('.major-line-count.vertical')).toHaveText(['12', '20']);
  const linePositions = await page.evaluate(() => {
    const parseFirstX = (element: Element | null) => {
      const point = (element?.getAttribute('points') ?? '').trim().split(/\s+/)[0] ?? '';
      return Number(point.split(',')[0]);
    };
    const topBoundary = document.querySelectorAll('.grid-line.major')[2] ?? null;
    const topPoints = (topBoundary?.getAttribute('points') ?? '')
      .trim()
      .split(/\s+/)
      .map((entry) => entry.split(',').map(Number))
      .filter((entry) => entry.length === 2 && entry.every(Number.isFinite));
    const left = topPoints[0]?.[0] ?? 0;
    const right = topPoints.at(-1)?.[0] ?? 0;
    return {
      actual: parseFirstX(document.querySelectorAll('.grid-line')[4] ?? null),
      expected: left + 0.48 * (5 / 12) * (right - left),
    };
  });
  expect(linePositions.actual).toBeCloseTo(linePositions.expected, 4);
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(firstVerticalLine).toHaveAttribute('aria-valuenow', '0.4');
  await firstVerticalLine.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.major-line-count.vertical')).toHaveText(['10', '20']);
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(firstVerticalLine).toHaveAttribute('aria-valuenow', '0.4');

  const placement = await page.evaluate(() => {
    const stageRect = document.querySelector('.image-stage')?.getBoundingClientRect();
    const parseStart = (selector: string) => {
      const line = document.querySelector(selector);
      if (!(line instanceof SVGGeometryElement)) return null;
      const point = line.getPointAtLength(0);
      const matrix = line.getScreenCTM();
      if (!matrix) return null;
      return {
        x: matrix.a * point.x + matrix.c * point.y + matrix.e,
        y: matrix.b * point.x + matrix.d * point.y + matrix.f,
      };
    };
    const verticalLineStart = parseStart('.major-line-handle.vertical');
    const horizontalLineStart = parseStart('.major-line-handle.horizontal');
    const verticalLabel = document
      .querySelector('.major-line-count.vertical')
      ?.getBoundingClientRect();
    const horizontalLabel = document
      .querySelector('.major-line-count.horizontal')
      ?.getBoundingClientRect();
    return stageRect && verticalLineStart && horizontalLineStart && verticalLabel && horizontalLabel
      ? {
          verticalGap: verticalLineStart.y - verticalLabel.bottom,
          verticalOffset: Math.abs(verticalLabel.x + verticalLabel.width / 2 - verticalLineStart.x),
          horizontalGap: horizontalLineStart.x - horizontalLabel.right,
          horizontalOffset: Math.abs(
            horizontalLabel.y + horizontalLabel.height / 2 - horizontalLineStart.y,
          ),
        }
      : null;
  });
  expect(placement).not.toBeNull();
  if (!placement) return;
  expect(placement.verticalGap).toBeGreaterThan(0);
  expect(placement.horizontalGap).toBeGreaterThan(0);
  expect(placement.verticalOffset).toBeLessThan(1);
  expect(placement.horizontalOffset).toBeLessThan(1);

  await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
  await expect(page.locator('.major-line-count')).toHaveCount(0);
  await page.getByRole('button', { name: 'Einblenden', exact: true }).click();
  await expect(page.locator('.major-line-count')).toHaveCount(4);
});

test('keeps thick line numbers pinned to the viewport while zoomed', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-ZoomGuides');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('30');
  await columnsInput.press('Tab');
  await rowsInput.fill('30');
  await rowsInput.press('Tab');
  await placeFourCorners(page);

  await expect(page.locator('.major-line-count.vertical')).toHaveText(['10', '20']);

  const zoomValue = page.locator('.zoom-value');
  const zoomIn = page
    .locator('.zoom-controls')
    .getByRole('button', { name: 'Vergrößern', exact: true });
  for (const expected of ['150 %', '200 %', '250 %', '300 %', '350 %', '400 %']) {
    await zoomIn.click();
    await expect(zoomValue).toHaveText(expected);
  }

  await expect(page.locator('.major-line-count')).toHaveCount(0);
  const verticalLabels = page.locator('.viewport-line-label.vertical');
  const horizontalLabels = page.locator('.viewport-line-label.horizontal');
  await expect(verticalLabels).toHaveText(['10', '20']);
  await expect(horizontalLabels).toHaveText(['10', '20']);

  const readLayout = () =>
    page.evaluate(() => {
      const viewport = document.querySelector('.image-viewport')?.getBoundingClientRect();
      if (!viewport) return null;
      const collect = (selector: string) =>
        [...document.querySelectorAll(selector)].map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            left: rect.left - viewport.left,
            top: rect.top - viewport.top,
            right: rect.right - viewport.left,
            bottom: rect.bottom - viewport.top,
            text: element.textContent?.trim(),
          };
        });
      return {
        width: viewport.width,
        height: viewport.height,
        vertical: collect('.viewport-line-label.vertical'),
        horizontal: collect('.viewport-line-label.horizontal'),
      };
    });

  const initial = await readLayout();
  expect(initial).not.toBeNull();
  if (!initial) return;
  expect(initial.vertical).toHaveLength(2);
  expect(initial.horizontal).toHaveLength(2);
  for (const label of initial.vertical) {
    expect(label.top).toBeLessThanOrEqual(8);
    expect(label.left).toBeGreaterThanOrEqual(0);
    expect(label.right).toBeLessThanOrEqual(initial.width);
  }
  for (const label of initial.horizontal) {
    expect(label.left).toBeLessThanOrEqual(8);
    expect(label.top).toBeGreaterThanOrEqual(0);
    expect(label.bottom).toBeLessThanOrEqual(initial.height);
  }
  await page.evaluate(() => {
    const viewport = document.querySelector('.image-viewport');
    if (!viewport) return;
    viewport.scrollLeft += 180;
    viewport.scrollTop += 120;
  });
  await expect
    .poll(async () => (await readLayout())?.vertical[0]?.left ?? Number.POSITIVE_INFINITY)
    .toBeLessThan(initial.vertical[0]?.left ?? Number.POSITIVE_INFINITY);
  const moved = await readLayout();
  expect(moved).not.toBeNull();
  if (!moved) return;
  for (const label of moved.vertical) expect(label.top).toBeLessThanOrEqual(8);
  for (const label of moved.horizontal) expect(label.left).toBeLessThanOrEqual(8);
  expect(moved.vertical[0]?.left).toBeLessThan(
    initial.vertical[0]?.left ?? Number.POSITIVE_INFINITY,
  );
  expect(moved.horizontal[0]?.top).toBeLessThan(
    initial.horizontal[0]?.top ?? Number.POSITIVE_INFINITY,
  );
});

test('renders sharp detail crops for rectified charts above 200 percent zoom', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-HighZoomDetail', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.chart-overlay-viewer .image-stage img')).toBeVisible();
  const zoomIn = page
    .locator('.chart-overlay-viewer .zoom-controls')
    .getByRole('button', { name: 'Vergrößern', exact: true });
  await zoomIn.click();
  await zoomIn.click();
  await expect(page.locator('.chart-overlay-viewer .zoom-value')).toHaveText('200 %');
  await page.waitForTimeout(150);
  await expect(page.locator('.chart-overlay-viewer .grid-detail-layer.visible')).toHaveCount(0);

  await zoomIn.click();
  await expect(page.locator('.chart-overlay-viewer .zoom-value')).toHaveText('250 %');
  const detail = page.locator('.chart-overlay-viewer .grid-detail-layer.visible');
  await expect(detail).toBeVisible();
  await expect
    .poll(() => detail.evaluate((element) => (element as HTMLCanvasElement).width))
    .toBeGreaterThan(100);
  const detailState = await page.evaluate(() => {
    const canvas = document.querySelector(
      '.chart-overlay-viewer .grid-detail-layer.visible',
    ) as HTMLCanvasElement | null;
    const viewport = document
      .querySelector('.chart-overlay-viewer .image-viewport')
      ?.getBoundingClientRect();
    if (!canvas || !viewport) return null;
    const rect = canvas.getBoundingClientRect();
    const pixel = canvas
      .getContext('2d')
      ?.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
    return {
      width: canvas.width,
      height: canvas.height,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
      viewport: {
        left: viewport.left,
        top: viewport.top,
        right: viewport.right,
        bottom: viewport.bottom,
      },
      alpha: pixel?.[3] ?? 0,
    };
  });
  expect(detailState).not.toBeNull();
  if (detailState) {
    expect(detailState.width).toBeGreaterThanOrEqual(
      Math.floor(detailState.rect.right - detailState.rect.left),
    );
    expect(detailState.rect.left).toBeLessThanOrEqual(detailState.viewport.left + 2);
    expect(detailState.rect.top).toBeLessThanOrEqual(detailState.viewport.top + 2);
    expect(detailState.rect.right).toBeGreaterThanOrEqual(detailState.viewport.right - 2);
    expect(detailState.rect.bottom).toBeGreaterThanOrEqual(detailState.viewport.bottom - 2);
    expect(detailState.alpha).toBeGreaterThan(0);
  }

  for (let step = 0; step < 11; step += 1) {
    await zoomIn.click();
  }
  await expect(page.locator('.chart-overlay-viewer .zoom-value')).toHaveText('800 %');
  await expect(detail).toBeVisible();
  await expect
    .poll(() =>
      detail.evaluate((element) => {
        const canvas = element as HTMLCanvasElement;
        return canvas.width > 100 && canvas.height > 100;
      }),
    )
    .toBe(true);
});

test('keeps assignment line labels inside the chart viewport stacking context', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-AssignmentLabels', gridChartFixture);
  await expect(page.locator('.image-card')).toHaveCount(1);
  await page.locator('.import-panel').getByLabel('Bildtyp').selectOption('key');
  await page.locator('input[type="file"]').setInputFiles(keyLegendFixture);
  await expect(page.locator('.image-card')).toHaveCount(2);

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.chart-overlay-viewer .image-stage img')).toBeVisible();
  await page.locator('.legend-toggle').click();
  await expect(page.locator('.legend-images-panel')).toBeVisible();

  const zoomIn = page
    .locator('.chart-overlay-viewer .zoom-controls')
    .getByRole('button', { name: 'Vergrößern', exact: true });
  await zoomIn.click();
  await zoomIn.click();
  await expect(page.locator('.chart-overlay-viewer .zoom-value')).toHaveText('200 %');
  await expect(page.locator('.viewport-line-label').first()).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator('.chart-overlay-viewer .canvas-viewport')
        .evaluate((element) => getComputedStyle(element).isolation),
    )
    .toBe('isolate');
});

test('moves shared thick line intersections and persists them', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-Intersections');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');
  await placeFourCorners(page);

  const verticalLines = page.locator('.major-line-handle.vertical');
  const horizontalLines = page.locator('.major-line-handle.horizontal');
  const firstVertical = verticalLines.nth(0);
  const secondVertical = verticalLines.nth(1);
  const firstHorizontal = horizontalLines.nth(0);
  const secondHorizontal = horizontalLines.nth(1);
  const initialVertical = await firstVertical.getAttribute('points');
  const initialSecondVertical = await secondVertical.getAttribute('points');
  const initialHorizontal = await firstHorizontal.getAttribute('points');
  const initialSecondHorizontal = await secondHorizontal.getAttribute('points');

  await selectGridPhase(page, '3 Kreuzungen');
  await expect(page.getByRole('button', { name: 'Verschieben', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Wellenmodus', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toHaveCount(0);
  await expect(page.locator('.intersection-handle')).toHaveCount(12);
  await expect(page.locator('.wave-handle')).toHaveCount(0);
  await expect(page.locator('.curve-handle')).toHaveCount(0);
  await expect(page.locator('.intersection-handle').first()).toHaveCSS(
    'background-color',
    'rgb(213, 94, 0)',
  );

  const intersection = page.getByRole('button', {
    name: 'Kreuzung vertikal 1 horizontal 1 verschieben',
  });
  const intersectionBox = await intersection.boundingBox();
  expect(intersectionBox).not.toBeNull();
  if (!intersectionBox) return;
  await expect(intersection).not.toHaveClass(/selected/);
  const intersectionX = intersectionBox.x + intersectionBox.width / 2;
  const intersectionY = intersectionBox.y + intersectionBox.height / 2;
  // First drag selects the intersection without moving it.
  await page.mouse.move(intersectionX, intersectionY);
  await page.mouse.down();
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.move(intersectionX + 32, intersectionY + 22, { steps: 5 });
  await page.mouse.up();
  await expect(intersection).toHaveClass(/selected/);
  await expect(firstVertical).toHaveAttribute('points', initialVertical ?? '');
  await expect(firstHorizontal).toHaveAttribute('points', initialHorizontal ?? '');
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.move(intersectionX + 8, intersectionY + 8);
  await expect(page.locator('.corner-loupe')).toBeVisible();

  // Dragging the selected intersection moves it.
  await page.mouse.move(intersectionX, intersectionY);
  await page.mouse.down();
  await page.mouse.move(intersectionX + 32, intersectionY + 22, { steps: 5 });
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.mouse.up();

  await expect(firstVertical).not.toHaveAttribute('points', initialVertical ?? '');
  await expect(firstHorizontal).not.toHaveAttribute('points', initialHorizontal ?? '');
  await expect(secondVertical).toHaveAttribute('points', initialSecondVertical ?? '');
  await expect(secondHorizontal).toHaveAttribute('points', initialSecondHorizontal ?? '');

  const sharedNode = await page.evaluate(() => {
    const parse = (points: string | null) =>
      (points ?? '')
        .trim()
        .split(/\s+/)
        .map((point) => point.split(',').map(Number));
    const vertical = parse(
      document.querySelector('.major-line-handle.vertical')?.getAttribute('points') ?? null,
    );
    const horizontal = parse(
      document.querySelector('.major-line-handle.horizontal')?.getAttribute('points') ?? null,
    );
    return { verticalNode: vertical[1], horizontalNode: horizontal[1] };
  });
  expect(sharedNode.verticalNode).toEqual(sharedNode.horizontalNode);

  const movedVertical = await firstVertical.getAttribute('points');
  const movedHorizontal = await firstHorizontal.getAttribute('points');
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(firstVertical).toHaveAttribute('points', initialVertical ?? '');
  await expect(firstHorizontal).toHaveAttribute('points', initialHorizontal ?? '');
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expect(firstVertical).toHaveAttribute('points', movedVertical ?? '');
  await expect(firstHorizontal).toHaveAttribute('points', movedHorizontal ?? '');

  await expect(page.getByText('Gespeichert')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();
  await expect(page.locator('.major-line-handle.vertical').nth(0)).toHaveAttribute(
    'points',
    movedVertical ?? '',
  );
  await expect(page.locator('.major-line-handle.horizontal').nth(0)).toHaveAttribute(
    'points',
    movedHorizontal ?? '',
  );

  await selectGridPhase(page, '3 Kreuzungen');
  await expect(page.getByRole('button', { name: 'Verschieben', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.intersection-handle')).toHaveCount(12);
  await expect(page.locator('.wave-handle')).toHaveCount(0);
  await selectGridPhase(page, '4 Wellenpunkte');
  await expect(page.getByRole('button', { name: 'Kreuzungen', exact: true })).toHaveCount(0);
  await expect(page.locator('.intersection-handle')).toHaveCount(0);
  await page.getByRole('button', { name: 'Zurücksetzen', exact: true }).click();
  await expect(page.locator('.major-line-handle.vertical').nth(0)).toHaveAttribute(
    'points',
    initialVertical ?? '',
  );
  await expect(page.locator('.major-line-handle.horizontal').nth(0)).toHaveAttribute(
    'points',
    initialHorizontal ?? '',
  );
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toBeDisabled();
});

test('shows and moves boundary intersection handles freely', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-BoundaryIntersections');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');
  await placeFourCorners(page);

  const verticalLines = page.locator('.major-line-handle.vertical');
  const horizontalLines = page.locator('.major-line-handle.horizontal');
  const firstVertical = verticalLines.nth(0);
  const secondVertical = verticalLines.nth(1);
  const firstHorizontal = horizontalLines.nth(0);
  const secondHorizontal = horizontalLines.nth(1);
  const initialVertical = await firstVertical.getAttribute('points');
  const initialSecondVertical = await secondVertical.getAttribute('points');
  const initialHorizontal = await firstHorizontal.getAttribute('points');
  const initialSecondHorizontal = await secondHorizontal.getAttribute('points');
  const thinVerticalLine = page.locator('.grid-line:not(.major)').nth(4);
  const thinHorizontalLine = page.locator('.grid-line:not(.major)').nth(26);
  const initialThinVertical = await thinVerticalLine.getAttribute('points');
  const initialThinHorizontal = await thinHorizontalLine.getAttribute('points');

  await selectGridPhase(page, '3 Kreuzungen');
  await expect(page.locator('.intersection-handle')).toHaveCount(12);
  for (const name of [
    'Kreuzung oben vertikal 1 verschieben',
    'Kreuzung unten vertikal 1 verschieben',
    'Kreuzung links horizontal 1 verschieben',
    'Kreuzung rechts horizontal 1 verschieben',
  ]) {
    await expect(page.getByRole('button', { name })).toBeVisible();
  }

  const dragHandle = async (handle: ReturnType<typeof page.getByRole>, dx: number, dy: number) => {
    await handle.click();
    await expect(handle).toHaveClass(/selected/);
    const box = await handle.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    await page.mouse.move(centerX + 5, centerY + 5);
    await expect(page.locator('.corner-loupe')).toBeVisible();
    await page.mouse.move(centerX, centerY);
    await page.mouse.down();
    await page.mouse.move(centerX + dx, centerY + dy, { steps: 5 });
    await expect(page.locator('.corner-loupe')).toBeVisible();
    await page.mouse.up();
  };

  await dragHandle(
    page.getByRole('button', { name: 'Kreuzung links horizontal 1 verschieben' }),
    -18,
    24,
  );
  await expect(firstHorizontal).not.toHaveAttribute('points', initialHorizontal ?? '');
  await expect(secondHorizontal).toHaveAttribute('points', initialSecondHorizontal ?? '');
  await expect(thinHorizontalLine).not.toHaveAttribute('points', initialThinHorizontal ?? '');
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(firstHorizontal).toHaveAttribute('points', initialHorizontal ?? '');
  await expect(thinHorizontalLine).toHaveAttribute('points', initialThinHorizontal ?? '');

  await dragHandle(
    page.getByRole('button', { name: 'Kreuzung unten vertikal 1 verschieben' }),
    24,
    -18,
  );
  await expect(firstVertical).not.toHaveAttribute('points', initialVertical ?? '');
  await expect(secondVertical).toHaveAttribute('points', initialSecondVertical ?? '');
  await expect(thinVerticalLine).not.toHaveAttribute('points', initialThinVertical ?? '');
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(firstVertical).toHaveAttribute('points', initialVertical ?? '');
  await expect(thinVerticalLine).toHaveAttribute('points', initialThinVertical ?? '');
});

test('shows hint above buttons when toggling wave mode', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-Layout');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();
  await placeFourCorners(page);

  const image = page.locator('.image-stage img');
  const hint = page.locator('.canvas-hint');
  const phases = page.locator('.grid-phases');
  const actions = page.locator('.canvas-actions');
  const initialHint = await hint.boundingBox();
  const initialPhases = await phases.boundingBox();
  const initialActions = await actions.boundingBox();
  expect(initialHint).not.toBeNull();
  expect(initialPhases).not.toBeNull();
  expect(initialActions).not.toBeNull();
  if (!initialHint || !initialPhases || !initialActions) return;
  expect(initialHint.y + initialHint.height).toBeLessThanOrEqual(initialPhases.y + 1);
  expect(initialHint.y + initialHint.height).toBeLessThanOrEqual(initialActions.y + 1);

  await selectGridPhase(page, '4 Wellenpunkte');
  await expect(page.getByRole('button', { name: 'Wellenmodus', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toBeVisible();
  await expect(image).toBeVisible();
  const activeHint = await hint.boundingBox();
  const activeActions = await actions.boundingBox();
  expect(activeHint).not.toBeNull();
  expect(activeActions).not.toBeNull();
  if (!activeHint || !activeActions) return;
  expect(activeHint.y + activeHint.height).toBeLessThanOrEqual(activeActions.y + 1);

  await selectGridPhase(page, '3 Kreuzungen');
  await expect(page.getByRole('button', { name: 'Verschieben', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Wellenmodus', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toHaveCount(0);
  await expect(image).toBeVisible();
  await selectGridPhase(page, '4 Wellenpunkte');
  await expect(image).toBeVisible();
});

test('straightens chart image non-destructively and keeps it in later steps', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-Straighten');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const phases = page.getByRole('group', { name: 'Raster-Phasen' });
  const straightenButton = page.getByRole('button', { name: 'Begradigen', exact: true });
  await expect(straightenButton).toBeDisabled();
  await expect(straightenButton).toHaveClass(/button-primary/);
  await expect(straightenButton.locator('svg')).toHaveAttribute('data-icon', 'straighten');

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('25');
  await columnsInput.press('Tab');
  await rowsInput.fill('25');
  await rowsInput.press('Tab');
  await placeFourCorners(page);
  await expect(straightenButton).toBeEnabled();

  const readImageInfo = () =>
    page.locator('.image-stage img').evaluate((element) => {
      const image = element as HTMLImageElement;
      return { src: image.src, width: image.naturalWidth, height: image.naturalHeight };
    });
  const original = await readImageInfo();
  expect(original).toMatchObject({ width: 320, height: 240 });

  await straightenButton.click();
  const activeButton = page.getByRole('button', { name: 'Begradigung zurücksetzen', exact: true });
  await expect(activeButton).toHaveAttribute('aria-pressed', 'true');
  await expect(activeButton).toHaveAttribute(
    'title',
    'Begradigung zurücksetzen (Originalbild bleibt erhalten)',
  );
  await expect(activeButton.locator('svg')).toHaveAttribute('data-icon', 'rotate-ccw');
  await page.waitForFunction((previousSource) => {
    const image = document.querySelector('.image-stage img');
    return (
      image instanceof HTMLImageElement &&
      image.src !== previousSource &&
      image.complete &&
      image.naturalWidth > 0
    );
  }, original.src);
  const rectified = await readImageInfo();
  expect(rectified.width).toBeLessThan(original.width);
  expect(rectified.height).toBeLessThan(original.height);
  await expect(page.locator('.major-line-handle')).toHaveCount(0);
  await expect(page.locator('.grid-line')).toHaveCount(48);
  await expect(page.locator('.canvas-hint')).toContainText('Raster: 25 Spalten × 25 Zeilen.');

  const originalViewButton = page.getByRole('button', { name: 'Originalansicht', exact: true });
  await expect(originalViewButton).toBeVisible();
  await originalViewButton.click();
  await expect(page.getByRole('button', { name: 'Begradigte Ansicht', exact: true })).toBeVisible();
  await expect(page.locator('.major-line-handle').first()).toBeVisible();
  await expect
    .poll(async () => {
      const info = await readImageInfo();
      return `${info.width}x${info.height}`;
    })
    .toBe('320x240');

  await page.getByRole('button', { name: 'Begradigte Ansicht', exact: true }).click();
  await expect(originalViewButton).toBeVisible();
  await expect.poll(async () => (await readImageInfo()).src).toBe(rectified.src);
  await expect(page.locator('.major-line-handle')).toHaveCount(0);

  const linesPhase = phases.getByRole('button', { name: '2 Dicke Linien', exact: true });
  await linesPhase.click();
  await expect(linesPhase).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction(() => {
    const stage = document.querySelector('.image-stage');
    const svg = document.querySelector('svg.major-line-handles');
    const line = document.querySelector('.major-line-handle.vertical');
    if (!(stage instanceof HTMLElement) || !(svg instanceof SVGSVGElement) || !line) return false;
    const stageRect = stage.getBoundingClientRect();
    const svgRect = svg.getBoundingClientRect();
    const viewBox = svg.viewBox.baseVal;
    const coordinates = (line.getAttribute('points') ?? '').trim().split(/[ ,]+/).map(Number);
    return (
      coordinates.length >= 4 &&
      coordinates.every(Number.isFinite) &&
      coordinates.every((value, index) => (index % 2 === 0 ? value > 10 : value > 10)) &&
      Math.abs(stageRect.width - svgRect.width) < 0.5 &&
      Math.abs(stageRect.height - svgRect.height) < 0.5 &&
      Math.abs(viewBox.width - svgRect.width) < 0.5 &&
      Math.abs(viewBox.height - svgRect.height) < 0.5
    );
  });
  const firstVerticalLine = page.locator('.major-line-handle.vertical').first();
  await enableMoveMode(page);
  await clickMajorLine(page, firstVerticalLine);
  await expect(firstVerticalLine).toHaveClass(/selected/);
  await firstVerticalLine.focus();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('button', { name: 'Begradigte Ansicht', exact: true }).click();
  await page.waitForFunction((previousSource) => {
    const image = document.querySelector('.image-stage img');
    return image instanceof HTMLImageElement && image.src !== previousSource;
  }, rectified.src);
  const updatedRectified = await readImageInfo();
  expect(updatedRectified.width).toBe(rectified.width);
  expect(updatedRectified.height).toBe(rectified.height);

  await expect(page.getByText('Gespeichert')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Begradigung zurücksetzen', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(async () => {
      const info = await readImageInfo();
      return `${info.width}x${info.height}`;
    })
    .toBe(`${rectified.width}x${rectified.height}`);

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect
    .poll(async () => {
      const info = await readImageInfo();
      return `${info.width}x${info.height}`;
    })
    .toBe(`${rectified.width}x${rectified.height}`);

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const currentRectifiedSource = (await readImageInfo()).src;
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Begradigung zurücksetzen', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await readImageInfo()).src).toBe(currentRectifiedSource);

  await page.getByRole('button', { name: 'Begradigung zurücksetzen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Begradigen', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect
    .poll(async () => {
      const info = await readImageInfo();
      return `${info.width}x${info.height}`;
    })
    .toBe('320x240');
});

test('straightens raster chart images through the rectification worker', async ({ page }) => {
  await page.addInitScript(() => {
    const trackedWindow = window as Window & { __rectifyWorkerCount?: number };
    trackedWindow.__rectifyWorkerCount = 0;
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (String(url).includes('rectify.worker')) {
          trackedWindow.__rectifyWorkerCount = (trackedWindow.__rectifyWorkerCount ?? 0) + 1;
        }
        super(url, options);
      }
    };
  });
  await createProjectWithImage(page, 'E2E-StraightenRaster', rasterChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeFourCorners(page);
  const original = await readStageImageInfo(page);
  expect(`${original.width}x${original.height}`).toBe('192x192');

  await page.getByRole('button', { name: 'Begradigen', exact: true }).click();
  await page.waitForFunction((previousSource) => {
    const image = document.querySelector('.image-stage img');
    return (
      image instanceof HTMLImageElement &&
      image.src !== previousSource &&
      image.complete &&
      image.naturalWidth > 0
    );
  }, original.src);
  const rectified = await readStageImageInfo(page);
  expect(rectified.width).toBeLessThan(original.width);
  expect(rectified.height).toBeLessThan(original.height);
  await expect(page.getByText('Bild konnte nicht begradigt werden.')).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as Window & { __rectifyWorkerCount?: number }).__rectifyWorkerCount,
    ),
  ).toBeGreaterThan(0);
});

test('straightens chart images in the main-thread fallback without OffscreenCanvas', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'OffscreenCanvas', { value: undefined, configurable: true });
  });
  await createProjectWithChart(page, 'E2E-StraightenFallback');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeFourCorners(page);
  const original = await readStageImageInfo(page);

  await page.getByRole('button', { name: 'Begradigen', exact: true }).click();
  await page.waitForFunction((previousSource) => {
    const image = document.querySelector('.image-stage img');
    return (
      image instanceof HTMLImageElement &&
      image.src !== previousSource &&
      image.complete &&
      image.naturalWidth > 0
    );
  }, original.src);
  const rectified = await readStageImageInfo(page);
  expect(rectified.width).toBeLessThan(original.width);
  expect(rectified.height).toBeLessThan(original.height);
  await expect(page.getByText('Bild konnte nicht begradigt werden.')).toHaveCount(0);
});

test('persists rectified images and reuses them in Raster, Zuordnung and Markieren', async ({
  page,
}) => {
  await createProjectWithChart(page, 'E2E-RectifiedCache');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeFourCorners(page);
  const original = await readStageImageInfo(page);
  await page.getByRole('button', { name: 'Begradigen', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Begradigung zurücksetzen', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction((previousSource) => {
    const image = document.querySelector('.image-stage img');
    return (
      image instanceof HTMLImageElement &&
      image.src !== previousSource &&
      image.complete &&
      image.naturalWidth > 0
    );
  }, original.src);
  const rectified = await readStageImageInfo(page);
  expect(`${rectified.width}x${rectified.height}`).not.toBe('37x23');
  await expect.poll(async () => (await getStoredRectifiedSummaries(page)).length).toBe(1);
  const stored = await getStoredRectifiedSummaries(page);
  expect(stored[0]).toMatchObject({ type: 'image/png' });
  expect(stored[0]?.size ?? 0).toBeGreaterThan(0);

  await replaceStoredRectifiedBlob(page, 37, 23);
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();
  await expect
    .poll(async () => {
      const info = await readStageImageInfo(page);
      return `${info.width}x${info.height}`;
    })
    .toBe('37x23');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect
    .poll(async () => {
      const info = await readStageImageInfo(page);
      return `${info.width}x${info.height}`;
    })
    .toBe('37x23');

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expect
    .poll(async () => {
      const info = await readStageImageInfo(page);
      return `${info.width}x${info.height}`;
    })
    .toBe('37x23');
});

test('uses the straightened chart image for marking even when straightening is off', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-MarkingStraightened', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.getByRole('button', { name: 'Begradigen', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  const readVisibleStageImage = () =>
    page.locator('.image-stage img').evaluate((element) => {
      const image = element as HTMLImageElement;
      return { src: image.src, width: image.naturalWidth, height: image.naturalHeight };
    });

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  await expect.poll(async () => (await readVisibleStageImage()).width).toBe(400);
  const assignmentImageInfo = await readVisibleStageImage();
  expect(`${assignmentImageInfo.width}x${assignmentImageInfo.height}`).toBe('400x300');

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingViewer = page.locator('.chart-overlay-viewer');
  const markingImage = markingViewer.locator('.image-stage img');
  await expect(markingImage).toBeVisible();
  expect(await readVisibleStageImage()).toEqual(assignmentImageInfo);

  const markingBox = await markingImage.boundingBox();
  expect(markingBox).not.toBeNull();
  if (!markingBox) return;
  await page.mouse.click(
    markingBox.x + markingBox.width * (2.5 / 20),
    markingBox.y + markingBox.height * (2.5 / 15),
  );
  const markedCell = markingViewer.locator('.cell-marked');
  await expect(markedCell).toHaveCount(1);
  expect(await normalizedCellRect(markedCell)).toMatchObject({
    x: 2,
    y: 2,
    width: 1,
    height: 1,
  });
});

test('exports and imports cached rectified images in .csfairy archives', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-RectifiedArchive');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeFourCorners(page);
  const original = await readStageImageInfo(page);
  await page.getByRole('button', { name: 'Begradigen', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Begradigung zurücksetzen', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction((previousSource) => {
    const image = document.querySelector('.image-stage img');
    return (
      image instanceof HTMLImageElement &&
      image.src !== previousSource &&
      image.complete &&
      image.naturalWidth > 0
    );
  }, original.src);
  const rectified = await readStageImageInfo(page);
  await expect.poll(async () => (await getStoredRectifiedSummaries(page)).length).toBe(1);
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();

  const downloadPromise = page.waitForEvent('download');
  await page
    .locator('.project-card')
    .first()
    .getByRole('button', { name: 'Exportieren', exact: true })
    .click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  if (!downloadPath) return;

  const entries = unzipSync(new Uint8Array(readFileSync(downloadPath)));
  const rectifiedPaths = Object.keys(entries).filter((path) => path.startsWith('rectified/'));
  expect(rectifiedPaths).toHaveLength(1);
  const manifestEntry = entries['manifest.json'];
  expect(manifestEntry).toBeTruthy();
  if (!manifestEntry) return;
  const manifest = JSON.parse(new TextDecoder().decode(manifestEntry)) as {
    entries?: { rectifiedImages?: Array<{ path?: string }> };
  };
  expect(manifest.entries?.rectifiedImages).toHaveLength(1);
  expect(manifest.entries?.rectifiedImages?.[0]?.path).toBe(rectifiedPaths[0]);

  await page
    .getByRole('button', { name: 'Projekt E2E-RectifiedArchive löschen', exact: true })
    .click();
  const deleteDialog = page.locator('dialog.delete-dialog');
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.locator('.project-card')).toHaveCount(0);
  await expect.poll(async () => (await getStoredRectifiedSummaries(page)).length).toBe(0);

  await page.getByLabel('Projektdatei auswählen').setInputFiles(downloadPath);
  await expect(page.locator('.project-card')).toHaveCount(1);
  await expect.poll(async () => (await getStoredRectifiedSummaries(page)).length).toBe(1);

  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Begradigung zurücksetzen', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(async () => {
      const info = await readStageImageInfo(page);
      return `${info.width}x${info.height}`;
    })
    .toBe(`${rectified.width}x${rectified.height}`);
});

async function selectGridPhase(
  page: Page,
  phase: '1 Ecken setzen' | '2 Dicke Linien' | '3 Kreuzungen' | '4 Wellenpunkte',
): Promise<void> {
  const button = page
    .getByRole('group', { name: 'Raster-Phasen' })
    .getByRole('button', { name: phase, exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

async function placeGridChartCorners(page: Page): Promise<void> {
  const image = page.locator('.image-stage img');
  await expect(image).toBeVisible();
  await image.scrollIntoViewIfNeeded();
  const imageBox = await image.boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;
  for (const [nx, ny] of [
    [50 / 500, 50 / 400],
    [450 / 500, 50 / 400],
    [450 / 500, 350 / 400],
    [50 / 500, 350 / 400],
  ]) {
    await page.mouse.click(imageBox.x + imageBox.width * nx, imageBox.y + imageBox.height * ny);
  }
  await expect(page.locator('.corner-marker')).toHaveCount(4);
}

test('shows the same step header layout across all workflow tabs', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-StepHeaders', gridChartFixture);
  const header = page.locator('.step-content .step-header');
  const expectHeader = async (title: string) => {
    await expect(header).toHaveCount(1);
    await expect(header.locator('h2')).toHaveText(title);
    await expect(header.locator('.step-header-hint')).toBeVisible();
  };
  await expectHeader('Bilder importieren');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expectHeader('Raster');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expectHeader('Zuordnung');
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expectHeader('Markieren');
  await page.getByRole('button', { name: 'Statistiken', exact: true }).click();
  await expectHeader('Statistiken');
  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expectHeader('Export');
});

test('guides the user through the workflow with contextual next-step actions', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-WorkflowGuide', gridChartFixture);
  await expect(
    page.locator('.drop-zone').getByRole('button', { name: 'Weiter zum Raster', exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('.images-step > .step-header')).toBeVisible();
  const toGrid = page.getByRole('button', { name: 'Weiter zum Raster', exact: true });
  const headerBox = await page.locator('.images-step > .step-header').boundingBox();
  const dropZoneBox = await page.locator('.drop-zone').boundingBox();
  const toGridBox = await toGrid.boundingBox();
  expect(headerBox).not.toBeNull();
  expect(dropZoneBox).not.toBeNull();
  expect(toGridBox).not.toBeNull();
  if (headerBox && dropZoneBox && toGridBox) {
    expect(toGridBox.y).toBeGreaterThanOrEqual(headerBox.y - 1);
    expect(toGridBox.y + toGridBox.height).toBeLessThanOrEqual(dropZoneBox.y + 1);
  }
  await expect(toGrid).toHaveClass(/workflow-next-button/);
  await toGrid.click();
  await expect(page.locator('.step-button.active')).toHaveText('Raster');

  await expect(page.locator('.grid-corner-progress .corner-progress-step.current')).toContainText(
    'Oben links',
  );
  await expect(page.locator('.canvas-hint')).toContainText('Nächste Ecke: oben links');
  const imageBox = await page.locator('.image-stage img').boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;
  await page.mouse.click(imageBox.x + imageBox.width * 0.2, imageBox.y + imageBox.height * 0.25);
  await expect(page.locator('.grid-corner-progress .corner-progress-step.current')).toContainText(
    'Oben rechts',
  );
  await expect(page.locator('.canvas-hint')).toContainText('Nächste Ecke: oben rechts');
  await page.getByRole('button', { name: 'Ecken zurücksetzen', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.locator('.grid-corner-progress')).toContainText('Alle 4 Ecken gesetzt');
  await expect(page.locator('.grid-corner-progress .corner-progress-step')).toHaveCount(0);
  await expect(page.locator('.grid-corner-progress .corner-progress-list')).toHaveCount(0);
  const toAssignment = page.getByRole('button', { name: 'Weiter zur Zuordnung', exact: true });
  await expect(toAssignment).toHaveClass(/workflow-next-button/);
  const rasterHeaderBox = await page.locator('.gridding-step > .step-header').boundingBox();
  const controlsPanelBox = await page.locator('.controls-panel').boundingBox();
  const toAssignmentBox = await toAssignment.boundingBox();
  expect(rasterHeaderBox).not.toBeNull();
  expect(controlsPanelBox).not.toBeNull();
  expect(toAssignmentBox).not.toBeNull();
  if (rasterHeaderBox && controlsPanelBox && toAssignmentBox) {
    expect(toAssignmentBox.y).toBeGreaterThanOrEqual(rasterHeaderBox.y - 1);
    expect(toAssignmentBox.y + toAssignmentBox.height).toBeLessThanOrEqual(controlsPanelBox.y + 1);
  }
  await toAssignment.click();
  await expect(page.locator('.step-button.active')).toHaveText('Zuordnung');

  const toMarking = page.getByRole('button', { name: 'Weiter zum Markieren', exact: true });
  await expect(toMarking).toHaveClass(/workflow-next-button/);
  await toMarking.click();
  await expect(page.locator('.step-button.active')).toHaveText('Markieren');

  await expect(
    page.getByRole('button', { name: 'Weiter zu Statistiken', exact: true }),
  ).toHaveCount(0);

  await page.getByRole('button', { name: 'Statistiken', exact: true }).click();
  await expect(page.locator('.step-button.active')).toHaveText('Statistiken');
  await expect(page.getByRole('button', { name: 'Weiter zum Export', exact: true })).toHaveCount(0);
});

test('switches freely between the four grid editing phases', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-GridPhases', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const phases = page.getByRole('group', { name: 'Raster-Phasen' });
  const cornersPhase = phases.getByRole('button', { name: '1 Ecken setzen', exact: true });
  const linesPhase = phases.getByRole('button', { name: '2 Dicke Linien', exact: true });
  const intersectionsPhase = phases.getByRole('button', { name: '3 Kreuzungen', exact: true });
  const wavesPhase = phases.getByRole('button', { name: '4 Wellenpunkte', exact: true });
  const straightenButton = page.getByRole('button', { name: 'Begradigen', exact: true });
  await expect(cornersPhase).toHaveAttribute('aria-pressed', 'true');
  await expect(linesPhase).toBeDisabled();
  await expect(intersectionsPhase).toBeDisabled();
  await expect(wavesPhase).toBeDisabled();
  await expect(cornersPhase.locator('svg[data-icon="corners"]')).toBeVisible();
  await expect(linesPhase.locator('svg[data-icon="bold-lines"]')).toBeVisible();
  await expect(intersectionsPhase.locator('svg[data-icon="intersections"]')).toBeVisible();
  await expect(wavesPhase.locator('svg[data-icon="waves"]')).toBeVisible();
  await expect(straightenButton).toBeDisabled();
  await expect(straightenButton).toHaveClass(/button-primary/);
  const moveButton = page.getByRole('button', { name: 'Verschieben', exact: true });
  await expect(moveButton).toBeVisible();
  await expect(moveButton).toBeDisabled();

  await placeGridChartCorners(page);
  await expect(linesPhase).toHaveAttribute('aria-pressed', 'true');
  await expect(intersectionsPhase).toBeEnabled();
  await expect(wavesPhase).toBeEnabled();
  await expect(straightenButton).toBeEnabled();
  await expect(moveButton).toBeVisible();
  await expect(moveButton).toBeEnabled();
  await expect(moveButton).toHaveAttribute('aria-pressed', 'true');

  await wavesPhase.click();
  await expect(wavesPhase).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.canvas-hint')).toContainText('Wellenmodus');
  await expect(moveButton).toHaveCount(0);
  const waveModeButton = page.getByRole('button', { name: 'Wellenmodus', exact: true });
  await expect(waveModeButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Kreuzungen', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toBeVisible();
  await waveModeButton.click();
  await expect(wavesPhase).toHaveAttribute('aria-pressed', 'true');
  await expect(waveModeButton).toHaveAttribute('aria-pressed', 'true');
  await expect(linesPhase).toHaveAttribute('aria-pressed', 'false');

  await intersectionsPhase.click();
  await expect(intersectionsPhase).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.canvas-hint')).toContainText('Kreuzungen verschieben');
  await expect(page.locator('.intersection-handle').first()).toBeVisible();
  const intersectionsMoveButton = page.getByRole('button', { name: 'Verschieben', exact: true });
  await expect(intersectionsMoveButton).toBeVisible();
  await expect(intersectionsMoveButton).toHaveAttribute('aria-pressed', 'true');
  await intersectionsMoveButton.click();
  await expect(intersectionsPhase).toHaveAttribute('aria-pressed', 'true');
  await expect(intersectionsMoveButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.intersection-handle').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wellenmodus', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toHaveCount(0);

  await cornersPhase.click();
  await expect(cornersPhase).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.corner-marker.interactive')).toHaveCount(4);
  await expect(page.locator('.canvas-hint')).toContainText('Ecken verschieben');
  await expect(page.locator('.intersection-handle')).toHaveCount(0);
  await expect(moveButton).toBeVisible();
  await expect(moveButton).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Horizontal', exact: true })).toHaveCount(0);

  await linesPhase.click();
  await expect(linesPhase).toHaveAttribute('aria-pressed', 'true');
  await expect(moveButton).toBeVisible();
  await expect(moveButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.corner-marker.interactive')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Horizontal', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vertikal', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Löschen', exact: true })).toBeVisible();

  await wavesPhase.click();
  await expect(wavesPhase).toHaveAttribute('aria-pressed', 'true');
  await cornersPhase.click();
  await expect(cornersPhase).toHaveAttribute('aria-pressed', 'true');
  await linesPhase.click();
  await expect(linesPhase).toHaveAttribute('aria-pressed', 'true');
});

test('suggests grid columns and rows automatically from the chart image', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-GridDetection', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);

  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await expect(page.locator('.grid-suggestion')).toContainText(
    'Vorschlag der Bilderkennung: 20 Spalten × 15 Zeilen',
  );
  await expect(columnsInput).toHaveValue('20');
  await expect(rowsInput).toHaveValue('15');
  await expect(page.locator('.grid-suggestion')).toContainText('übernommen');

  await columnsInput.fill('12');
  await columnsInput.press('Tab');
  const applyButton = page.getByRole('button', { name: 'Vorschlag übernehmen', exact: true });
  await expect(applyButton).toHaveCount(0);

  await page.getByRole('button', { name: 'Ecken zurücksetzen', exact: true }).click();
  await expect(page.locator('.corner-marker')).toHaveCount(0);
  await placeGridChartCorners(page);
  await expect(page.locator('.grid-suggestion')).toContainText(
    'Vorschlag der Bilderkennung: 20 Spalten × 15 Zeilen',
  );
  await expect(applyButton).toHaveCount(0);
  await expect(columnsInput).toHaveValue('12');

  await columnsInput.fill('');
  await columnsInput.press('Tab');
  await expect(applyButton).toBeVisible();
  await expect(applyButton).toHaveClass(/button-primary/);
  await applyButton.click();
  await expect(columnsInput).toHaveValue('20');
  await expect(rowsInput).toHaveValue('15');
  await expect(page.locator('.grid-suggestion')).toContainText('übernommen');
  await expect(applyButton).toHaveCount(0);

  await rowsInput.fill('14');
  await rowsInput.press('Tab');
  await expect(rowsInput).toHaveValue('14');
  await expect(applyButton).toHaveCount(0);
});

test('detects rotated grid columns and rows in the displayed image orientation', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-GridDetectionRotated', gridChartFixture);
  const card = page.locator('.image-card').first();
  await card
    .getByRole('button', { name: 'chart-grid.svg nach rechts drehen', exact: true })
    .click();
  await expect(card.locator('.image-meta')).toContainText('400 × 500 px');

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const image = page.locator('.image-stage img');
  await expect(image).toBeVisible();
  await image.scrollIntoViewIfNeeded();
  const imageBox = await image.boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;
  for (const [nx, ny] of [
    [0.125, 0.1],
    [0.875, 0.1],
    [0.875, 0.9],
    [0.125, 0.9],
  ] as const) {
    await page.mouse.click(imageBox.x + imageBox.width * nx, imageBox.y + imageBox.height * ny);
  }
  await expect(page.locator('.corner-marker')).toHaveCount(4);
  await expect(page.locator('.grid-suggestion')).toContainText(
    'Vorschlag der Bilderkennung: 15 Spalten × 20 Zeilen',
  );
  await expect(page.getByRole('spinbutton', { name: 'Spalten' })).toHaveValue('15');
  await expect(page.getByRole('spinbutton', { name: 'Zeilen' })).toHaveValue('20');
});

test('suppresses the suggestion action after manual size input until a size field is empty', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-GridManualSize', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  const applyButton = page.getByRole('button', { name: 'Vorschlag übernehmen', exact: true });

  await columnsInput.fill('12');
  await columnsInput.press('Tab');
  await rowsInput.fill('13');
  await rowsInput.press('Tab');
  await placeGridChartCorners(page);
  await expect(page.locator('.grid-suggestion')).toContainText(
    'Vorschlag der Bilderkennung: 20 Spalten × 15 Zeilen',
  );
  await expect(applyButton).toHaveCount(0);
  await expect(columnsInput).toHaveValue('12');
  await expect(rowsInput).toHaveValue('13');

  await page.getByRole('button', { name: 'Ecken zurücksetzen', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(applyButton).toHaveCount(0);

  await rowsInput.fill('');
  await rowsInput.press('Tab');
  await expect(applyButton).toBeVisible();
  await applyButton.click();
  await expect(columnsInput).toHaveValue('20');
  await expect(rowsInput).toHaveValue('15');
  await expect(page.locator('.grid-suggestion')).toContainText('übernommen');
  await expect(applyButton).toHaveCount(0);
});

test('shows and highlights unassigned cells during assignment', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-Unassigned', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  await expect(page.locator('.unassigned-count')).toHaveText(
    'Noch nicht zugeordnet: 300 von 300 Kästchen',
  );
  await expect(page.locator('.cell-unassigned')).toHaveCount(0);

  const toggle = page.locator(
    '.candidate-actions button[title="Kästchen ohne Zuordnung im Bild hervorheben"]',
  );
  await expect(toggle).toContainText('Nicht zugeordnete hervorheben');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toContainText('Hervorhebung ausblenden');
  await expect(page.locator('.cell-unassigned')).toHaveCount(300);

  const box = await assignmentImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width * (0.5 / 20), box.y + box.height * (0.5 / 15));
  await expect(page.locator('.unassigned-count')).toHaveText(
    'Noch nicht zugeordnet: 299 von 300 Kästchen',
  );
  await expect(page.locator('.cell-unassigned')).toHaveCount(299);
  const candidateDialog = page.locator('dialog.candidate-dialog');
  if (await candidateDialog.isVisible()) {
    await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  }

  await toggle.click();
  await expect(page.locator('.cell-unassigned')).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toContainText('Nicht zugeordnete hervorheben');
});

test('shows the same active floss details in assignment and marking', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-ActiveFlossDetails', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();

  const addForm = page.locator('.add-form');
  await addForm.getByRole('combobox', { name: 'Stichart', exact: true }).selectOption('half');
  await addForm.getByRole('spinbutton', { name: 'Anzahl Fäden', exact: true }).fill('3');
  await addForm.getByRole('combobox', { name: 'Marke', exact: true }).selectOption('dmc');
  await addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('310');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(1);

  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const imageBox = await assignmentImage.boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;
  await page.mouse.click(
    imageBox.x + imageBox.width * (0.5 / 20),
    imageBox.y + imageBox.height * (0.5 / 15),
  );
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  const candidateDialog = page.locator('dialog.candidate-dialog');
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();

  const assignmentActive = page.locator('.assignment-active');
  await expect(assignmentActive).toContainText('Aktives Garn:');
  await expect(assignmentActive).toContainText('Halb · 310 · 3');
  await expect(assignmentActive).not.toContainText('Fäden');
  await expect(assignmentActive.getByRole('img', { name: '3 Fäden' })).toBeVisible();
  await expect(assignmentActive.locator('.strand-count svg[data-icon="strands"]')).toBeVisible();
  await expect(assignmentActive).not.toContainText('DMC');
  const assignmentIcon = assignmentActive.locator('.active-floss-icon img');
  await expect(assignmentIcon).toHaveCount(1);
  const assignmentIconSrc = await assignmentIcon.getAttribute('src');
  expect(assignmentIconSrc).toMatch(/^data:image\/png;base64,/);

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expect(page.locator('.marking-toolbar .marking-status-row')).toContainText(
    'Kästchen markiert',
  );
  await expect(
    page.locator('.marking-toolbar .marking-status-row .marking-active-floss'),
  ).toContainText('Aktives Garn:');
  await expect(page.locator('.marking-toolbar > .marking-legend')).toBeVisible();
  await expect(page.locator('.marking-toolbar .toolbar-meta .marking-legend')).toHaveCount(0);
  const markingControlsBox = await page.locator('.marking-toolbar .marking-controls').boundingBox();
  const markingStatusBox = await page.locator('.marking-toolbar .marking-status-row').boundingBox();
  expect(markingControlsBox).not.toBeNull();
  expect(markingStatusBox).not.toBeNull();
  if (markingControlsBox && markingStatusBox) {
    expect(markingStatusBox.y).toBeGreaterThanOrEqual(
      markingControlsBox.y + markingControlsBox.height - 1,
    );
  }
  const markingActive = page.locator('.marking-active-floss');
  await expect(markingActive).toBeVisible();
  await expect(markingActive).toContainText('Aktives Garn:');
  await expect(markingActive).toContainText('Halb · 310 · 3');
  await expect(markingActive).not.toContainText('Fäden');
  await expect(markingActive.getByRole('img', { name: '3 Fäden' })).toBeVisible();
  await expect(markingActive.locator('.strand-count svg[data-icon="strands"]')).toBeVisible();
  await expect(markingActive).not.toContainText('DMC');
  const markingIcon = markingActive.locator('.active-floss-icon img');
  await expect(markingIcon).toHaveCount(1);
  await expect(markingIcon).toHaveAttribute('src', assignmentIconSrc ?? '');
});

test('opens assignment without selecting a floss initially', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-NoInitialFloss', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const addForm = page.locator('.add-form');
  await addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('111');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('222');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await expect(page.locator('.floss-item').nth(1)).toHaveClass(/active/);

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await expect(page.locator('.floss-item.active')).toHaveCount(0);
  await expect(page.locator('.assignment-active')).toContainText('Noch kein Garn ausgewählt');
  await expect(page.locator('.assignment-toolbar .active-floss-picker button')).toHaveAttribute(
    'title',
    'Garn auswählen',
  );
});

test('keeps monochrome charts in black-and-white mode by default', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-MonochromeCharts', gridChartFixture);
  await expect(page.getByRole('combobox', { name: 'Chartfarben', exact: true })).toHaveValue(
    'monochrome',
  );
});

test('detects colored charts, matches candidates by color and strengthens overlays', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-ColoredCharts', chartColoredFixture);
  const chartColorSelect = page.getByRole('combobox', { name: 'Chartfarben', exact: true });
  await expect(chartColorSelect).toHaveValue('colored');

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('20');
  await columnsInput.press('Tab');
  await rowsInput.fill('15');
  await rowsInput.press('Tab');
  await expect(columnsInput).toHaveValue('20');
  await expect(rowsInput).toHaveValue('15');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const box = await assignmentImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.evaluate(() => {
    const viewer = document.querySelector('.assignment-viewer');
    const image = viewer?.querySelector('.image-stage img');
    const state = { loading: 0, imageRemoved: 0 };
    (window as unknown as { __coloredReload: typeof state }).__coloredReload = state;
    if (!viewer) return;
    const observer = new MutationObserver(() => {
      if (viewer.textContent?.includes('Symbole werden analysiert')) state.loading += 1;
      if (image && !viewer.contains(image)) state.imageRemoved += 1;
    });
    observer.observe(viewer, { childList: true, subtree: true, characterData: true });
    (window as unknown as { __coloredReloadObserver: MutationObserver }).__coloredReloadObserver =
      observer;
  });
  await page.mouse.click(box.x + box.width * (0.5 / 20), box.y + box.height * (0.5 / 15));
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.candidate-count')).toHaveText('2 Kandidaten');
  const reloadState = await page.evaluate(() => {
    const win = window as unknown as {
      __coloredReload: { loading: number; imageRemoved: number };
      __coloredReloadObserver: MutationObserver;
    };
    win.__coloredReloadObserver.disconnect();
    return win.__coloredReload;
  });
  expect(reloadState).toEqual({ loading: 0, imageRemoved: 0 });
  await expect(page.locator('.cell-candidate')).toHaveCount(2);
  const overlay = page.locator('.cell-assignment-layer');
  await expect(overlay).toHaveClass(/colored-charts/);

  const assignedStyle = await page
    .locator('.cell-assigned')
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return { strokeWidth: Number.parseFloat(style.strokeWidth) };
    });
  const assignedLayerFilter = await page
    .locator('.cell-assigned-layer')
    .first()
    .evaluate((element) => getComputedStyle(element).filter);
  expect(assignedLayerFilter).not.toBe('none');
  expect(assignedStyle.strokeWidth).toBeGreaterThan(1.5);

  const candidateDialog = page.locator('dialog.candidate-dialog');
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  await page.getByRole('button', { name: 'Bilder', exact: true }).click();
  await page.getByRole('combobox', { name: 'Chartfarben', exact: true }).selectOption('monochrome');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.cell-assignment-layer')).not.toHaveClass(/colored-charts/);
  await expect
    .poll(async () => {
      const text = await page
        .locator('.candidate-count')
        .innerText()
        .catch(() => '');
      return Number.parseInt(text, 10) || 0;
    })
    .toBeGreaterThan(2);

  await page.getByRole('button', { name: 'Bilder', exact: true }).click();
  await page.getByRole('combobox', { name: 'Chartfarben', exact: true }).selectOption('colored');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.cell-assignment-layer')).toHaveClass(/colored-charts/);
  await expect(page.locator('.candidate-count')).toHaveText('2 Kandidaten');
  await expect(page.locator('.cell-candidate')).toHaveCount(2);

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingImage = page.locator('.chart-overlay-viewer .image-stage img');
  await expect(markingImage).toBeVisible();
  await expect(page.locator('.cell-assignment-layer')).toHaveClass(/colored-charts/);
  await expect(page.locator('.cell-marking-highlight')).toHaveCount(1);
  await expect(page.locator('.cell-marking-highlight-outline')).toHaveCount(1);
  const highlightStyle = await page
    .locator('.cell-marking-highlight-outline')
    .evaluate((element) => ({
      strokeWidth: Number.parseFloat(getComputedStyle(element).strokeWidth),
    }));
  const highlightLayerFilter = await page
    .locator('.cell-marking-highlight-outline-layer')
    .evaluate((element) => getComputedStyle(element).filter);
  expect(highlightLayerFilter).not.toBe('none');
  expect(highlightStyle.strokeWidth).toBeGreaterThan(2.5);

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Bilder', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Chartfarben', exact: true })).toHaveValue(
    'colored',
  );
});

test('does not claim automatic chart color detection before a chart is imported', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-ChartColorEmpty');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.locator('.import-panel')).toBeVisible();
  await expect(page.locator('.import-panel')).not.toContainText('Automatisch erkannt');
  await expect(page.locator('.import-panel .chart-color-mode')).toHaveCount(0);
  await expect(page.locator('.import-panel .chart-color-pending')).toContainText(
    'Noch keine Stickvorlage',
  );

  await page.locator('input[type="file"][accept*="image"]').setInputFiles(chartColoredFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();
  const status = page.locator('.import-panel .chart-color-mode');
  await expect(status).toContainText('Automatisch erkannt');
  await expect(status).toContainText('Bunt');
});

test('shows chart color mode status and resets manual overrides to automatic', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-ChartColorStatus', chartColoredFixture);
  const select = page.getByRole('combobox', { name: 'Chartfarben', exact: true });
  await expect(select).toHaveValue('colored');
  const status = page.locator('.import-panel .chart-color-mode');
  await expect(status).toContainText('Automatisch erkannt');
  await expect(status).toContainText('Bunt');
  await expect(page.locator('.import-panel .chart-color-hint')).toContainText('Kandidatensuche');
  await expect(
    page.getByRole('button', { name: 'Auf Automatik zurücksetzen', exact: true }),
  ).toHaveCount(0);

  await select.selectOption('monochrome');
  await expect(select).toHaveValue('monochrome');
  await expect(status).toContainText('Manuell gewählt');
  await expect(status).toContainText('Schwarzweiß');
  const reset = page.getByRole('button', { name: 'Auf Automatik zurücksetzen', exact: true });
  await expect(reset).toBeVisible();
  await reset.click();
  await expect(select).toHaveValue('colored');
  await expect(status).toContainText('Automatisch erkannt');
  await expect(status).toContainText('Bunt');
  await expect(
    page.getByRole('button', { name: 'Auf Automatik zurücksetzen', exact: true }),
  ).toHaveCount(0);

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentOptions = page.locator('.assignment-toolbar .toolbar-options');
  await assignmentOptions.locator('summary').click();
  const assignmentSelect = assignmentOptions.getByRole('combobox', {
    name: 'Chartfarben',
    exact: true,
  });
  await expect(assignmentSelect).toHaveValue('colored');
  await assignmentSelect.selectOption('monochrome');
  await expect(assignmentOptions.locator('.chart-color-mode')).toContainText('Manuell gewählt');
  await assignmentOptions
    .getByRole('button', { name: 'Auf Automatik zurücksetzen', exact: true })
    .click();
  await expect(assignmentSelect).toHaveValue('colored');
  await expect(assignmentOptions.locator('.chart-color-mode')).toContainText('Automatisch erkannt');

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingOptions = page.locator('.marking-toolbar .toolbar-options');
  await markingOptions.locator('summary').click();
  await expect(
    markingOptions.getByRole('combobox', { name: 'Chartfarben', exact: true }),
  ).toHaveValue('colored');
});

test('assigns symbols to flosses with recognition, candidates and persistence', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-Tracing', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.getByRole('spinbutton', { name: 'Spalten' })).toHaveValue('20');
  await expect(page.getByRole('spinbutton', { name: 'Zeilen' })).toHaveValue('15');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  await expect(page.locator('.assignment-viewer')).toBeVisible();
  await expect(page.locator('.assignment-hint')).toHaveText(
    'Kästchen anklicken, um es dem aktiven Garn zuzuordnen. Rechtsklick entfernt eine Zuordnung.',
  );
  await expect(page.locator('.floss-item')).toHaveCount(0);

  const clickCell = async (row: number, column: number) => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };

  const candidateDialog = page.locator('dialog.candidate-dialog');
  await clickCell(0, 0);
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.floss-symbol-icon')).toHaveCount(1);
  await expect(page.locator('.floss-item')).toContainText('1 Kästchen');
  await expect(page.locator('.assignment-active')).toContainText('Aktives Garn:');
  await expect(page.locator('.assignment-active .active-floss-icon img')).toHaveCount(1);
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.cell-candidate')).toHaveCount(79);
  await expect(page.locator('.candidate-count')).toHaveText('79 Kandidaten');
  await expect(candidateDialog).toBeVisible();
  await expect(candidateDialog.locator('.candidate-tile')).toHaveCount(79);
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  await expect(page.getByRole('button', { name: 'Alle übernehmen', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Verwerfen', exact: true })).toHaveCount(0);

  await clickCell(0, 2);
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await expect(page.locator('.cell-candidate')).toHaveCount(78);
  await expect(candidateDialog).toBeVisible();
  await expect(candidateDialog.locator('.candidate-tile')).toHaveCount(78);
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  await clickCell(0, 4);
  await expect(page.locator('.cell-assigned')).toHaveCount(3);
  await expect(page.locator('.cell-candidate')).toHaveCount(77);
  await expect(page.locator('.floss-item')).toContainText('3 Kästchen');
  const dialog = candidateDialog;
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.candidate-tile')).toHaveCount(77);
  await dialog.locator('.candidate-tile').first().click();
  await expect(dialog.locator('.candidate-selection-info')).toHaveText('1 zum Verwerfen markiert');
  await page.keyboard.press('Enter');
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.cell-assigned')).toHaveCount(79);
  await expect(page.locator('.cell-candidate')).toHaveCount(0);
  await expect(page.locator('.floss-item')).toContainText('79 Kästchen');

  const thresholdSlider = page.locator('.assignment-viewer input[type="range"]');
  await thresholdSlider.evaluate((element) => {
    const input = element as HTMLInputElement;
    input.value = '90';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('.threshold-value')).toHaveText('90 %');

  await expect(page.getByText('Gespeichert')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.assignment-viewer .image-stage img')).toBeVisible();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.floss-symbol-icon')).toHaveCount(1);
  await expect(page.locator('.floss-item')).toContainText('79 Kästchen');
  await expect(page.locator('.floss-item.active')).toHaveCount(0);
  await page.locator('.floss-item .floss-select').click();
  await expect(page.locator('.cell-assigned')).toHaveCount(79);
  await expect(page.locator('.cell-candidate')).toHaveCount(0);
  await expect(page.locator('.threshold-value')).toHaveText('90 %');
});

test('runs symbol recognition for every manually clicked reference cell', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-MultiReference', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.getByRole('spinbutton', { name: 'Spalten' })).toHaveValue('20');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const clickCell = async (row: number, column: number) => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };

  const candidateDialog = page.locator('dialog.candidate-dialog');
  await clickCell(0, 0);
  await expect(page.locator('.candidate-count')).toHaveText('79 Kandidaten');
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  // A different symbol cell clicked manually becomes another recognition
  // reference, so its matching cells are added to the candidate set.
  await clickCell(0, 1);
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  const multiReferenceCount = Number.parseInt(
    await page.locator('.candidate-count').innerText(),
    10,
  );
  expect(multiReferenceCount).toBeGreaterThan(79);
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.candidate-count')).toHaveText('79 Kandidaten');

  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await expect(page.locator('.candidate-count')).toContainText(`${multiReferenceCount} Kandidaten`);
});

test('marks cells, highlights active floss cells and paints in area mode', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-Marking', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.getByRole('spinbutton', { name: 'Spalten' })).toHaveValue('20');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const clickAssignmentCell = async (row: number, column: number) => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };
  const candidateDialog = page.locator('dialog.candidate-dialog');
  const closeCandidates = async () => {
    if (await candidateDialog.isVisible()) {
      await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    }
  };

  await clickAssignmentCell(0, 0);
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await closeCandidates();

  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('310');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await expect(page.locator('.floss-item').nth(1)).toHaveClass(/active/);

  await clickAssignmentCell(1, 1);
  await closeCandidates();
  await clickAssignmentCell(1, 2);
  await closeCandidates();
  await expect(page.locator('.floss-item').nth(1)).toContainText('2 Kästchen');

  const assignmentFlossItems = page.locator('.floss-item');
  const assignmentFlossSelect = assignmentFlossItems.nth(1).locator('.floss-select');
  await expect(assignmentFlossSelect).toHaveAttribute('title', 'Garn abwählen');
  await assignmentFlossSelect.click();
  await expect(assignmentFlossItems.nth(1)).not.toHaveClass(/active/);
  await expect(page.locator('.assignment-active')).toContainText(
    'Noch kein Garn ausgewählt – bereits zugeordnete Kästchen aktivieren ihr Garn, andere Klicks legen ein neues Garn an.',
  );
  await assignmentFlossSelect.click();
  await expect(assignmentFlossItems.nth(1)).toHaveClass(/active/);

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingViewer = page.locator('.chart-overlay-viewer');
  const markingImage = markingViewer.locator('.image-stage img');
  await expect(markingImage).toBeVisible();
  await expect(markingViewer.locator('.marking-hint')).toHaveText(
    'Kästchen anklicken, um sie als fertig zu markieren oder die Markierung aufzuheben. Rechtsklick entfernt eine Markierung.',
  );
  await expect(markingViewer.locator('.cell-marking-highlight')).toHaveCount(2);

  const flossItems = page.locator('.floss-item');
  await flossItems.nth(0).locator('.floss-select').click();
  await expect(flossItems.nth(0)).toHaveClass(/active/);
  await expect(markingViewer.locator('.cell-marking-highlight')).toHaveCount(1);
  await flossItems.nth(1).locator('.floss-select').click();
  await expect(markingViewer.locator('.cell-marking-highlight')).toHaveCount(2);
  const activeSecondFloss = flossItems.nth(1).locator('.floss-select');
  await expect(activeSecondFloss).toHaveAttribute('title', 'Garn abwählen');
  await activeSecondFloss.click();
  await expect(flossItems.nth(1)).not.toHaveClass(/active/);
  await expect(markingViewer.locator('.cell-marking-highlight')).toHaveCount(0);
  await expect(markingViewer.locator('.marking-legend')).toContainText('Kein Garn aktiv');
  await expect(activeSecondFloss).toHaveAttribute('title', 'Garn auswählen');
  await activeSecondFloss.click();
  await expect(flossItems.nth(1)).toHaveClass(/active/);
  await expect(markingViewer.locator('.cell-marking-highlight')).toHaveCount(2);

  const clickMarkingCell = async (row: number, column: number) => {
    const box = await markingImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };

  const rightClickMarkingCell = async (row: number, column: number) => {
    const box = await markingImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
      { button: 'right' },
    );
  };

  await clickMarkingCell(2, 2);
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(1);
  await expect(markingViewer.locator('.marking-count')).toContainText('1 von 300 Kästchen');
  const rawMarkedGeometry = await markingViewer.locator('.cell-marked').evaluate((element) => {
    const svg = element.ownerSVGElement;
    const stage = svg?.closest('.image-stage');
    const viewBox = svg?.viewBox.baseVal;
    const rect = element as SVGRectElement;
    if (!svg || !stage || !viewBox) return null;
    return {
      x: Number(rect.getAttribute('x')) - (viewBox.width / 20) * 2,
      y: Number(rect.getAttribute('y')) - (viewBox.height / 15) * 2,
      width: Number(rect.getAttribute('width')) - viewBox.width / 20,
      height: Number(rect.getAttribute('height')) - viewBox.height / 15,
      viewBoxX: viewBox.x,
      viewBoxY: viewBox.y,
      viewBoxWidth: viewBox.width - stage.clientWidth,
      viewBoxHeight: viewBox.height - stage.clientHeight,
      vectorEffect: rect.getAttribute('vector-effect'),
    };
  });
  expect(rawMarkedGeometry).not.toBeNull();
  if (rawMarkedGeometry) {
    expect(rawMarkedGeometry.x).toBeCloseTo(0, 3);
    expect(rawMarkedGeometry.y).toBeCloseTo(0, 3);
    expect(rawMarkedGeometry.width).toBeCloseTo(0, 3);
    expect(rawMarkedGeometry.height).toBeCloseTo(0, 3);
    expect(rawMarkedGeometry.viewBoxX).toBe(0);
    expect(rawMarkedGeometry.viewBoxY).toBe(0);
    expect(rawMarkedGeometry.viewBoxWidth).toBeCloseTo(0, 0);
    expect(rawMarkedGeometry.viewBoxHeight).toBeCloseTo(0, 0);
    expect(rawMarkedGeometry.vectorEffect).toBeNull();
  }
  await rightClickMarkingCell(2, 2);
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(0);
  await expect(markingViewer.locator('.marking-count')).toContainText('0 von 300 Kästchen');
  await clickMarkingCell(2, 2);
  await clickMarkingCell(3, 3);
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(2);
  await expect(markingViewer.locator('.cell-assignment-layer pattern')).toHaveCount(1);
  await expect(markingViewer.locator('.cell-marked').first()).toHaveAttribute('fill', /^url\(#/);
  const highlightStyle = await markingViewer
    .locator('.cell-marking-highlight')
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      const fillChannels = /rgba?\(([^)]+)\)/
        .exec(style.fill)?.[1]
        .split(/[\s,/]+/)
        .filter(Boolean);
      return {
        fillAlpha: fillChannels?.length === 4 ? Number(fillChannels[3]) : 1,
      };
    });
  expect(highlightStyle.fillAlpha).toBeGreaterThan(0.25);
  const outlineStyle = await markingViewer
    .locator('.cell-marking-highlight-outline')
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        strokeDasharray: style.strokeDasharray,
        strokeWidth: Number.parseFloat(style.strokeWidth),
      };
    });
  expect(outlineStyle.strokeWidth).toBeGreaterThanOrEqual(2.5);
  expect(outlineStyle.strokeDasharray).not.toBe('none');

  await clickMarkingCell(1, 1);
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(3);
  await expect(markingViewer.locator('.cell-marking-highlight')).toHaveCount(2);
  await expect(markingViewer.locator('.cell-marking-highlight-outline')).toHaveCount(2);
  const combinedLayerOrder = await markingViewer.evaluate((viewer) => {
    const fill = viewer.querySelector('.cell-marking-highlight');
    const marked = viewer.querySelector('.cell-marked');
    const outline = viewer.querySelector('.cell-marking-highlight-outline');
    if (!fill || !marked || !outline) return null;
    const before = (first: Element, second: Element) =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    return { fillBeforeMarked: before(fill, marked), markedBeforeOutline: before(marked, outline) };
  });
  expect(combinedLayerOrder).toEqual({ fillBeforeMarked: true, markedBeforeOutline: true });
  await rightClickMarkingCell(1, 1);
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(2);

  const areaButton = markingViewer.getByRole('button', { name: 'Flächenmodus', exact: true });
  await expect(areaButton).toHaveAttribute('aria-pressed', 'false');
  await areaButton.click();
  await expect(areaButton).toHaveAttribute('aria-pressed', 'true');
  await expect(markingViewer.locator('.marking-hint')).toHaveText(
    'Mit gedrückter Maustaste über die Kästchen ziehen, um sie als fertig zu markieren.',
  );

  const markingBox = await markingImage.boundingBox();
  expect(markingBox).not.toBeNull();
  if (!markingBox) return;
  await page.mouse.move(
    markingBox.x + markingBox.width * (0.5 / 20),
    markingBox.y + markingBox.height * (6.5 / 15),
  );
  await page.mouse.down();
  await page.mouse.move(
    markingBox.x + markingBox.width * (4.5 / 20),
    markingBox.y + markingBox.height * (6.5 / 15),
    { steps: 8 },
  );
  await page.mouse.up();
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(7);
  await expect(markingViewer.locator('.marking-count')).toContainText('7 von 300 Kästchen');

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(2);

  const eraseButton = markingViewer.getByRole('button', {
    name: 'Markierung entfernen',
    exact: true,
  });
  await expect(eraseButton).toHaveAttribute('aria-pressed', 'false');
  await eraseButton.click();
  await expect(eraseButton).toHaveAttribute('aria-pressed', 'true');
  await expect(markingViewer.locator('.marking-hint')).toHaveText(
    'Kästchen anklicken oder mit gedrückter Maustaste überstreichen, um Markierungen zu entfernen. Rechtsklick entfernt eine Markierung.',
  );
  await clickMarkingCell(2, 2);
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(1);
  const eraseBox = await markingImage.boundingBox();
  expect(eraseBox).not.toBeNull();
  if (!eraseBox) return;
  await page.mouse.move(
    eraseBox.x + eraseBox.width * (3.5 / 20),
    eraseBox.y + eraseBox.height * (3.5 / 15),
  );
  await page.mouse.down();
  await page.mouse.move(
    eraseBox.x + eraseBox.width * (3.5 / 20),
    eraseBox.y + eraseBox.height * (4.5 / 15),
    { steps: 6 },
  );
  await page.mouse.up();
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(0);
  await expect(markingViewer.locator('.marking-count')).toContainText('0 von 300 Kästchen');

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(1);
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(2);
  await expect(page.getByText('Gespeichert')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expect(page.locator('.chart-overlay-viewer .image-stage img')).toBeVisible();
  await expect(page.locator('.chart-overlay-viewer .cell-marked')).toHaveCount(2);
});

test('parks flosses, switches sidebar tabs and advances parked flosses automatically', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-Parking', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const clickAssignmentCell = async (row: number, column: number) => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };
  const candidateDialog = page.locator('dialog.candidate-dialog');
  const closeCandidates = async () => {
    if (await candidateDialog.isVisible()) {
      await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    }
  };

  await clickAssignmentCell(0, 0);
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await closeCandidates();
  await clickAssignmentCell(0, 2);
  await closeCandidates();
  await clickAssignmentCell(1, 2);
  await closeCandidates();
  await expect(page.locator('.floss-item')).toContainText('3 Kästchen');

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingViewer = page.locator('.chart-overlay-viewer');
  const markingImage = markingViewer.locator('.image-stage img');
  await expect(markingImage).toBeVisible();
  const clickMarkingCell = async (row: number, column: number) => {
    const box = await markingImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };
  const parkButton = markingViewer.getByRole('button', { name: 'Parken', exact: true });

  const firstFlossItem = page.locator('.floss-item').first();
  if (!(await firstFlossItem.evaluate((element) => element.classList.contains('active')))) {
    await firstFlossItem.locator('.floss-select').click();
  }
  await expect(firstFlossItem).toHaveClass(/active/);
  await expect(parkButton).toBeEnabled();
  await parkButton.click();
  await expect(parkButton).toHaveAttribute('aria-pressed', 'true');
  await expect(markingViewer.locator('.marking-hint')).toContainText(
    'Im Parkmodus ein unmarkiertes Kästchen des aktiven Garns oder ein unzugeordnetes Kästchen antippen',
  );

  await clickMarkingCell(0, 2);
  await expect(markingViewer.locator('.cell-parked-marker')).toHaveCount(1);
  const parkedTab = page.locator('.sidebar-tab').nth(1);
  const flossesTab = page.locator('.sidebar-tab').nth(0);
  await parkedTab.click();
  await expect(parkedTab).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.parked-item')).toHaveCount(1);
  await expect(page.locator('.parked-item')).toContainText('Zeile 1 · Spalte 3');
  await expect(page.locator('.floss-item')).toHaveCount(0);

  await flossesTab.click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await parkedTab.click();
  await page.locator('.parked-remove').click();
  await expect(page.locator('.parked-item')).toHaveCount(0);
  await expect(page.locator('.parked-list')).toHaveCount(0);
  await expect(markingViewer.locator('.cell-parked-marker')).toHaveCount(0);

  await flossesTab.click();
  await expect(parkButton).toHaveAttribute('aria-pressed', 'true');
  await clickMarkingCell(0, 0);
  await expect(markingViewer.locator('.cell-parked-marker')).toHaveCount(1);
  await clickMarkingCell(0, 2);
  await expect(markingViewer.locator('.cell-parked-marker')).toHaveCount(1);
  await parkedTab.click();
  await expect(page.locator('.parked-item')).toContainText('Zeile 1 · Spalte 3');

  await markingViewer.locator('.toolbar-options summary').click();
  await markingViewer.getByLabel('Geparktes Garn automatisch weiterrücken').check();
  await parkButton.click();
  await expect(parkButton).toHaveAttribute('aria-pressed', 'false');

  await clickMarkingCell(0, 0);
  await expect(markingViewer.locator('.cell-parked-marker')).toHaveCount(1);
  await expect(page.locator('.parked-item')).toContainText('Zeile 1 · Spalte 3');
  await clickMarkingCell(0, 2);
  await expect(page.locator('.parked-item')).toContainText('Zeile 2 · Spalte 3');
  await clickMarkingCell(1, 2);
  await expect(page.locator('.parked-item')).toHaveCount(0);
  await expect(markingViewer.locator('.cell-parked-marker')).toHaveCount(0);

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.locator('.parked-item')).toContainText('Zeile 2 · Spalte 3');

  await parkButton.click();
  await expect(parkButton).toHaveAttribute('aria-pressed', 'true');
  await clickMarkingCell(2, 4);
  await expect(markingViewer.locator('.cell-parked-marker')).toHaveCount(1);
  await expect(page.locator('.parked-item')).toContainText('Zeile 3 · Spalte 5');
});

test('marks 3/4 stitch triangles in split mode and persists them', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-MarkingSplits', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingViewer = page.locator('.chart-overlay-viewer');
  const markingImage = markingViewer.locator('.image-stage img');
  await expect(markingImage).toBeVisible();

  const clickAt = async (
    row: number,
    column: number,
    localX: number,
    localY: number,
    button: 'left' | 'right' = 'left',
  ) => {
    const box = await markingImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + localX) / 20),
      box.y + box.height * ((row + localY) / 15),
      { button },
    );
  };

  const splitButton = markingViewer.getByRole('button', { name: '3/4-Stich', exact: true });
  const readBackground = (locator: ReturnType<typeof page.getByRole>) =>
    locator.evaluate((element) => getComputedStyle(element).backgroundColor);
  const inactiveSplitBackground = await readBackground(splitButton);
  await expect(splitButton).toHaveAttribute('aria-pressed', 'false');
  await splitButton.click();
  await expect(splitButton).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => readBackground(splitButton)).not.toBe(inactiveSplitBackground);
  await expect
    .poll(() => splitButton.evaluate((element) => getComputedStyle(element).boxShadow))
    .not.toBe('none');
  const inactiveAreaBackground = await readBackground(
    markingViewer.getByRole('button', { name: 'Flächenmodus', exact: true }),
  );
  await markingViewer.getByRole('button', { name: 'Flächenmodus', exact: true }).click();
  await expect(splitButton).toHaveAttribute('aria-pressed', 'false');
  await expect
    .poll(() =>
      readBackground(markingViewer.getByRole('button', { name: 'Flächenmodus', exact: true })),
    )
    .not.toBe(inactiveAreaBackground);
  await markingViewer.getByRole('button', { name: '3/4-Stich', exact: true }).click();
  await expect(markingViewer.locator('.marking-hint')).toHaveText(
    'In die Ecke des Kästchens klicken (z. B. oben links), um das Dreieck an dieser Ecke als fertig zu markieren oder die Markierung aufzuheben. Rechtsklick entfernt ein markiertes Dreieck.',
  );

  await clickAt(0, 0, 0.75, 0.25);
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(1);
  expect(await normalizedCellPoints(markingViewer.locator('.cell-marked'))).toEqual([
    '0,0 1,0 1,1',
  ]);
  await expect(markingViewer.locator('.marking-count')).toContainText('1 von 300 Kästchen');

  await clickAt(0, 0, 0.25, 0.75);
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(2);
  await expect(markingViewer.locator('.marking-count')).toContainText('1 von 300 Kästchen');
  await clickAt(0, 1, 0.25, 0.25);
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(3);
  await expect(markingViewer.locator('.marking-count')).toContainText('2 von 300 Kästchen');

  await clickAt(0, 0, 0.25, 0.75, 'right');
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(2);
  await expect
    .poll(async () => (await normalizedCellPoints(markingViewer.locator('.cell-marked'))).sort())
    .toEqual(['0,0 1,0 1,1', '1,0 2,0 1,1']);

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(markingViewer.locator('.cell-marked')).toHaveCount(3);
  await expect(page.getByText('Gespeichert')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expect(page.locator('.chart-overlay-viewer .image-stage img')).toBeVisible();
  await expect
    .poll(async () =>
      (await normalizedCellPoints(page.locator('.chart-overlay-viewer .cell-marked'))).sort(),
    )
    .toEqual(['0,0 0,1 1,1', '0,0 1,0 1,1', '1,0 2,0 1,1']);
});

test('opens shortcut help with ? and exposes accessible status regions and design tokens', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-KeyboardHelp', gridChartFixture);
  const helpButton = page.getByRole('button', {
    name: 'Tastaturkürzel anzeigen',
    exact: true,
  });
  await expect(helpButton).toBeVisible();
  await helpButton.focus();
  await page.keyboard.press('Shift+/');
  const helpDialog = page.locator('dialog.shortcut-help-dialog');
  await expect(helpDialog).toBeVisible();
  await expect(
    helpDialog.getByRole('heading', { name: 'Tastaturkürzel', exact: true }),
  ).toBeVisible();
  await expect(helpDialog.locator('kbd', { hasText: '?' })).toBeVisible();
  await expect(helpDialog).toContainText('Strg/⌘ + Z');
  await expect(helpDialog).toContainText('Entf / Rücktaste');
  await page.keyboard.press('Escape');
  await expect(helpDialog).not.toBeVisible();
  await expect(helpButton).toBeFocused();

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.grid-corner-progress')).toHaveAttribute('role', 'status');
  await expect(page.locator('.grid-corner-progress')).toHaveAttribute('aria-live', 'polite');
  await placeGridChartCorners(page);
  const suggestionStatus = page.locator('.grid-suggestion [role="status"]').first();
  await expect(suggestionStatus).toBeVisible();
  await expect(suggestionStatus).toHaveAttribute('aria-live', 'polite');
  expect(
    await page
      .locator('.grid-suggestion')
      .evaluate((element) => element.querySelector('[role="status"] button') === null),
  ).toBe(true);

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.unassigned-count')).toHaveAttribute('role', 'status');
  await expect(page.locator('.unassigned-count')).toHaveAttribute('aria-live', 'polite');
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expect(page.locator('.marking-count')).toHaveAttribute('role', 'status');
  await expect(page.locator('.marking-count')).toHaveAttribute('aria-live', 'polite');
  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(page.locator('#xsd-export-hint')).toHaveAttribute('role', 'status');
  await expect(page.locator('#xsd-export-hint')).toHaveAttribute('aria-live', 'polite');
  await expect(page.locator('.export-xsd-warning')).toBeVisible();

  const tokenInfo = await page.evaluate(() => {
    const root = document.documentElement;
    const originalTheme = root.getAttribute('data-theme');
    const rootStyle = getComputedStyle(root);
    const warningElement = document.querySelector('.export-xsd-warning');
    const hintElement = document.querySelector('.export-hint');
    const panelElement = document.querySelector('.export-panel');
    if (!warningElement || !hintElement || !panelElement) {
      throw new Error('Export elements missing');
    }
    const probe = document.createElement('div');
    document.body.append(probe);
    probe.style.color = rootStyle.getPropertyValue('--color-warning').trim();
    const expectedWarningColor = getComputedStyle(probe).color;
    probe.style.fontSize = rootStyle.getPropertyValue('--font-size-sm').trim();
    const expectedHintFont = Number.parseFloat(getComputedStyle(probe).fontSize);
    probe.style.paddingTop = rootStyle.getPropertyValue('--space-4').trim();
    const expectedPanelPadding = Number.parseFloat(getComputedStyle(probe).paddingTop);
    const result = {
      warningVar: rootStyle.getPropertyValue('--color-warning').trim(),
      successVar: rootStyle.getPropertyValue('--color-success').trim(),
      warningColor: getComputedStyle(warningElement).color,
      expectedWarningColor,
      hintFont: Number.parseFloat(getComputedStyle(hintElement).fontSize),
      expectedHintFont,
      panelPadding: Number.parseFloat(getComputedStyle(panelElement).paddingTop),
      expectedPanelPadding,
      fontSm: rootStyle.getPropertyValue('--font-size-sm').trim(),
      fontXs: rootStyle.getPropertyValue('--font-size-xs').trim(),
      space4: rootStyle.getPropertyValue('--space-4').trim(),
      space3: rootStyle.getPropertyValue('--space-3').trim(),
      lightWarningVar: '',
      lightWarningColor: '',
      expectedLightWarningColor: '',
    };
    root.setAttribute('data-theme', 'light');
    const lightStyle = getComputedStyle(root);
    probe.style.color = lightStyle.getPropertyValue('--color-warning').trim();
    result.lightWarningVar = lightStyle.getPropertyValue('--color-warning').trim();
    result.lightWarningColor = getComputedStyle(warningElement).color;
    result.expectedLightWarningColor = getComputedStyle(probe).color;
    if (originalTheme === null) root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', originalTheme);
    probe.remove();
    return result;
  });
  expect(tokenInfo.warningVar).not.toBe('');
  expect(tokenInfo.successVar).not.toBe('');
  expect(tokenInfo.warningColor).toBe(tokenInfo.expectedWarningColor);
  expect(tokenInfo.hintFont).toBeCloseTo(tokenInfo.expectedHintFont, 1);
  expect(tokenInfo.panelPadding).toBeCloseTo(tokenInfo.expectedPanelPadding, 1);
  expect(tokenInfo.fontSm).toBe('0.9rem');
  expect(tokenInfo.fontXs).toBe('0.8rem');
  expect(tokenInfo.space4).toBe('1rem');
  expect(tokenInfo.space3).toBe('0.75rem');
  expect(tokenInfo.lightWarningVar).not.toBe(tokenInfo.warningVar);
  expect(tokenInfo.lightWarningColor).toBe(tokenInfo.expectedLightWarningColor);
});

test('shows marking statistics with totals, daily values, undo and persistence', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-Statistics', gridChartFixture);
  await page.getByRole('button', { name: 'Statistiken', exact: true }).click();
  await expect(page.locator('.statistics-panel.empty-panel')).toContainText(
    'Für die Statistiken wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.',
  );

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingImage = page.locator('.chart-overlay-viewer .image-stage img');
  await expect(markingImage).toBeVisible();
  const clickMarkingCell = async (row: number, column: number) => {
    const box = await markingImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };
  await clickMarkingCell(2, 2);
  await clickMarkingCell(2, 3);
  await clickMarkingCell(3, 3);
  await expect(page.locator('.chart-overlay-viewer .cell-marked')).toHaveCount(3);

  await page.getByRole('button', { name: 'Statistiken', exact: true }).click();
  await expect(page.locator('.step-button.active')).toHaveText('Statistiken');
  const stats = page.locator('.statistics-step');
  await expect(stats.locator('.summary-marked .summary-value')).toHaveText('3');
  await expect(stats.locator('.summary-remaining .summary-value')).toHaveText('297');
  await expect(stats.locator('.summary-total .summary-value')).toHaveText('300');
  await expect(stats.locator('.summary-today .summary-value')).toHaveText('3');
  expect(
    await stats
      .locator('.summary-card')
      .evaluateAll(
        (cards) => new Set(cards.map((card) => getComputedStyle(card).borderTopColor)).size,
      ),
  ).toBe(1);
  await expect(stats.locator('.progress-percent')).toHaveText('1 %');
  await expect(
    stats.getByRole('progressbar', { name: 'Gesamtfortschritt', exact: true }),
  ).toHaveAttribute('aria-valuenow', '1');
  await expect(stats.locator('.daily-column')).toHaveCount(1);
  const todayKey = await page.evaluate(() => {
    const date = new Date();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  });
  const todayColumn = stats.locator(`.daily-column[data-date="${todayKey}"]`);
  const todayRow = stats.locator(`.daily-list-item[data-date="${todayKey}"]`);
  await expect(todayColumn.locator('.daily-bar-value')).toHaveText('3');
  await expect(todayColumn).toHaveAttribute('title', /3 markiert/);
  await expect(todayRow).toContainText('3 markiert');
  await expect(stats.locator('.metric-item').filter({ hasText: 'Aktive Tage' })).toContainText('1');
  await expect(
    stats.locator('.metric-item').filter({ hasText: 'Ø pro aktivem Tag' }),
  ).toContainText('3');
  await expect(stats.locator('.statistics-projection')).toContainText('noch ca. 99 aktive Tage');

  const scaleToggle = stats.getByRole('group', { name: 'Zeitraum der Balkenanzeige' });
  const dayScale = scaleToggle.getByRole('button', { name: 'Tage', exact: true });
  const monthScale = scaleToggle.getByRole('button', { name: 'Monate', exact: true });
  const yearScale = scaleToggle.getByRole('button', { name: 'Jahre', exact: true });
  await expect(dayScale).toHaveAttribute('aria-pressed', 'true');

  await monthScale.click();
  await expect(monthScale).toHaveAttribute('aria-pressed', 'true');
  await expect(stats.locator('#statistics-daily-heading')).toHaveText('Markierte Stiche pro Monat');
  await expect(stats.locator('.daily-chart')).toHaveAttribute('data-scale', 'month');
  await expect(stats.locator('.daily-column')).toHaveCount(1);
  const currentMonthColumn = stats.locator(`.daily-column[data-date="${todayKey.slice(0, 7)}"]`);
  await expect(currentMonthColumn.locator('.daily-bar-value')).toHaveText('3');
  await expect(stats.locator('.daily-chart')).toHaveAttribute(
    'aria-label',
    /^Fortschritt von .+ bis .+$/,
  );

  await yearScale.click();
  await expect(yearScale).toHaveAttribute('aria-pressed', 'true');
  await expect(stats.locator('#statistics-daily-heading')).toHaveText('Markierte Stiche pro Jahr');
  await expect(stats.locator('.daily-chart')).toHaveAttribute('data-scale', 'year');
  await expect(stats.locator('.daily-column')).toHaveCount(1);
  const currentYearColumn = stats.locator(`.daily-column[data-date="${todayKey.slice(0, 4)}"]`);
  await expect(currentYearColumn.locator('.daily-bar-value')).toHaveText('3');
  await expect(stats.locator('.daily-chart')).toHaveAttribute(
    'aria-label',
    /^Fortschritt von .+ bis .+$/,
  );

  await dayScale.click();
  await expect(dayScale).toHaveAttribute('aria-pressed', 'true');
  await expect(stats.locator('#statistics-daily-heading')).toHaveText('Markierte Stiche pro Tag');
  await expect(stats.locator('.daily-column')).toHaveCount(1);
  await expect(todayColumn.locator('.daily-bar-value')).toHaveText('3');

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(stats.locator('.summary-marked .summary-value')).toHaveText('2');
  await expect(stats.locator('.summary-remaining .summary-value')).toHaveText('298');
  await expect(todayColumn.locator('.daily-bar-value')).toHaveText('2');
  await expect(todayRow).toContainText('2 markiert');

  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expect(stats.locator('.summary-marked .summary-value')).toHaveText('3');
  await expect(todayRow).toContainText('3 markiert');
  await expect(page.getByText('Gespeichert')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Statistiken', exact: true }).click();
  const persistedStats = page.locator('.statistics-step');
  await expect(persistedStats.locator('.summary-marked .summary-value')).toHaveText('3');
  await expect(persistedStats.locator(`.daily-list-item[data-date="${todayKey}"]`)).toContainText(
    '3 markiert',
  );
});

test('offers today/all quick ranges, readable chart labels and a non-trapping daily list', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-StatisticsQuick', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingImage = page.locator('.chart-overlay-viewer .image-stage img');
  await expect(markingImage).toBeVisible();
  const markingBox = await markingImage.boundingBox();
  expect(markingBox).not.toBeNull();
  if (!markingBox) return;
  await page.mouse.click(
    markingBox.x + markingBox.width * (0.5 / 20),
    markingBox.y + markingBox.height * (0.5 / 15),
  );
  await expect(page.locator('.chart-overlay-viewer .cell-marked')).toHaveCount(1);

  const keys = await page.evaluate(async (projectName) => {
    const today = new Date();
    const dateKey = (value: Date) =>
      `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(
        value.getDate(),
      ).padStart(2, '0')}`;
    const oldDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 40);
    const oldKey = dateKey(oldDate);
    const todayKey = dateKey(today);
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cs-fairy');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Database open failed'));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('projects', 'readwrite');
        const store = transaction.objectStore('projects');
        const request = store.getAll();
        request.onsuccess = () => {
          const project = request.result.find(
            (entry: { name?: string }) => entry.name === projectName,
          );
          if (!project) {
            reject(new Error('Project not found'));
            return;
          }
          const existing: Array<{ date: string; marked: number; unmarked: number }> = Array.isArray(
            project.markingActivity,
          )
            ? project.markingActivity
            : [];
          const byDate = new Map<string, { date: string; marked: number; unmarked: number }>(
            existing.map((entry) => [entry.date, entry]),
          );
          byDate.set(oldKey, { date: oldKey, marked: 1, unmarked: 0 });
          project.markingActivity = [...byDate.values()].sort((left, right) =>
            left.date.localeCompare(right.date),
          );
          store.put(project);
        };
        request.onerror = () => reject(request.error ?? new Error('Project read failed'));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error('Project update failed'));
      });
    } finally {
      database.close();
    }
    const diffDays = Math.round(
      (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) -
        Date.UTC(oldDate.getFullYear(), oldDate.getMonth(), oldDate.getDate())) /
        86400000,
    );
    return { oldKey, todayKey, allColumns: diffDays + 1 };
  }, 'E2E-StatisticsQuick');

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Statistiken', exact: true }).click();
  const stats = page.locator('.statistics-step');
  const columns = stats.locator('.daily-column');
  await expect(columns).toHaveCount(14);

  for (const selector of [
    '.daily-date',
    '.daily-bar-value',
    '.summary-detail',
    '.range-field',
    '.metric-item dt',
    '.metric-sub',
  ]) {
    const fontSize = await stats
      .locator(selector)
      .first()
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(12.8);
  }

  const dailyListDetails = stats.locator('details.daily-list-details');
  await expect(dailyListDetails).toHaveAttribute('open', '');
  const dailyList = stats.locator('.daily-list');
  const listMetrics = await dailyList.evaluate((element) => ({
    overflowY: getComputedStyle(element).overflowY,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(listMetrics.overflowY).not.toBe('auto');
  expect(listMetrics.scrollHeight).toBeLessThanOrEqual(listMetrics.clientHeight + 1);
  const dailyListSummary = dailyListDetails.locator('summary');
  await dailyListSummary.click();
  await expect(dailyList).not.toBeVisible();
  await dailyListSummary.click();
  await expect(dailyList).toBeVisible();

  const quickRanges = stats.getByRole('group', { name: 'Schnellwahl Zeitraum' });
  const todayButton = quickRanges.getByRole('button', { name: 'Heute', exact: true });
  const allButton = quickRanges.getByRole('button', { name: 'Gesamt', exact: true });
  await allButton.click();
  await expect(allButton).toHaveAttribute('aria-pressed', 'true');
  await expect(columns).toHaveCount(keys.allColumns);
  await expect(columns.first()).toHaveAttribute('data-date', keys.oldKey);
  await expect(columns.last()).toHaveAttribute('data-date', keys.todayKey);
  await todayButton.click();
  await expect(todayButton).toHaveAttribute('aria-pressed', 'true');
  await expect(columns).toHaveCount(1);
  await expect(columns.first()).toHaveAttribute('data-date', keys.todayKey);

  await page.setViewportSize({ width: 820, height: 1180 });
  await allButton.click();
  await expect(columns).toHaveCount(keys.allColumns);
  await expect(stats.locator('.chart-scroll-hint')).toBeVisible();
  await expect(stats.locator('.chart-scroll-hint')).toContainText('horizontal');
  const scrollButtons = stats.locator('.chart-scroll-button');
  await expect(scrollButtons).toHaveCount(2);
  const scrollRight = scrollButtons.nth(1);
  await expect(scrollRight).toBeEnabled();
  await expect(stats.locator('.chart-scroll-fade.right')).toBeVisible();
  await scrollRight.click();
  await expect
    .poll(() => stats.locator('.daily-chart').evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0);
});

test('collapses the daily statistics list and keeps range controls sticky on compact screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await createProjectWithImage(page, 'E2E-CompactStatistics', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.getByRole('spinbutton', { name: 'Spalten' })).toHaveValue('20');
  await expect(page.getByRole('spinbutton', { name: 'Zeilen' })).toHaveValue('15');
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingImage = page.locator('.chart-overlay-viewer .image-stage img');
  await expect(markingImage).toBeVisible();
  const box = await markingImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width * (0.5 / 20), box.y + box.height * (0.5 / 15));
  await expect(page.locator('.chart-overlay-viewer .cell-marked')).toHaveCount(1);

  await page.getByRole('button', { name: 'Statistiken', exact: true }).click();
  const stats = page.locator('.statistics-step');
  const details = stats.locator('details.daily-list-details');
  await expect(details).not.toHaveAttribute('open', '');
  await expect(stats.locator('.daily-list')).not.toBeVisible();
  await expect(stats.locator('.range-controls')).toHaveCSS('position', 'sticky');
  await details.locator('summary').click();
  await expect(details).toHaveAttribute('open', '');
  await expect(stats.locator('.daily-list-item')).toHaveCount(1);
});

test('allows choosing custom ranges from the first marked stitch without limits', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-StatisticsRange', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.getByText('Gespeichert')).toBeVisible();

  const keys = await page.evaluate(async (projectName) => {
    const today = new Date();
    const dateKey = (value: Date) =>
      `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(
        value.getDate(),
      ).padStart(2, '0')}`;
    const day = (offset: number) =>
      dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
    const month = (offset: number) => {
      const value = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
    };
    const year = (offset: number) => String(today.getFullYear() + offset);
    const earliestDay = dateKey(
      new Date(today.getFullYear() - 8, today.getMonth(), Math.min(today.getDate(), 28)),
    );
    const seeded = [
      { date: earliestDay, marked: 20, unmarked: 0 },
      { date: day(-20), marked: 7, unmarked: 0 },
      {
        date: dateKey(new Date(today.getFullYear(), today.getMonth() - 14, 15)),
        marked: 10,
        unmarked: 0,
      },
    ];
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cs-fairy');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Database open failed'));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('projects', 'readwrite');
        const store = transaction.objectStore('projects');
        const request = store.getAll();
        request.onsuccess = () => {
          const project = request.result.find(
            (entry: { name?: string }) => entry.name === projectName,
          );
          if (!project) {
            reject(new Error('Project not found'));
            return;
          }
          const existing: Array<{ date: string; marked: number; unmarked: number }> = Array.isArray(
            project.markingActivity,
          )
            ? project.markingActivity
            : [];
          const byDate = new Map<string, { date: string; marked: number; unmarked: number }>(
            existing.map((entry) => [entry.date, entry]),
          );
          for (const entry of seeded) byDate.set(entry.date, entry);
          project.markingActivity = [...byDate.values()].sort((left, right) =>
            left.date.localeCompare(right.date),
          );
          store.put(project);
        };
        request.onerror = () => reject(request.error ?? new Error('Project read failed'));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error('Project update failed'));
      });
    } finally {
      database.close();
    }
    return {
      earliestDay,
      earliestMonth: earliestDay.slice(0, 7),
      earliestYear: earliestDay.slice(0, 4),
      today: day(0),
      dayStart: day(-20),
      dayEnd: day(-5),
      dayEndMax: day(14),
      monthStart: month(-14),
      monthEnd: month(-1),
      currentMonth: month(0),
      monthEndMax: month(12),
      yearStart: year(-7),
      yearEnd: year(-2),
      currentYear: year(0),
      yearEndMax: year(5),
    };
  }, 'E2E-StatisticsRange');

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E2E-StatisticsRange' })).toBeVisible();
  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  const markingImage = page.locator('.chart-overlay-viewer .image-stage img');
  await expect(markingImage).toBeVisible();
  const box = await markingImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width * (2.5 / 20), box.y + box.height * (2.5 / 15));
  await page.getByRole('button', { name: 'Statistiken', exact: true }).click();

  const stats = page.locator('.statistics-step');
  const scales = stats.getByRole('group', { name: 'Zeitraum der Balkenanzeige' });
  const fromControl = stats.getByLabel('Von', { exact: true });
  const toControl = stats.getByLabel('Bis', { exact: true });
  const columns = stats.locator('.daily-column');

  await expect(columns).toHaveCount(14);
  await expect(fromControl).toHaveAttribute('min', keys.earliestDay);
  await expect(fromControl).toHaveAttribute('max', keys.today);
  await expect(toControl).toHaveAttribute('max', keys.dayEndMax);
  await fromControl.fill(keys.dayStart);
  await expect(columns).toHaveCount(21);
  await toControl.fill(keys.dayEndMax);
  await expect(columns).toHaveCount(35);
  await expect(columns.last()).toHaveAttribute('data-date', keys.dayEndMax);
  await toControl.fill(keys.dayEnd);
  await expect(columns).toHaveCount(16);
  await expect(columns.first()).toHaveAttribute('data-date', keys.dayStart);
  await expect(columns.last()).toHaveAttribute('data-date', keys.dayEnd);

  await scales.getByRole('button', { name: 'Monate', exact: true }).click();
  await expect(columns).toHaveCount(12);
  await expect(fromControl.locator('option').first()).toHaveAttribute('value', keys.earliestMonth);
  await expect(fromControl.locator('option').last()).toHaveAttribute('value', keys.currentMonth);
  await expect(toControl.locator('option').last()).toHaveAttribute('value', keys.monthEndMax);
  await fromControl.selectOption(keys.monthStart);
  await expect(columns).toHaveCount(15);
  await toControl.selectOption(keys.monthEndMax);
  await expect(columns).toHaveCount(27);
  await expect(columns.last()).toHaveAttribute('data-date', keys.monthEndMax);
  await toControl.selectOption(keys.monthEnd);
  await expect(columns).toHaveCount(14);
  await expect(columns.first()).toHaveAttribute('data-date', keys.monthStart);
  await expect(columns.last()).toHaveAttribute('data-date', keys.monthEnd);
  await expect(columns.last()).not.toHaveAttribute('data-date', keys.currentMonth);

  await scales.getByRole('button', { name: 'Jahre', exact: true }).click();
  await expect(columns).toHaveCount(5);
  await expect(fromControl.locator('option').first()).toHaveAttribute('value', keys.earliestYear);
  await expect(fromControl.locator('option').last()).toHaveAttribute('value', keys.currentYear);
  await expect(toControl.locator('option').last()).toHaveAttribute('value', keys.yearEndMax);
  await fromControl.selectOption(keys.yearStart);
  await expect(columns).toHaveCount(8);
  await toControl.selectOption(keys.yearEndMax);
  await expect(columns).toHaveCount(13);
  await expect(columns.last()).toHaveAttribute('data-date', keys.yearEndMax);
  await toControl.selectOption(keys.yearEnd);
  await expect(columns).toHaveCount(6);
  await expect(columns.first()).toHaveAttribute('data-date', keys.yearStart);
  await expect(columns.last()).toHaveAttribute('data-date', keys.yearEnd);
  await expect(columns.last()).not.toHaveAttribute('data-date', keys.currentYear);

  await scales.getByRole('button', { name: 'Tage', exact: true }).click();
  await expect(columns).toHaveCount(16);
  await expect(columns.first()).toHaveAttribute('data-date', keys.dayStart);
  await expect(columns.last()).toHaveAttribute('data-date', keys.dayEnd);
});

test('exports all chart images in one PDF and mixes straightened images with generated grids', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-PdfExport', chartFixture);
  await page.locator('input[type="file"]').setInputFiles(gridChartFixture);
  await expect(page.locator('.image-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  const exportItems = page.locator('.export-item');
  const preflight = page.locator('.export-preflight');
  await expect(exportItems).toHaveCount(2);
  await expect(preflight).toContainText('2 Stickvorlagen');
  await expect(preflight).toContainText('2 ohne vollständiges Raster');
  await expect(preflight).toContainText('PDF nicht verfügbar');
  await expect(preflight).toContainText('XSD benötigt mindestens eine Zuordnung');
  const exportBar = page.locator('.export-action-bar');
  await expect(exportBar).toBeVisible();
  expect(await exportBar.evaluate((element) => getComputedStyle(element).position)).toBe('sticky');
  await expect(exportItems.nth(0)).toHaveAttribute('data-mode', 'missing');
  await expect(exportItems.nth(1)).toHaveAttribute('data-mode', 'missing');
  await expect(exportItems.nth(0).locator('.export-badge')).toHaveText('Raster unvollständig');
  const exportButton = page.getByRole('button', { name: 'PDF exportieren', exact: true });
  await expect(exportButton).toBeDisabled();

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('2');
  await columnsInput.press('Tab');
  await rowsInput.fill('2');
  await rowsInput.press('Tab');
  await placeFourCorners(page);
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  await page.locator('.gridding-step .controls-panel select').selectOption({
    label: 'chart-grid.svg',
  });
  await expect(page.locator('.image-stage img')).toBeVisible();
  await columnsInput.fill('2');
  await columnsInput.press('Tab');
  await rowsInput.fill('2');
  await rowsInput.press('Tab');
  await placeFourCorners(page);
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(preflight).toContainText('2 als Bild');
  await expect(preflight).toContainText('PDF bereit für alle 2 Stickvorlagen');
  await expect(exportItems.nth(0)).toHaveAttribute('data-mode', 'image');
  await expect(exportItems.nth(1)).toHaveAttribute('data-mode', 'image');
  await expect(exportItems.nth(0).locator('.export-badge')).toHaveText('Begradigtes Bild');
  await expect(exportItems.nth(0).locator('.export-item-hint')).toContainText('4 von 4 Kästchen');
  await expect(exportButton).toBeEnabled();

  const partialDownloadPromise = page.waitForEvent('download');
  await exportButton.click();
  const partialDownload = await partialDownloadPromise;
  expect(partialDownload.suggestedFilename()).toBe('E2E-PdfExport.pdf');
  const partialPath = await partialDownload.path();
  expect(partialPath).not.toBeNull();
  if (!partialPath) return;
  const partialBytes = readFileSync(partialPath);
  expect(partialBytes.subarray(0, 8).toString()).toBe('%PDF-1.4');
  // Small first chart combines legend and chart on page 1, second chart on page 2.
  expect(partialBytes.toString('latin1')).toContain('/Count 2');
  await expect(page.getByText('PDF „E2E-PdfExport.pdf“ wurde exportiert.')).toBeVisible();

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  await assignmentImage.scrollIntoViewIfNeeded();
  const assignmentBox = await assignmentImage.boundingBox();
  expect(assignmentBox).not.toBeNull();
  if (!assignmentBox) return;
  const candidateDialog = page.locator('dialog.candidate-dialog');
  const closeCandidatesWhenReady = async () => {
    await expect
      .poll(async () => {
        if (await candidateDialog.isVisible()) return true;
        return await page.locator('.candidate-empty-message').isVisible();
      })
      .toBe(true);
    if (await candidateDialog.isVisible()) {
      await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    }
  };
  for (const [nx, ny] of [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ] as const) {
    await page.mouse.click(
      assignmentBox.x + assignmentBox.width * nx,
      assignmentBox.y + assignmentBox.height * ny,
    );
    await closeCandidatesWhenReady();
  }
  await expect(page.locator('.unassigned-count')).toHaveText(
    'Noch nicht zugeordnet: 0 von 4 Kästchen',
  );

  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(preflight).toContainText('1 als Raster');
  await expect(preflight).toContainText('1 als Bild');
  await expect(preflight).toContainText('XSD unvollständig – 1 mit offenen Kästchen');
  await expect(exportItems.nth(0)).toHaveAttribute('data-mode', 'grid');
  await expect(exportItems.nth(1)).toHaveAttribute('data-mode', 'image');
  const gridModeButton = exportItems
    .nth(0)
    .getByRole('button', { name: 'Sauberes Raster', exact: true });
  const imageModeButton = exportItems
    .nth(0)
    .getByRole('button', { name: 'Begradigtes Bild', exact: true });
  await expect(gridModeButton).toHaveAttribute('aria-pressed', 'true');
  await expect(imageModeButton).toHaveAttribute('aria-pressed', 'false');
  await imageModeButton.click();
  await expect(exportItems.nth(0)).toHaveAttribute('data-mode', 'image');
  await expect(imageModeButton).toHaveAttribute('aria-pressed', 'true');
  await expect(exportItems.nth(0).locator('.export-item-hint')).toContainText(
    'das PDF enthält das begradigte Bild',
  );
  await gridModeButton.click();
  await expect(exportItems.nth(0)).toHaveAttribute('data-mode', 'grid');
  await expect(gridModeButton).toHaveAttribute('aria-pressed', 'true');
  await expect(exportButton).toBeEnabled();
  const fullDownloadPromise = page.waitForEvent('download');
  await exportButton.click();
  const fullDownload = await fullDownloadPromise;
  expect(fullDownload.suggestedFilename()).toBe('E2E-PdfExport.pdf');
  const fullPath = await fullDownload.path();
  expect(fullPath).not.toBeNull();
  if (!fullPath) return;
  const fullBytes = readFileSync(fullPath);
  expect(fullBytes.subarray(0, 8).toString()).toBe('%PDF-1.4');
  expect(fullBytes.toString('latin1')).toContain('/Count 2');
  expect(fullBytes.equals(partialBytes)).toBe(false);
});

test('exports the whole project as one XSD and warns when it is incomplete', async ({ page }) => {
  const projectName = 'E2E-XsdExport';
  await createProjectWithImage(page, projectName, gridChartFixture);
  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(page.locator('.export-item')).toHaveCount(1);
  const xsdButton = page.getByRole('button', { name: 'XSD exportieren', exact: true });
  await expect(xsdButton).toHaveCount(1);
  await expect(xsdButton).toBeDisabled();
  await expect(xsdButton).toHaveAttribute('aria-describedby', 'xsd-export-hint');
  await expect(page.locator('#xsd-export-hint')).toBeVisible();
  await expect(page.locator('.export-xsd-warning')).toBeVisible();

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('2');
  await columnsInput.press('Tab');
  await rowsInput.fill('2');
  await rowsInput.press('Tab');
  await placeFourCorners(page);
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(xsdButton).toBeDisabled();
  await expect(page.locator('.export-xsd-warning')).toBeVisible();

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  await assignmentImage.scrollIntoViewIfNeeded();
  const assignmentBox = await assignmentImage.boundingBox();
  expect(assignmentBox).not.toBeNull();
  if (!assignmentBox) return;
  const candidateDialog = page.locator('dialog.candidate-dialog');
  const closeCandidatesWhenReady = async () => {
    await expect
      .poll(async () => {
        if (await candidateDialog.isVisible()) return true;
        return await page.locator('.candidate-empty-message').isVisible();
      })
      .toBe(true);
    if (await candidateDialog.isVisible()) {
      await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    }
  };
  for (const [nx, ny] of [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ] as const) {
    await page.mouse.click(
      assignmentBox.x + assignmentBox.width * nx,
      assignmentBox.y + assignmentBox.height * ny,
    );
    await closeCandidatesWhenReady();
  }
  await expect(page.locator('.unassigned-count')).toHaveText(
    'Noch nicht zugeordnet: 0 von 4 Kästchen',
  );

  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(page.locator('#xsd-export-hint')).toHaveCount(0);
  await expect(page.locator('.export-xsd-warning')).toHaveCount(0);
  await expect(xsdButton).toBeEnabled();
  const downloadPromise = page.waitForEvent('download');
  await xsdButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(`${projectName}.xsd`);
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  if (!downloadPath) return;
  const bytes = readFileSync(downloadPath);
  expect(bytes.subarray(0, 2)).toEqual(Buffer.from([0x10, 0x05]));
  expect(bytes.readUInt16LE(0x2e5)).toBe(2);
  expect(bytes.readUInt16LE(0x2e7)).toBe(2);
  expect(bytes.readUInt16LE(0x2f9)).toBeGreaterThan(0);
  await expect(page.getByText(`XSD „${projectName}.xsd“ wurde exportiert.`)).toBeVisible();
});

test('exports generated grids as vector PDF content with symbols and split stitches', async ({
  page,
}) => {
  const projectName = 'E2E-PdfVector';
  await page.setViewportSize({ width: 1280, height: 1400 });
  await createProjectWithImage(page, projectName, gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await columnsInput.fill('2');
  await columnsInput.press('Tab');
  await rowsInput.fill('2');
  await rowsInput.press('Tab');
  await placeFourCorners(page);
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const candidateDialog = page.locator('dialog.candidate-dialog');
  const closeCandidatesWhenReady = async () => {
    await expect
      .poll(async () => {
        if (await candidateDialog.isVisible()) return true;
        return await page.locator('.candidate-empty-message').isVisible();
      })
      .toBe(true);
    if (await candidateDialog.isVisible()) {
      await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    }
  };
  const clickInCell = async (row: number, column: number, localX: number, localY: number) => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + localX) / 2),
      box.y + box.height * ((row + localY) / 2),
    );
  };

  for (const [row, column] of [
    [0, 0],
    [0, 1],
    [1, 0],
  ] as const) {
    await clickInCell(row, column, 0.5, 0.5);
    await closeCandidatesWhenReady();
  }
  await page.getByRole('button', { name: '3/4-Stich', exact: true }).click();
  await clickInCell(1, 1, 0.75, 0.25);
  await closeCandidatesWhenReady();
  await clickInCell(1, 1, 0.25, 0.75);
  await closeCandidatesWhenReady();
  await expect(page.locator('.unassigned-count')).toHaveText(
    'Noch nicht zugeordnet: 0 von 4 Kästchen',
  );

  await page.evaluate(async (name) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cs-fairy');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Database open failed'));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('projects', 'readwrite');
        const store = transaction.objectStore('projects');
        const request = store.getAll();
        request.onsuccess = () => {
          const project = request.result.find((entry: { name?: string }) => entry.name === name);
          if (!project) {
            reject(new Error('Project not found'));
            return;
          }
          for (const floss of project.flosses ?? []) {
            delete floss.symbolIcon;
            floss.symbolId = 'u25a0';
          }
          store.put(project);
        };
        request.onerror = () => reject(request.error ?? new Error('Project read failed'));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error('Project update failed'));
      });
    } finally {
      database.close();
    }
  }, projectName);

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(page.locator('.export-item')).toHaveCount(1);
  await expect(page.locator('.export-item')).toHaveAttribute('data-mode', 'grid');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF exportieren', exact: true }).click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  if (!downloadPath) return;
  const bytes = readFileSync(downloadPath);
  const text = bytes.toString('latin1');
  expect(text).toContain('/Count 1');
  expect(text).not.toContain('/Subtype /Image');
  const content = getPdfContentStreams(bytes).join('\n').replace(/\s+/g, ' ');
  expect(content).toContain('f*');
  expect(content).toContain('W n');
  expect(content).toContain('BT');
  expect(content).toContain('/F2 ');
});

test('activates the assigned floss when clicking an assigned cell without active floss', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-ActivateAssigned', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const candidateDialog = page.locator('dialog.candidate-dialog');
  const closeCandidates = async () => {
    if (await candidateDialog.isVisible()) {
      await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    }
  };
  const clickCell = async (row: number, column: number) => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };

  await clickCell(0, 0);
  await closeCandidates();
  await expect(page.locator('.floss-item')).toHaveCount(1);

  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('999');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await expect(page.locator('.floss-item').nth(1)).toHaveClass(/active/);
  await clickCell(0, 1);
  await closeCandidates();

  const flossItems = page.locator('.floss-item');
  await flossItems.nth(1).locator('.floss-select').click();
  await expect(flossItems.nth(1)).not.toHaveClass(/active/);
  await expect(page.locator('.assignment-active')).toContainText('Noch kein Garn ausgewählt');

  await clickCell(0, 0);
  await expect(flossItems.nth(0)).toHaveClass(/active/);
  await expect(flossItems.nth(1)).not.toHaveClass(/active/);
  await expect(page.locator('.assignment-active')).toContainText('Aktives Garn:');
  await expect(page.locator('.floss-item')).toHaveCount(2);

  await flossItems.nth(0).locator('.floss-select').click();
  await expect(page.locator('.assignment-active')).toContainText('Noch kein Garn ausgewählt');
  await clickCell(0, 1);
  await expect(flossItems.nth(1)).toHaveClass(/active/);
  await expect(flossItems.nth(0)).not.toHaveClass(/active/);
});

test('scrolls the floss sidebar to the floss activated by clicking an assigned cell', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-ActivateScroll', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();

  const addButton = page.getByRole('button', { name: 'Garn hinzufügen', exact: true });
  const addNumber = page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true });
  for (let index = 0; index < 20; index += 1) {
    await addNumber.fill(String(index + 1));
    await addButton.click();
  }
  const flossItems = page.locator('.floss-item');
  await expect(flossItems).toHaveCount(20);
  await expect(flossItems.last()).toHaveClass(/active/);
  const list = page.locator('.floss-list');
  await expect.poll(async () => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  const box = await assignmentImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const clickAssignedCell = async () => {
    await page.mouse.click(box.x + box.width * (0.5 / 20), box.y + box.height * (0.5 / 15));
  };

  await clickAssignedCell();
  const candidateDialog = page.locator('dialog.candidate-dialog');
  await expect
    .poll(async () => {
      if (await candidateDialog.isVisible()) return true;
      return await page.locator('.candidate-empty-message').isVisible();
    })
    .toBe(true);
  if (await candidateDialog.isVisible()) {
    await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  }

  await flossItems.last().locator('.floss-select').click();
  await expect(page.locator('.assignment-active')).toContainText('Noch kein Garn ausgewählt');
  await list.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect.poll(async () => list.evaluate((element) => element.scrollTop)).toBe(0);

  await clickAssignedCell();
  await expect(flossItems.last()).toHaveClass(/active/);
  await expect
    .poll(async () =>
      list.evaluate((element) => {
        const item = element.querySelector('.floss-item:last-child');
        if (!item) return false;
        const listRect = element.getBoundingClientRect();
        const itemRect = item.getBoundingClientRect();
        return itemRect.top >= listRect.top - 1 && itemRect.bottom <= listRect.bottom + 1;
      }),
    )
    .toBe(true);
});

test('removes assigned cells with right click in Zuordnung', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-AssignRightClick', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const candidateDialog = page.locator('dialog.candidate-dialog');
  const clickCell = async (row: number, column: number, button: 'left' | 'right' = 'left') => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
      { button },
    );
  };
  const closeCandidates = async () => {
    if (await candidateDialog.isVisible()) {
      await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    }
  };

  await clickCell(0, 0);
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await closeCandidates();
  await clickCell(0, 2);
  await closeCandidates();
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await expect(page.locator('.floss-item')).toContainText('2 Kästchen');

  await clickCell(0, 0, 'right');
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.floss-item')).toContainText('1 Kästchen');
  await expect(candidateDialog).not.toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.locator('.cell-assigned')).toHaveCount(2);

  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('310');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await clickCell(1, 1);
  await closeCandidates();
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(2);

  const flossItems = page.locator('.floss-item');
  await flossItems.nth(0).locator('.floss-select').click();
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(1);
  await clickCell(1, 1, 'right');
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(0);
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.locator('.cell-assigned-other')).toHaveCount(1);
});

test('removes assigned cells from the active floss in remove mode', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-RemoveCells', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.getByRole('spinbutton', { name: 'Spalten' })).toHaveValue('20');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const clickCell = async (row: number, column: number) => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };

  const candidateDialog = page.locator('dialog.candidate-dialog');
  await clickCell(0, 0);
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.candidate-count')).toHaveText('79 Kandidaten');
  await expect(page.locator('.floss-item')).toContainText('1 Kästchen');
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();
  await clickCell(0, 2);
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await expect(page.locator('.candidate-count')).toHaveText('78 Kandidaten');
  await expect(page.locator('.floss-item')).toContainText('2 Kästchen');
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  const removeButton = page.getByRole('button', { name: 'Zuordnung entfernen', exact: true });
  await expect(removeButton).toHaveAttribute('aria-pressed', 'false');
  await removeButton.click();
  await expect(removeButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.assignment-hint')).toContainText(
    'Zugeordnete Kästchen oder Dreiecke im Bild anklicken, um sie vom aktiven Garn zu entfernen.',
  );

  await clickCell(0, 0);
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.candidate-count')).toHaveText('78 Kandidaten');
  await expect(page.locator('.cell-candidate')).toHaveCount(78);
  await expect(page.locator('.floss-item')).toContainText('1 Kästchen');
  await expect(removeButton).toHaveAttribute('aria-pressed', 'true');

  await clickCell(0, 2);
  await expect(page.locator('.cell-assigned')).toHaveCount(0);
  await expect(page.locator('.candidate-count')).toHaveCount(0);
  await expect(page.locator('.floss-item .floss-assigned')).toHaveCount(0);
  await expect(removeButton).toBeDisabled();
  await expect(page.locator('.assignment-hint')).toContainText(
    'Kästchen anklicken, um es dem aktiven Garn zuzuordnen.',
  );

  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.floss-item')).toContainText('1 Kästchen');
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click();
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
});

test('shows symbol candidates in a grid window, marks tiles for dismissal and resolves them together', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-CandidateWindow', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.getByRole('spinbutton', { name: 'Spalten' })).toHaveValue('20');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const box = await assignmentImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width * (0.5 / 20), box.y + box.height * (0.5 / 15));
  await expect(page.locator('.cell-candidate')).toHaveCount(79);

  const dialog = page.locator('dialog.candidate-dialog');
  await expect(dialog).toBeVisible();
  const assignmentToolbar = page.locator('.assignment-toolbar');
  await expect(assignmentToolbar.locator('.assignment-candidates-row')).toContainText(
    '79 Kandidaten',
  );
  await expect(
    assignmentToolbar
      .locator('.assignment-candidates-row')
      .getByRole('button', { name: 'Kandidaten ansehen', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.assignment-toolbar > .assignment-legend')).toBeVisible();
  await expect(assignmentToolbar.locator('.toolbar-meta .assignment-legend')).toHaveCount(0);
  await expect(dialog.locator('.candidate-dialog-hint')).toHaveText(
    'Kandidaten antippen, um sie zum Verwerfen zu markieren. Nicht markierte Kandidaten werden übernommen; Eingabetaste bestätigt.',
  );
  await expect(dialog.locator('.candidate-accept-button')).toBeFocused();
  await expect(dialog.locator('.candidate-accept-button')).toHaveText('Alle übernehmen (79)');
  await expect(dialog.locator('.candidate-selection-info')).toHaveCount(0);
  const tiles = dialog.locator('.candidate-tile');
  await expect(tiles).toHaveCount(79);
  await expect(dialog.locator('.candidate-thumb').first()).toHaveAttribute(
    'style',
    /background-image: url\("blob:/,
  );
  await expect(tiles.first().getByRole('button')).toHaveCount(0);

  await tiles.nth(0).click();
  await expect(tiles.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(tiles.nth(0)).toContainText('Verwerfen');
  await expect(dialog.locator('.candidate-selection-info')).toHaveText('1 zum Verwerfen markiert');

  await tiles.nth(1).click();
  await expect(tiles.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.candidate-selection-info')).toHaveText('2 zum Verwerfen markiert');
  await expect(dialog.locator('.candidate-accept-button')).toHaveText('Restliche übernehmen (77)');

  await tiles.nth(0).click();
  await expect(tiles.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.locator('.candidate-selection-info')).toHaveText('1 zum Verwerfen markiert');
  await expect(dialog.locator('.candidate-accept-button')).toHaveText('Restliche übernehmen (78)');

  await dialog.locator('.candidate-accept-button').click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.cell-assigned')).toHaveCount(79);
  await expect(page.locator('.cell-candidate')).toHaveCount(0);
  await expect(page.locator('.candidate-count')).toHaveCount(0);
});

test('dismisses all symbol candidates at once', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-DismissAllCandidates', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const box = await assignmentImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width * (0.5 / 20), box.y + box.height * (0.5 / 15));
  await expect(page.locator('.cell-candidate')).toHaveCount(79);

  const dialog = page.locator('dialog.candidate-dialog');
  await expect(dialog).toBeVisible();
  const dismissAll = dialog.getByRole('button', { name: 'Alle verwerfen', exact: true });
  await expect(dismissAll.locator('svg[data-icon="trash"]')).toBeVisible();
  await dismissAll.click();

  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.cell-candidate')).toHaveCount(0);
  await expect(page.locator('.candidate-count')).toHaveCount(0);
  await expect(page.locator('.candidate-empty-message')).toHaveText('Keine Kandidaten gefunden.');
  await expect(page.locator('.floss-item')).toContainText('1 Kästchen');
});

test('does not open the candidate window when no candidates are found', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-NoCandidates', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const columnsInput = page.getByRole('spinbutton', { name: 'Spalten' });
  await columnsInput.fill('1');
  await columnsInput.press('Tab');
  const rowsInput = page.getByRole('spinbutton', { name: 'Zeilen' });
  await rowsInput.fill('1');
  await rowsInput.press('Tab');
  await placeGridChartCorners(page);

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const box = await assignmentImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);

  await expect(page.locator('.candidate-empty-message')).toHaveText('Keine Kandidaten gefunden.');
  await expect(page.locator('dialog.candidate-dialog')).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Kandidaten ansehen', exact: true })).toHaveCount(
    0,
  );
});

test('keeps cells of other flosses visible in another color and shows a color legend', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-OtherFlossColors', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await expect(page.getByRole('spinbutton', { name: 'Spalten' })).toHaveValue('20');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const clickCell = async (row: number, column: number) => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };

  const legend = page.locator('.assignment-legend');
  await expect(legend).toContainText('Aktives Garn');
  await expect(legend).toContainText('Andere Garne');
  await expect(legend).toContainText('Kandidaten');
  await expect(legend.locator('.legend-active')).toHaveCount(1);
  await expect(legend.locator('.legend-other')).toHaveCount(1);
  await expect(legend.locator('.legend-candidate')).toHaveCount(1);

  const candidateDialog = page.locator('dialog.candidate-dialog');
  await clickCell(0, 0);
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(0);
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('999');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await expect(page.locator('.cell-assigned')).toHaveCount(0);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(1);

  await clickCell(0, 2);
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(1);
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  await page.locator('.floss-select').first().click();
  expect(await normalizedCellRect(page.locator('.cell-assigned'))).toMatchObject({
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  expect(await normalizedCellRect(page.locator('.cell-assigned-other'))).toMatchObject({
    x: 2,
    y: 0,
    width: 1,
    height: 1,
  });
  const activeFill = await page
    .locator('.cell-assigned')
    .evaluate((element) => getComputedStyle(element).fill);
  const otherFill = await page
    .locator('.cell-assigned-other')
    .evaluate((element) => getComputedStyle(element).fill);
  expect(activeFill).not.toBe(otherFill);
});

test('assigns diagonal 3/4 stitch halves in split mode and removes them per triangle', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-QuarterStitches', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();

  const clickInCell = async (
    row: number,
    column: number,
    localX: number,
    localY: number,
  ): Promise<void> => {
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + box.width * ((column + localX) / 20),
      box.y + box.height * ((row + localY) / 15),
    );
  };
  const candidateDialog = page.locator('dialog.candidate-dialog');
  const splitButton = page.getByRole('button', { name: '3/4-Stich', exact: true });

  await expect(splitButton).toHaveAttribute('aria-pressed', 'false');
  await splitButton.click();
  await expect(splitButton).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Diagonale von oben links nach unten rechts' }),
  ).toHaveCount(0);
  await expect(page.locator('.assignment-hint')).toHaveText(
    'In die Ecke des Kästchens klicken (z. B. oben links), um das Dreieck an dieser Ecke dem aktiven Garn zuzuordnen. Rechtsklick entfernt eine Zuordnung.',
  );

  await clickInCell(0, 0, 0.75, 0.25);
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  expect(await normalizedCellPoints(page.locator('.cell-assigned'))).toEqual(['0,0 1,0 1,1']);
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.floss-item')).toContainText('1 Kästchen');
  await expect(candidateDialog).toBeVisible();
  await expect(candidateDialog.locator('.candidate-tile-info').first()).toContainText(
    'Dreieck oben rechts',
  );
  await expect(candidateDialog.locator('.candidate-thumb').first()).toHaveAttribute(
    'style',
    /clip-path: polygon/,
  );
  const firstCandidate = candidateDialog.locator('.candidate-tile').first();
  await firstCandidate.click();
  await expect(candidateDialog.locator('.candidate-selection-info')).toHaveText(
    '1 zum Verwerfen markiert',
  );
  await firstCandidate.click();
  await expect(candidateDialog.locator('.candidate-selection-info')).toHaveCount(0);
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('999');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await expect(page.locator('.cell-assigned')).toHaveCount(0);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(1);
  expect(await normalizedCellPoints(page.locator('.cell-assigned-other'))).toEqual(['0,0 1,0 1,1']);

  await clickInCell(0, 0, 0.25, 0.75);
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  expect(await normalizedCellPoints(page.locator('.cell-assigned'))).toEqual(['0,0 0,1 1,1']);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(1);
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  await clickInCell(0, 1, 0.25, 0.25);
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();
  await expect
    .poll(async () => (await normalizedCellPoints(page.locator('.cell-assigned'))).sort())
    .toEqual(['0,0 0,1 1,1', '1,0 2,0 1,1']);

  const removeButton = page.getByRole('button', { name: 'Zuordnung entfernen', exact: true });
  await removeButton.click();
  await expect(removeButton).toHaveAttribute('aria-pressed', 'true');
  await expect(splitButton).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.assignment-hint')).toContainText(
    'Zugeordnete Kästchen oder Dreiecke im Bild anklicken, um sie vom aktiven Garn zu entfernen.',
  );

  await clickInCell(0, 0, 0.75, 0.25);
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(1);
  await clickInCell(0, 0, 0.25, 0.75);
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(1);
  await clickInCell(0, 1, 0.25, 0.25);
  await expect(page.locator('.cell-assigned')).toHaveCount(0);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(1);
  await expect(removeButton).toBeDisabled();
  await expect(page.locator('.assignment-hint')).toHaveText(
    'Kästchen anklicken, um es dem aktiven Garn zuzuordnen. Rechtsklick entfernt eine Zuordnung.',
  );
});

test('exports extracted floss icons for the vectorization workflow', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-IconExport', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const box = await assignmentImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width * 0.025, box.y + box.height * 0.034);
  const candidateDialog = page.locator('dialog.candidate-dialog');
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('999');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Extrahierte Icons exportieren', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('cs-fairy-extracted-icons.json');
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  if (!downloadPath) return;
  const payload = JSON.parse(readFileSync(downloadPath, 'utf8'));
  expect(payload.format).toBe('cs-fairy-extracted-icons');
  expect(payload.icons).toHaveLength(1);
  expect(payload.icons[0].flossId).toBeTruthy();
  expect(payload.icons[0].name).toContain('Kreuz Anchor');
  expect(payload.icons[0].dataUrl).toMatch(/^data:image\/png;base64,/);
});

test('adds and edits floss count with whole positive numbers only', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-FlossCount');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const addCount = page.getByRole('spinbutton', { name: 'Anzahl Fäden', exact: true });
  await expect(addCount).toHaveValue('2');
  await addCount.fill('3');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.floss-item')).toContainText('Kreuz · 3');
  await expect(page.locator('.floss-item').getByRole('img', { name: '3 Fäden' })).toBeVisible();
  await expect(addCount).toHaveValue('2');

  await page
    .locator('.floss-item')
    .first()
    .getByRole('button', { name: 'Garn Kreuz bearbeiten', exact: true })
    .click();
  const editForm = page.locator('.floss-item form');
  const editCount = editForm.getByRole('spinbutton', { name: 'Anzahl Fäden', exact: true });
  await expect(editCount).toHaveValue('3');
  await editCount.fill('0');
  expect(await editCount.evaluate((input) => (input as HTMLInputElement).checkValidity())).toBe(
    false,
  );
  await editForm.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(editForm).toBeVisible();
  await editCount.fill('4');
  await editForm.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.locator('.floss-item')).toContainText('Kreuz · 4');
  await expect(page.locator('.floss-item').getByRole('img', { name: '4 Fäden' })).toBeVisible();
});

test('defaults the blend strand count from the floss count and keeps it optional', async ({
  page,
}) => {
  await createProjectWithChart(page, 'E2E-FlossBlendCount');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const addForm = page.locator('.add-form');
  const countInput = addForm.getByRole('spinbutton', { name: 'Anzahl Fäden', exact: true });
  const blendCountInput = addForm.getByRole('spinbutton', {
    name: 'Anzahl Fäden (Blend-Nummer)',
    exact: true,
  });
  const numberInput = addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true });
  const blendNumberInput = addForm.getByRole('textbox', {
    name: 'Blend-Nummer (optional)',
    exact: true,
  });

  await expect(countInput).toHaveValue('2');
  await expect(blendCountInput).toHaveValue('');
  await countInput.fill('3');
  await expect(blendCountInput).toHaveValue('');
  await blendNumberInput.fill('379');
  await expect(blendCountInput).toHaveValue('3');
  await numberInput.fill('310');
  await countInput.fill('4');
  await expect(blendCountInput).toHaveValue('4');

  const [numberBox, countBox, blendNumberBox, blendCountBox] = await Promise.all([
    numberInput.boundingBox(),
    countInput.boundingBox(),
    blendNumberInput.boundingBox(),
    blendCountInput.boundingBox(),
  ]);
  expect(numberBox).not.toBeNull();
  expect(countBox).not.toBeNull();
  expect(blendNumberBox).not.toBeNull();
  expect(blendCountBox).not.toBeNull();
  if (!numberBox || !countBox || !blendNumberBox || !blendCountBox) return;
  expect(Math.abs(numberBox.y - countBox.y)).toBeLessThan(6);
  expect(countBox.x).toBeGreaterThan(numberBox.x);
  expect(Math.abs(blendNumberBox.y - blendCountBox.y)).toBeLessThan(6);
  expect(blendCountBox.x).toBeGreaterThan(blendNumberBox.x);

  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  const firstItem = page.locator('.floss-item').first();
  await expect(firstItem).toContainText('310 + 379');
  await expect(firstItem.getByRole('img', { name: '4 Fäden' })).toHaveCount(2);

  await expect(blendCountInput).toHaveValue('');
  await numberInput.fill('311');
  await blendNumberInput.fill('5200');
  await expect(blendCountInput).toHaveValue('2');
  await blendCountInput.fill('');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  const secondItem = page.locator('.floss-item').nth(1);
  await expect(secondItem).toContainText('311 + 5200');
  await expect(secondItem.locator('.strand-count')).toHaveCount(1);
  await secondItem.getByRole('button', { name: 'Garn Kreuz 311 bearbeiten', exact: true }).click();
  const editForm = secondItem.locator('form');
  await expect(
    editForm.getByRole('spinbutton', { name: 'Anzahl Fäden (Blend-Nummer)', exact: true }),
  ).toHaveValue('');
  await editForm
    .getByRole('spinbutton', { name: 'Anzahl Fäden (Blend-Nummer)', exact: true })
    .fill('1');
  await editForm.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(secondItem.locator('.strand-count')).toHaveCount(2);
  await expect(secondItem.getByRole('img', { name: '1 Faden' })).toBeVisible();

  await secondItem.getByRole('button', { name: 'Garn Kreuz 311 bearbeiten', exact: true }).click();
  const secondEditForm = secondItem.locator('form');
  await secondEditForm
    .getByRole('spinbutton', { name: 'Anzahl Fäden (Blend-Nummer)', exact: true })
    .fill('');
  await secondEditForm.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(secondItem.locator('.strand-count')).toHaveCount(1);
});

test('prevents duplicate flosses with identical attributes', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-FlossDuplicate');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const addForm = page.locator('.add-form');
  const addStitch = addForm.getByRole('combobox', { name: 'Stichart', exact: true });
  const addCount = addForm.getByRole('spinbutton', { name: 'Anzahl Fäden', exact: true });
  const addBrand = addForm.getByRole('combobox', { name: 'Marke', exact: true });
  const addNumber = addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true });
  const addBlend = addForm.getByRole('textbox', { name: 'Blend-Nummer (optional)', exact: true });
  const addButton = page.getByRole('button', { name: 'Garn hinzufügen', exact: true });

  await addStitch.selectOption('half');
  await addCount.fill('3');
  await addBrand.selectOption('dmc');
  await addNumber.fill('310');
  await addBlend.fill('379');
  await addButton.click();
  await expect(page.locator('.floss-item')).toHaveCount(1);

  await addCount.fill('3');
  await addNumber.fill('DMC 310');
  await addBlend.fill('379');
  await addButton.click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(addForm.getByRole('alert')).toContainText(
    'Ein Garn mit diesen Angaben existiert bereits.',
  );

  await addCount.fill('4');
  await addButton.click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await expect(page.locator('.floss-item').nth(1)).toHaveClass(/active/);
  await expect(page.locator('.floss-item').nth(1).locator('.floss-select')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('confirms before deleting a floss', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-FlossDelete');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('310');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);

  const removeButton = page
    .locator('.floss-item')
    .nth(1)
    .getByRole('button', { name: 'Garn Kreuz 310 entfernen', exact: true });
  const deleteDialog = page.locator('dialog.floss-delete-dialog');
  await removeButton.click();
  await expect(deleteDialog).toBeVisible();
  await expect(deleteDialog).toContainText('Garn „Kreuz · 2 Fäden · 310“ wirklich löschen?');
  await deleteDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(deleteDialog).not.toBeVisible();
  await expect(page.locator('.floss-item')).toHaveCount(2);

  await removeButton.click();
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.floss-status')).toContainText(
    'Garn „Kreuz · 2 Fäden · 310“ wurde gelöscht.',
  );
});

test('filters and sorts flosses and searches stitch type, number and blend number', async ({
  page,
}) => {
  await createProjectWithChart(page, 'E2E-FlossListTools');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const addForm = page.locator('.add-form');
  const addStitch = addForm.getByRole('combobox', { name: 'Stichart', exact: true });
  const addCount = addForm.getByRole('spinbutton', { name: 'Anzahl Fäden', exact: true });
  const addNumber = addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true });
  const addBlend = addForm.getByRole('textbox', { name: 'Blend-Nummer (optional)', exact: true });
  const addButton = page.getByRole('button', { name: 'Garn hinzufügen', exact: true });

  const addFloss = async (stitchType: string, count: string, number = '', blend = '') => {
    await addStitch.selectOption(stitchType);
    await addCount.fill(count);
    await addNumber.fill(number);
    await addBlend.fill(blend);
    await addButton.click();
  };

  await addFloss('half', '3', '500');
  await addFloss('cross', '2', '310', '379');
  await addFloss('backstitch', '1');
  await addFloss('cross', '3', '120');
  await addFloss('cross', '2', '90');
  await expect(page.locator('.floss-item')).toHaveCount(5);

  const sidebar = page.locator('.floss-sidebar');
  const filterToggle = sidebar.getByRole('button', { name: 'Filter', exact: true });
  const search = sidebar.getByRole('searchbox', { name: 'Suche', exact: true });
  await expect(
    sidebar.getByRole('combobox', { name: 'Stichart filtern', exact: true }),
  ).toHaveCount(0);
  await filterToggle.click();
  await expect(filterToggle).toHaveAttribute('aria-expanded', 'true');
  const stitchFilter = sidebar.getByRole('combobox', { name: 'Stichart filtern', exact: true });
  const countFilter = sidebar.getByRole('combobox', {
    name: 'Anzahl Fäden filtern',
    exact: true,
  });
  const sortSelect = sidebar.getByRole('combobox', { name: 'Sortierung', exact: true });
  const resetButton = sidebar.getByRole('button', { name: 'Zurücksetzen', exact: true });
  const items = page.locator('.floss-item');
  const numbers = page.locator('.floss-item .floss-number');

  await search.fill('HALB');
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('Halb');
  await expect(items).toContainText('Halb · 3');
  await expect(items.getByRole('img', { name: '3 Fäden' })).toBeVisible();
  await expect(items).toContainText('500');

  await search.fill('379');
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('310 + 379');

  await search.fill('Kreuz 120');
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('Kreuz');
  await expect(items).toContainText('120');

  await search.fill('french');
  await expect(items).toHaveCount(0);
  await expect(page.locator('.empty-state')).toHaveText('Keine Garne für die aktuellen Filter.');
  await expect(sidebar.locator('.floss-count')).toHaveText('0 / 5');

  await resetButton.click();
  await expect(items).toHaveCount(5);
  await expect(search).toHaveValue('');
  await expect(sidebar.locator('.floss-count')).toHaveText('5');

  await stitchFilter.selectOption('cross');
  await expect(items).toHaveCount(3);
  await countFilter.selectOption({ label: '2 Fäden' });
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('310 + 379');
  await expect(items.nth(1)).toContainText('90');
  await expect(sidebar.locator('.floss-count')).toHaveText('2 / 5');

  await resetButton.click();
  await expect(items).toHaveCount(5);
  await expect(stitchFilter).toHaveValue('');
  await expect(countFilter).toHaveValue('');

  await sortSelect.selectOption('number');
  await expect(numbers).toHaveText([
    'Anchor · 90',
    'Anchor · 120',
    'Anchor · 310 + 379',
    'Anchor · 500',
    'Anchor',
  ]);

  await sortSelect.selectOption('stitchType');
  await expect(numbers).toHaveText([
    'Anchor · 310 + 379',
    'Anchor · 120',
    'Anchor · 90',
    'Anchor · 500',
    'Anchor',
  ]);

  await sortSelect.selectOption('stitchTypeNumber');
  await expect(numbers).toHaveText([
    'Anchor · 90',
    'Anchor · 120',
    'Anchor · 310 + 379',
    'Anchor · 500',
    'Anchor',
  ]);
});

test('filters flosses without assigned cells', async ({ page }) => {
  await createProjectWithImage(page, 'E2E-FlossUnassigned', gridChartFixture);
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await placeGridChartCorners(page);
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();

  const addForm = page.locator('.add-form');
  const addStitch = addForm.getByRole('combobox', { name: 'Stichart', exact: true });
  const addNumber = addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true });
  const addButton = page.getByRole('button', { name: 'Garn hinzufügen', exact: true });

  await addStitch.selectOption('cross');
  await addNumber.fill('310');
  await addButton.click();
  await addStitch.selectOption('half');
  await addNumber.fill('500');
  await addButton.click();
  await addStitch.selectOption('cross');
  await addNumber.fill('120');
  await addButton.click();
  const items = page.locator('.floss-item');
  await expect(items).toHaveCount(3);

  await items.nth(0).locator('.floss-select').click();
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  const box = await assignmentImage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width * (0.5 / 20), box.y + box.height * (0.5 / 15));
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  await expect(items.nth(0)).toContainText('310');
  await expect(items.nth(0)).toContainText('1 Kästchen');
  const candidateDialog = page.locator('dialog.candidate-dialog');
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(candidateDialog).not.toBeVisible();

  const sidebar = page.locator('.floss-sidebar');
  await sidebar.getByRole('button', { name: 'Filter', exact: true }).click();
  const unassignedFilter = sidebar.getByRole('checkbox', {
    name: 'Nur ohne Kästchen',
    exact: true,
  });
  const stitchFilter = sidebar.getByRole('combobox', { name: 'Stichart filtern', exact: true });
  const resetButton = sidebar.getByRole('button', { name: 'Zurücksetzen', exact: true });

  await unassignedFilter.check();
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('Halb');
  await expect(items.nth(0)).toContainText('500');
  await expect(items.nth(1)).toContainText('120');
  await expect(sidebar.locator('.floss-count')).toHaveText('2 / 3');

  await stitchFilter.selectOption('cross');
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('120');
  await expect(sidebar.locator('.floss-count')).toHaveText('1 / 3');

  await unassignedFilter.uncheck();
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('310');
  await expect(items.nth(0)).toContainText('1 Kästchen');
  await expect(items.nth(1)).toContainText('120');
  await expect(sidebar.locator('.floss-count')).toHaveText('2 / 3');

  await resetButton.click();
  await expect(items).toHaveCount(3);
  await expect(unassignedFilter).not.toBeChecked();
  await expect(stitchFilter).toHaveValue('');
  await expect(sidebar.locator('.floss-count')).toHaveText('3');
});

test('collapses the add-floss form at the top of the sidebar', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-AddFormToggle');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const sidebar = page.locator('.floss-sidebar');
  const toggle = sidebar.getByRole('button', { name: 'Garn anlegen', exact: true });
  const form = sidebar.locator('.add-form');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle.locator('svg[data-icon="arrow-up"]')).toBeVisible();
  await expect(form).toBeVisible();
  const submit = sidebar.getByRole('button', { name: 'Garn hinzufügen', exact: true });
  await expect(submit.locator('svg[data-icon="plus"]')).toBeVisible();
  await form.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('310');
  await submit.click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(form).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle.locator('svg[data-icon="arrow-down"]')).toBeVisible();
  await expect(form).toHaveCount(0);
  const toggleBox = await toggle.boundingBox();
  const listBox = await sidebar.locator('.floss-list').boundingBox();
  expect(toggleBox).not.toBeNull();
  expect(listBox).not.toBeNull();
  if (!toggleBox || !listBox) return;
  expect(toggleBox.y).toBeLessThan(listBox.y);

  await toggle.click();
  await expect(form).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(form).toHaveCount(0);
  await toggle.click();
  await expect(form).toBeVisible();
});

test('scrolls long floss lists inside the sidebar without scrolling the page', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-FlossScroll');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const addButton = page.getByRole('button', { name: 'Garn hinzufügen', exact: true });
  const addNumber = page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true });
  for (let index = 0; index < 20; index += 1) {
    await addNumber.fill(String(index + 1));
    await addButton.click();
  }
  await expect(page.locator('.floss-item')).toHaveCount(20);

  const sidebar = page.locator('.floss-sidebar');
  const list = page.locator('.floss-list');
  const sidebarBox = await sidebar.boundingBox();
  expect(sidebarBox).not.toBeNull();
  if (!sidebarBox) return;
  const viewportHeight = page.viewportSize()?.height ?? 1000;
  expect(sidebarBox.height).toBeLessThanOrEqual(viewportHeight - 32 + 1);
  const layout = await list.evaluate((element) => ({
    overflowY: getComputedStyle(element).overflowY,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(layout.overflowY).toBe('auto');
  expect(layout.scrollHeight).toBeGreaterThan(layout.clientHeight);

  await list.evaluate((element) => {
    element.scrollTop = 0;
  });
  await list.hover();
  const before = await page.evaluate(() => ({
    pageScroll: window.scrollY,
    listScroll: document.querySelector<HTMLElement>('.floss-list')?.scrollTop ?? 0,
  }));
  await page.mouse.wheel(0, 500);
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const after = await page.evaluate(() => ({
    pageScroll: window.scrollY,
    listScroll: document.querySelector<HTMLElement>('.floss-list')?.scrollTop ?? 0,
  }));
  expect(after.listScroll).toBeGreaterThan(before.listScroll);
  expect(after.pageScroll).toBe(before.pageScroll);
});

test('extracts flosses from a key legend, matches existing flosses and persists candidates', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyExtraction', keyLegendFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.floss-sidebar')).toBeVisible();
  await page.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('379');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.floss-symbol-icon')).toHaveCount(0);

  const extractButton = page.getByRole('button', { name: /Garne aus Legende extrahieren/ });
  await extractButton.click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Marke')).toHaveValue('anchor');
  await expect(dialog.getByLabel('Stichart (Standard)')).toHaveValue('cross');
  await expect(dialog.locator('.key-image-viewport .image-stage img')).toBeVisible();
  await expect(dialog.locator('.zoom-value')).toHaveText('100 %');
  await dialog.getByRole('button', { name: 'Vergrößern' }).click();
  await expect(dialog.locator('.zoom-value')).toHaveText('150 %');
  await dialog.getByRole('button', { name: 'Ansicht', exact: true }).click();
  await expect(dialog.locator('.zoom-value')).toHaveText('100 %');

  const stageBox = await dialog.locator('.key-image-viewport .image-stage').boundingBox();
  expect(stageBox).not.toBeNull();
  if (!stageBox) return;
  await page.mouse.move(stageBox.x + stageBox.width * 0.03, stageBox.y + stageBox.height * 0.03);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width * 0.97, stageBox.y + stageBox.height * 0.97, {
    steps: 4,
  });
  await page.mouse.up();
  await expect(dialog.locator('.region-readout')).toContainText('94 %');

  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(dialog.locator('.key-candidate-card')).toHaveCount(4, { timeout: 90_000 });
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(3);
  await expect(dialog.locator('.key-candidate-card.existing')).toHaveCount(1);

  const existingCard = dialog.locator('.key-candidate-card.existing');
  await expect(existingCard).toContainText('Nummer stimmt überein');
  await expect(existingCard.locator('.icon-confirm')).toContainText(
    'Fehlendes Symbol-Icon aus der Legende ergänzen',
  );
  const mergeButton = existingCard.getByRole('button', { name: 'Zusammenführen', exact: true });
  await expect(mergeButton).toBeDisabled();
  const iconCheckbox = existingCard.locator('.icon-confirm input[type="checkbox"]');
  await expect(iconCheckbox).not.toBeChecked();
  await iconCheckbox.check();
  await expect(mergeButton).toBeEnabled();
  await mergeButton.click();
  await expect(dialog.locator('.key-candidate-card.existing')).toHaveCount(0);
  await expect(page.locator('.floss-symbol-icon')).toHaveCount(1);

  const newCards = dialog.locator('.key-candidate-card.new');
  await expect(newCards).toHaveCount(3);
  const firstNew = newCards.nth(0);
  await expect(firstNew.locator('input').nth(0)).toHaveValue('310');
  await firstNew.locator('input').nth(0).fill('311');
  await firstNew.locator('input').nth(0).blur();
  await firstNew.locator('select').selectOption('half');
  await firstNew.locator('input').nth(1).fill('3');
  await firstNew.locator('input').nth(1).blur();
  await firstNew.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(newCards).toHaveCount(2);
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await expect(page.locator('.floss-item').nth(1)).toContainText('Halb');
  await expect(page.locator('.floss-item').nth(1)).toContainText('Halb · 3');
  await expect(
    page.locator('.floss-item').nth(1).getByRole('img', { name: '3 Fäden' }),
  ).toBeVisible();
  await expect(page.locator('.floss-item').nth(1)).toContainText('311');
  await expect(page.locator('.floss-item').nth(1).locator('.floss-symbol-icon')).toHaveCount(1);
  await expect(page.locator('.floss-item').nth(1)).toHaveClass(/active/);

  const blendCard = newCards.nth(1);
  await expect(blendCard.locator('input').nth(0)).toHaveValue('310');
  await expect(blendCard.locator('input').nth(2)).toHaveValue('379');
  const card5200 = newCards.nth(0);
  await expect(card5200.locator('input').nth(0)).toHaveValue('5200');
  await card5200.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  await expect(newCards).toHaveCount(1);
  await expect(dialog.locator('.review-summary')).toContainText('1 offen');
  await expect(dialog.locator('.review-summary')).toContainText('1 verworfen');

  await dialog.getByRole('button', { name: 'Schließen', exact: true }).last().click();
  await expect(dialog).not.toBeVisible();
  await expect(extractButton).toContainText('1');
  await expect(page.getByText('Gespeichert')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(2);
  await expect(page.locator('.floss-item').nth(0).locator('.floss-symbol-icon')).toHaveCount(1);
  await expect(page.locator('.floss-item').nth(1)).toContainText('Halb');
  await expect(page.locator('.floss-item').nth(1)).toContainText('311');

  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const reloadedDialog = page.locator('dialog.key-extraction-dialog');
  await expect(reloadedDialog).toBeVisible();
  await expect(reloadedDialog.locator('.key-candidate-card.new')).toHaveCount(1);
  await expect(reloadedDialog.locator('.key-candidate-card.new input').nth(0)).toHaveValue('310');
  await expect(reloadedDialog.locator('.key-candidate-card.new input').nth(2)).toHaveValue('379');
  await expect(reloadedDialog.locator('.review-summary')).toContainText('1 verworfen');
  const dismissedSection = reloadedDialog.locator('.dismissed-section');
  await expect(dismissedSection).toBeVisible();
  await expect(dismissedSection).toContainText('5200');
  await dismissedSection.locator('.discarded-preview-button').click();
  const dismissedViewer = reloadedDialog.locator('.discard-viewer');
  await expect(dismissedViewer).toBeVisible();
  await expect(dismissedViewer).toContainText('Verworfener Kandidat');
  await expect(dismissedViewer.locator('.discard-viewer-details')).toContainText('5200');
  await dismissedViewer.locator('.discard-viewer-header button').click();
  await expect(dismissedViewer).toHaveCount(0);
  await reloadedDialog.getByRole('button', { name: 'Schließen', exact: true }).last().click();

  await page.getByRole('button', { name: 'Garn anlegen', exact: true }).click();
  await page.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('310');
  await page.getByRole('textbox', { name: 'Blend-Nummer (optional)', exact: true }).fill('379');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(3);
  await expect(page.locator('.floss-item').nth(2)).toContainText('310 + 379');
});

test('extracts flosses from a vertically stacked A-D key legend', async ({ page }) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyStacked', keyLegendStackedFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Symbolspalte').selectOption('above');
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  const cards = dialog.locator('.key-candidate-card.new');
  await expect(cards).toHaveCount(4, { timeout: 90_000 });
  await expect(cards.nth(0).locator('input').nth(0)).toHaveValue('1');
  await expect(cards.nth(0).locator('input').nth(1)).toHaveValue('1');
  await expect(cards.nth(0).locator('input').nth(2)).toHaveValue('');
  await expect(cards.nth(0).locator('input').nth(3)).toHaveValue('');
  await expect(cards.nth(1).locator('input').nth(0)).toHaveValue('2');
  await expect(cards.nth(1).locator('input').nth(1)).toHaveValue('1');
  await expect(cards.nth(1).locator('input').nth(2)).toHaveValue('');
  await expect(cards.nth(1).locator('input').nth(3)).toHaveValue('');
  await expect(cards.nth(2).locator('input').nth(0)).toHaveValue('4');
  await expect(cards.nth(2).locator('input').nth(1)).toHaveValue('1');
  await expect(cards.nth(2).locator('input').nth(2)).toHaveValue('5');
  await expect(cards.nth(2).locator('input').nth(3)).toHaveValue('1');
  await expect(cards.nth(3).locator('input').nth(0)).toHaveValue('310');
  await expect(cards.nth(3).locator('input').nth(1)).toHaveValue('2');
  await expect(cards.nth(3).locator('input').nth(2)).toHaveValue('');
  await expect(cards.nth(3).locator('input').nth(3)).toHaveValue('');
  for (let index = 0; index < 4; index += 1) {
    await expect(cards.nth(index).locator('.key-symbol-icon')).toHaveCount(1);
  }
});

test('dismisses all pending key legend candidates and removes all dismissed candidates', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyBulkReview', keyLegendStackedFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Symbolspalte').selectOption('above');
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(4, { timeout: 90_000 });

  const dismissAll = dialog.getByRole('button', { name: 'Alle verwerfen', exact: true });
  await expect(dismissAll.locator('svg[data-icon="trash"]')).toBeVisible();
  await dismissAll.click();
  await expect(dialog.locator('.key-candidate-card')).toHaveCount(0);
  const dismissedSection = dialog.locator('.dismissed-section');
  await expect(dismissedSection.locator('.discarded-card')).toHaveCount(4);
  await expect(dialog.locator('.review-summary')).toContainText('0 offen');
  await expect(dialog.locator('.review-summary')).toContainText('4 verworfen');

  const previewHint = dismissedSection.locator('.preview-hint').first();
  await expect(previewHint).toContainText('Groß ansehen');
  const contrastRatio = await previewHint.evaluate((element) => {
    const style = getComputedStyle(element);
    const parse = (value: string) => (value.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const luminance = (rgb: number[]) => {
      const channels = rgb.map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return (
        0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0)
      );
    };
    const foreground = luminance(parse(style.color));
    const background = luminance([255, 255, 255]);
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  });
  expect(contrastRatio).toBeGreaterThan(4.5);

  const removeAll = dismissedSection.getByRole('button', {
    name: 'Alle entfernen',
    exact: true,
  });
  await expect(removeAll.locator('svg[data-icon="trash"]')).toBeVisible();
  await removeAll.click();
  await expect(dismissedSection).toHaveCount(0);
  await expect(dialog.locator('.key-candidate-card')).toHaveCount(0);
  await expect(dialog.locator('.review-summary')).toContainText('0 offen');
  await expect(dialog.locator('.review-summary')).not.toContainText('verworfen');
  await expect(dialog.locator('.empty-state')).toContainText(
    'Noch keine Kandidaten für diese Legende',
  );
});

test('extracts flosses from a rotated key legend after rotating it upright', async ({ page }) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyExtractionRotated', keyLegendSidewaysFixture, 'key');
  const card = page.locator('.image-card').first();
  await expect(card.locator('.image-meta')).toContainText('360 × 520 px');
  await card
    .getByRole('button', { name: 'key-legend-sideways.svg nach links drehen', exact: true })
    .click();
  await expect(card.locator('.image-meta')).toContainText('520 × 360 px');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await expect(dialog).toBeVisible();
  const previewImage = dialog.locator('.key-image-viewport .image-stage img');
  await expect(previewImage).toBeVisible();
  await expect
    .poll(() =>
      previewImage.evaluate((element) => {
        const transform = getComputedStyle(element).transform;
        if (transform === 'none') return 0;
        const matrix = new DOMMatrixReadOnly(transform);
        return Math.round(((Math.atan2(matrix.b, matrix.a) * 180) / Math.PI + 360) % 360);
      }),
    )
    .toBe(270);

  const stageBox = await dialog.locator('.key-image-viewport .image-stage').boundingBox();
  expect(stageBox).not.toBeNull();
  if (!stageBox) return;
  await page.mouse.move(stageBox.x + stageBox.width * 0.03, stageBox.y + stageBox.height * 0.03);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width * 0.97, stageBox.y + stageBox.height * 0.97, {
    steps: 4,
  });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(dialog.locator('.key-candidate-card')).toHaveCount(4, { timeout: 90_000 });
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(4);
});

test('removes dismissed key legend candidates so they get another chance on rescan', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyDiscardAgain', keyLegendFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  const newCards = dialog.locator('.key-candidate-card.new');
  await expect(newCards).toHaveCount(4, { timeout: 90_000 });

  const card5200 = newCards.nth(2);
  await expect(card5200.locator('input').nth(0)).toHaveValue('5200');
  await card5200.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  const dismissedSection = dialog.locator('.dismissed-section');
  await expect(dismissedSection.locator('.discarded-card')).toHaveCount(1);
  await expect(dismissedSection).toContainText('5200');
  await expect(dismissedSection.locator('.dismissed-remove-button')).toBeVisible();

  await dismissedSection.locator('.discarded-preview-button').click();
  const viewer = dialog.locator('.discard-viewer');
  await expect(viewer).toBeVisible();
  await viewer.getByRole('button', { name: 'Aus Verworfenen entfernen', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  await expect(dismissedSection).toHaveCount(0);
  await expect(dialog.locator('.review-summary')).not.toContainText('verworfen');

  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(newCards).toHaveCount(4, { timeout: 90_000 });
  const values = await newCards.evaluateAll((cards) =>
    cards.map((card) => card.querySelector('input')?.value ?? ''),
  );
  expect(values).toContain('5200');

  const rescannedCard5200 = newCards.nth(2);
  await expect(rescannedCard5200.locator('input').nth(0)).toHaveValue('5200');
  await rescannedCard5200.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  const secondDismissed = dialog.locator('.dismissed-section');
  await expect(secondDismissed.locator('.discarded-card')).toHaveCount(1);
  await secondDismissed.locator('.dismissed-remove-button').click();
  await expect(secondDismissed).toHaveCount(0);
});

test('extracts key legend rows from a slightly tilted photographed legend', async ({ page }) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeySkew', keyLegendRotatedFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.key-image-viewport .image-stage img')).toBeVisible();
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(4, { timeout: 90_000 });
  const cards = dialog.locator('.key-candidate-card.new');
  await expect(cards.nth(0).locator('input').nth(0)).toHaveValue('310');
  await expect(cards.nth(1).locator('input').nth(0)).toHaveValue('379');
  await expect(cards.nth(2).locator('input').nth(0)).toHaveValue('5200');
  await expect(cards.nth(3).locator('input').nth(0)).toHaveValue('310');
  await expect(cards.nth(3).locator('input').nth(2)).toHaveValue('379');
  await expect(cards.nth(3).locator('.key-symbol-icon')).toHaveCount(1);
});

test('matches key candidates by symbol icon when an existing floss has no number yet', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyIconMatch', keyLegendFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(4, { timeout: 90_000 });
  await dialog
    .locator('.key-candidate-card.new')
    .first()
    .getByRole('button', { name: 'Übernehmen', exact: true })
    .click();
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(3);
  await dialog.getByRole('button', { name: 'Schließen', exact: true }).last().click();

  const firstFloss = page.locator('.floss-item').first();
  await firstFloss.getByRole('button', { name: 'Garn Kreuz 310 bearbeiten', exact: true }).click();
  await firstFloss.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('');
  await firstFloss.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(firstFloss).not.toContainText('310');

  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const rescanDialog = page.locator('dialog.key-extraction-dialog');
  await rescanDialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(rescanDialog.locator('.key-candidate-card')).toHaveCount(4, { timeout: 90_000 });
  const existingCard = rescanDialog.locator('.key-candidate-card.existing');
  await expect(existingCard).toHaveCount(1);
  await expect(existingCard).toContainText('Symbol ähnlich 100 %');
  await expect(existingCard).toContainText('Nummer: 310');
  await expect(
    existingCard.getByRole('button', { name: 'Zusammenführen', exact: true }),
  ).toBeEnabled();
  await existingCard.getByRole('button', { name: 'Zusammenführen', exact: true }).click();
  await expect(rescanDialog.locator('.key-candidate-card.existing')).toHaveCount(0);
  await expect(page.locator('.floss-item').first()).toContainText('Anchor · 310');
});

test('matches key candidates by normalized symbol icon across different crops', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyIconNormalized', keyLegendFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(4, { timeout: 90_000 });
  const iconSrc = await dialog
    .locator('.key-candidate-card.new .key-symbol-icon')
    .first()
    .getAttribute('src');
  expect(iconSrc).toBeTruthy();

  const shiftedIcon = await page.evaluate(async (source) => {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('icon load failed'));
      element.src = source;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    if (!context) return '';
    context.fillStyle = '#e8e5d8';
    context.fillRect(0, 0, 64, 64);
    context.imageSmoothingEnabled = true;
    context.drawImage(image, 5, 4, 54, 54);
    return canvas.toDataURL('image/png');
  }, iconSrc ?? '');
  expect(shiftedIcon).toMatch(/^data:image\/png;base64,/);

  await dialog.getByRole('button', { name: 'Schließen', exact: true }).last().click();
  await page.evaluate(async (icon) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cs-fairy');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('projects', 'readwrite');
      const store = transaction.objectStore('projects');
      const request = store.getAll();
      request.onsuccess = () => {
        const project = request.result[0];
        project.flosses = [
          {
            id: 'manual-floss',
            stitchType: 'half',
            count: 2,
            brand: 'anchor',
            symbolIcon: icon,
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ];
        project.keyFlossCandidates = [];
        project.keyFlossDiscards = [];
        store.put(project);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  }, shiftedIcon);

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.floss-symbol-icon')).toHaveCount(1);
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const reopenedDialog = page.locator('dialog.key-extraction-dialog');
  await reopenedDialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(reopenedDialog.locator('.key-candidate-card.new')).toHaveCount(3, {
    timeout: 90_000,
  });
  const existingCard = reopenedDialog.locator('.key-candidate-card.existing');
  await expect(existingCard).toHaveCount(1);
  await expect(existingCard).toContainText('Symbol ähnlich');
  await expect(existingCard).toContainText('Nummer: 310');
  const mergeButton = existingCard.getByRole('button', { name: 'Zusammenführen', exact: true });
  await expect(mergeButton).toBeEnabled();
  await mergeButton.click();
  await expect(reopenedDialog.locator('.key-candidate-card.existing')).toHaveCount(0);
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.floss-item')).toContainText('310');
  await expect(page.locator('.floss-item')).toContainText('Halb · 2');
  await expect(page.locator('.floss-item').getByRole('img', { name: '2 Fäden' })).toBeVisible();
});

test('edits floss display icon to a bundled vector symbol while keeping the extracted icon for matching', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-IconEditor', keyLegendFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const extractionDialog = page.locator('dialog.key-extraction-dialog');
  await extractionDialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(extractionDialog.locator('.key-candidate-card.new')).toHaveCount(4, {
    timeout: 90_000,
  });
  await extractionDialog
    .locator('.key-candidate-card.new')
    .first()
    .getByRole('button', { name: 'Übernehmen', exact: true })
    .click();
  await expect(extractionDialog.locator('.key-candidate-card.new')).toHaveCount(3);
  await extractionDialog.getByRole('button', { name: 'Schließen', exact: true }).last().click();
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.floss-item .floss-symbol-icon')).toHaveCount(1);

  await page
    .locator('.floss-item')
    .getByRole('button', { name: 'Garn Kreuz 310 bearbeiten', exact: true })
    .click();
  const editForm = page.locator('.floss-item form');
  await editForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('');
  await editForm.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.locator('.floss-item')).not.toContainText('Anchor · 310');

  await page
    .locator('.floss-item')
    .getByRole('button', { name: 'Icon von Kreuz bearbeiten', exact: true })
    .click();
  const iconDialog = page.locator('dialog.icon-editor-dialog');
  await expect(iconDialog).toBeVisible();
  await expect(iconDialog.locator('.extracted-reference img')).toHaveCount(1);
  await expect(iconDialog.locator('.suggestion-card')).toHaveCount(5, { timeout: 15_000 });
  await iconDialog.locator('.suggestion-card').first().click();
  await expect(iconDialog.locator('.suggestion-card.selected')).toHaveCount(1);
  await expect(iconDialog.locator('.icon-preview-vector')).toBeVisible();
  await expect(iconDialog.locator('.overview-panel')).toContainText('Zahlen');
  await expect(iconDialog.locator('.overview-panel')).toContainText('Buchstaben');

  await iconDialog.getByLabel('Suche', { exact: true }).fill('Ziffer 4');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'u0034');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Kleiner gefüllter Punkt');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'u2022');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Kurzer Pfeil oben');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(3);
  await expect(
    iconDialog.getByRole('button', { name: 'Kurzer Pfeil oben', exact: true }).locator('svg'),
  ).toHaveAttribute('data-symbol-id', 'ue01a');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Schräge Kapsel');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(2);
  await expect(
    iconDialog.getByRole('button', { name: 'Schräge Kapsel gefüllt', exact: true }).locator('svg'),
  ).toHaveAttribute('data-symbol-id', 'ue022');
  await expect(
    iconDialog.getByRole('button', { name: 'Schräge Kapsel leer', exact: true }).locator('svg'),
  ).toHaveAttribute('data-symbol-id', 'ue023');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Ring mit schrägem Stiel');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(2);
  await expect(
    iconDialog
      .getByRole('button', { name: 'Ring mit schrägem Stiel gefüllt', exact: true })
      .locator('svg'),
  ).toHaveAttribute('data-symbol-id', 'ue024');
  await expect(
    iconDialog
      .getByRole('button', { name: 'Ring mit schrägem Stiel leer', exact: true })
      .locator('svg'),
  ).toHaveAttribute('data-symbol-id', 'ue025');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Schräger Abzweig');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(2);
  await expect(
    iconDialog.getByRole('button', { name: 'Schräger Abzweig', exact: true }).locator('svg'),
  ).toHaveAttribute('data-symbol-id', 'ue027');
  await expect(
    iconDialog
      .getByRole('button', { name: 'Schräger Abzweig gespiegelt', exact: true })
      .locator('svg'),
  ).toHaveAttribute('data-symbol-id', 'ue028');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Gefüllter Kreis mit Schräglinie');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'ue029');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Ring mit schrägem Balken');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'ue030');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Dreistrahl auf Balken');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'ue031');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Gefülltes Doppeldreieck');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'ue033');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Sanduhr');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(0);
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Doppel-W');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'ue035');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Doppelpfeil mit gefüllten Dreiecken');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'ue036');
  await iconDialog
    .getByLabel('Suche', { exact: true })
    .fill('Pfeil mit gefülltem Dreieck unten links');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'ue038');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Hexenhut');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'ue037');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('Schräges H');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await expect(iconDialog.locator('.symbol-tile svg')).toHaveAttribute('data-symbol-id', 'ue026');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('fett');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(27);
  await expect(iconDialog.locator('.symbol-tile').first()).toContainText('Buchstabe A (fett)');
  await iconDialog.getByLabel('Suche', { exact: true }).fill('★');
  await expect(iconDialog.locator('.symbol-tile')).toHaveCount(1);
  await iconDialog.locator('.symbol-tile').click();
  await expect(iconDialog.locator('.icon-preview-vector')).toHaveAttribute(
    'data-symbol-id',
    'u2605',
  );
  await iconDialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(iconDialog).toHaveCount(0);
  await expect(page.locator('.floss-item .floss-vector-icon')).toHaveAttribute(
    'data-symbol-id',
    'u2605',
  );
  await expect(page.locator('.floss-item .floss-symbol-icon')).toHaveCount(0);

  const sidebarSearch = page
    .locator('.floss-sidebar')
    .getByRole('searchbox', { name: 'Suche', exact: true });
  await sidebarSearch.fill('Gefüllter Stern');
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await sidebarSearch.fill('Nicht vorhanden');
  await expect(page.locator('.floss-item')).toHaveCount(0);
  await sidebarSearch.fill('');
  await expect(page.locator('.floss-item')).toHaveCount(1);

  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.floss-item .floss-vector-icon')).toHaveAttribute(
    'data-symbol-id',
    'u2605',
  );
  await expect(page.locator('.floss-item .floss-symbol-icon')).toHaveCount(0);

  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const rescanDialog = page.locator('dialog.key-extraction-dialog');
  await rescanDialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(rescanDialog.locator('.key-candidate-card.new')).toHaveCount(3, {
    timeout: 90_000,
  });
  const existingCard = rescanDialog.locator('.key-candidate-card.existing');
  await expect(existingCard).toHaveCount(1);
  await expect(existingCard).toContainText('Symbol ähnlich 100 %');
  await expect(existingCard).toContainText('Nummer: 310');
  await rescanDialog.getByRole('button', { name: 'Schließen', exact: true }).last().click();

  await page
    .locator('.floss-item')
    .getByRole('button', { name: 'Icon von Kreuz bearbeiten', exact: true })
    .click();
  const secondIconDialog = page.locator('dialog.icon-editor-dialog');
  await expect(secondIconDialog).toBeVisible();
  await secondIconDialog
    .getByRole('button', { name: 'Extrahiertes Icon verwenden', exact: true })
    .click();
  await expect(secondIconDialog).toHaveCount(0);
  await expect(page.locator('.floss-item .floss-symbol-icon')).toHaveCount(1);
  await expect(page.locator('.floss-item .floss-vector-icon')).toHaveCount(0);
});

test('selects preset and free color icons for a floss and persists them', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-ColorIcon');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const addForm = page.locator('.add-form');
  await addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('310');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(1);

  const editIcon = () =>
    page.locator('.floss-item').getByRole('button', { name: /Icon von Kreuz .*bearbeiten/ });
  await editIcon().click();
  const dialog = page.locator('dialog.icon-editor-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.color-preset')).toHaveCount(16);
  const redPreset = dialog.getByRole('button', { name: 'Farbe Rot', exact: true });
  await expect(redPreset).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.locator('.color-preset').first()).toHaveCSS('min-height', '44px');
  await expect(dialog.getByLabel('Freie Farbe', { exact: true })).toHaveAttribute('type', 'color');
  await redPreset.click();
  await expect(redPreset).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.icon-preview-color')).toHaveCSS(
    'background-color',
    'rgb(211, 47, 47)',
  );
  await expect(dialog.getByRole('button', { name: 'Übernehmen', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.floss-item .floss-color-swatch')).toHaveCSS(
    'background-color',
    'rgb(211, 47, 47)',
  );
  await expect(page.locator('.assignment-active .active-floss-icon .floss-color-swatch')).toHaveCSS(
    'background-color',
    'rgb(211, 47, 47)',
  );

  await editIcon().click();
  await expect(dialog.getByRole('button', { name: 'Farbe Rot', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const hexInput = dialog.getByRole('textbox', { name: 'Hex-Farbe', exact: true });
  await hexInput.fill('#12');
  await expect(dialog.locator('.color-hex-error')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Übernehmen', exact: true })).toBeDisabled();
  await hexInput.fill('#12Ab34');
  await expect(dialog.locator('.color-hex-error')).toHaveCount(0);
  await expect(dialog.locator('.icon-preview-color')).toHaveCSS(
    'background-color',
    'rgb(18, 171, 52)',
  );
  await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(page.locator('.floss-item .floss-color-swatch')).toHaveCSS(
    'background-color',
    'rgb(18, 171, 52)',
  );

  await expect(page.getByText('Gespeichert')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(page.locator('.floss-item .floss-color-swatch')).toHaveCSS(
    'background-color',
    'rgb(18, 171, 52)',
  );
  await expect(page.locator('.floss-item.active')).toHaveCount(0);
  await page.locator('.floss-item .floss-select').click();
  await expect(page.locator('.assignment-active .active-floss-icon .floss-color-swatch')).toHaveCSS(
    'background-color',
    'rgb(18, 171, 52)',
  );

  await editIcon().click();
  await dialog.getByRole('button', { name: 'Farbe entfernen', exact: true }).click();
  await expect(page.locator('.floss-item .floss-color-swatch')).toHaveCount(0);
});

test('suggests matching symbols for extracted legend icons', async ({ page }) => {
  test.setTimeout(120_000);
  const externalOcrRequests: string[] = [];
  const localOcrRequests: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (new URL(url).hostname === 'cdn.jsdelivr.net') externalOcrRequests.push(url);
    if (url.includes('/ocr/')) localOcrRequests.push(url);
  });
  await createProjectWithImage(page, 'E2E-IconSuggestionN', keyLegendPhotoFixture, 'key');
  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content');
  expect(csp).toContain("connect-src 'self' https://mock-supabase.test wss://mock-supabase.test");
  expect(csp).not.toContain('__CSP_CONNECT_SRC__');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  const stageBox = await dialog.locator('.key-image-viewport .image-stage').boundingBox();
  expect(stageBox).not.toBeNull();
  if (!stageBox) return;
  await page.mouse.move(stageBox.x + stageBox.width * 0.16, stageBox.y + stageBox.height * 0.0067);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width * 0.89, stageBox.y + stageBox.height * 0.8667, {
    steps: 4,
  });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  const cards = dialog.locator('.key-candidate-card.new');
  await expect(cards).toHaveCount(42, { timeout: 90_000 });
  expect(externalOcrRequests).toEqual([]);
  expect(localOcrRequests.some((url) => url.includes('/ocr/worker.min.js'))).toBe(true);
  expect(localOcrRequests.some((url) => url.includes('/ocr/core/tesseract-core-'))).toBe(true);
  expect(localOcrRequests.some((url) => url.includes('/ocr/eng.traineddata.gz'))).toBe(true);
  const targets = ['110', '75', '300', '403'];
  for (const [index, target] of targets.entries()) {
    const cardIndex = await cards.evaluateAll(
      (entries, expected) =>
        entries.findIndex((card) => {
          const inputs = card.querySelectorAll('input');
          return inputs[0]?.value === expected && !inputs[2]?.value;
        }),
      target,
    );
    expect(cardIndex).toBeGreaterThanOrEqual(0);
    await cards.nth(cardIndex).getByRole('button', { name: 'Übernehmen', exact: true }).click();
    await expect(cards).toHaveCount(41 - index);
  }
  await dialog.getByRole('button', { name: 'Schließen', exact: true }).last().click();

  const expectations: Array<{ number: string; name: string; id: string }> = [
    { number: '110', name: 'Buchstabe N', id: 'u004e' },
    { number: '75', name: 'Buchstabe S', id: 'u0053' },
    { number: '300', name: 'Buchstabe Y', id: 'u0059' },
    { number: '403', name: 'Gefülltes Quadrat', id: 'u25a0' },
  ];
  for (const expectation of expectations) {
    await page
      .locator('.floss-item')
      .getByRole('button', {
        name: `Icon von Kreuz ${expectation.number} bearbeiten`,
        exact: true,
      })
      .click();
    const iconDialog = page.locator('dialog.icon-editor-dialog');
    await expect(iconDialog).toBeVisible();
    const suggestions = iconDialog.locator('.suggestion-card');
    await expect(suggestions).toHaveCount(5, { timeout: 15_000 });
    await expect(suggestions.first()).toContainText(expectation.name);
    await expect(suggestions.first().locator('svg')).toHaveAttribute(
      'data-symbol-id',
      expectation.id,
    );
    await iconDialog
      .getByRole('button', { name: 'Icon-Bearbeitung schließen', exact: true })
      .click();
    await expect(iconDialog).toHaveCount(0);
  }
});

test('extracts all numbered entries from a photographed multi-column key legend', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyPhoto', keyLegendPhotoFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  const stage = dialog.locator('.key-image-viewport .image-stage');
  await expect(stage.locator('img')).toBeVisible();
  const stageBox = await stage.boundingBox();
  expect(stageBox).not.toBeNull();
  if (!stageBox) return;
  await page.mouse.move(stageBox.x + stageBox.width * 0.16, stageBox.y + stageBox.height * 0.0067);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width * 0.89, stageBox.y + stageBox.height * 0.8667, {
    steps: 4,
  });
  await page.mouse.up();
  await expect(dialog.locator('.region-readout')).toContainText('73 % × 86 %');
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(42, { timeout: 90_000 });
  await expect(dialog.locator('.key-candidate-card.new .key-symbol-icon')).toHaveCount(42);
  const values = await dialog.locator('.key-candidate-card.new').evaluateAll((cards) =>
    cards.map((card) => {
      const inputs = card.querySelectorAll('input');
      const number = inputs[0]?.value ?? '';
      const number2 = inputs[2]?.value ?? '';
      return number2 ? `${number}+${number2}` : number;
    }),
  );
  const expected = [
    '1',
    '73',
    '75',
    '95',
    '100',
    '101',
    '109',
    '403+683',
    '110',
    '111',
    '117',
    '118',
    '127',
    '177',
    '253',
    '265',
    '267',
    '268',
    '300',
    '338',
    '339',
    '352',
    '403+862',
    '355',
    '380',
    '403',
    '861',
    '862',
    '942',
    '1045',
    '120',
    '109',
    '128',
    '129',
    '145',
    '262',
    '265',
    '267',
    '862',
    '869',
    '870',
    '871',
  ];
  expect(expected).toHaveLength(42);
  expect([...values].sort()).toEqual([...expected].sort());
});

test('shows automatically discarded key legend entries with reason and preview', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyDiscard', keyLegendDiscardFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const extractButton = page.getByRole('button', { name: /Garne aus Legende extrahieren/ });
  await extractButton.click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(5, { timeout: 90_000 });

  const discardedSection = dialog.locator('.discarded-section');
  await expect(discardedSection).toBeVisible();
  await expect(discardedSection.locator('h4')).toContainText('Automatisch verworfen');
  await expect(discardedSection.locator('.section-count')).toHaveText('1');
  await expect(discardedSection.locator('.discarded-card')).toHaveCount(1);
  await expect(discardedSection.locator('.discarded-preview-image')).toHaveCount(1);
  await expect(discardedSection.locator('.discarded-preview-image')).toHaveAttribute(
    'src',
    /^data:image\/png;base64,/,
  );
  await expect(discardedSection.locator('.discarded-reason')).toContainText('keine Ziffern');
  await expect(dialog.locator('.review-summary')).toContainText('1 automatisch verworfen');

  await discardedSection.locator('.discarded-preview-button').click();
  const viewer = dialog.locator('.discard-viewer');
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole('heading')).toHaveText(
    'Erkannter Symbolkasten ohne lesbare Nummer',
  );
  await expect(viewer.locator('.discard-viewer-image img')).toBeVisible();
  await expect(viewer.locator('.discard-viewer-details')).toContainText('keine Ziffern');
  await expect(viewer.locator('.discard-viewer-details')).toContainText('Symbol und Nummernfeld');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Schließen', exact: true }).last().click();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await extractButton.click();
  const reopenedDialog = page.locator('dialog.key-extraction-dialog');
  await expect(reopenedDialog.locator('.key-candidate-card.new')).toHaveCount(5);
  await expect(reopenedDialog.locator('.discarded-section .discarded-card')).toHaveCount(1);
  await expect(reopenedDialog.locator('.discarded-section .discarded-preview-image')).toHaveCount(
    1,
  );
  await expect(reopenedDialog.locator('.discarded-section .discarded-reason')).toContainText(
    'keine Ziffern',
  );
});

test('extracts both columns of the right legend panel in reading order', async ({ page }) => {
  test.setTimeout(120_000);
  await createProjectWithImage(page, 'E2E-KeyRightPanel', keyLegendPhotoFixture, 'key');
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  const stage = dialog.locator('.key-image-viewport .image-stage');
  await expect(stage.locator('img')).toBeVisible();
  const stageBox = await stage.boundingBox();
  expect(stageBox).not.toBeNull();
  if (!stageBox) return;
  await page.mouse.move(stageBox.x + stageBox.width * 0.66, stageBox.y + stageBox.height * 0.48);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width * 0.875, stageBox.y + stageBox.height * 0.84, {
    steps: 4,
  });
  await page.mouse.up();
  const regionReadout = dialog.locator('.region-readout');
  await expect(regionReadout).toContainText('66 % / 48 %');
  await expect(regionReadout).toContainText(/2[12] % × 36 %/);
  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  const cards = dialog.locator('.key-candidate-card.new');
  await expect(cards).toHaveCount(11, { timeout: 90_000 });
  const values = await cards.evaluateAll((entries) =>
    entries.map((card) => card.querySelector('input')?.value ?? ''),
  );
  expect(values).toEqual([
    '109',
    '267',
    '128',
    '862',
    '129',
    '869',
    '145',
    '870',
    '262',
    '871',
    '265',
  ]);
  await expect(dialog.locator('.discarded-section')).toHaveCount(0);
});

test('shows key legend images as a zoomable side panel in Zuordnung and Markieren', async ({
  page,
}) => {
  await createProjectWithImage(page, 'E2E-LegendPanel', gridChartFixture);
  await expect(page.locator('.image-card')).toHaveCount(1);
  await page.locator('.import-panel').getByLabel('Bildtyp').selectOption('key');
  await page.locator('input[type="file"]').setInputFiles(keyLegendFixture);
  await expect(page.locator('.image-card')).toHaveCount(2);

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const toggle = page.locator('.legend-toggle');
  await expect(page.locator('.step-nav-row .history-controls .legend-toggle')).toBeVisible();
  await expect(page.locator('.step-nav-row .history-controls .history-button')).toHaveCount(2);
  await expect(toggle).toContainText('Legende');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toHaveAttribute('title', 'Legenden einblenden');
  const toggleBox = await toggle.boundingBox();
  const undoBox = await page.getByRole('button', { name: 'Rückgängig', exact: true }).boundingBox();
  expect(toggleBox).not.toBeNull();
  expect(undoBox).not.toBeNull();
  if (toggleBox && undoBox) {
    expect(toggleBox.x).toBeLessThan(undoBox.x);
    expect(
      Math.abs(toggleBox.y + toggleBox.height / 2 - (undoBox.y + undoBox.height / 2)),
    ).toBeLessThan(6);
  }
  await expect(page.locator('.legend-images-panel')).toHaveCount(0);

  await toggle.click();
  await expect(toggle).toContainText('Legende');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toHaveAttribute('title', 'Legenden ausblenden');
  await expect(toggle).toHaveClass(/active-toggle/);
  await toggle.hover();
  await expect
    .poll(() =>
      toggle.evaluate((element) => {
        const style = getComputedStyle(element);
        return { color: style.color, background: style.backgroundColor };
      }),
    )
    .toEqual({ color: 'rgb(27, 22, 38)', background: 'rgb(157, 128, 232)' });
  await page.mouse.move(0, 0);
  await expect
    .poll(() =>
      toggle.evaluate((element) => {
        const style = getComputedStyle(element);
        return { color: style.color, background: style.backgroundColor };
      }),
    )
    .toEqual({ color: 'rgb(27, 22, 38)', background: 'rgb(181, 156, 245)' });
  const panel = page.locator('.legend-images-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Legenden' })).toBeVisible();
  await expect(panel.locator('.image-stage img')).toBeVisible();
  await expect(panel.locator('.legend-file-name')).toHaveText('key-legend.svg');
  await expect(panel.locator('.zoom-value')).toHaveText('100 %');
  const legendImage = panel.locator('.image-stage img');
  const legendWidth = await legendImage.evaluate((element) =>
    Number.parseFloat((element as HTMLElement).style.width),
  );
  await panel.getByRole('button', { name: 'Vergrößern' }).click();
  await expect(panel.locator('.zoom-value')).toHaveText('150 %');
  const zoomedLegend = await legendImage.evaluate((element) => ({
    width: Number.parseFloat((element as HTMLElement).style.width),
    transform: (element as HTMLElement).style.transform,
  }));
  expect(zoomedLegend.width).toBeGreaterThan(legendWidth);
  expect(zoomedLegend.transform).toContain('scale(1)');

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expect(page.locator('.step-button.active')).toHaveText('Markieren');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.image-stage img')).toBeVisible();

  await panel.getByRole('button', { name: 'Legenden schließen', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(toggle).toContainText('Legende');
  await expect(toggle).toHaveAttribute('title', 'Legenden einblenden');

  await toggle.click();
  await expect(panel).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(page.locator('.legend-toggle')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.legend-images-panel')).toBeVisible();
  await expect(page.locator('.legend-images-panel .image-stage img')).toBeVisible();
});

test('supports right-drag panning only while the right button is held', async ({ page }) => {
  await createProjectWithChart(page, 'E2E-Pan');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(page.locator('.image-stage img')).toBeVisible();

  const viewport = page.locator('.image-viewport');
  const imageBox = await page.locator('.image-stage img').boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;

  await page.mouse.move(imageBox.x + imageBox.width / 2, imageBox.y + imageBox.height / 2);
  await page.mouse.wheel(0, -400);
  await expect(page.locator('.zoom-value')).toHaveText('120 %');
  await page.mouse.wheel(0, -400);
  await expect(page.locator('.zoom-value')).toHaveText('144 %');

  const before = await viewport.evaluate((element) => ({
    left: Math.round(element.scrollLeft),
    top: Math.round(element.scrollTop),
  }));
  const viewportBox = await viewport.boundingBox();
  expect(viewportBox).not.toBeNull();
  if (!viewportBox) return;
  const startX = viewportBox.x + viewportBox.width * 0.5;
  const startY = viewportBox.y + viewportBox.height * 0.5;
  await page.mouse.move(startX, startY);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(startX - 60, startY - 40, { steps: 4 });
  const during = await viewport.evaluate((element) => ({
    left: Math.round(element.scrollLeft),
    top: Math.round(element.scrollTop),
  }));
  expect(during.left + during.top).not.toBe(before.left + before.top);
  await page.mouse.up({ button: 'right' });

  const afterRelease = await viewport.evaluate((element) => ({
    left: Math.round(element.scrollLeft),
    top: Math.round(element.scrollTop),
  }));
  await page.mouse.move(startX - 150, startY - 120);
  const afterMove = await viewport.evaluate((element) => ({
    left: Math.round(element.scrollLeft),
    top: Math.round(element.scrollTop),
  }));
  expect(afterMove).toEqual(afterRelease);
});
