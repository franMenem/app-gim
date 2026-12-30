"""JPEG mínimos de mentira para las pruebas: tienen la forma de un JPEG, no una imagen."""

import base64

SOI = b"\xff\xd8"
EOI = b"\xff\xd9"


def segment(marker: int, body: bytes) -> bytes:
    return bytes([0xFF, marker]) + (len(body) + 2).to_bytes(2, "big") + body


def jpeg(width: int, height: int, sof: int = 0xC0, padding: int = 0) -> bytes:
    """SOI, APP0, SOF, SOS y EOI. `padding` son bytes de relleno antes del final."""
    app0 = segment(0xE0, b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00")
    frame = segment(sof, b"\x08" + height.to_bytes(2, "big") + width.to_bytes(2, "big") + b"\x01\x01\x11\x00")
    scan = segment(0xDA, b"\x01\x01\x00\x00\x3f\x00")
    return SOI + app0 + frame + scan + bytes(padding) + EOI


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()
