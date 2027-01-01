import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const chartFixture = fileURLToPath(new URL('./fixtures/chart.svg', import.meta.url));
const gridChartFixture = fileURLToPath(new URL('./fixtures/chart-grid.svg', import.meta.url));
const keyLegendFixture = fileURLToPath(new URL('./fixtures/key-legend.svg', import.meta.url));

test.use({ hasTouch: true, viewport: { width: 820, height: 1180 } });

async function touchTap(page: Page, x: number, y: number): Promise<void> {
  await page.touchscreen.tap(x, y);
}

async function touchTapLocator(page: Page, locator: ReturnType<Page['locator']>): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await touchTap(page, box.x + box.width / 2, box.y + box.height / 2);
}

test('supports touch taps for workflow controls, grid corners, assignment and markings', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible();

  const zoomPolicy = await page.evaluate(() => {
    const gesture = new Event('gesturestart', { bubbles: true, cancelable: true });
    document.body.dispatchEvent(gesture);
    return {
      meta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '',
      html: getComputedStyle(document.documentElement).touchAction,
      body: getComputedStyle(document.body).touchAction,
      gestureBlocked: gesture.defaultPrevented,
    };
  });
  expect(zoomPolicy.meta).toContain('maximum-scale=1.0');
  expect(zoomPolicy.meta).toContain('user-scalable=no');
  expect(zoomPolicy.html).toBe('pan-x pan-y');
  expect(zoomPolicy.body).toBe('pan-x pan-y');
  expect(zoomPolicy.gestureBlocked).toBe(true);

  const coarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
  if (coarse) {
    const buttonBox = await page.getByRole('button', { name: 'Create project' }).boundingBox();
    expect(buttonBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  }

  await page.getByLabel('Project name', { exact: true }).fill('E2E-Touch');
  await touchTapLocator(page, page.getByRole('button', { name: 'Create project', exact: true }));
  await expect(page.getByRole('heading', { name: 'E2E-Touch' })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(gridChartFixture);
  await expect(page.getByText('1 image imported.')).toBeVisible();
  const imageProtection = await page.evaluate(() => {
    const image = document.querySelector('.image-card img');
    if (!(image instanceof HTMLImageElement)) return null;
    const contextMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    image.dispatchEvent(contextMenu);
    const dragStart = new Event('dragstart', { bubbles: true, cancelable: true });
    image.dispatchEvent(dragStart);
    return {
      contextMenu: contextMenu.defaultPrevented,
      dragStart: dragStart.defaultPrevented,
      userSelect: getComputedStyle(image).userSelect,
    };
  });
  expect(imageProtection).toEqual({ contextMenu: true, dragStart: true, userSelect: 'none' });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);

  await touchTapLocator(page, page.getByRole('button', { name: 'Grid', exact: true }));
  const gridImage = page.locator('.image-stage img');
  await expect(gridImage).toBeVisible();
  await gridImage.scrollIntoViewIfNeeded();
  const gridBox = await gridImage.boundingBox();
  expect(gridBox).not.toBeNull();
  if (!gridBox) return;
  const imageZoomPolicy = await page.evaluate(() => {
    const viewport = document.querySelector('.image-viewport');
    const target =
      document.querySelector('.image-viewport img') ?? document.querySelector('.image-viewport');
    const nativeGesture = new Event('gesturestart', { bubbles: true, cancelable: true });
    target?.dispatchEvent(nativeGesture);
    return {
      touchAction: viewport ? getComputedStyle(viewport).touchAction : null,
      nativeGestureBlocked: nativeGesture.defaultPrevented,
    };
  });
  expect(imageZoomPolicy).toEqual({ touchAction: 'none', nativeGestureBlocked: true });
  for (const [nx, ny] of [
    [0.1, 0.125],
    [0.9, 0.125],
    [0.9, 0.875],
    [0.1, 0.875],
  ]) {
    await touchTap(page, gridBox.x + gridBox.width * nx, gridBox.y + gridBox.height * ny);
  }
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  const selectedMarker = page.locator('.corner-marker.interactive').first();
  await expect(selectedMarker).toBeVisible();
  await touchTapLocator(page, selectedMarker);
  await expect(selectedMarker).toHaveClass(/selected/);
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.waitForTimeout(200);
  await expect(page.locator('.corner-loupe')).toBeVisible();

  const zoomValue = page.locator('.zoom-value');
  await expect(zoomValue).toHaveText('100 %');
  await page.evaluate(() => {
    const viewport = document.querySelector('.image-viewport');
    if (!viewport) throw new Error('Image viewport missing');
    const box = viewport.getBoundingClientRect();
    const centerX = box.left + box.width / 2;
    const centerY = box.top + box.height / 2;
    const event = (type: string, pointerId: number, x: number, y: number) =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId,
        pointerType: 'touch',
        isPrimary: pointerId === 11,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: x,
        clientY: y,
      });
    viewport.dispatchEvent(event('pointerdown', 11, centerX - 40, centerY));
    viewport.dispatchEvent(event('pointerdown', 12, centerX + 40, centerY));
    window.dispatchEvent(event('pointermove', 11, centerX - 80, centerY));
    window.dispatchEvent(event('pointermove', 12, centerX + 80, centerY));
    window.dispatchEvent(event('pointerup', 11, centerX - 80, centerY));
    window.dispatchEvent(event('pointerup', 12, centerX + 80, centerY));
  });
  await expect(zoomValue).toHaveText('200 %');
  await touchTapLocator(page, page.getByRole('button', { name: 'Fit', exact: true }));
  await expect(zoomValue).toHaveText('100 %');

  await touchTapLocator(page, page.getByRole('button', { name: 'Assignment', exact: true }));
  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  await assignmentImage.scrollIntoViewIfNeeded();
  const assignmentImageInfo = await assignmentImage.evaluate((element) => {
    const image = element as HTMLImageElement;
    return { src: image.src, width: image.naturalWidth, height: image.naturalHeight };
  });
  const assignmentBox = await assignmentImage.boundingBox();
  expect(assignmentBox).not.toBeNull();
  if (!assignmentBox) return;
  await touchTap(
    page,
    assignmentBox.x + assignmentBox.width * (0.5 / 20),
    assignmentBox.y + assignmentBox.height * (0.5 / 15),
  );
  await expect(page.locator('.floss-item')).toHaveCount(1);
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  const candidateDialog = page.locator('dialog.candidate-dialog');
  if (await candidateDialog.isVisible()) {
    await touchTapLocator(
      page,
      candidateDialog.getByRole('button', { name: 'Cancel', exact: true }),
    );
  }

  await touchTapLocator(page, page.getByRole('button', { name: 'Marking', exact: true }));
  const markingImage = page.locator('.chart-overlay-viewer .image-stage img');
  await expect(markingImage).toBeVisible();
  await markingImage.scrollIntoViewIfNeeded();
  const markingImageInfo = await markingImage.evaluate((element) => {
    const image = element as HTMLImageElement;
    return { src: image.src, width: image.naturalWidth, height: image.naturalHeight };
  });
  expect(markingImageInfo).toEqual(assignmentImageInfo);
  let markingBox = await markingImage.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });
  expect(markingBox).not.toBeNull();
  if (!markingBox) return;
  const cellPoint = (row: number, column: number) => ({
    x: markingBox.x + markingBox.width * ((column + 0.5) / 20),
    y: markingBox.y + markingBox.height * ((row + 0.5) / 15),
  });
  const firstCell = cellPoint(2, 2);
  await touchTap(page, firstCell.x, firstCell.y);
  const markedCell = page.locator('.cell-marked');
  await expect(markedCell).toHaveCount(1);
  expect(
    await markedCell.evaluate((element) => {
      const svg = element.ownerSVGElement;
      const stage = svg?.closest('.image-stage');
      const viewBox = svg?.viewBox.baseVal;
      if (!svg || !stage || !viewBox) return null;
      const cellWidth = viewBox.width / 20;
      const cellHeight = viewBox.height / 15;
      const round = (value: number) => Number(value.toFixed(4));
      return {
        x: round(Number(element.getAttribute('x')) / cellWidth),
        y: round(Number(element.getAttribute('y')) / cellHeight),
        width: round(Number(element.getAttribute('width')) / cellWidth),
        height: round(Number(element.getAttribute('height')) / cellHeight),
        viewBoxMatchesStage:
          Math.abs(viewBox.width - stage.clientWidth) < 1 &&
          Math.abs(viewBox.height - stage.clientHeight) < 1,
      };
    }),
  ).toEqual({
    x: 2,
    y: 2,
    width: 1,
    height: 1,
    viewBoxMatchesStage: true,
  });
  await touchTap(page, firstCell.x, firstCell.y);
  await expect(markedCell).toHaveCount(0);

  // Two quick taps can trigger the double-tap zoom in Chromium; reset to 100 %
  // before computing cell positions for the area sweep.
  await touchTapLocator(
    page,
    page.locator('.chart-overlay-viewer').getByRole('button', { name: 'Fit', exact: true }),
  );
  await expect(page.locator('.chart-overlay-viewer .zoom-value')).toHaveText('100 %');
  markingBox = await markingImage.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });

  await touchTapLocator(page, page.getByRole('button', { name: 'Area mode', exact: true }));
  const start = cellPoint(6, 0);
  const end = cellPoint(6, 4);
  await page.evaluate(
    ({ startPoint, endPoint }) => {
      const target = document.querySelector('.chart-overlay-viewer .image-viewport');
      if (!target) throw new Error('Image viewport missing');
      const event = (type: string, x: number, y: number) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 42,
          pointerType: 'touch',
          isPrimary: true,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: x,
          clientY: y,
        });
      target.dispatchEvent(event('pointerdown', startPoint.x, startPoint.y));
      for (let step = 1; step <= 8; step += 1) {
        window.dispatchEvent(
          event(
            'pointermove',
            startPoint.x + ((endPoint.x - startPoint.x) * step) / 8,
            startPoint.y + ((endPoint.y - startPoint.y) * step) / 8,
          ),
        );
      }
      window.dispatchEvent(event('pointerup', endPoint.x, endPoint.y));
    },
    { startPoint: start, endPoint: end },
  );
  await expect(page.locator('.cell-marked')).toHaveCount(5);
  const selectionProtection = await page.evaluate(() => {
    const viewport = document.querySelector('.chart-overlay-viewer .image-viewport');
    const stage = document.querySelector('.chart-overlay-viewer .image-stage');
    const count = document.querySelector('.chart-overlay-viewer .marking-count');
    const target = stage?.querySelector('svg') ?? stage;
    if (!viewport || !stage || !count || !target) return null;
    const contextMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    target.dispatchEvent(contextMenu);
    const selectStart = new Event('selectstart', { bubbles: true, cancelable: true });
    target.dispatchEvent(selectStart);
    const probe = document.createElement('input');
    document.body.append(probe);
    const inputUserSelect = getComputedStyle(probe).userSelect;
    probe.remove();
    return {
      viewportUserSelect: getComputedStyle(viewport).userSelect,
      stageUserSelect: getComputedStyle(stage).userSelect,
      countUserSelect: getComputedStyle(count).userSelect,
      inputUserSelect,
      contextMenuBlocked: contextMenu.defaultPrevented,
      selectStartBlocked: selectStart.defaultPrevented,
    };
  });
  expect(selectionProtection).toEqual({
    viewportUserSelect: 'none',
    stageUserSelect: 'none',
    countUserSelect: 'none',
    inputUserSelect: 'text',
    contextMenuBlocked: true,
    selectStartBlocked: true,
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});

