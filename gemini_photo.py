"""Optional consent-based Gemini palm photo interpretation."""

import base64
import io
import os

import requests
from PIL import Image, ImageOps


def _prepare_photo(image_bytes):
    if not image_bytes or len(image_bytes) > 8 * 1024 * 1024:
        raise ValueError("Invalid palm photo size")

    with Image.open(io.BytesIO(image_bytes)) as original:
        if original.width * original.height > 16_000_000:
            raise ValueError("Image resolution is too large")

        image = ImageOps.exif_transpose(original)
        image = image.convert("RGB")
        image.thumbnail((1280, 1280))

        output = io.BytesIO()
        image.save(output, format="JPEG", quality=80)

    return {
        "inline_data": {
            "mime_type": "image/jpeg",
            "data": base64.b64encode(output.getvalue()).decode("ascii")
        }
    }


def analyze_palm_photos(left_bytes, right_bytes, consent=False):
    if consent is not True:
        return None

    if os.getenv("LLM_PROVIDER", "").lower() != "gemini":
        raise RuntimeError("Gemini mode is required")

    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("Gemini API key is missing")

    model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

    instructions = (
        "You are reviewing TWO different uploaded palm photographs directly, not a text-only summary. "
        "This is a demonstration of traditional palmistry as cultural storytelling, not a scientific reading. "
        "Write a clear, specific interpretation grounded ONLY in image features you can actually SEE. "
        "Use separate headings: LEFT PALM, RIGHT PALM, COMPARISON, TRADITIONAL SYMBOLISM, LIMITATIONS. "
        "For each hand, describe visible crease directions, curve shapes, depth or branching only if clear. "
        "Compare visible differences between the left and right images, but explain that lighting, pose and camera angle can affect them. "
        "Discuss traditional heart, head, life and fate line symbolism conditionally only where a visible crease is plausibly located; "
        "do not claim that named lines were reliably identified by the application. "
        "If any detail is unclear, state 'not clearly visible' instead of guessing or inventing features. "
        "Do not infer actual identity, age, sex, emotions, health, lifespan, personality, wealth, marriage or future events. "
        "Do not turn cultural symbolism into personal predictions or factual conclusions. "
        "Write about 250 to 400 words in straightforward English. End with one sentence explaining uncertainty."
    )

    payload = {
        "contents": [{
            "role": "user",
            "parts": [
                {"text": "Left palm photo:"},
                _prepare_photo(left_bytes),
                {"text": "Right palm photo:"},
                _prepare_photo(right_bytes),
                {"text": instructions}
            ]
        }]
    }

    response = requests.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json"
        },
        json=payload,
        timeout=60
    )
    response.raise_for_status()

    data = response.json()
    text = "".join(
        part.get("text", "")
        for candidate in data.get("candidates", [])
        for part in candidate.get("content", {}).get("parts", [])
    ).strip()

    if not text:
        raise RuntimeError("Gemini returned an empty response")

    return text
