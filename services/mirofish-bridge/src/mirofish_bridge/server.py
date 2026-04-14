from __future__ import annotations

import hashlib
import json
import os
import platform
from dataclasses import dataclass
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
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
class MiroFishState:
    home: Path
    exists: bool
    has_manifest: bool
    checksum: str | None
    artifact_hint: str


def _fingerprint_paths(home: Path) -> str | None:
    if not home.exists():
        return None
    candidates: list[str] = []
    for name in ("README.md", "package.json", "pyproject.toml", "src", "backend", "frontend"):
        path = home / name
        if path.exists():
            candidates.append(str(path.relative_to(home)))
    if not candidates:
        return None
    return hashlib.sha256("\n".join(sorted(candidates)).encode("utf-8")).hexdigest()


def inspect_mirofish_home(home: str | Path | None = None) -> MiroFishState:
    resolved = Path(home or os.environ.get("AGENTIC_MIROFISH_HOME", "vendor/MiroFish")).expanduser()
    has_manifest = any((resolved / name).exists() for name in ("package.json", "pyproject.toml", "README.md"))
    checksum = _fingerprint_paths(resolved)
    artifact_hint = "checkout-metadata" if resolved.exists() else "missing-checkout"
    return MiroFishState(
        home=resolved,
        exists=resolved.exists(),
        has_manifest=has_manifest,
        checksum=checksum,
        artifact_hint=artifact_hint,
    )


def build_health_payload(home: str | Path | None = None) -> dict[str, Any]:
    state = inspect_mirofish_home(home)
    return {
        "service": "mirofish-bridge",
        "status": "ready" if state.exists and state.has_manifest else "degraded",
        "timestamp": _utc_now(),
        "python": platform.python_version(),
        "home": str(state.home),
        "checkout": {
            "exists": state.exists,
            "has_manifest": state.has_manifest,
            "checksum": state.checksum,
            "artifact_hint": state.artifact_hint,
        },
    }


def build_smoke_payload(home: str | Path | None = None, artifact_dir: str | Path | None = None) -> dict[str, Any]:
    state = inspect_mirofish_home(home)
    artifact_root = Path(artifact_dir or ".agentic/mirofish-artifacts")
    artifact_root.mkdir(parents=True, exist_ok=True)
    artifact_path = artifact_root / f"smoke-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}.json"
    payload = {
        "service": "mirofish-bridge",
        "status": "ready" if state.exists and state.has_manifest else "degraded",
        "timestamp": _utc_now(),
        "home": str(state.home),
        "checkout": {
            "exists": state.exists,
            "has_manifest": state.has_manifest,
            "checksum": state.checksum,
            "artifact_hint": state.artifact_hint,
        },
        "smoke": {
            "artifact_path": str(artifact_path),
            "artifact_kind": "checkout-metadata",
        },
    }
    artifact_path.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    payload["smoke"]["artifact_created"] = artifact_path.exists()
    return payload


class MiroFishBridgeHandler(BaseHTTPRequestHandler):
    server_version = "agentic-mirofish-bridge/0.1"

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
    return ThreadingHTTPServer((host, port), MiroFishBridgeHandler)


def run_server(host: str, port: int) -> None:
    server = create_server(host, port)
    try:
        server.serve_forever()
    finally:
        server.server_close()