test('keeps pinned line numbers visible while zoomed on touch', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 950 });
  await page.goto('/');
  await page.getByLabel('Project name', { exact: true }).fill('E2E-TouchZoomGuides');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 image imported.')).toBeVisible();

  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  const gridImage = page.locator('.image-stage img');
  await expect(gridImage).toBeVisible();
  await gridImage.scrollIntoViewIfNeeded();
  const gridBox = await gridImage.boundingBox();
  expect(gridBox).not.toBeNull();
  if (!gridBox) return;
  for (const [nx, ny] of [
    [0.1, 0.125],
    [0.9, 0.125],
    [0.9, 0.875],
    [0.1, 0.875],
  ]) {
    await touchTap(page, gridBox.x + gridBox.width * nx, gridBox.y + gridBox.height * ny);
  }

  const zoomValue = page.locator('.zoom-value');
  const zoomIn = page
    .locator('.zoom-controls')
    .getByRole('button', { name: 'Zoom in', exact: true });
  for (const expected of ['150 %', '200 %', '250 %']) {
    await zoomIn.click();
    await expect(zoomValue).toHaveText(expected);
  }

  const labels = page.locator('.viewport-line-label');
  await expect(labels.first()).toBeVisible();
  const grouped = await page.evaluate(() => {
    const viewport = document.querySelector('.image-viewport')?.getBoundingClientRect();
    if (!viewport) return null;
    return {
      width: viewport.width,
      height: viewport.height,
      vertical: [...document.querySelectorAll('.viewport-line-label.vertical')].map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          top: rect.top - viewport.top,
          left: rect.left - viewport.left,
          right: rect.right - viewport.left,
        };
      }),
      horizontal: [...document.querySelectorAll('.viewport-line-label.horizontal')].map(
        (element) => {
          const rect = element.getBoundingClientRect();
          return {
            left: rect.left - viewport.left,
            top: rect.top - viewport.top,
            bottom: rect.bottom - viewport.top,
          };
        },
      ),
    };
  });
  expect(grouped).not.toBeNull();
  if (!grouped) return;
  expect(grouped.vertical.length + grouped.horizontal.length).toBeGreaterThan(0);
  for (const label of grouped.vertical) {
    expect(label.top).toBeLessThanOrEqual(8);
    expect(label.left).toBeGreaterThanOrEqual(0);
    expect(label.right).toBeLessThanOrEqual(grouped.width);
  }
  for (const label of grouped.horizontal) {
    expect(label.left).toBeLessThanOrEqual(8);
    expect(label.top).toBeGreaterThanOrEqual(0);
    expect(label.bottom).toBeLessThanOrEqual(grouped.height);
  }
});

test('does not reset zoom when double tapping cells on touch', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 950 });
  await page.goto('/');
  await page.getByLabel('Project name', { exact: true }).fill('E2E-TouchMarkingZoom');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 image imported.')).toBeVisible();

  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  const gridImage = page.locator('.image-stage img');
  await expect(gridImage).toBeVisible();
  await gridImage.scrollIntoViewIfNeeded();
  const gridBox = await gridImage.boundingBox();
  expect(gridBox).not.toBeNull();
  if (!gridBox) return;
  for (const [nx, ny] of [
    [0.1, 0.125],
    [0.9, 0.125],
    [0.9, 0.875],
    [0.1, 0.875],
  ]) {
    await touchTap(page, gridBox.x + gridBox.width * nx, gridBox.y + gridBox.height * ny);
  }

  await page.getByRole('button', { name: 'Marking', exact: true }).click();
  await expect(page.locator('.chart-overlay-viewer .image-stage img')).toBeVisible();
  const zoomValue = page.locator('.chart-overlay-viewer .zoom-value');
  await expect(zoomValue).toHaveText('100 %');
  const zoomIn = page
    .locator('.chart-overlay-viewer .zoom-controls')
    .getByRole('button', { name: 'Zoom in', exact: true });
  for (const expected of ['150 %', '200 %', '250 %']) {
    await zoomIn.click();
    await expect(zoomValue).toHaveText(expected);
  }

  await page.evaluate(() => {
    const viewport = document.querySelector('.chart-overlay-viewer .image-viewport');
    if (!viewport) return;
    viewport.scrollLeft = 200;
    viewport.scrollTop = 150;
  });
  const viewport = page.locator('.chart-overlay-viewer .image-viewport');
  const viewportBox = await viewport.boundingBox();
  expect(viewportBox).not.toBeNull();
  if (!viewportBox) return;
  const x = viewportBox.x + viewportBox.width / 2;
  const y = viewportBox.y + viewportBox.height / 2;

  await touchTap(page, x, y);
  await touchTap(page, x, y);
  await expect(zoomValue).toHaveText('250 %');
  await expect(page.locator('.cell-marked')).toHaveCount(0);
  expect(
    await viewport.evaluate((element) => ({
      left: element.scrollLeft,
      top: element.scrollTop,
    })),
  ).toEqual({ left: 200, top: 150 });

  await touchTap(page, x, y);
  await expect(page.locator('.cell-marked')).toHaveCount(1);
  await expect(zoomValue).toHaveText('250 %');
});

test('pans the legend preview on touch and draws the scan region only in mark mode', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchLegend');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.locator('input[type="file"]').waitFor({ state: 'attached' });
  await page.getByLabel('Bildtyp').selectOption('key');
  await page.locator('input[type="file"]').setInputFiles(keyLegendFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.key-image-viewport .image-stage img')).toBeVisible();

  const readout = dialog.locator('.region-readout');
  await expect(readout).toContainText('Bereich: 0 % / 0 % · 100 % × 100 %');
  const markButton = dialog.getByRole('button', { name: 'Bereich markieren', exact: true });
  await expect(markButton).toBeVisible();
  await expect(markButton).toHaveAttribute('aria-pressed', 'false');

  const touchDrag = (fromX: number, fromY: number, toX: number, toY: number) =>
    page.evaluate(
      ({ fromX: fx, fromY: fy, toX: tx, toY: ty }) => {
        const layer = document.querySelector('.key-region-layer');
        if (!layer) throw new Error('Region layer missing');
        const rect = layer.getBoundingClientRect();
        const point = (x: number, y: number) => ({
          x: rect.left + rect.width * x,
          y: rect.top + rect.height * y,
        });
        const start = point(fx, fy);
        const end = point(tx, ty);
        const fire = (target: EventTarget, type: string, x: number, y: number, buttons: number) => {
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              composed: true,
              pointerId: 23,
              pointerType: 'touch',
              isPrimary: true,
              button: 0,
              buttons,
              clientX: x,
              clientY: y,
            }),
          );
        };
        fire(layer, 'pointerdown', start.x, start.y, 1);
        fire(layer, 'pointermove', end.x, end.y, 1);
        fire(layer, 'pointerup', end.x, end.y, 0);
      },
      { fromX, fromY, toX, toY },
    );

  // A normal one-finger drag pans the preview without changing the scan region.
  await touchDrag(0.2, 0.2, 0.6, 0.5);
  await expect(readout).toContainText('Bereich: 0 % / 0 % · 100 % × 100 %');

  const inactiveBackground = await markButton.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  await markButton.click();
  await expect(markButton).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() => markButton.evaluate((element) => getComputedStyle(element).backgroundColor))
    .not.toBe(inactiveBackground);
  await touchDrag(0.2, 0.2, 0.6, 0.5);
  await expect(readout).toContainText('Bereich: 20 % / 20 % · 40 % × 30 %');
  await expect(markButton).toHaveAttribute('aria-pressed', 'false');

  await touchDrag(0.5, 0.5, 0.3, 0.4);
  await expect(readout).toContainText('Bereich: 20 % / 20 % · 40 % × 30 %');
});

