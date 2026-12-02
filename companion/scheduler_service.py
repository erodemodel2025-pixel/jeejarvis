"""
Local Persistent Reminder Scheduler for the JEE JARVIS Companion.
Uses SQLite + APScheduler when available, with a safe stdlib fallback.
"""

from __future__ import annotations

import sqlite3
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

try:
    from apscheduler.schedulers.background import BackgroundScheduler  # type: ignore
except ImportError:  # pragma: no cover
    BackgroundScheduler = None  # type: ignore


class CompanionSchedulerService:
    def __init__(self, db_path: str | Path | None = None) -> None:
        default_path = Path(__file__).resolve().parent / "companion_tasks.sqlite"
        self.db_path = str(db_path or default_path)
        self._scheduler = None
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS companion_reminders (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    due_at TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending',
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.commit()

    def add_reminder(self, title: str, due_at: str) -> Dict[str, Any]:
        rid = f"cmp_{uuid.uuid4().hex[:10]}"
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO companion_reminders (id, title, due_at, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
                (rid, title.strip()[:240], due_at.strip(), now_iso),
            )
            conn.commit()
        return {"id": rid, "title": title.strip()[:240], "dueAt": due_at.strip(), "status": "pending"}

    def list_reminders(self, status: str | None = None) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            if status and status != "all":
                rows = conn.execute(
                    "SELECT id, title, due_at, status, created_at FROM companion_reminders WHERE status = ? ORDER BY due_at ASC",
                    (status,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT id, title, due_at, status, created_at FROM companion_reminders ORDER BY due_at ASC"
                ).fetchall()
        return [dict(r) for r in rows]

    def process_due(self) -> List[Dict[str, Any]]:
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            due = conn.execute(
                "SELECT id, title, due_at, status FROM companion_reminders WHERE status = 'pending' AND due_at <= ?",
                (now_iso,),
            ).fetchall()
            triggered = [dict(r) for r in due]
            if triggered:
                conn.executemany(
                    "UPDATE companion_reminders SET status = 'triggered' WHERE id = ?",
                    [(r["id"],) for r in triggered],
                )
                conn.commit()
        return triggered

    def start(self) -> None:
        self.process_due()
        if BackgroundScheduler is not None and self._scheduler is None:
            self._scheduler = BackgroundScheduler(daemon=True)
            self._scheduler.add_job(self.process_due, "interval", seconds=20, id="companion_due_sweep", replace_existing=True)
            self._scheduler.start()

    def stop(self) -> None:
        if self._scheduler is not None:
            self._scheduler.shutdown(wait=False)
            self._scheduler = None
