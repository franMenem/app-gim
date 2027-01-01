"""What cannot be done from the app: `python -m server.accounts`.

Locally: `uv run --env-file .env.local python -m server.accounts <command>`.
"""

import argparse
import sys

import psycopg

from server import passwords
from server.accounts import links, store
from server.accounts.store import Account
from server.db import connect
from server.errors import ApiError
from server.migrate import UNREACHABLE, ask, confirm, database_url, show_target


def _user(conn: psycopg.Connection, username: str) -> Account:
    account = store.by_username(conn, username)
    if account is None:
        sys.exit(f"No existe el usuario {username}.")
    return account


def _print_link(conn: psycopg.Connection, app: str, kind: str, account_id: str | None = None) -> None:
    token, _ = links.create_link(conn, kind, account_id)
    print(f"Este link sirve una sola vez y vence en 24 horas:\n{app.rstrip('/')}/cuenta/link#{token}")


def first_account(conn: psycopg.Connection, args: argparse.Namespace) -> None:
    owner = next((account for account in store.all_accounts(conn) if account.is_owner), None)
    if owner:
        sys.exit(f"Ya existe la cuenta dueña ({owner.username}). Para cambiar su contraseña usá `reset-link`.")
    confirm("¿Crear acá el link de la cuenta dueña?", args.yes)
    _print_link(conn, args.app, "owner")


def recover(conn: psycopg.Connection, args: argparse.Namespace) -> None:
    account = _user(conn, args.username)
    confirm(f"¿Crear un link de contraseña para {account.username}?", args.yes)
    _print_link(conn, args.app, "reset", account.id)


def remove(conn: psycopg.Connection, args: argparse.Namespace) -> None:
    account = _user(conn, args.username)
    print(f"Usuario: {account.username}", flush=True)
    if not args.yes:
        print("Se borran la cuenta y todos sus datos del servidor, sin vuelta atrás.")
        typed = ask("Para confirmar, escribí el usuario: ")
        if passwords.username_key(typed) != passwords.username_key(account.username):
            sys.exit("No se cambió nada.")
    store.delete(conn, account.id)
    print(f"Se borró la cuenta {account.username}.")


def main(args: list[str]) -> None:
    parser = argparse.ArgumentParser(prog="python -m server.accounts", description="Comandos de cuentas.")
    commands = parser.add_subparsers(required=True, metavar="comando")
    for name, run, help_text, takes_user, takes_app in [
        ("first-account", first_account, "link para crear la cuenta dueña", False, True),
        ("reset-link", recover, "link para elegir una contraseña nueva", True, True),
        ("delete", remove, "borra una cuenta y todos sus datos del servidor", True, False),
    ]:
        command = commands.add_parser(name, help=help_text)
        command.set_defaults(run=run)
        if takes_user:
            command.add_argument("username", metavar="usuario")
        if takes_app:
            command.add_argument("--app", required=True, help="la dirección de la app, para armar el link")
        command.add_argument("--yes", action="store_true", help="no preguntar")
    options = parser.parse_args(args)

    url = database_url()
    show_target(url)  # before anything else: even with `--yes` the target database has to be visible
    try:
        with connect(url) as conn:
            conn.autocommit = True  # so each `transaction()` commits its own
            options.run(conn, options)
    except ApiError as error:  # the account was deleted while waiting for the answer
        sys.exit(error.message)
    except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedColumn):
        sys.exit("La base no está migrada: corré `uv run --env-file .env.local python -m server.migrate`.")
    except psycopg.OperationalError:
        sys.exit(UNREACHABLE)


if __name__ == "__main__":
    main(sys.argv[1:])