test('guides legend extraction in two touch steps and resets the scan area', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchLegendSteps');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.locator('input[type="file"]').waitFor({ state: 'attached' });
  await page.getByLabel('Bildtyp').selectOption('key');
  await page.locator('input[type="file"]').setInputFiles(keyLegendFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page.getByRole('button', { name: /Garne aus Legende extrahieren/ }).click();
  const dialog = page.locator('dialog.key-extraction-dialog');
  await expect(dialog).toBeVisible();

  const scanStep = dialog.locator('.extraction-steps').getByRole('button', {
    name: 'Bereich wählen & scannen',
    exact: true,
  });
  const reviewStep = dialog.locator('.extraction-steps').getByRole('button', {
    name: 'Kandidaten prüfen',
    exact: true,
  });
  await expect(scanStep).toHaveAttribute('aria-current', 'step');
  await expect(dialog.locator('.scan-panel')).toBeVisible();
  await expect(dialog.locator('.review-panel')).toHaveCount(0);
  await expect(dialog.locator('.region-status')).toHaveText('Gesamte Legende ausgewählt');
  const previewHeight = await dialog
    .locator('.key-image-viewport')
    .evaluate((element) => element.getBoundingClientRect().height);
  expect(previewHeight).toBeGreaterThanOrEqual(400);
  const scanImage = dialog.locator('.scan-panel .image-stage img');
  const scanWidth = await scanImage.evaluate((element) =>
    Number.parseFloat((element as HTMLElement).style.width),
  );
  await dialog
    .locator('.scan-panel .zoom-controls')
    .getByRole('button', { name: 'Vergrößern', exact: true })
    .click();
  await expect(dialog.locator('.scan-panel .zoom-value')).toHaveText('150 %');
  expect(
    await scanImage.evaluate((element) => Number.parseFloat((element as HTMLElement).style.width)),
  ).toBeGreaterThan(scanWidth);
  await dialog
    .locator('.scan-panel .zoom-controls')
    .getByRole('button', { name: 'Ansicht', exact: true })
    .click();
  await expect(dialog.locator('.scan-panel .zoom-value')).toHaveText('100 %');

  await reviewStep.click();
  await expect(dialog.locator('.review-panel')).toBeVisible();
  await expect(dialog.locator('.scan-panel')).toHaveCount(0);
  await expect(dialog.locator('.empty-state')).toContainText('Noch keine Kandidaten');
  await scanStep.click();
  await expect(dialog.locator('.scan-panel')).toBeVisible();

  await dialog.getByRole('button', { name: 'Bereich markieren', exact: true }).click();
  await page.evaluate(() => {
    const layer = document.querySelector('.key-region-layer');
    if (!layer) throw new Error('Region layer missing');
    const rect = layer.getBoundingClientRect();
    const point = (x: number, y: number) => ({
      x: rect.left + rect.width * x,
      y: rect.top + rect.height * y,
    });
    const fire = (type: string, x: number, y: number, buttons: number) => {
      layer.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 31,
          pointerType: 'touch',
          isPrimary: true,
          button: 0,
          buttons,
          clientX: x,
          clientY: y,
        }),
      );
    };
    const start = point(0.2, 0.2);
    const end = point(0.6, 0.5);
    fire('pointerdown', start.x, start.y, 1);
    fire('pointermove', end.x, end.y, 1);
    fire('pointerup', end.x, end.y, 0);
  });
  await expect(dialog.locator('.region-status')).toHaveText('Bereich markiert');
  const resetArea = dialog.getByRole('button', { name: 'Bereich zurücksetzen', exact: true });
  await expect(resetArea).toBeVisible();
  await resetArea.click();
  await expect(dialog.locator('.region-status')).toHaveText('Gesamte Legende ausgewählt');
  await expect(dialog.locator('.region-readout')).toContainText(
    'Bereich: 0 % / 0 % · 100 % × 100 %',
  );
  await expect(resetArea).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Legende scannen', exact: true }).click();
  await expect(dialog.locator('.key-candidate-card.new')).toHaveCount(4, { timeout: 90_000 });
  await expect(reviewStep).toHaveAttribute('aria-current', 'step');
  await expect(dialog.locator('.review-panel')).toBeVisible();
  await expect(dialog.locator('.scan-panel')).toHaveCount(0);
  await expect(dialog.locator('.review-legend-panel')).toBeVisible();
  const reviewLegend = dialog.locator('#review-legend-preview');
  await expect(reviewLegend.locator('.image-stage img')).toBeVisible();
  await expect(reviewLegend.locator('.key-region-selection')).toHaveCount(1);
  const hideLegend = dialog.getByRole('button', { name: 'Legende ausblenden', exact: true });
  await expect(hideLegend).toHaveAttribute('aria-expanded', 'true');
  await hideLegend.click();
  await expect(reviewLegend).toHaveCount(0);
  const showLegend = dialog.getByRole('button', { name: 'Legende einblenden', exact: true });
  await expect(showLegend).toHaveAttribute('aria-expanded', 'false');
  await showLegend.click();
  const reviewImage = dialog.locator('#review-legend-preview .image-stage img');
  await expect(reviewImage).toBeVisible();
  const reviewWidth = await reviewImage.evaluate((element) =>
    Number.parseFloat((element as HTMLElement).style.width),
  );
  await dialog
    .locator('.review-legend-panel .zoom-controls')
    .getByRole('button', { name: 'Vergrößern', exact: true })
    .click();
  await expect(dialog.locator('.review-legend-panel .zoom-value')).toHaveText('150 %');
  const zoomedReviewImage = await reviewImage.evaluate((element) => ({
    width: Number.parseFloat((element as HTMLElement).style.width),
    transform: (element as HTMLElement).style.transform,
  }));
  expect(zoomedReviewImage.width).toBeGreaterThan(reviewWidth);
  expect(zoomedReviewImage.transform).toContain('scale(1)');
  await expect(reviewLegend.locator('.clip-bottom')).toBeVisible();
  await dialog
    .locator('.review-legend-panel .zoom-controls')
    .getByRole('button', { name: 'Ansicht', exact: true })
    .click();
  await expect(dialog.locator('.review-legend-panel .zoom-value')).toHaveText('100 %');
  await expect(reviewLegend.locator('.clip-bottom')).toBeHidden();
  const dialogBody = dialog.locator('.dialog-body');
  await dialogBody.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await dialogBody.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const bodyBox = await dialogBody.boundingBox();
  const legendBox = await dialog.locator('.review-legend-panel').boundingBox();
  expect(bodyBox).not.toBeNull();
  expect(legendBox).not.toBeNull();
  if (bodyBox && legendBox) {
    expect(legendBox.y).toBeGreaterThanOrEqual(bodyBox.y - 2);
    expect(legendBox.y).toBeLessThanOrEqual(bodyBox.y + 2);
    expect(legendBox.height).toBeLessThanOrEqual(300);
  }
  const footer = dialog.locator('.dialog-footer.compact');
  await expect(footer).toBeVisible();
  await expect(
    footer.getByRole('button', { name: 'Alle neuen übernehmen', exact: true }),
  ).toBeVisible();
  await expect(footer.getByRole('button', { name: 'Alle verwerfen', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Alle verwerfen', exact: true })).toHaveCount(1);
  expect(
    await dialog
      .locator('.dialog-body')
      .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
  ).toBe(true);

  await footer.getByRole('button', { name: 'Zurück zum Scannen', exact: true }).click();
  await expect(scanStep).toHaveAttribute('aria-current', 'step');
  await expect(dialog.locator('.scan-panel')).toBeVisible();

  await reviewStep.click();
  await dialog
    .locator('.key-candidate-card.new')
    .first()
    .getByRole('button', { name: 'Übernehmen', exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Schließen', exact: true }).last().click();
  const flossItem = page.locator('.floss-item').first();
  await flossItem.locator('details.floss-menu summary').click();
  await flossItem.getByRole('button', { name: /Icon von .* bearbeiten/ }).click();
  const iconDialog = page.locator('dialog.icon-editor-dialog');
  await expect(iconDialog).toBeVisible();
  await expect(iconDialog.locator('.compact-preview-shell .extracted-reference img')).toBeVisible();
  await expect(iconDialog.locator('.compact-preview-shell .extracted-reference')).toContainText(
    'Extrahiertes Icon',
  );
});

test('shows the existing floss list in the sidebar at iPad portrait width', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-IPadFloss');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  for (const number of ['310', '321', '333', '444', '555', '666', '777', '888']) {
    await page
      .locator('.add-form')
      .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
      .fill(number);
    await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  }
  await expect(page.locator('.floss-item')).toHaveCount(8);
  await page.evaluate(() => window.scrollTo(0, 0));
  const sidebar = page.locator('.floss-sidebar');
  const list = page.locator('.floss-list');
  const main = page.locator('.step-content');
  const addToggle = sidebar.getByRole('button', { name: 'Garn anlegen', exact: true });
  await expect(addToggle).toBeVisible();
  await expect(addToggle).toHaveAttribute('aria-expanded', 'true');
  const sidebarBox = await sidebar.boundingBox();
  const listBox = await list.boundingBox();
  const mainBox = await main.boundingBox();
  const addToggleBox = await addToggle.boundingBox();
  expect(sidebarBox).not.toBeNull();
  expect(listBox).not.toBeNull();
  expect(mainBox).not.toBeNull();
  expect(addToggleBox).not.toBeNull();
  if (!sidebarBox || !listBox || !mainBox || !addToggleBox) return;
  // On iPad portrait width the add-floss control stays at the top of the
  // sidebar above the floss list, matching the desktop order.
  expect(sidebarBox.x).toBeGreaterThanOrEqual(mainBox.x + mainBox.width);
  expect(addToggleBox.y).toBeGreaterThanOrEqual(sidebarBox.y);
  expect(addToggleBox.y).toBeLessThan(listBox.y);
  expect(listBox.height).toBeGreaterThan(200);
  expect(listBox.y).toBeGreaterThanOrEqual(sidebarBox.y);
  expect(addToggleBox.y).toBeLessThan(sidebarBox.y + sidebarBox.height / 2);
  const listMetrics = await list.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  expect(listMetrics.clientHeight).toBeGreaterThan(200);
  expect(listMetrics.scrollHeight).toBeGreaterThan(listMetrics.clientHeight);
  await addToggle.click();
  await expect(addToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(sidebar.locator('.add-form')).toHaveCount(0);
  const collapsedListBox = await list.boundingBox();
  expect(collapsedListBox).not.toBeNull();
  if (!collapsedListBox) return;
  expect(collapsedListBox.height).toBeGreaterThan(listBox.height);
  await expect(page.locator('.floss-item').first()).toContainText('310');
  await list.evaluate((element) => {
    element.scrollTop = 0;
  });

  const secondFloss = page.locator('.floss-item').nth(1).locator('.floss-select');
  const secondBox = await secondFloss.boundingBox();
  expect(secondBox).not.toBeNull();
  if (!secondBox) return;
  expect(secondBox.y + secondBox.height).toBeLessThan(1180);
  await touchTap(page, secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height / 2);
  await expect(page.locator('.floss-item').nth(1)).toHaveClass(/active/);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});

test('keeps all workflow steps visible without horizontal scrolling on iPad', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-IPadSteps');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.locator('.editor-header').waitFor();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();

  const nav = page.locator('.step-nav');
  const assertStepsFit = async () => {
    const metrics = await nav.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
    const navBox = await nav.boundingBox();
    const steps = page.locator('.step-button');
    const lastBox = await steps.last().boundingBox();
    expect(navBox).not.toBeNull();
    expect(lastBox).not.toBeNull();
    if (navBox && lastBox) {
      expect(lastBox.x + lastBox.width).toBeLessThanOrEqual(navBox.x + navBox.width + 1);
    }
  };

  await assertStepsFit();
  const stepBoxes = await page
    .locator('.step-button')
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));
  expect(stepBoxes.every((height) => height >= 43)).toBe(true);
  const headerBox = await page.locator('.editor-header').boundingBox();
  expect(headerBox).not.toBeNull();
  if (headerBox) expect(headerBox.height).toBeLessThan(130);

  await page.setViewportSize({ width: 744, height: 1133 });
  await assertStepsFit();
  const smallStepBoxes = await page
    .locator('.step-button')
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));
  expect(smallStepBoxes.every((height) => height >= 43)).toBe(true);
});

