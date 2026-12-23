"""Shared Potrace and SVG path helpers for the local symbol vectorizers."""

from __future__ import annotations

import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from PIL import Image

VIEW_SIZE = 64.0


def fmt(value: float) -> str:
    rounded = round(value, 2)
    if abs(rounded) < 0.005:
        return '0'
    return f'{rounded:.2f}'.rstrip('0').rstrip('.')


def trace_mask_with_potrace(
    mask: np.ndarray,
    *,
    turdsize: int,
    alphamax: float,
    opttolerance: float,
) -> tuple[str, str, tuple[float, float, float, float]]:
    """Trace a boolean foreground mask and return SVG, raw path and transform."""
    bitmap = np.where(mask, 0, 255).astype(np.uint8)
    with tempfile.TemporaryDirectory() as temp_dir:
        temp_path = Path(temp_dir)
        bitmap_path = temp_path / 'symbol.bmp'
        svg_path = temp_path / 'symbol.svg'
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
                str(turdsize),
                '-a',
                str(alphamax),
                '-O',
                str(opttolerance),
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
    translate_x, translate_y, scale_x, scale_y = (
        float(value) for value in transform_match.groups()
    )
    return svg, path_match.group(1), (translate_x, translate_y, scale_x, scale_y)


def transform_path_to_view(
    raw_path: str,
    matrix: tuple[float, float, float, float, float, float],
) -> str:
    pen = SVGPathPen(None, ntos=fmt, precision=2)
    parse_path(raw_path, TransformPen(pen, matrix))
    return pen.getCommands()
