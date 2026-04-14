import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from mirofish_bridge.server import build_health_payload, build_smoke_payload, inspect_mirofish_home


class MiroFishBridgeTests(unittest.TestCase):
    def test_health_payload_reports_checkout_state(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            (home / "README.md").write_text("hello\n", encoding="utf-8")
            payload = build_health_payload(home)
            self.assertEqual(payload["service"], "mirofish-bridge")
            self.assertEqual(payload["status"], "ready")
            self.assertTrue(payload["checkout"]["exists"])
            self.assertTrue(payload["checkout"]["has_manifest"])

    def test_smoke_payload_creates_artifact(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            (home / "package.json").write_text("{\"name\":\"mirofish\"}\n", encoding="utf-8")
            artifact_dir = home / "artifacts"
            payload = build_smoke_payload(home, artifact_dir)
            artifact_path = Path(payload["smoke"]["artifact_path"])
            self.assertTrue(artifact_path.exists())
            self.assertEqual(payload["smoke"]["artifact_kind"], "checkout-metadata")

    def test_inspection_handles_missing_checkout(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp) / "missing"
            state = inspect_mirofish_home(home)
            self.assertFalse(state.exists)
            self.assertEqual(state.artifact_hint, "missing-checkout")


if __name__ == "__main__":
    unittest.main()