test('switches language and theme directly from touch dropdowns', async ({ page }) => {
  await page.goto('/');
  const menu = page.locator('.display-menu');
  const guide = page.getByRole('link', { name: 'Open user guide', exact: true });
  await expect(guide).toHaveAttribute('href', 'https://github.com/Miayl/cs-fairy/wiki/User');
  const guideBox = await guide.boundingBox();
  expect(guideBox?.width ?? 0).toBeGreaterThanOrEqual(43);
  expect(guideBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await expect(menu.locator('.display-menu-panel')).not.toBeVisible();
  await expect(menu.locator('summary')).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Display', exact: true })).toHaveCount(0);
  const triggers = menu.locator('.display-selector-button');
  await expect(triggers).toHaveCount(2);
  const languageTrigger = triggers.nth(0);
  const themeTrigger = triggers.nth(1);
  await expect(languageTrigger).toHaveAccessibleName('Language: English');
  await expect(themeTrigger).toHaveAccessibleName('Color scheme: Dark');
  await expect(languageTrigger).toHaveText('');
  await expect(themeTrigger).toHaveText('');
  await expect(languageTrigger.locator('svg')).toHaveCount(1);
  await expect(themeTrigger.locator('svg')).toHaveCount(1);
  await expect(themeTrigger.locator('svg[data-icon]')).toHaveAttribute('data-icon', 'moon');
  for (const trigger of [languageTrigger, themeTrigger]) {
    const box = await trigger.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(43);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43);
  }

  const viewportWidth = page.viewportSize()?.width ?? 0;
  const expectInViewport = async (locator: ReturnType<Page['locator']>) => {
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth + 1);
  };

  await languageTrigger.click();
  const language = menu.getByRole('group', { name: 'Language', exact: true });
  await expect(language).toBeVisible();
  await expect(menu.locator('#display-language-dropdown')).toBeVisible();
  await expect(menu.locator('#display-theme-dropdown')).toHaveCount(0);
  await expectInViewport(menu.locator('#display-language-dropdown'));
  const german = language.getByRole('button', { name: 'Deutsch', exact: true });
  const germanBox = await german.boundingBox();
  expect(germanBox?.width ?? 0).toBeGreaterThanOrEqual(43);
  expect(germanBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await german.click();
  await expect(language).not.toBeVisible();
  await expect(languageTrigger).toHaveAccessibleName('Sprache: Deutsch');
  await expect(themeTrigger).toHaveAccessibleName('Farbschema: Dunkel');
  await expect(
    page.getByRole('link', { name: 'Benutzerhandbuch öffnen', exact: true }),
  ).toHaveAttribute('href', 'https://github.com/Miayl/cs-fairy/wiki/User-de');

  await themeTrigger.click();
  const theme = menu.getByRole('group', { name: 'Farbschema', exact: true });
  await expect(theme).toBeVisible();
  await expect(menu.locator('#display-language-dropdown')).toHaveCount(0);
  await expectInViewport(menu.locator('#display-theme-dropdown'));
  const light = theme.getByRole('button', { name: 'Hell', exact: true });
  const lightBox = await light.boundingBox();
  expect(lightBox?.width ?? 0).toBeGreaterThanOrEqual(43);
  expect(lightBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await light.click();
  await expect(theme).not.toBeVisible();
  await expect(themeTrigger).toHaveAccessibleName('Farbschema: Hell');
  await expect(themeTrigger.locator('svg[data-icon]')).toHaveAttribute('data-icon', 'sun');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await themeTrigger.click();
  await expect(menu.getByRole('group', { name: 'Farbschema', exact: true })).toBeVisible();
  await page.locator('.projects-page h1').click();
  await expect(menu.getByRole('group', { name: 'Farbschema', exact: true })).not.toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});

test('keeps the compact display menu reachable after switching editor tabs on touch', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchDisplayTabs');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.locator('.editor-header').waitFor();

  const menu = page.locator('.editor-header .display-menu');
  const guide = page.locator('.editor-header a.guide-link');
  await expect(guide).toHaveAttribute(
    'href',
    'https://github.com/Miayl/cs-fairy/wiki/User-Images-de',
  );
  const guideBox = await guide.boundingBox();
  expect(guideBox?.width ?? 0).toBeGreaterThanOrEqual(43);
  expect(guideBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  const triggers = menu.locator('.display-selector-button');
  await expect(triggers).toHaveCount(2);
  const languageTrigger = triggers.nth(0);
  const themeTrigger = triggers.nth(1);
  await expect(languageTrigger).toHaveAccessibleName('Sprache: Deutsch');
  await expect(themeTrigger).toHaveAccessibleName('Farbschema: Dunkel');
  const viewportWidth = page.viewportSize()?.width ?? 0;
  const expectDropdownInViewport = async (selector: string) => {
    const panel = menu.locator(selector);
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth + 1);
  };
  await languageTrigger.click();
  await expect(menu.getByRole('group', { name: 'Sprache', exact: true })).toBeVisible();
  await expectDropdownInViewport('#display-language-dropdown');

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await expect(languageTrigger).toBeVisible();
  await expect(themeTrigger).toBeVisible();
  await expect(guide).toHaveAttribute(
    'href',
    'https://github.com/Miayl/cs-fairy/wiki/User-Grid-de',
  );
  await expect(menu.getByRole('group', { name: 'Sprache', exact: true })).not.toBeVisible();
  await languageTrigger.click();
  await expect(menu.getByRole('group', { name: 'Sprache', exact: true })).toBeVisible();
  await themeTrigger.click();
  await expect(menu.getByRole('group', { name: 'Farbschema', exact: true })).toBeVisible();
  await expect(menu.getByRole('group', { name: 'Sprache', exact: true })).not.toBeVisible();
  await expectDropdownInViewport('#display-theme-dropdown');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(languageTrigger).toBeVisible();
  await expect(themeTrigger).toBeVisible();
  await expect(guide).toHaveAttribute(
    'href',
    'https://github.com/Miayl/cs-fairy/wiki/User-Assignment-de',
  );
  await expect(menu.getByRole('group', { name: 'Farbschema', exact: true })).not.toBeVisible();
});

test('opens visible keyboard shortcut help and restores focus on touch', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchShortcuts');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.locator('.editor-header').waitFor();

  const helpButton = page.getByRole('button', {
    name: 'Tastaturkürzel anzeigen',
    exact: true,
  });
  await expect(helpButton).toBeVisible();
  const helpBox = await helpButton.boundingBox();
  expect(helpBox?.width ?? 0).toBeGreaterThanOrEqual(43);
  expect(helpBox?.height ?? 0).toBeGreaterThanOrEqual(43);

  await helpButton.click();
  const dialog = page.locator('dialog.shortcut-help-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Tastaturkürzel', exact: true })).toBeVisible();
  await expect(dialog).toContainText('Strg/⌘ + Z');
  await expect(dialog).toContainText('Pfeiltasten');
  const dialogBox = await dialog.boundingBox();
  expect(dialogBox).not.toBeNull();
  if (!dialogBox) return;
  expect(dialogBox.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox.width).toBeLessThanOrEqual(820);
  expect(dialogBox.height).toBeLessThanOrEqual(1180);

  const closeButton = dialog.getByRole('button', { name: 'Schließen', exact: true }).last();
  await expect(closeButton).toBeFocused();
  const closeBox = await closeButton.boundingBox();
  expect(closeBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await closeButton.click();
  await expect(dialog).not.toBeVisible();
  await expect(helpButton).toBeFocused();
});

