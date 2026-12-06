"""Module entrypoint for `python -m f1strat.eval`."""

from __future__ import annotations

import sys

from f1strat.eval.cli import main

if __name__ == "__main__":
    sys.exit(main())
