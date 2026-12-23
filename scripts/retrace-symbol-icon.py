#!/usr/bin/env python3
"""Re-trace an edited black/white symbol canvas into the normalized 64 viewBox.

The review page renders the current vector symbol to a 64-scaled square canvas,
lets the user erase bulges or draw lines, and sends the edited PNG here. The
path coordinates are kept in the same viewBox frame as the canvas.
"""

from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

VIEW_SIZE = 64.0


def fmt(value: float) -> str:
    rounded = round(value, 2)
    if abs(rounded) < 0.005:
        return '0'
    return f'{rounded:.2f}'.rstrip('0').rstrip('.')


def main() -> int:
    if len(sys.argv) != 2:
        print('Usage: retrace-symbol-icon.py edited.png', file=sys.stderr)
        return 2
    source_path = Path(sys.argv[1])
    gray = Image.open(source_path).convert('L')
    width, height = gray.size
    if width < 8 or height < 8:
        print('Bearbeitete Zeichenfläche ist zu klein.', file=sys.stderr)
        return 1
    pixels = np.asarray(gray, dtype=np.uint8)
    mask = pixels < 128
    if not mask.any() or mask.all():
        print('Keine schwarze Symbolform vorhanden.', file=sys.stderr)
        return 1

    bitmap = np.where(mask, 0, 255).astype(np.uint8)
    with tempfile.TemporaryDirectory() as temp_dir:
        temp_path = Path(temp_dir)
        bitmap_path = temp_path / 'edited.bmp'
        svg_path = temp_path / 'edited.svg'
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
                '8',
                '-a',
                '1.0',
                '-O',
                '1.0',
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
        print('potrace-Ausgabe konnte nicht gelesen werden.', file=sys.stderr)
        return 1
    raw_path = path_match.group(1)
    translate_x, translate_y, scale_x, scale_y = (
        float(value) for value in transform_match.groups()
    )
    scale_to_view_x = VIEW_SIZE / width
    scale_to_view_y = VIEW_SIZE / height
    pen = SVGPathPen(None, ntos=fmt, precision=2)
    parse_path(
        raw_path,
        TransformPen(
            pen,
            (
                scale_x * scale_to_view_x,
                0,
                0,
                scale_y * scale_to_view_y,
                translate_x * scale_to_view_x,
                translate_y * scale_to_view_y,
            ),
        ),
    )
    normalized_path = pen.getCommands()
    if not normalized_path:
        print('Leerer Vektorpfad.', file=sys.stderr)
        return 1
    print(normalized_path)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