test('collapses and restores the floss sidebar on iPad portrait', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchSidebar');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const sidebar = page.locator('.floss-sidebar');
  const collapse = page.getByRole('button', {
    name: 'Garn-Seitenleiste einklappen',
    exact: true,
  });
  const reopen = page.getByRole('button', {
    name: 'Garn-Seitenleiste einblenden',
    exact: true,
  });
  await expect(sidebar).toBeVisible();
  await expect(collapse).toBeVisible();
  const collapseBox = await collapse.boundingBox();
  expect(collapseBox?.height ?? 0).toBeGreaterThanOrEqual(43);

  await collapse.click();
  await expect(sidebar).toHaveCount(0);
  await expect(page.locator('.editor-body')).toHaveClass(/single-column/);
  const inlineReopen = page.getByRole('button', { name: 'Garne einblenden', exact: true });
  await expect(inlineReopen).toHaveCount(0);
  await expect(reopen).toBeVisible();
  const reopenBox = await reopen.boundingBox();
  expect(reopenBox?.width ?? 0).toBeGreaterThanOrEqual(43);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('cs-fairy.show-floss-sidebar')))
    .toBe('false');

  await reopen.click();
  await expect(sidebar).toBeVisible();
  await expect(collapse).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('cs-fairy.show-floss-sidebar')))
    .toBe('true');
});

test('offers floss actions in a touch menu and warns about assigned cells before removal', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchFlossMenu');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const gridImage = page.locator('.image-stage img');
  await expect(gridImage).toBeVisible();
  await gridImage.scrollIntoViewIfNeeded();
  const gridBox = await gridImage.boundingBox();
  expect(gridBox).not.toBeNull();
  if (!gridBox) return;
  for (const [nx, ny] of [
    [0.1, 0.125],
    [0.9, 0.125],
    [0.9, 0.875],
    [0.1, 0.875],
  ]) {
    await touchTap(page, gridBox.x + gridBox.width * nx, gridBox.y + gridBox.height * ny);
  }
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('310');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  const flossItem = page.locator('.floss-item').first();
  await expect(flossItem).toContainText('310');

  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await expect(assignmentImage).toBeVisible();
  const assignmentBox = await assignmentImage.boundingBox();
  expect(assignmentBox).not.toBeNull();
  if (!assignmentBox) return;
  await touchTap(
    page,
    assignmentBox.x + assignmentBox.width * (0.5 / 20),
    assignmentBox.y + assignmentBox.height * (0.5 / 15),
  );
  await expect(page.locator('.cell-assigned')).toHaveCount(1);
  const candidateDialog = page.locator('dialog.candidate-dialog');
  if (await candidateDialog.isVisible()) {
    await candidateDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  }
  await expect(flossItem.locator('.floss-assigned')).toContainText('1 Kästchen');

  const menu = flossItem.locator('details.floss-menu');
  const summary = menu.locator('summary');
  await expect(summary).toBeVisible();
  await expect(summary).toHaveAttribute('aria-label', 'Weitere Aktionen für Kreuz 310');
  const summaryBox = await summary.boundingBox();
  expect(summaryBox?.width ?? 0).toBeGreaterThanOrEqual(43);
  expect(summaryBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await summary.click();
  await expect(menu).toHaveAttribute('open', '');
  const menuButtons = menu.locator('.floss-menu-panel button');
  await expect(menuButtons).toHaveCount(3);
  for (let index = 0; index < 3; index += 1) {
    const box = await menuButtons.nth(index).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43);
  }
  await menu.getByRole('button', { name: 'Garn Kreuz 310 entfernen', exact: true }).click();
  const deleteDialog = page.locator('dialog.floss-delete-dialog');
  await expect(deleteDialog).toBeVisible();
  await expect(deleteDialog).toContainText('Dabei wird auch 1 zugeordnetes Kästchen entfernt.');
  const cancelButton = deleteDialog.getByRole('button', { name: 'Abbrechen', exact: true });
  await expect(cancelButton).toBeFocused();
  await cancelButton.click();
  await expect(page.locator('.floss-item')).toHaveCount(1);

  await menu.getByRole('button', { name: 'Garn Kreuz 310 entfernen', exact: true }).click();
  await deleteDialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.locator('.floss-item')).toHaveCount(0);
  await expect(page.locator('.floss-status')).toContainText('wurde gelöscht');
});

