#!/usr/bin/env python3
"""Re-trace an edited black/white symbol canvas into the normalized 64 viewBox.

The review page renders the current vector symbol to a 64-scaled square canvas,
lets the user erase bulges or draw lines, and sends the edited PNG here. The
path coordinates are kept in the same viewBox frame as the canvas.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image

from symbol_trace_common import VIEW_SIZE, trace_mask_with_potrace, transform_path_to_view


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

    try:
        _, raw_path, (translate_x, translate_y, scale_x, scale_y) = trace_mask_with_potrace(
            mask,
            turdsize=8,
            alphamax=1.0,
            opttolerance=1.0,
        )
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 1

    scale_to_view_x = VIEW_SIZE / width
    scale_to_view_y = VIEW_SIZE / height
    normalized_path = transform_path_to_view(
        raw_path,
        (
            scale_x * scale_to_view_x,
            0,
            0,
            scale_y * scale_to_view_y,
            translate_x * scale_to_view_x,
            translate_y * scale_to_view_y,
        ),
    )
    if not normalized_path:
        print('Leerer Vektorpfad.', file=sys.stderr)
        return 1
    print(normalized_path)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
