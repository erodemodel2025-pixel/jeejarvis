"""
Optional Background Wake-Word Listener ('Hey JARVIS') for the Local Desktop Companion.
Gracefully degrades when microphone or SpeechRecognition dependencies are not installed.
"""

from __future__ import annotations

import threading
import time
from collections import deque
from typing import Any, Deque, Dict, List


class CompanionWakeListener:
    def __init__(self) -> None:
        self._running = False
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()
        self._events: Deque[Dict[str, Any]] = deque(maxlen=25)
        self._available = False
        self._last_error: str | None = None

        try:
            import speech_recognition  # type: ignore  # noqa: F401
            self._available = True
        except ImportError:
            self._available = False
            self._last_error = "Install SpeechRecognition + PyAudio on desktop for offline background wake-word listening."

    def start(self) -> Dict[str, Any]:
        if not self._available:
            return {"ok": False, "active": False, "available": False, "error": self._last_error}
        if self._running:
            return {"ok": True, "active": True, "available": True}
        self._running = True
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()
        return {"ok": True, "active": True, "available": True}

    def stop(self) -> Dict[str, Any]:
        self._running = False
        return {"ok": True, "active": False, "available": self._available}

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            pending = len(self._events)
        return {
            "ok": True,
            "available": self._available,
            "active": self._running,
            "pendingEvents": pending,
            "error": self._last_error,
        }

    def pop_events(self) -> List[Dict[str, Any]]:
        with self._lock:
            items = list(self._events)
            self._events.clear()
        return items

    def push_simulated_wake(self, phrase: str = "Hey JARVIS") -> None:
        with self._lock:
            self._events.append({"phrase": phrase, "triggeredAt": time.time()})

    def _loop(self) -> None:  # pragma: no cover
        try:
            import speech_recognition as sr  # type: ignore
            recognizer = sr.Recognizer()
            mic = sr.Microphone()
            with mic as source:
                recognizer.adjust_for_ambient_noise(source, duration=0.5)
            while self._running:
                try:
                    with mic as source:
                        audio = recognizer.listen(source, timeout=3, phrase_time_limit=4)
                    text = recognizer.recognize_google(audio).lower()
                    if any(w in text for w in ("hey jarvis", "hi jarvis", "ok jarvis", "jarvis")):
                        with self._lock:
                            self._events.append({"phrase": text, "triggeredAt": time.time()})
                except Exception:
                    time.sleep(0.25)
        except Exception as exc:
            self._last_error = str(exc)
            self._running = False
