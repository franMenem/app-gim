"""The label photo, before spending on reading it: a base64 JPEG within the maximums.

No image libraries: the dimensions come from the file headers.
"""

import base64

from server.errors import ApiError

MAX_SIDE = 1600
MAX_BYTES = 1_500_000
MAX_BASE64_CHARS = 2_000_000  # what MAX_BYTES takes up in base64

TOO_BIG_TEXT = "La foto es demasiado grande. Sacala de nuevo."
INVALID_TEXT = "La foto no se pudo usar. Sacala de nuevo."

# a JPEG is a series of segments: 0xFF, the marker, two bytes of length and the content
JPEG_START = b"\xff\xd8\xff"
START_OF_SCAN = 0xDA  # the pixels start here
START_OF_FRAME = set(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}  # the ones that carry the dimensions


def jpeg_size(data: bytes) -> tuple[int, int] | None:
    """(width, height) of a JPEG, or `None` if they are not found."""
    if not data.startswith(JPEG_START):
        return None
    position = 2
    while position + 4 <= len(data) and data[position] == 0xFF:
        marker = data[position + 1]
        if marker == 0xFF:  # padding between segments
            position += 1
            continue
        length = int.from_bytes(data[position + 2 : position + 4], "big")
        end = position + 2 + length
        if marker == START_OF_SCAN or length < 2 or end > len(data):
            return None
        if marker in START_OF_FRAME:
            return _frame_size(data[position + 4 : end])
        position = end
    return None


def _frame_size(body: bytes) -> tuple[int, int] | None:
    """The dimensions of an SOF segment: precision (one byte), height and width (two each)."""
    if len(body) < 5:
        return None
    height = int.from_bytes(body[1:3], "big")
    width = int.from_bytes(body[3:5], "big")
    return width, height


def decode_photo(image: str) -> str:
    """Returns `image` if it is usable; otherwise `ApiError` 413 or 422."""
    if len(image) > MAX_BASE64_CHARS:  # not even decoded
        raise _too_big()
    try:
        data = base64.b64decode(image, validate=True)
    except ValueError:
        raise _invalid() from None
    if len(data) > MAX_BYTES:
        raise _too_big()
    size = jpeg_size(data)
    if size is None or max(size) > MAX_SIDE:
        raise _invalid()
    return image


def _too_big() -> ApiError:
    return ApiError(413, "photo_too_big", TOO_BIG_TEXT)


def _invalid() -> ApiError:
    return ApiError(422, "invalid_photo", INVALID_TEXT)
