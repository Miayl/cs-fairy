import { copyFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetRoot = path.join(projectRoot, 'public', 'ocr');
const workerSource = path.join(
  projectRoot,
  'node_modules',
  'tesseract.js',
  'dist',
  'worker.min.js',
);
const coreSourceDir = path.join(projectRoot, 'node_modules', 'tesseract.js-core');
const langSource = path.join(
  projectRoot,
  'node_modules',
  '@tesseract.js-data',
  'eng',
  '4.0.0_best_int',
  'eng.traineddata.gz',
);

const files = [
  [workerSource, path.join(targetRoot, 'worker.min.js')],
  [
    path.join(coreSourceDir, 'tesseract-core-relaxedsimd-lstm.wasm.js'),
    path.join(targetRoot, 'core', 'tesseract-core-relaxedsimd-lstm.wasm.js'),
  ],
  [
    path.join(coreSourceDir, 'tesseract-core-simd-lstm.wasm.js'),
    path.join(targetRoot, 'core', 'tesseract-core-simd-lstm.wasm.js'),
  ],
  [
    path.join(coreSourceDir, 'tesseract-core-lstm.wasm.js'),
    path.join(targetRoot, 'core', 'tesseract-core-lstm.wasm.js'),
  ],
  [langSource, path.join(targetRoot, 'eng.traineddata.gz')],
];

async function copyIfChanged(source, target) {
  await mkdir(path.dirname(target), { recursive: true });
  try {
    const [sourceStat, targetStat] = await Promise.all([stat(source), stat(target)]);
    if (sourceStat.size === targetStat.size && sourceStat.mtimeMs <= targetStat.mtimeMs) {
      return;
    }
  } catch {
    // Target does not exist yet or cannot be inspected; copy it below.
  }
  await copyFile(source, target);
}

for (const [source, target] of files) {
  await copyIfChanged(source, target);
}
