import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const baseUrl = process.env.BASE_URL ?? 'http://localhost:5173';
const webdriverPort = Number(process.env.GECKO_PORT ?? 4456);
const webdriverBase = `http://127.0.0.1:${webdriverPort}`;
const projectName = 'Waterfox-E2E';
const fixturePath = fileURLToPath(new URL('./fixtures/chart.svg', import.meta.url));
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

const browserCandidates = [
  process.env.WATERFOX_BINARY,
  process.env.FIREFOX_BINARY,
  '/opt/waterfox/waterfox',
  '/usr/bin/waterfox',
  '/usr/bin/firefox',
].filter(Boolean);
const browserBinary = browserCandidates.find((candidate) => existsSync(candidate));
const geckodriverBinary = process.env.GECKODRIVER ?? 'geckodriver';

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function waitFor(check, { timeout = 15_000, interval = 200, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError}` : ''}`);
}

async function isServerUp() {
  try {
    const response = await fetch(baseUrl);
    return response.ok;
  } catch {
    return false;
  }
}

async function webdriver(method, path, body) {
  const response = await fetch(`${webdriverBase}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok) {
    throw new Error(`${method} ${path} failed (${response.status}): ${text}`);
  }
  return data.value;
}

async function main() {
  if (!browserBinary) {
    throw new Error(
      'No Waterfox/Firefox binary found. Set WATERFOX_BINARY or FIREFOX_BINARY to the browser binary.',
    );
  }

  let devServer;
  let geckodriver;
  let sessionId;

  const execute = (script) =>
    webdriver('POST', `/session/${sessionId}/execute/sync`, {
      script,
      args: [],
    });

  const executeAsync = (script) =>
    webdriver('POST', `/session/${sessionId}/execute/async`, {
      script,
      args: [],
    });

  const find = (using, value) =>
    webdriver('POST', `/session/${sessionId}/element`, { using, value }).then(
      (element) => Object.values(element)[0],
    );

  const click = (element) =>
    webdriver('POST', `/session/${sessionId}/element/${element}/click`, {});

  const sendKeys = (element, text) =>
    webdriver('POST', `/session/${sessionId}/element/${element}/value`, {
      text,
      value: [...text],
    });

  const getRect = (element) => webdriver('GET', `/session/${sessionId}/element/${element}/rect`);

  const mouseClick = (x, y) =>
    webdriver('POST', `/session/${sessionId}/actions`, {
      actions: [
        {
          type: 'pointer',
          id: 'mouse',
          parameters: { pointerType: 'mouse' },
          actions: [
            {
              type: 'pointerMove',
              duration: 0,
              x: Math.round(x),
              y: Math.round(y),
              origin: 'viewport',
            },
            { type: 'pointerDown', button: 0 },
            { type: 'pointerUp', button: 0 },
          ],
        },
      ],
    });

  const bodyText = () => execute('return document.body.innerText');

  try {
    if (!(await isServerUp())) {
      devServer = spawn(
        process.platform === 'win32' ? 'yarn.cmd' : 'yarn',
        ['dev', '--host', 'localhost', '--port', '5173'],
        {
          cwd: repoRoot,
          stdio: 'ignore',
        },
      );
      await waitFor(isServerUp, { timeout: 60_000, label: 'dev server' });
    }

    geckodriver = spawn(
      geckodriverBinary,
      ['--port', String(webdriverPort), '--binary', browserBinary],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let geckodriverLog = '';
    geckodriver.stdout.on('data', (chunk) => {
      geckodriverLog += chunk;
    });
    geckodriver.stderr.on('data', (chunk) => {
      geckodriverLog += chunk;
    });

    await waitFor(
      async () => {
        try {
          const status = await webdriver('GET', '/status');
          return status.ready;
        } catch {
          if (geckodriver.exitCode !== null) {
            throw new Error(`geckodriver exited early:\n${geckodriverLog}`);
          }
          return false;
        }
      },
      { label: 'geckodriver' },
    );

    const created = await webdriver('POST', '/session', {
      capabilities: {
        alwaysMatch: {
          browserName: 'firefox',
          acceptInsecureCerts: true,
          'moz:firefoxOptions': {
            args: ['-headless'],
          },
        },
      },
    });
    sessionId = created.sessionId;
    console.log(`Waterfox/Firefox version ${created.capabilities?.browserVersion ?? 'unknown'}`);

    await webdriver('POST', `/session/${sessionId}/window/rect`, {
      width: 1400,
      height: 1100,
      x: 0,
      y: 0,
    });
    await webdriver('POST', `/session/${sessionId}/url`, { url: baseUrl });
    await execute("localStorage.setItem('cs-fairy.language', 'de'); return true;");
    await webdriver('POST', `/session/${sessionId}/refresh`, {});

    await waitFor(async () => (await bodyText()).includes('Projekte'), { label: 'project list' });
    await sendKeys(await find('css selector', '#project-name'), projectName);
    await click(await find('css selector', '.create-form button[type="submit"]'));
    await waitFor(async () => (await bodyText()).includes('Dateien auswählen'), {
      label: 'editor view',
    });
    await sendKeys(await find('css selector', 'input[type="file"]'), fixturePath);
    await waitFor(async () => (await bodyText()).includes('1 Bild importiert.'), {
      label: 'image import',
    });

    await click(await find('xpath', "//button[normalize-space()='Raster']"));
    await waitFor(
      async () =>
        execute(
          "const image = document.querySelector('.image-stage img'); return Boolean(image && image.complete && image.naturalWidth > 0 && document.querySelector('.grid-overlay'));",
        ),
      { label: 'gridding image' },
    );
    await sleep(300);

    const imageRect = await getRect(await find('css selector', '.image-stage img'));
    const points = [
      [0.2, 0.25],
      [0.8, 0.28],
      [0.78, 0.75],
      [0.22, 0.72],
    ];

    for (const [nx, ny] of points) {
      await mouseClick(imageRect.x + imageRect.width * nx, imageRect.y + imageRect.height * ny);
      await sleep(150);
    }

    const result = await execute(`
      return {
        markers: document.querySelectorAll('.corner-marker').length,
        hint: document.querySelector('.canvas-hint')?.textContent?.trim(),
        sidebarHidden: !document.querySelector('.floss-sidebar'),
      };
    `);

    if (result.markers !== 4) {
      throw new Error(`Expected 4 corner markers, got ${JSON.stringify(result)}`);
    }

    const stored = await executeAsync(`
      const done = arguments[arguments.length - 1];
      const request = indexedDB.open('cs-fairy');
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction('projects', 'readonly');
        const getAll = transaction.objectStore('projects').getAll();
        getAll.onsuccess = () => {
          const project = getAll.result.find((entry) => entry.name === '${projectName}');
          database.close();
          done({
            hasGrids: Array.isArray(project?.grids),
            cornerCount: Object.keys(project?.grids?.[0]?.corners ?? {}).length,
          });
        };
      };
    `);

    if (!stored?.hasGrids || stored.cornerCount !== 4) {
      throw new Error(`Unexpected stored grid state: ${JSON.stringify(stored)}`);
    }

    console.log('Waterfox E2E passed:', JSON.stringify({ ...result, stored }));
  } catch (error) {
    if (sessionId) {
      try {
        const screenshot = await webdriver('GET', `/session/${sessionId}/screenshot`);
        mkdirSync(`${repoRoot}test-results`, { recursive: true });
        writeFileSync(
          `${repoRoot}test-results/waterfox-failure.png`,
          Buffer.from(screenshot, 'base64'),
        );
        console.error('Page text:', (await bodyText()).slice(0, 2000));
      } catch (debugError) {
        console.error('Failed to collect failure debug output:', debugError);
      }
    }
    throw error;
  } finally {
    if (sessionId) {
      await webdriver('DELETE', `/session/${sessionId}`).catch(() => {});
    }
    if (geckodriver) {
      geckodriver.kill('SIGTERM');
    }
    if (devServer) {
      devServer.kill('SIGTERM');
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
