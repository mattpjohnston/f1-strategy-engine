"""CLI entrypoint for running the f1strat FastAPI + WebSocket replay server."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import uvicorn

from f1strat.server.app import DEFAULT_DATA_DIR, DEFAULT_WEB_DIR, create_app


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run the live f1strat causal replay server.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765)")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=DEFAULT_DATA_DIR,
        help="Path to cached OpenF1 race directories.",
    )
    parser.add_argument(
        "--web-dir",
        type=Path,
        default=DEFAULT_WEB_DIR,
        help="Path to static web frontend directory.",
    )
    args = parser.parse_args(argv)
    app = create_app(data_dir=args.data_dir, web_dir=args.web_dir)
    uvicorn.run(app, host=args.host, port=args.port)
    return 0


if __name__ == "__main__":
    sys.exit(main())