test('shows guided grid progress and phase tools on touch', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchGridGuide');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const progress = page.locator('.grid-corner-progress');
  await expect(progress).toContainText('Ecke 1 von 4');
  await expect(
    page.locator('.controls-panel').getByRole('group', { name: 'Bild und Rastergröße' }),
  ).toBeVisible();
  await expect(
    page.locator('.controls-panel').getByRole('group', { name: 'Raster zurücksetzen' }),
  ).toBeVisible();
  const columnsBox = await page.getByRole('spinbutton', { name: 'Spalten' }).boundingBox();
  const rowsBox = await page.getByRole('spinbutton', { name: 'Zeilen' }).boundingBox();
  expect(columnsBox).not.toBeNull();
  expect(rowsBox).not.toBeNull();
  if (!columnsBox || !rowsBox) return;
  expect(Math.abs(columnsBox.y - rowsBox.y)).toBeLessThanOrEqual(2);
  expect(rowsBox.x).toBeGreaterThan(columnsBox.x);

  const phases = page.getByRole('group', { name: 'Raster-Phasen' });
  const cornersPhase = phases.getByRole('button', { name: '1 Ecken setzen', exact: true });
  await expect(cornersPhase).toHaveAttribute('aria-pressed', 'true');
  const cornersPhaseBox = await cornersPhase.boundingBox();
  expect(cornersPhaseBox?.height ?? 0).toBeGreaterThanOrEqual(43);

  const cornersTool = page.getByRole('button', { name: 'Verschieben', exact: true });
  await expect(cornersTool).toBeVisible();
  await expect(cornersTool).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Wellenmodus', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Kreuzungen', exact: true })).toHaveCount(0);

  const gridImage = page.locator('.image-stage img');
  await expect(gridImage).toBeVisible();
  await gridImage.scrollIntoViewIfNeeded();
  const gridBox = await gridImage.boundingBox();
  expect(gridBox).not.toBeNull();
  if (!gridBox) return;
  for (const [nx, ny] of [
    [0.1, 0.125],
    [0.9, 0.125],
    [0.9, 0.875],
    [0.1, 0.875],
  ]) {
    await touchTap(page, gridBox.x + gridBox.width * nx, gridBox.y + gridBox.height * ny);
    if (nx === 0.1 && ny === 0.125) await expect(progress).toContainText('Ecke 2 von 4');
  }
  await expect(page.locator('.corner-marker')).toHaveCount(4);
  await expect(progress).toContainText('Alle 4 Ecken gesetzt');
  await expect(phases.getByRole('button', { name: '2 Dicke Linien', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const straightenButton = page
    .getByRole('group', { name: 'Bild begradigen' })
    .getByRole('button', { name: 'Begradigen', exact: true });
  await expect(straightenButton).toBeVisible();
  await expect(straightenButton).toBeEnabled();
  await expect(straightenButton).toHaveClass(/button-primary/);
  const straightenBox = await straightenButton.boundingBox();
  expect(straightenBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await expect(page.getByRole('button', { name: 'Verschieben', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.grid-suggestion')).toContainText('übernommen');

  await phases.getByRole('button', { name: '4 Wellenpunkte', exact: true }).click();
  const waveButton = page.getByRole('button', { name: 'Wellenmodus', exact: true });
  await expect(waveButton).toBeVisible();
  await expect(waveButton).toHaveAttribute('aria-pressed', 'true');
  await expect(waveButton.locator('svg[data-icon="waves"]')).toBeVisible();
  const waveBox = await waveButton.boundingBox();
  expect(waveBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await phases.getByRole('button', { name: '3 Kreuzungen', exact: true }).click();
  const intersectionButton = page.getByRole('button', { name: 'Verschieben', exact: true });
  await expect(intersectionButton).toBeVisible();
  await expect(intersectionButton).toHaveAttribute('aria-pressed', 'true');
  await expect(intersectionButton.locator('svg[data-icon="pencil"]')).toBeVisible();
  const intersectionBox = await intersectionButton.boundingBox();
  expect(intersectionBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  const touchIntersection = page.locator('.intersection-handle').first();
  await expect(touchIntersection).toBeVisible();
  await touchIntersection.scrollIntoViewIfNeeded();
  const touchIntersectionBox = await touchIntersection.boundingBox();
  expect(touchIntersectionBox).not.toBeNull();
  if (!touchIntersectionBox) return;
  await page.evaluate(() => {
    const state = window as typeof window & { __touchStarts?: boolean[] };
    state.__touchStarts = [];
    document.addEventListener(
      'touchstart',
      (event) => state.__touchStarts?.push(event.defaultPrevented),
      { capture: true },
    );
  });
  const touchX = touchIntersectionBox.x + touchIntersectionBox.width / 2;
  const touchY = touchIntersectionBox.y + touchIntersectionBox.height / 2;
  await touchTap(page, touchX, touchY);
  await touchTap(page, touchX, touchY);
  await expect(touchIntersection).toHaveClass(/selected/);
  await expect(page.locator('.corner-loupe')).toBeVisible();
  await page.waitForTimeout(200);
  await expect(page.locator('.corner-loupe')).toBeVisible();
  const touchStarts = await page.evaluate(
    () => (window as typeof window & { __touchStarts?: boolean[] }).__touchStarts ?? [],
  );
  expect(touchStarts).toEqual([false, true]);
  const movePrevention = await page.evaluate(() => {
    const handle = document.querySelector('.intersection-handle.selected');
    if (!handle) return null;
    const dispatchTouchMove = () => {
      const event = new Event('touchmove', { bubbles: true, cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const before = dispatchTouchMove();
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const pointerEvent = (type: string) =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 31,
        pointerType: 'touch',
        isPrimary: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: x,
        clientY: y,
      });
    handle.dispatchEvent(pointerEvent('pointerdown'));
    const during = dispatchTouchMove();
    window.dispatchEvent(pointerEvent('pointerup'));
    const after = dispatchTouchMove();
    return { before, during, after };
  });
  expect(movePrevention).toEqual({ before: false, during: true, after: false });
  await expect(page.getByRole('button', { name: 'Zurücksetzen', exact: true })).toHaveCount(0);
  await expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});

test('moves image cards from a touch menu and keeps primary actions visible', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchImageMenu');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles([gridChartFixture, chartFixture]);
  await expect(page.getByText('2 Bilder importiert.')).toBeVisible();

  const cards = page.locator('.image-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0).locator('h3')).toHaveText('chart-grid.svg');
  await expect(cards.nth(1).locator('h3')).toHaveText('chart.svg');
  const editButton = cards.nth(0).getByRole('button', { name: 'Bild bearbeiten', exact: true });
  await expect(editButton).toBeVisible();
  const editBox = await editButton.boundingBox();
  expect(editBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  const fullscreenButton = cards.nth(0).getByTitle('Vollbild');
  await expect(fullscreenButton).toBeVisible();
  const fullscreenBox = await fullscreenButton.boundingBox();
  expect(fullscreenBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await expect(
    page.getByRole('button', { name: 'chart.svg nach oben verschieben', exact: true }),
  ).toHaveCount(0);

  const secondCard = cards.nth(1);
  const menuSummary = secondCard.locator('details.image-more-menu summary');
  await expect(menuSummary).toHaveAttribute('aria-label', 'Weitere Aktionen für chart.svg');
  const menuSummaryBox = await menuSummary.boundingBox();
  expect(menuSummaryBox?.width ?? 0).toBeGreaterThanOrEqual(43);
  expect(menuSummaryBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await menuSummary.click();
  const moveUp = secondCard.getByRole('button', {
    name: 'chart.svg nach oben verschieben',
    exact: true,
  });
  await expect(moveUp).toBeVisible();
  const moveUpBox = await moveUp.boundingBox();
  expect(moveUpBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await expect(
    secondCard.getByRole('button', { name: 'chart.svg entfernen', exact: true }),
  ).toBeVisible();
  await moveUp.click();
  await expect(cards.nth(0).locator('h3')).toHaveText('chart.svg');
  await expect(cards.nth(1).locator('h3')).toHaveText('chart-grid.svg');
});

test('shows a single floating undo/redo pair on touch devices', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchHistory');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();

  const headerHistoryButtons = page.locator('.step-nav-row .history-controls .history-button');
  await expect(headerHistoryButtons).toHaveCount(2);
  await expect(headerHistoryButtons.first()).toBeHidden();
  await expect(headerHistoryButtons.last()).toBeHidden();

  const floatingControls = page.locator('.touch-history-controls');
  await expect(floatingControls).toBeVisible();
  await expect(floatingControls).toHaveCSS('position', 'fixed');
  await expect(floatingControls).toHaveAttribute('role', 'group');
  await expect(floatingControls).toHaveAttribute('aria-label', 'Rückgängig und Wiederholen');

  const undoButton = page.getByRole('button', { name: 'Rückgängig', exact: true });
  const redoButton = page.getByRole('button', { name: 'Wiederholen', exact: true });
  await expect(undoButton).toHaveCount(1);
  await expect(redoButton).toHaveCount(1);
  const undoBox = await undoButton.boundingBox();
  const redoBox = await redoButton.boundingBox();
  expect(undoBox).not.toBeNull();
  expect(redoBox).not.toBeNull();
  if (undoBox && redoBox) {
    expect(undoBox.width).toBeGreaterThanOrEqual(43);
    expect(undoBox.height).toBeGreaterThanOrEqual(43);
    expect(redoBox.width).toBeGreaterThanOrEqual(43);
    expect(redoBox.height).toBeGreaterThanOrEqual(43);
  }
  await expect(redoButton).toBeDisabled();

  const meta = page.locator('.image-card .image-meta');
  const initialMeta = await meta.innerText();
  await page.getByRole('button', { name: /nach rechts drehen/ }).click();
  await expect(meta).not.toHaveText(initialMeta);
  await expect(undoButton).toBeEnabled();
  await undoButton.click();
  await expect(meta).toHaveText(initialMeta);
  await expect(redoButton).toBeEnabled();
  await redoButton.click();
  await expect(meta).not.toHaveText(initialMeta);
  await expect(redoButton).toBeDisabled();
});

test('keeps editor toolbars sticky and hints collapsible on touch', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchToolbars');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  expect(
    await page.locator('.controls-panel').evaluate((element) => getComputedStyle(element).position),
  ).toBe('sticky');

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  expect(
    await page
      .locator('.assignment-toolbar')
      .evaluate((element) => getComputedStyle(element).position),
  ).toBe('sticky');
  await expect(page.locator('.assignment-toolbar .assignment-legend')).toBeVisible();
  await expect(page.locator('.assignment-hint')).not.toBeVisible();
  await page.locator('.assignment-toolbar .toolbar-help summary').click();
  await expect(page.locator('.assignment-hint')).toBeVisible();

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  expect(
    await page
      .locator('.marking-toolbar')
      .evaluate((element) => getComputedStyle(element).position),
  ).toBe('sticky');
  await expect(page.locator('.marking-active-floss')).toBeVisible();
  await expect(page.locator('.marking-hint')).not.toBeVisible();
  await page.locator('.marking-toolbar .toolbar-help summary').click();
  await expect(page.locator('.marking-hint')).toBeVisible();
});

test('keeps the image viewport below the sticky toolbar at iPad browser heights', async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 950 });
  await page.goto('/');
  await page.getByLabel('Project name', { exact: true }).fill('E2E-TouchStickyBounds');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 image imported.')).toBeVisible();

  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  const gridImage = page.locator('.image-stage img');
  await expect(gridImage).toBeVisible();
  await gridImage.scrollIntoViewIfNeeded();
  const gridBox = await gridImage.boundingBox();
  expect(gridBox).not.toBeNull();
  if (!gridBox) return;
  for (const [nx, ny] of [
    [0.1, 0.125],
    [0.9, 0.125],
    [0.9, 0.875],
    [0.1, 0.875],
  ]) {
    await touchTap(page, gridBox.x + gridBox.width * nx, gridBox.y + gridBox.height * ny);
  }
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  for (const [step, toolbarSelector] of [
    ['Assignment', '.assignment-toolbar'],
    ['Marking', '.marking-toolbar'],
  ] as const) {
    await page.getByRole('button', { name: step, exact: true }).click();
    await expect(page.locator('.chart-overlay-viewer .image-viewport')).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const toolbar = document.querySelector('.assignment-toolbar, .marking-toolbar');
          const viewport = document.querySelector('.chart-overlay-viewer .image-viewport');
          if (!toolbar || !viewport) return Number.NEGATIVE_INFINITY;
          return Math.round(
            viewport.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom,
          );
        }),
      )
      .toBeGreaterThanOrEqual(0);
    expect(
      await page.locator(toolbarSelector).evaluate((element) => getComputedStyle(element).position),
    ).toBe('sticky');
  }
});

test('resets remove mode when switching active floss on touch', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 950 });
  await page.goto('/');
  await page.getByLabel('Project name', { exact: true }).fill('E2E-TouchRemoveMode');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 image imported.')).toBeVisible();

  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  const gridImage = page.locator('.image-stage img');
  await expect(gridImage).toBeVisible();
  await gridImage.scrollIntoViewIfNeeded();
  const gridBox = await gridImage.boundingBox();
  expect(gridBox).not.toBeNull();
  if (!gridBox) return;
  for (const [nx, ny] of [
    [0.1, 0.125],
    [0.9, 0.125],
    [0.9, 0.875],
    [0.1, 0.875],
  ]) {
    await touchTap(page, gridBox.x + gridBox.width * nx, gridBox.y + gridBox.height * ny);
  }

  await page.getByRole('button', { name: 'Assignment', exact: true }).click();
  const addForm = page.locator('.add-form');
  await addForm.getByRole('textbox', { name: 'Number (optional)', exact: true }).fill('111');
  await addForm.getByRole('button', { name: 'Add floss', exact: true }).click();
  await addForm.getByRole('textbox', { name: 'Number (optional)', exact: true }).fill('222');
  await addForm.getByRole('button', { name: 'Add floss', exact: true }).click();

  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  const candidateDialog = page.locator('dialog.candidate-dialog');
  const flossItems = page.locator('.floss-item');
  const removeButton = page
    .locator('.assignment-controls')
    .getByRole('button', { name: 'Remove assignment', exact: true });
  const tapCell = async (row: number, column: number) => {
    await assignmentImage.scrollIntoViewIfNeeded();
    const box = await assignmentImage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await touchTap(
      page,
      box.x + box.width * ((column + 0.5) / 20),
      box.y + box.height * ((row + 0.5) / 15),
    );
  };
  const closeCandidates = async () => {
    await expect(candidateDialog).toBeVisible();
    await candidateDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(candidateDialog).not.toBeVisible();
  };

  await expect(flossItems.nth(1)).toHaveClass(/active/);
  await tapCell(0, 0);
  await closeCandidates();
  await tapCell(0, 1);
  await closeCandidates();

  await flossItems.nth(0).locator('.floss-select').click();
  await expect(flossItems.nth(0)).toHaveClass(/active/);
  await tapCell(1, 0);
  await closeCandidates();

  await flossItems.nth(1).locator('.floss-select').click();
  await expect(flossItems.nth(1)).toHaveClass(/active/);
  await removeButton.click();
  await expect(removeButton).toHaveAttribute('aria-pressed', 'true');

  await flossItems.nth(0).locator('.floss-select').click();
  await expect(flossItems.nth(0)).toHaveClass(/active/);
  await expect(removeButton).toHaveAttribute('aria-pressed', 'false');
  await expect(removeButton).toBeEnabled();

  await tapCell(2, 0);
  await expect(page.locator('.cell-assigned')).toHaveCount(2);
  await expect(page.locator('.cell-assigned-other')).toHaveCount(2);
});

