"""La foto de la etiqueta, antes de gastar en leerla: un JPEG en base64 que no pase los máximos.

Sin librerías de imagen: las medidas salen de los encabezados del archivo.
"""

import base64

from server.errors import ApiError

MAX_SIDE = 1600
MAX_BYTES = 1_500_000
MAX_BASE64_CHARS = 2_000_000  # lo que ocupan MAX_BYTES en base64

TOO_BIG_TEXT = "La foto es demasiado grande. Sacala de nuevo."
INVALID_TEXT = "La foto no se pudo usar. Sacala de nuevo."

# un JPEG es una serie de segmentos: 0xFF, el marcador, dos bytes de largo y el contenido
JPEG_START = b"\xff\xd8\xff"
START_OF_SCAN = 0xDA  # desde acá vienen los píxeles
START_OF_FRAME = set(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}  # los que traen las medidas


def jpeg_size(data: bytes) -> tuple[int, int] | None:
    """(ancho, alto) de un JPEG, o `None` si no se encuentran."""
    if not data.startswith(JPEG_START):
        return None
    position = 2
    while position + 4 <= len(data) and data[position] == 0xFF:
        marker = data[position + 1]
        if marker == 0xFF:  # relleno entre segmentos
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
    """Las medidas de un segmento SOF: precisión (un byte), alto y ancho (dos cada uno)."""
    if len(body) < 5:
        return None
    height = int.from_bytes(body[1:3], "big")
    width = int.from_bytes(body[3:5], "big")
    return width, height


def decode_photo(image: str) -> str:
    """Devuelve `image` si sirve; si no, `ApiError` 413 o 422."""
    if len(image) > MAX_BASE64_CHARS:  # ni se decodifica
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
