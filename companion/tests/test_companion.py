"""
Automated unit tests for the JEE JARVIS Local Desktop Companion.
"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from companion.config import has_shell_injection_risk, is_path_confined
from companion.jarvis_companion import dispatch_request, resolve_cors_origin, verify_bearer_token
from companion.ocr_engine import extract_text_from_base64
from companion.pc_control import (
    copy_confined_file,
    create_confined_folder,
    list_running_apps,
    move_confined_file,
    open_approved_app,
    open_approved_website,
    open_confined_file,
    perform_input_action,
    rename_confined_path,
    scan_confined_projects,
)
from companion.scheduler_service import CompanionSchedulerService


class CompanionSecurityAndFunctionalTests(unittest.TestCase):
    def test_bearer_token_validation(self) -> None:
        self.assertTrue(verify_bearer_token("Bearer secret-token-123", "secret-token-123"))
        self.assertFalse(verify_bearer_token("Bearer wrong-token", "secret-token-123"))
        self.assertFalse(verify_bearer_token(None, "secret-token-123"))
        self.assertFalse(verify_bearer_token("Basic abc", "secret-token-123"))

    def test_cors_origin_allowlist(self) -> None:
        self.assertEqual(resolve_cors_origin("https://jeejarvis.ai.studio"), "https://jeejarvis.ai.studio")
        self.assertEqual(resolve_cors_origin("http://localhost:3000"), "http://localhost:3000")
        self.assertIsNone(resolve_cors_origin("https://evil-attacker.example.com"))

    def test_shell_injection_rejected(self) -> None:
        self.assertTrue(has_shell_injection_risk("chrome; rm -rf /"))
        self.assertTrue(has_shell_injection_risk("$(whoami)"))
        self.assertFalse(has_shell_injection_risk("chrome"))

        blocked_app = open_approved_app("chrome && calc")
        self.assertFalse(blocked_app["ok"])
        self.assertEqual(blocked_app["status"], "blocked")

        unapproved_app = open_approved_app("format")
        self.assertFalse(unapproved_app["ok"])
        self.assertEqual(unapproved_app["status"], "blocked")

        bad_shortcut = perform_input_action("keyboard_shortcut", shortcut="alt+f4; rm -rf")
        self.assertFalse(bad_shortcut["ok"])
        self.assertEqual(bad_shortcut["status"], "blocked")

    def test_website_allowlist(self) -> None:
        blocked = open_approved_website("https://evil.example.org/phish")
        self.assertFalse(blocked["ok"])
        self.assertEqual(blocked["status"], "blocked")

    def test_path_confinement_and_file_ops(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            safe_file = root / "notes.txt"
            safe_file.write_text("JEE Physics notes", encoding="utf-8")
            env_file = root / ".env"
            env_file.write_text("SECRET=123", encoding="utf-8")

            self.assertTrue(is_path_confined(str(safe_file), [root]))
            self.assertFalse(is_path_confined(str(env_file), [root]))
            self.assertFalse(is_path_confined(str(root / ".." / "etc" / "passwd"), [root]))

            denied = open_confined_file(str(env_file), [root])
            self.assertFalse(denied["ok"])
            self.assertEqual(denied["status"], "blocked")

            # Confined create folder, copy, rename, move
            sub = root / "study_docs"
            created = create_confined_folder(str(sub), [root])
            self.assertTrue(created["ok"])
            self.assertTrue(sub.exists())

            copied = copy_confined_file(str(safe_file), str(sub / "notes_copy.txt"), False, [root])
            self.assertTrue(copied["ok"])

            renamed = rename_confined_path(str(sub / "notes_copy.txt"), "jee_notes.txt", [root])
            self.assertTrue(renamed["ok"])

            moved_dir = root / "archive"
            create_confined_folder(str(moved_dir), [root])
            moved = move_confined_file(str(sub / "jee_notes.txt"), str(moved_dir), False, [root])
            self.assertTrue(moved["ok"])
            self.assertTrue((moved_dir / "jee_notes.txt").exists())

            # Traversal blocked on folder creation
            blocked_mkdir = create_confined_folder(str(root / ".." / "outside_dir"), [root])
            self.assertFalse(blocked_mkdir["ok"])
            self.assertEqual(blocked_mkdir["status"], "blocked")

    def test_project_scan_and_running_apps(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            proj = root / "jee-sim"
            proj.mkdir()
            (proj / "package.json").write_text('{"name":"jee-sim"}', encoding="utf-8")
            found = scan_confined_projects("jee", [root])
            self.assertTrue(found["ok"])
            self.assertEqual(len(found["projects"]), 1)

        running = list_running_apps(5)
        self.assertIn("status", running)

    def test_ocr_missing_or_invalid_input(self) -> None:
        empty = extract_text_from_base64("")
        self.assertFalse(empty["ok"])

        bad = extract_text_from_base64("not-valid-base64!!!")
        self.assertFalse(bad["ok"])

    def test_scheduler_and_dispatch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            sched = CompanionSchedulerService(Path(tmp) / "test.sqlite")
            code, health = dispatch_request("GET", "/health", {}, sched)
            self.assertEqual(code, 200)
            self.assertEqual(health["creator"], "SHARAN V (11-A1)")
            self.assertIn("window_control", health["capabilities"])

            code_wake, wake_st = dispatch_request("GET", "/wake/status", {}, sched)
            self.assertEqual(code_wake, 200)
            self.assertTrue(wake_st["ok"])

            code_add, created = dispatch_request(
                "POST",
                "/reminders",
                {"title": "Complete Chemistry PYQs", "dueAt": "2020-01-01T00:00:00+00:00"},
                sched,
            )
            self.assertEqual(code_add, 200)
            self.assertTrue(created["ok"])

            triggered = sched.process_due()
            self.assertEqual(len(triggered), 1)
            self.assertEqual(triggered[0]["title"], "Complete Chemistry PYQs")

    def test_ollama_offline_routes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            sched = CompanionSchedulerService(Path(tmp) / "test.sqlite")
            code_bad, bad_chat = dispatch_request("POST", "/ollama/chat", {"model": "llama3.2", "messages": []}, sched)
            self.assertEqual(code_bad, 400)
            self.assertFalse(bad_chat["ok"])

            # Verify /ollama/status reports cleanly without throwing when offline
            code_st, st = dispatch_request("GET", "/ollama/status", {}, sched)
            self.assertEqual(code_st, 200)
            self.assertTrue(st["ok"])
            self.assertIn("running", st)


if __name__ == "__main__":
    unittest.main()