test('keeps the assignment viewport stable when switching active flosses on touch', async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 950 });
  await page.goto('/');
  await page.getByLabel('Project name', { exact: true }).fill('E2E-TouchFlossSwitch');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 image imported.')).toBeVisible();

  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  const gridImage = page.locator('.image-stage img');
  await expect(gridImage).toBeVisible();
  await gridImage.scrollIntoViewIfNeeded();
  const gridBox = await gridImage.boundingBox();
  expect(gridBox).not.toBeNull();
  if (!gridBox) return;
  for (const [nx, ny] of [
    [0.1, 0.125],
    [0.9, 0.125],
    [0.9, 0.875],
    [0.1, 0.875],
  ]) {
    await touchTap(page, gridBox.x + gridBox.width * nx, gridBox.y + gridBox.height * ny);
  }

  await page.getByRole('button', { name: 'Assignment', exact: true }).click();
  await expect(page.locator('.assignment-viewer .image-viewport')).toBeVisible();
  const addForm = page.locator('.add-form');
  await addForm.getByRole('textbox', { name: 'Number (optional)', exact: true }).fill('111');
  await addForm.getByRole('button', { name: 'Add floss', exact: true }).click();
  await addForm.getByRole('textbox', { name: 'Number (optional)', exact: true }).fill('222');
  await addForm.getByRole('button', { name: 'Add floss', exact: true }).click();

  const assignmentImage = page.locator('.assignment-viewer .image-stage img');
  await assignmentImage.scrollIntoViewIfNeeded();
  const imageBox = await assignmentImage.boundingBox();
  expect(imageBox).not.toBeNull();
  if (!imageBox) return;
  await touchTap(
    page,
    imageBox.x + imageBox.width * (0.5 / 20),
    imageBox.y + imageBox.height * (0.5 / 15),
  );
  const candidateDialog = page.locator('dialog.candidate-dialog');
  if (await candidateDialog.isVisible()) {
    await candidateDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  }

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const readLayout = () =>
    page.evaluate(() => {
      const toolbar = document.querySelector('.assignment-toolbar');
      const viewport = document.querySelector('.assignment-viewer .image-viewport');
      const image = document.querySelector('.assignment-viewer .image-stage img');
      if (!toolbar || !viewport || !image) return null;
      const toolbarRect = toolbar.getBoundingClientRect();
      const viewportRect = viewport.getBoundingClientRect();
      const imageRect = image.getBoundingClientRect();
      return {
        scrollY: Math.round(window.scrollY),
        toolbarHeight: Math.round(toolbarRect.height),
        viewportTop: Math.round(viewportRect.top),
        viewportHeight: Math.round(viewportRect.height),
        imageWidth: Math.round(imageRect.width),
        imageHeight: Math.round(imageRect.height),
      };
    });
  await expect.poll(readLayout).not.toBeNull();
  const baseline = await readLayout();
  expect(baseline).not.toBeNull();

  const flossItems = page.locator('.floss-item');
  await flossItems.nth(0).locator('.floss-select').click();
  await expect(flossItems.nth(0)).toHaveClass(/active/);
  await expect.poll(readLayout).toEqual(baseline);

  await flossItems.nth(1).locator('.floss-select').click();
  await expect(flossItems.nth(1)).toHaveClass(/active/);
  await expect.poll(readLayout).toEqual(baseline);

  await flossItems.nth(0).locator('.floss-select').click();
  await expect(flossItems.nth(0)).toHaveClass(/active/);
  await expect.poll(readLayout).toEqual(baseline);

  await flossItems.nth(1).locator('.floss-select').click();
  await expect(flossItems.nth(1)).toHaveClass(/active/);
  await page
    .locator('.assignment-candidates-row')
    .getByRole('button', { name: 'Review candidates', exact: true })
    .click();
  await expect(candidateDialog).toBeVisible();
  await candidateDialog.getByRole('button', { name: 'Dismiss all', exact: true }).click();
  await expect(page.locator('.candidate-empty-message')).toHaveText('No candidates found.');
  await expect.poll(readLayout).toEqual(baseline);
});

test('switches the active floss from the sticky touch toolbar', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchFlossPicker');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles(gridChartFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();

  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  const gridImage = page.locator('.image-stage img');
  await expect(gridImage).toBeVisible();
  await gridImage.scrollIntoViewIfNeeded();
  const gridBox = await gridImage.boundingBox();
  expect(gridBox).not.toBeNull();
  if (!gridBox) return;
  for (const [nx, ny] of [
    [0.1, 0.125],
    [0.9, 0.125],
    [0.9, 0.875],
    [0.1, 0.875],
  ]) {
    await touchTap(page, gridBox.x + gridBox.width * nx, gridBox.y + gridBox.height * ny);
  }
  await expect(page.locator('.corner-marker')).toHaveCount(4);

  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  const addForm = page.locator('.add-form');
  await addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('111');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await addForm.getByRole('textbox', { name: 'Nummer (optional)', exact: true }).fill('222');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect(page.locator('.assignment-active')).toContainText('222');

  const pickerTrigger = page.locator('.assignment-toolbar .active-floss-picker button');
  await expect(pickerTrigger).toBeVisible();
  await pickerTrigger.click();
  const pickerDialog = page.getByRole('dialog', { name: 'Garn wechseln', exact: true });
  await expect(pickerDialog).toBeVisible();
  await expect(pickerDialog.getByRole('searchbox')).toHaveAttribute(
    'placeholder',
    'Nummer, Stichart oder Symbolname',
  );
  await expect(pickerDialog.locator('.picker-item').first()).toContainText('Kein Symbol');
  await expect(pickerDialog.locator('.picker-item').first()).not.toContainText('Anchor');
  await pickerDialog.getByRole('searchbox').fill('111');
  await pickerDialog.getByRole('button', { name: /111/ }).click();
  await expect(pickerDialog).not.toBeVisible();
  await expect(page.locator('.assignment-active')).toContainText('111');
  const assignmentStatusRow = page.locator('.assignment-toolbar .assignment-status-row');
  const assignmentCountBox = await assignmentStatusRow.locator('.unassigned-count').boundingBox();
  const assignmentActiveBox = await assignmentStatusRow.locator('.assignment-active').boundingBox();
  const assignmentBadgeBox = await assignmentStatusRow.locator('.active-floss-badge').boundingBox();
  const assignmentPickerBox = await assignmentStatusRow
    .locator('.active-floss-picker button')
    .boundingBox();
  expect(assignmentCountBox).not.toBeNull();
  expect(assignmentActiveBox).not.toBeNull();
  expect(assignmentBadgeBox).not.toBeNull();
  expect(assignmentPickerBox).not.toBeNull();
  if (assignmentCountBox && assignmentActiveBox && assignmentBadgeBox && assignmentPickerBox) {
    expect(assignmentActiveBox.y).toBeGreaterThanOrEqual(
      assignmentCountBox.y + assignmentCountBox.height - 1,
    );
    expect(
      Math.abs(
        assignmentBadgeBox.y +
          assignmentBadgeBox.height / 2 -
          (assignmentPickerBox.y + assignmentPickerBox.height / 2),
      ),
    ).toBeLessThan(16);
  }

  await page.getByRole('button', { name: 'Markieren', exact: true }).click();
  await expect(page.locator('.marking-active-floss')).toContainText('111');
  const markingStatusRow = page.locator('.marking-toolbar .marking-status-row');
  const markingCountBox = await markingStatusRow.locator('.marking-count').boundingBox();
  const markingActiveBox = await markingStatusRow.locator('.marking-active').boundingBox();
  const markingBadgeBox = await markingStatusRow.locator('.active-floss-badge').boundingBox();
  const markingPickerBox = await markingStatusRow
    .locator('.active-floss-picker button')
    .boundingBox();
  expect(markingCountBox).not.toBeNull();
  expect(markingActiveBox).not.toBeNull();
  expect(markingBadgeBox).not.toBeNull();
  expect(markingPickerBox).not.toBeNull();
  if (markingCountBox && markingActiveBox && markingBadgeBox && markingPickerBox) {
    expect(markingActiveBox.y).toBeGreaterThanOrEqual(
      markingCountBox.y + markingCountBox.height - 1,
    );
    expect(
      Math.abs(
        markingBadgeBox.y +
          markingBadgeBox.height / 2 -
          (markingPickerBox.y + markingPickerBox.height / 2),
      ),
    ).toBeLessThan(16);
  }
  await page.locator('.marking-toolbar .active-floss-picker button').click();
  const markingPicker = page.getByRole('dialog', { name: 'Garn wechseln', exact: true });
  await markingPicker.getByRole('searchbox').fill('222');
  await markingPicker.getByRole('button', { name: /222/ }).click();
  await expect(page.locator('.marking-active-floss')).toContainText('222');
});

