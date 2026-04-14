from __future__ import annotations

import argparse
import os

from .server import run_server


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the MiroFish bridge service.")
    parser.add_argument("--host", default=os.environ.get("AGENTIC_MIROFISH_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("AGENTIC_MIROFISH_PORT", "8782")))
    args = parser.parse_args()
    run_server(args.host, args.port)


if __name__ == "__main__":
    main()
