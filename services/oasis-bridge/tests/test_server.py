import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from oasis_bridge.server import build_health_payload, build_smoke_payload, inspect_oasis_import


class OasisBridgeTests(unittest.TestCase):
    def test_import_inspection_falls_back_to_oasis_module(self) -> None:
        def fake_find_spec(name: str):
            if name == "camel_oasis":
                return None
            if name == "oasis":
                return object()
            raise AssertionError(f"unexpected module lookup: {name}")

        with patch("importlib.util.find_spec", side_effect=fake_find_spec), \
             patch("importlib.metadata.version", return_value="0.2.5"), \
             patch("oasis_bridge.server.importlib.import_module", side_effect=AssertionError("health should not import oasis")):
            state = inspect_oasis_import()

        self.assertTrue(state.available)
        self.assertEqual(state.module_name, "oasis")
        self.assertEqual(state.version, "0.2.5")

    def test_health_payload_includes_import_state(self) -> None:
        payload = build_health_payload()
        self.assertEqual(payload["service"], "oasis-bridge")
        self.assertIn(payload["status"], {"ready", "degraded"})
        self.assertIn("import", payload)
        self.assertIn("available", payload["import"])

    def test_smoke_payload_reuses_import_state(self) -> None:
        payload = build_smoke_payload()
        self.assertEqual(payload["smoke"], "import-check")
        self.assertIn("import", payload)

    def test_import_inspection_reports_failure_or_success(self) -> None:
        state = inspect_oasis_import()
        self.assertIn(state.module_name, {"camel_oasis", "oasis"})
        self.assertIsInstance(state.available, bool)


if __name__ == "__main__":
    unittest.main()
