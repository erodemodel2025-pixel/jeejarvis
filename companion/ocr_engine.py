"""
Real Local OCR Processor for JEE JARVIS Companion.
Uses Pillow + pytesseract (Tesseract binary) when installed; returns honest errors if unavailable.
"""

from __future__ import annotations

import base64
import io
from typing import Any, Dict

try:
    from PIL import Image, ImageOps  # type: ignore
except ImportError:  # pragma: no cover
    Image = None  # type: ignore
    ImageOps = None  # type: ignore

try:
    import pytesseract  # type: ignore
except ImportError:  # pragma: no cover
    pytesseract = None  # type: ignore


MAX_IMAGE_BYTES = 8 * 1024 * 1024


def extract_text_from_base64(image_b64: str, preprocess: bool = True) -> Dict[str, Any]:
    if not image_b64 or not isinstance(image_b64, str):
        return {"ok": False, "text": "", "error": "Missing image base64 payload."}

    if Image is None or pytesseract is None:
        return {
            "ok": False,
            "text": "",
            "error": "Pillow and pytesseract are required in the companion Python environment for local OCR.",
        }

    payload = image_b64.split(",", 1)[1] if image_b64.startswith("data:") and "," in image_b64 else image_b64
    try:
        raw = base64.b64decode(payload, validate=True)
    except Exception:
        return {"ok": False, "text": "", "error": "Invalid base64 image payload."}

    if len(raw) == 0 or len(raw) > MAX_IMAGE_BYTES:
        return {"ok": False, "text": "", "error": "Image size exceeds 8 MB limit or is empty."}

    try:
        img = Image.open(io.BytesIO(raw))
        if preprocess and ImageOps is not None:
            img = ImageOps.grayscale(img)
            img = ImageOps.autocontrast(img)
        text = pytesseract.image_to_string(img).strip()
        return {
            "ok": True,
            "engine": "companion_tesseract",
            "text": text,
            "charCount": len(text),
        }
    except Exception as exc:
        return {
            "ok": False,
            "text": "",
            "error": f"Tesseract OCR execution failed: {exc}",
        }
