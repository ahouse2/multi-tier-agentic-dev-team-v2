from __future__ import annotations

import importlib
import json
import platform
from dataclasses import dataclass
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json_response(handler: BaseHTTPRequestHandler, status: HTTPStatus, payload: dict[str, Any]) -> None:
    body = json.dumps(payload, indent=2, sort_keys=True).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


@dataclass(frozen=True)
class OasisImportState:
    available: bool
    module_name: str
    version: str | None
    error: str | None


def inspect_oasis_import() -> OasisImportState:
    last_error: str | None = None
    for module_name in ("camel_oasis", "oasis"):
        try:
            spec = importlib.util.find_spec(module_name)
        except Exception as exc:
            last_error = f"{exc.__class__.__name__}: {exc}"
            continue

        if spec is None:
            continue

        version = None
        try:
            version = importlib.metadata.version("camel-oasis")
        except Exception:
            version = None

        return OasisImportState(True, module_name, version, None)

    return OasisImportState(False, "camel_oasis", None, last_error)


def build_health_payload() -> dict[str, Any]:
    state = inspect_oasis_import()
    return {
        "service": "oasis-bridge",
        "status": "ready" if state.available else "degraded",
        "timestamp": _utc_now(),
        "python": platform.python_version(),
        "import": {
            "module": state.module_name,
            "available": state.available,
            "version": state.version,
            "error": state.error,
        },
    }


def build_smoke_payload() -> dict[str, Any]:
    health = build_health_payload()
    return {
        "service": "oasis-bridge",
        "status": health["status"],
        "timestamp": _utc_now(),
        "smoke": "import-check",
        "import": health["import"],
    }


class OasisBridgeHandler(BaseHTTPRequestHandler):
    server_version = "agentic-oasis-bridge/0.1"

    def do_GET(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        if path == "/health":
            _json_response(self, HTTPStatus.OK, build_health_payload())
            return
        if path == "/smoke":
            _json_response(self, HTTPStatus.OK, build_smoke_payload())
            return
        _json_response(self, HTTPStatus.NOT_FOUND, {"error": "not_found", "path": self.path})

    def log_message(self, format: str, *args: object) -> None:  # noqa: A003
        return


def create_server(host: str, port: int) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), OasisBridgeHandler)


def run_server(host: str, port: int) -> None:
    server = create_server(host, port)
    try:
        server.serve_forever()
    finally:
        server.server_close()
