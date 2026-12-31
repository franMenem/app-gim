import base64
from pathlib import Path

import pytest

from server.passwords import NOBODY, hash_password, password_problem, username_key, username_problem, verify_password

# here `scrypt` runs at production cost; in the rest of the tests it is made cheaper (`conftest.py`)
pytestmark = pytest.mark.scrypt_real


@pytest.mark.parametrize("username", ["ana", "Ana.Garcia-1", "a_b", " fran ", "x" * 30])
def test_usuarios_validos(username):
    assert username_problem(username) is None


@pytest.mark.parametrize("username", ["", "ab", "x" * 31, "señora", "ana garcia", "ana@x", "ana\x00", "ſara"])
def test_usuarios_invalidos(username):
    assert username_problem(username)


def test_username_key_recorta_y_pasa_a_minusculas():
    assert username_key("  Ana.GARCIA ") == "ana.garcia"


@pytest.mark.parametrize("bad", ["corta", "x" * 129, "Ana.Garcia.1", "1234567890", "PassWord123"])
def test_password_problem(bad):
    assert password_problem(bad, "ana.garcia.1")


@pytest.mark.parametrize("good", ["una clave de prueba", "x" * 128, "ñ" * 10])
def test_una_clave_razonable_pasa(good):
    assert password_problem(good, "ana.garcia.1") is None


def test_la_huella_guarda_los_parametros_y_una_sal_propia():
    first, second = hash_password("una clave de prueba"), hash_password("una clave de prueba")
    assert first != second
    name, log_n, r, p, salt, digest = first.split("$")
    assert (name, log_n, r, p) == ("scrypt", "15", "8", "3")
    # and the one for a username that does not exist costs the same
    assert NOBODY.split("$")[:4] == [name, log_n, r, p]
    assert len(base64.b64decode(salt)) == 16 and base64.b64decode(digest)
    assert verify_password("una clave de prueba", first)
    assert not verify_password("una clave de pruebas", first)
    assert not verify_password("una clave de prueba", None)


def test_la_lista_de_comunes_sirve_de_algo():
    lines = (Path(__file__).resolve().parents[1] / "common_passwords.txt").read_text(encoding="utf-8").splitlines()
    assert len(lines) >= 190
    assert len(set(lines)) == len(lines)
    assert all(len(line) >= 10 and line == line.casefold().strip() for line in lines)
