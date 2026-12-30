"""La foto de la etiqueta antes de mandarla al modelo: que sea un JPEG y del tamaño permitido."""

import pytest

from server.errors import ApiError
from server.food_ai.photo import decode_photo, jpeg_size

from .jpegs import SOI, b64, jpeg, segment

PNG = b"\x89PNG\r\n\x1a\n" + bytes(32)


def refused(image: str) -> tuple[int, str]:
    with pytest.raises(ApiError) as raised:
        decode_photo(image)
    return raised.value.status, raised.value.code


@pytest.mark.parametrize(
    "data",
    [
        jpeg(1600, 1200),
        jpeg(1600, 1200, sof=0xC2),  # progresivo
        SOI + segment(0xE1, bytes(5000)) + jpeg(1600, 1200)[2:],  # un APP1 largo antes
        SOI + segment(0xC4, bytes(20)) + jpeg(1600, 1200)[2:],  # las tablas de Huffman no son un SOF
    ],
)
def test_lee_las_medidas(data):
    assert jpeg_size(data) == (1600, 1200)


@pytest.mark.parametrize(
    "data",
    [
        PNG,
        b"",
        b"\xff\xd8\xff",
        SOI + b"\xff\xe0\x10\x00" + bytes(4),  # el largo del segmento se pasa del final
        SOI + segment(0xDA, bytes(4)),  # llega al SOS sin SOF
        SOI + segment(0xC0, b"\x08"),  # un SOF sin las medidas
    ],
)
def test_no_es_un_jpeg(data):
    assert jpeg_size(data) is None


@pytest.mark.parametrize("width, height", [(1600, 1600), (1600, 1), (1, 1600)])
def test_decode_photo_acepta_1600(width, height):
    image = b64(jpeg(width, height))
    assert decode_photo(image) == image


@pytest.mark.parametrize("width, height", [(1601, 100), (100, 1601)])
def test_decode_photo_rechaza_1601(width, height):
    assert refused(b64(jpeg(width, height))) == (422, "invalid_photo")


@pytest.mark.parametrize(
    "image",
    ["no es base64!", b64(PNG), "", "data:image/jpeg;base64," + b64(jpeg(10, 10)), "ñandú", b64(SOI + b"\xff")],
)
def test_rechaza_lo_que_no_es_base64_ni_jpeg(image):
    assert refused(image) == (422, "invalid_photo")


def test_el_tamanio_maximo():
    base = len(jpeg(100, 100))
    largest = b64(jpeg(100, 100, padding=1_500_000 - base))
    assert decode_photo(largest) == largest
    assert refused(b64(jpeg(100, 100, padding=1_500_001 - base))) == (413, "photo_too_big")
    assert refused("A" * 2_000_004) == (413, "photo_too_big")
