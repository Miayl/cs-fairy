#!/usr/bin/env python3
"""Vectorize extracted raster symbol icons into review candidates.

Usage:
  python3 scripts/vectorize-symbol-icons.py ICON_OR_DIR [MORE_INPUTS...] \
      [--output .symbol-review] [--category "Eigene Symbole"]

The script accepts PNG/JPG/BMP/WEBP icon crops or the JSON export produced by
the floss sidebar ("Extrahierte Icons exportieren"). It cleans the paper
background, traces each outline with potrace, normalizes it into the 64x64
symbol viewBox and writes a local review state (review.json plus SVG previews).
Review and accept/reject the candidates with `yarn symbols:review`.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

IMAGE_EXTENSIONS = {'.png', '.jpg', '.jpeg', '.bmp', '.webp'}
VIEW_SIZE = 64.0


def fmt(value: float) -> str:
    rounded = round(value, 2)
    if abs(rounded) < 0.005:
        return '0'
    return f'{rounded:.2f}'.rstrip('0').rstrip('.')


def load_grayscale(source: Path | bytes) -> Image.Image:
    image = Image.open(io.BytesIO(source)) if isinstance(source, bytes) else Image.open(source)
    if image.mode in ('RGBA', 'LA') or 'transparency' in image.info:
        rgba = image.convert('RGBA')
        background = Image.new('RGBA', rgba.size, (255, 255, 255, 255))
        background.alpha_composite(rgba)
        return background.convert('L')
    return image.convert('L')


def estimate_threshold(darkness: np.ndarray) -> float:
    peak = float(darkness.max())
    if peak <= 0:
        return 1.0
    # Ignore dark ink outliers when estimating the paper/cell background.
    background_samples = darkness[darkness < 0.5]
    background = float(np.median(background_samples)) if background_samples.size else 0.0
    return background + max(0.2, (peak - background) * 0.55)


def remove_small_components(mask: np.ndarray) -> np.ndarray:
    height, width = mask.shape
    foreground_count = int(mask.sum())
    if foreground_count == 0:
        return mask
    visited = np.zeros(mask.shape, dtype=bool)
    components: list[list[tuple[int, int]]] = []
    for y in range(height):
        for x in range(width):
            if not mask[y, x] or visited[y, x]:
                continue
            stack = [(y, x)]
            visited[y, x] = True
            component: list[tuple[int, int]] = []
            while stack:
                current_y, current_x = stack.pop()
                component.append((current_y, current_x))
                for delta_y in (-1, 0, 1):
                    for delta_x in (-1, 0, 1):
                        next_y = current_y + delta_y
                        next_x = current_x + delta_x
                        if (
                            0 <= next_y < height
                            and 0 <= next_x < width
                            and mask[next_y, next_x]
                            and not visited[next_y, next_x]
                        ):
                            visited[next_y, next_x] = True
                            stack.append((next_y, next_x))
            components.append(component)
    if not components:
        return mask
    largest_area = max(len(component) for component in components)
    # Paper-texture flecks are tiny compared with the main glyph; keep
    # intentional dots (e.g. punctuation) which are a larger fraction.
    min_area = max(6, int(largest_area * 0.035), int(foreground_count * 0.003))
    cleaned = np.zeros(mask.shape, dtype=bool)
    for component in components:
        if len(component) < min_area:
            continue
        for pixel_y, pixel_x in component:
            cleaned[pixel_y, pixel_x] = True
    return cleaned


def smooth_mask(mask: np.ndarray) -> np.ndarray:
    image = Image.fromarray(np.where(mask, 255, 0).astype(np.uint8), 'L')
    # Median removes single-pixel waviness; closing/opening rounds notches and
    # small bumps while preserving intentional dots and stroke thickness.
    image = image.filter(ImageFilter.MedianFilter(5))
    image = (
        image.filter(ImageFilter.MaxFilter(5))
        .filter(ImageFilter.MinFilter(5))
        .filter(ImageFilter.MinFilter(5))
        .filter(ImageFilter.MaxFilter(5))
    )
    return np.asarray(image) > 127


def trace_icon(source_data: bytes, max_extent: float) -> tuple[str, str]:
    gray = load_grayscale(source_data)
    source = np.asarray(gray, dtype=float) / 255.0
    threshold = estimate_threshold(1.0 - source)

    long_side = max(gray.size)
    upscale = 256.0 / long_side
    width = max(1, round(gray.size[0] * upscale))
    height = max(1, round(gray.size[1] * upscale))
    enlarged = gray.resize((width, height), Image.Resampling.LANCZOS)
    enlarged = enlarged.filter(ImageFilter.GaussianBlur(radius=1.6))
    darkness = 1.0 - np.asarray(enlarged, dtype=float) / 255.0
    mask = remove_small_components(darkness > threshold)
    if not mask.any():
        raise ValueError('Keine dunkle Symbolform erkannt.')
    mask = remove_small_components(smooth_mask(mask))
    if not mask.any():
        raise ValueError('Keine dunkle Symbolform erkannt.')

    ys, xs = np.where(mask)
    min_x, max_x = int(xs.min()), int(xs.max())
    min_y, max_y = int(ys.min()), int(ys.max())

    bitmap = np.where(mask, 0, 255).astype(np.uint8)
    with tempfile.TemporaryDirectory() as temp_dir:
        temp_path = Path(temp_dir)
        bitmap_path = temp_path / 'icon.bmp'
        svg_path = temp_path / 'icon.svg'
        Image.fromarray(bitmap, mode='L').convert('1').save(bitmap_path)
        subprocess.run(
            [
                'potrace',
                str(bitmap_path),
                '-s',
                '--flat',
                '-o',
                str(svg_path),
                '-t',
                '24',
                '-a',
                '1.34',
                '-O',
                '1.5',
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        svg = svg_path.read_text()

    path_match = re.search(r'<path[^>]*\sd="([^"]+)"', svg, re.S)
    transform_match = re.search(
        r'transform="translate\(([-0-9.]+),([-0-9.]+)\)\s*scale\(([-0-9.]+),([-0-9.]+)\)"',
        svg,
    )
    if not path_match or not transform_match:
        raise ValueError('potrace-Ausgabe konnte nicht gelesen werden.')
    raw_path = path_match.group(1)
    translate_x, translate_y, scale_x, scale_y = (float(value) for value in transform_match.groups())

    glyph_width = max_x - min_x + 1
    glyph_height = max_y - min_y + 1
    center_x = (min_x + max_x + 1) / 2.0
    center_y = (min_y + max_y + 1) / 2.0
    target_scale = max_extent / max(glyph_width, glyph_height)
    # potrace path coordinates are transformed into image pixels by
    # translate(tx, ty) scale(sx, sy), then normalized into the 64 viewBox.
    final_x = scale_x * target_scale
    final_y = scale_y * target_scale
    offset_x = VIEW_SIZE / 2.0 + (translate_x - center_x) * target_scale
    offset_y = VIEW_SIZE / 2.0 + (translate_y - center_y) * target_scale
    pen = SVGPathPen(None, ntos=fmt, precision=2)
    parse_path(raw_path, TransformPen(pen, (final_x, 0, 0, final_y, offset_x, offset_y)))
    normalized_path = pen.getCommands()
    if not normalized_path:
        raise ValueError('Leerer Vektorpfad.')
    return normalized_path, svg


def decode_data_url(data_url: str) -> bytes:
    match = re.match(r'^data:image/[a-zA-Z0-9.+-]+;base64,(.+)$', data_url, re.S)
    if not match:
        raise ValueError('Ungültige Bild-Data-URL.')
    return base64.b64decode(match.group(1))


def collect_sources(inputs: list[str], output_dir: Path) -> list[dict]:
    sources: list[dict] = []
    resolved_output = output_dir.resolve()
    for raw in inputs:
        path = Path(raw)
        if path.is_dir():
            for candidate in sorted(path.rglob('*')):
                if not candidate.is_file() or candidate.suffix.lower() not in IMAGE_EXTENSIONS:
                    continue
                if resolved_output in candidate.resolve().parents:
                    continue
                try:
                    data = candidate.read_bytes()
                except OSError as error:
                    print(f'Warnung: {candidate} konnte nicht gelesen werden: {error}')
                    continue
                sources.append(
                    {
                        'name': re.sub(r'[-_]+', ' ', candidate.stem).strip() or candidate.name,
                        'sourceFile': str(candidate),
                        'data': data,
                    }
                )
        elif path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS:
            try:
                data = path.read_bytes()
            except OSError as error:
                print(f'Warnung: {path} konnte nicht gelesen werden: {error}')
                continue
            sources.append(
                {
                    'name': re.sub(r'[-_]+', ' ', path.stem).strip() or path.name,
                    'sourceFile': str(path),
                    'data': data,
                }
            )
        elif path.is_file() and path.suffix.lower() == '.json':
            try:
                payload = json.loads(path.read_text())
            except (json.JSONDecodeError, OSError) as error:
                print(f'Warnung: {path} konnte nicht als JSON gelesen werden: {error}')
                continue
            icons = payload.get('icons') if isinstance(payload, dict) else payload
            if not isinstance(icons, list):
                print(f'Warnung: {path} enthält keine Icon-Liste.')
                continue
            for index, icon in enumerate(icons):
                if not isinstance(icon, dict):
                    continue
                data_url = icon.get('dataUrl')
                if not isinstance(data_url, str):
                    continue
                try:
                    data = decode_data_url(data_url)
                except (ValueError, base64.binascii.Error) as error:
                    print(f'Warnung: Icon {index} in {path}: {error}')
                    continue
                floss_id = icon.get('flossId')
                label = icon.get('name')
                if not isinstance(label, str) or not label.strip():
                    label = str(floss_id or f'Icon {index + 1}')
                sources.append(
                    {
                        'name': label.strip(),
                        'sourceFile': f'floss:{floss_id}' if floss_id else f'{path.name}#{index + 1}',
                        'data': data,
                    }
                )
        else:
            print(f'Warnung: {raw} ist keine unterstützte Eingabe.')
    return sources

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs', nargs='+', help='Icon-Dateien oder Ordner mit Icon-Ausschnitten')
    parser.add_argument('--output', default='.symbol-review', help='Review-Ordner')
    parser.add_argument('--category', default='Eigene Symbole', help='Kategorie für neue Vorschläge')
    parser.add_argument('--max-extent', type=float, default=46.0, help='Maximale Symbolgröße in der 64er-ViewBox')
    args = parser.parse_args()

    if shutil.which('potrace') is None:
        raise SystemExit('potrace wurde nicht gefunden. Bitte installieren und erneut ausführen.')

    output_dir = Path(args.output)
    svg_dir = output_dir / 'svg'
    svg_dir.mkdir(parents=True, exist_ok=True)
    review_path = output_dir / 'review.json'
    existing: dict[str, dict] = {}
    if review_path.exists():
        try:
            for entry in json.loads(review_path.read_text()):
                if isinstance(entry, dict) and isinstance(entry.get('id'), str):
                    existing[entry['id']] = entry
        except (json.JSONDecodeError, OSError):
            existing = {}

    sources = collect_sources(args.inputs, output_dir)
    if not sources:
        raise SystemExit('Keine passenden Icon-Quellen gefunden.')

    created = 0
    skipped = 0
    failed = 0
    seen_ids: set[str] = set()
    for source in sources:
        data = source['data']
        candidate_id = f'x-{hashlib.sha256(data).hexdigest()[:8]}'
        if candidate_id in seen_ids:
            skipped += 1
            continue
        seen_ids.add(candidate_id)
        try:
            normalized_path, raw_svg = trace_icon(data, args.max_extent)
            preview_svg = (
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
                '<rect width="64" height="64" fill="#ffffff"/>'
                f'<path d="{normalized_path}" fill="#111111" fill-rule="evenodd"/>'
                '</svg>\n'
            )
            (svg_dir / f'{candidate_id}.svg').write_text(preview_svg)
            previous = existing.get(candidate_id)
            if previous is not None:
                retained = {**previous}
                retained.pop('originalPath', None)
                existing[candidate_id] = {
                    **retained,
                    'path': normalized_path,
                    'sourceFile': source['sourceFile'],
                    'rawSvg': raw_svg,
                }
            else:
                existing[candidate_id] = {
                    'id': candidate_id,
                    'name': source['name'],
                    'category': args.category,
                    'path': normalized_path,
                    'sourceFile': source['sourceFile'],
                    'status': 'pending',
                    'rawSvg': raw_svg,
                }
            created += 1
        except Exception as error:  # noqa: BLE001 - report and continue with other icons
            failed += 1
            print(f'Fehler bei {source["sourceFile"]}: {error}')

    # Keep the review file compact; rawSvg is only written separately for inspection.
    review_entries = []
    for entry in existing.values():
        compact = {key: value for key, value in entry.items() if key != 'rawSvg'}
        review_entries.append(compact)
        raw_svg = entry.get('rawSvg')
        if isinstance(raw_svg, str):
            (svg_dir / f"{entry['id']}-potrace.svg").write_text(raw_svg)
    review_path.write_text(json.dumps(review_entries, indent=2, ensure_ascii=False) + '\n')
    print(f'{created} Vektor-Kandidaten erzeugt, {failed} fehlgeschlagen, {skipped} Duplikate übersprungen.')
    print(f'Review-Datei: {review_path}')
    print('Nächster Schritt: yarn symbols:review')
    return 0 if created > 0 else 1


if __name__ == '__main__':
    raise SystemExit(main())