test('shows a touch save toast while saving and removes it when done', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchSaveToast');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.locator('.editor-header').waitFor();
  await page.evaluate(() => {
    const records: Array<{ status: string | null; display: string; height: number }> = [];
    (window as unknown as { __saveToastRecords: typeof records }).__saveToastRecords = records;
    const observer = new MutationObserver(() => {
      const toast = document.querySelector('.touch-save-toast');
      if (!(toast instanceof HTMLElement)) return;
      const rect = toast.getBoundingClientRect();
      const entry = {
        status: toast.getAttribute('data-status'),
        display: getComputedStyle(toast).display,
        height: rect.height,
      };
      if (
        !records.some(
          (existing) => existing.status === entry.status && existing.display === entry.display,
        )
      ) {
        records.push(entry);
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-status'],
    });
  });
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('310');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __saveToastRecords: Array<{ status: string | null; display: string; height: number }>;
            }
          ).__saveToastRecords.length,
      ),
    )
    .toBeGreaterThan(0);
  const records = await page.evaluate(
    () =>
      (
        window as unknown as {
          __saveToastRecords: Array<{ status: string | null; display: string; height: number }>;
        }
      ).__saveToastRecords,
  );
  expect(
    records.some(
      (record) => record.status === 'saving' && record.display !== 'none' && record.height > 0,
    ),
  ).toBe(true);
  await expect(page.locator('.touch-save-toast')).toHaveCount(0);
});

test('organizes the icon editor into touch tabs with a compact preview and fixed footer', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchIconTabs');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await page
    .locator('.add-form')
    .getByRole('textbox', { name: 'Nummer (optional)', exact: true })
    .fill('310');
  await page.getByRole('button', { name: 'Garn hinzufügen', exact: true }).click();
  const flossItem = page.locator('.floss-item');
  await flossItem.locator('details.floss-menu summary').click();
  await flossItem
    .getByRole('button', { name: 'Icon von Kreuz 310 bearbeiten', exact: true })
    .click();

  const dialog = page.locator('dialog.icon-editor-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.compact-preview-shell .icon-preview-frame')).toBeVisible();
  await expect(dialog.locator('.editor-choice-hint')).toContainText('Entweder Farbe oder Symbol');
  const tabs = dialog.getByRole('tablist', { name: 'Bereiche der Icon-Bearbeitung' });
  const colorTab = tabs.getByRole('tab', { name: 'Farbe', exact: true });
  const symbolsTab = tabs.getByRole('tab', { name: /Symbole/ });
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  await expect(colorTab).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.locator('.color-panel')).toBeVisible();
  await expect(dialog.locator('.suggestions-panel')).toHaveCount(0);
  await expect(dialog.locator('.overview-panel')).toHaveCount(0);
  const dialogBox = await dialog.boundingBox();
  expect(dialogBox).not.toBeNull();
  if (!dialogBox) return;
  expect(dialogBox.width).toBeLessThanOrEqual(820);
  expect(dialogBox.height).toBeLessThanOrEqual(1180);
  const footer = dialog.locator('.dialog-footer');
  await expect(footer).toBeVisible();
  const footerBox = await footer.boundingBox();
  expect(footerBox).not.toBeNull();
  if (footerBox)
    expect(footerBox.y + footerBox.height).toBeLessThanOrEqual(dialogBox.y + dialogBox.height + 1);

  await dialog.getByRole('button', { name: 'Farbe Rot', exact: true }).click();
  await expect(dialog.locator('.icon-preview-color')).toHaveCSS(
    'background-color',
    'rgb(211, 47, 47)',
  );
  await symbolsTab.click();
  await expect(dialog.locator('.symbols-tab-panel')).toBeVisible();
  await expect(dialog.locator('.suggestions-panel')).toBeVisible();
  await expect(dialog.locator('.overview-panel')).toBeVisible();
  await expect(dialog.locator('.color-panel')).toHaveCount(0);
  await dialog.getByLabel('Suche', { exact: true }).fill('★');
  await expect(dialog.locator('.symbol-tile')).toHaveCount(1);
  await dialog.locator('.symbol-tile').click();
  await expect(dialog.locator('.icon-preview-vector')).toHaveAttribute('data-symbol-id', 'u2605');
  await expect(dialog.locator('.icon-preview-color')).toHaveCount(0);
  expect(
    await dialog.locator('.dialog-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);

  await footer.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.floss-item .floss-vector-icon')).toHaveAttribute(
    'data-symbol-id',
    'u2605',
  );
});

test('shows export preflight summary and keeps export actions in a sticky bar', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchExportBar');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles([chartFixture, gridChartFixture]);
  await expect(page.getByText('2 Bilder importiert.')).toBeVisible();

  await page.getByRole('button', { name: 'Exportieren', exact: true }).click();
  const preflight = page.locator('.export-preflight');
  await expect(preflight).toBeVisible();
  await expect(preflight).toContainText('2 Stickvorlagen');
  await expect(preflight).toContainText('2 ohne vollständiges Raster');
  await expect(preflight).toContainText('PDF nicht verfügbar');
  await expect(preflight).toContainText('XSD benötigt mindestens eine Zuordnung');

  const bar = page.locator('.export-action-bar');
  await expect(bar).toBeVisible();
  expect(await bar.evaluate((element) => getComputedStyle(element).position)).toBe('sticky');
  await expect(bar.getByRole('button', { name: 'PDF exportieren', exact: true })).toHaveCount(1);
  await expect(bar.getByRole('button', { name: 'XSD exportieren', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'PDF exportieren', exact: true })).toHaveCount(1);
  const pdfBox = await bar
    .getByRole('button', { name: 'PDF exportieren', exact: true })
    .boundingBox();
  expect(pdfBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});

test('opens projects from the card and deletes with a custom dialog', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchDelete');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  const card = page.locator('.project-card');
  await expect(card).toHaveCount(1);
  const cardBox = await card.boundingBox();
  expect(cardBox).not.toBeNull();
  if (!cardBox) return;
  await touchTap(page, cardBox.x + 15, cardBox.y + 15);
  await expect(page.getByRole('heading', { name: 'E2E-TouchDelete' })).toBeVisible();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();

  await page.getByRole('button', { name: 'Projekt E2E-TouchDelete löschen', exact: true }).click();
  const deleteDialog = page.locator('dialog.delete-dialog');
  await expect(deleteDialog).toBeVisible();
  await expect(deleteDialog.locator('.modal-header')).toBeVisible();
  await expect(deleteDialog.locator('.modal-body')).toBeVisible();
  await expect(deleteDialog.locator('.modal-footer')).toBeVisible();
  await expect(deleteDialog).toContainText('Papierkorb');
  const cancelDelete = deleteDialog.getByRole('button', { name: 'Abbrechen', exact: true });
  await expect(cancelDelete).toBeFocused();
  const cancelBox = await cancelDelete.boundingBox();
  expect(cancelBox?.height ?? 0).toBeGreaterThanOrEqual(43);
  await cancelDelete.click();
  await expect(deleteDialog).not.toBeVisible();
  await expect(card).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Projekt E2E-TouchDelete löschen', exact: true }),
  ).toBeFocused();

  await page.getByRole('button', { name: 'Projekt E2E-TouchDelete löschen', exact: true }).click();
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(card).toHaveCount(0);
  await expect(page.locator('section.trash-section')).toContainText('E2E-TouchDelete');
  await expect(page.locator('.status-message')).toContainText('Papierkorb');
  await expect(page.locator('.status-message')).toHaveAttribute('aria-live', 'polite');
});

test('fits the XSD layout dialog on iPad and keeps actions reachable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cs-fairy.language', 'de'));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('E2E-TouchLayout');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  const imageInput = page.locator('input[type="file"][accept*="image"]');
  await imageInput.waitFor({ state: 'attached' });
  await imageInput.setInputFiles([gridChartFixture, chartFixture]);
  await expect(page.getByText('2 Bilder importiert.')).toBeVisible();
  const layoutPreview = page.locator('.xsd-layout-preview');
  await expect(layoutPreview).toBeVisible();
  await expect(layoutPreview.locator('.xsd-preview-cell.occupied')).toHaveCount(2);

  await page.getByRole('button', { name: 'Layout ändern', exact: true }).click();
  const dialog = page.locator('dialog.xsd-layout-dialog');
  await expect(dialog).toBeVisible();
  const dialogBox = await dialog.boundingBox();
  expect(dialogBox).not.toBeNull();
  if (!dialogBox) return;
  expect(dialogBox.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox.width).toBeLessThanOrEqual(820);
  expect(dialogBox.height).toBeLessThanOrEqual(1180);
  expect(
    await dialog
      .locator('.xsd-layout-board')
      .evaluate((element) => getComputedStyle(element).overflow),
  ).toBe('auto');

  const footerButtons = dialog.locator('.xsd-layout-dialog-footer .button');
  await expect(footerButtons).toHaveCount(2);
  for (const index of [0, 1]) {
    const button = footerButtons.nth(index);
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(200);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(1180);
  }
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).not.toBeVisible();
});
