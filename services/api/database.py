"""Validate scoped database configuration and select a worker's database role."""
import re
from pathlib import Path
from typing import Literal

import psycopg
from psycopg import Connection, sql
from psycopg.conninfo import conninfo_to_dict
from psycopg.pq import TransactionStatus

WorkerRole = Literal["vayad_collection_runner", "vayad_collection_monitor", "vayad_recurring_runner",
                     "vayad_follow_up_runner", "vayad_message_runner", "vayad_deletion_runner",
                     "vayad_store_runner", "vayad_mailbox_api"]
URI_PARAMETERS = frozenset({"host", "port", "user", "password", "dbname", "sslmode"})
# Supabase signs its database certificates with its own authority, which system trust stores do not include.
# From supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt; it expires on 26 April 2031.
DATABASE_CA = str(Path(__file__).with_name("supabase-ca.crt"))
HOSTNAME = re.compile(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*")
# Supabase's pooler reads the project from the login name and still connects as the login before the dot.
POOLER_PROJECT = re.compile(r"\.[a-z]{20}")


def connection_fault(error: Exception) -> str:
    """Name why a connection failed without logging the host, login or driver message."""
    text = str(error).lower()
    for fault, signs in (
        ("certificate", ("certificate", "ssl error", "root.crt")),
        ("login", ("authentication", "password", "tenant or user", "no pg_hba")),
        ("timeout", ("timeout", "timed out")),
        ("address", ("resolve", "name or service", "unreachable", "refused")),
    ):
        if any(sign in text for sign in signs):
            return fault
    return "other"


def is_idle_autocommit(db: Connection[tuple[object, ...]]) -> bool:
    return db.autocommit and db.info.transaction_status == TransactionStatus.IDLE


def validate_database_url(database_url: str, *, expected_user: str | None = None) -> None:
    """Accept a single explicit host and connection identity without indirect settings."""
    if not database_url.startswith(("postgresql://", "postgres://")):
        raise ValueError("A scoped PostgreSQL URI is required")
    try:
        params = conninfo_to_dict(database_url)
    except psycopg.ProgrammingError:
        raise ValueError("A scoped PostgreSQL URI is required") from None
    host = params.get("host")
    user = params.get("user")
    if (
        not isinstance(host, str)
        or not HOSTNAME.fullmatch(host)
        or not user
        or not params.get("dbname")
        or (expected_user is not None and user != expected_user
            and not (isinstance(user, str) and user.startswith(expected_user)
                     and POOLER_PROJECT.fullmatch(user.removeprefix(expected_user))))
        or params.keys() - URI_PARAMETERS
    ):
        raise ValueError("A scoped PostgreSQL URI is required")


def verify_worker_login(db: Connection[tuple[object, ...]], role: WorkerRole) -> None:
    """Reject elevated or unrelated login roles before running any worker operation."""
    verified = db.execute(
        """
        select u.rolcanlogin and not u.rolinherit and not r.rolcanlogin
          and not (u.rolsuper or u.rolcreatedb or u.rolcreaterole or u.rolreplication or u.rolbypassrls
                or r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls)
          and exists (select from pg_catalog.pg_auth_members m
                      where m.member = u.oid and m.roleid = r.oid and m.set_option)
          and not exists (select from pg_catalog.pg_auth_members m
                          where m.member = r.oid or (m.member = u.oid and
                            (m.roleid <> r.oid or m.admin_option or m.inherit_option)))
        from pg_catalog.pg_roles u, pg_catalog.pg_roles r
        where u.rolname = session_user and r.rolname = %s
        """,
        (role,),
    ).fetchone()
    if verified != (True,):
        raise ValueError("A dedicated PostgreSQL worker login is required")


def set_worker_role(db: Connection[tuple[object, ...]], role: WorkerRole) -> None:
    """Scope the active transaction, including connections through a transaction pooler."""
    db.execute(sql.SQL("set local role {}").format(sql.Identifier(role)))
