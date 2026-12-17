"""
Automated unit tests for the JEE JARVIS Local Desktop Companion.
"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from companion.config import has_shell_injection_risk, is_path_confined
from companion.desktop_hud import (
    load_hud_position,
    save_hud_position,
    send_screen_analyze,
    send_universal_command,
)
from companion.jarvis_companion import dispatch_request, resolve_cors_origin, verify_bearer_token
from companion.ocr_engine import extract_text_from_base64
from companion.pc_control import (
    capture_permitted_screen,
    copy_confined_file,
    create_confined_folder,
    find_duplicate_files,
    list_running_apps,
    move_confined_file,
    open_approved_app,
    open_approved_website,
    open_confined_file,
    perform_input_action,
    read_confined_file,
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

    def test_v4_confined_read_duplicates_screen_gate_and_hud_state(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            note = root / "optics.md"
            note.write_text("# Lens Formula\n1/f = 1/v - 1/u", encoding="utf-8")
            dup_a = root / "copy1.txt"
            dup_b = root / "copy2.txt"
            dup_a.write_text("identical study content", encoding="utf-8")
            dup_b.write_text("identical study content", encoding="utf-8")
            secret_env = root / ".env"
            secret_env.write_text("API_KEY=do_not_read", encoding="utf-8")

            read_ok = read_confined_file(str(note), 500, [root])
            self.assertTrue(read_ok["ok"])
            self.assertIn("Lens Formula", read_ok["content"])

            read_blocked = read_confined_file(str(secret_env), 500, [root])
            self.assertFalse(read_blocked["ok"])
            self.assertEqual(read_blocked["status"], "blocked")

            dups = find_duplicate_files(str(root), 100, [root])
            self.assertTrue(dups["ok"])
            self.assertEqual(dups["totalDuplicateCopies"], 1)
            self.assertEqual(len(dups["duplicateGroups"]), 1)

            screen_denied = capture_permitted_screen(permitted=False)
            self.assertFalse(screen_denied["ok"])
            self.assertEqual(screen_denied["status"], "blocked")

            sched = CompanionSchedulerService(root / "sched.sqlite")
            code_scr, scr_body = dispatch_request("POST", "/pc/screen/capture", {"permitted": False}, sched)
            self.assertEqual(code_scr, 403)
            self.assertEqual(scr_body["status"], "blocked")

            hud_file = root / "hud_state.json"
            save_hud_position(240, 180, hud_file)
            self.assertEqual(load_hud_position(hud_file), (240, 180))

    def test_ultimate_five_desktop_hud_helpers(self) -> None:
        empty_cmd = send_universal_command("   ")
        self.assertFalse(empty_cmd["ok"])
        self.assertIn("empty", empty_cmd["error"].lower())

        no_screen = send_screen_analyze(image_base64=None)
        if not no_screen.get("ok"):
            self.assertIn("error", no_screen)


if __name__ == "__main__":
    unittest.main()
