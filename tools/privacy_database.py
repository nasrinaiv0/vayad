"""The privacy reviewer's database connection, for the commands that carry out a request. Never used by the web server."""
import psycopg
from psycopg.conninfo import conninfo_to_dict

from services.api.database import DATABASE_CA, validate_database_url


def is_on_this_computer(url: str) -> bool:
    """Raises ValueError for anything that isn't one database at one named place."""
    validate_database_url(url)
    return conninfo_to_dict(url).get("host") in ("localhost", "127.0.0.1")


def reviewer_database(url: str) -> psycopg.Connection[tuple[object, ...]]:
    """Autocommit: no transaction stays open while Apple or Google answers. Each routine is one transaction of its own."""
    db = psycopg.connect(url, sslmode="disable" if is_on_this_computer(url) else "verify-full", sslrootcert=DATABASE_CA,
                         gssencmode="disable", connect_timeout=5, autocommit=True, application_name="vayad-privacy")
    try:
        db.execute("set role vayad_privacy_reviewer")
        db.execute("set statement_timeout = '30s'")
        db.execute("set lock_timeout = '5s'")
    except psycopg.Error:
        db.close()
        raise
    return db
