"""Disconnect Sign in with Apple for one approved account deletion.

tools.delete_account does this by itself. Run this alone only to disconnect Apple earlier, while the request is `in_review`:
    uv run --locked python -m tools.disconnect_apple REQUEST_ID
Reads the Apple settings and VAYAD_PRIVACY_DATABASE_URL from the environment. Prints no personal data.
"""
import os
import sys
from uuid import UUID

import psycopg

from services.api.apple_deletion import apple_deletion_setup, disconnect_for_request
from services.api.apple_revocation import AppleRevocationError
from services.api.database import validate_database_url
from services.api.provider_http import ProviderHttpTransport, ProviderTransportError
from tools.privacy_database import reviewer_database


def main(arguments: list[str]) -> int:
    try:
        [value] = arguments
        request = UUID(value)
        url = os.environ["VAYAD_PRIVACY_DATABASE_URL"]
        validate_database_url(url)
    except (KeyError, ValueError):
        print("Pass one request ID and set VAYAD_PRIVACY_DATABASE_URL.", file=sys.stderr)
        return 2
    setup = apple_deletion_setup()
    if setup is None:
        print("The Apple settings are missing or invalid.", file=sys.stderr)
        return 2
    try:
        with reviewer_database(url) as db:
            done = disconnect_for_request(db, request, setup=setup, apple=ProviderHttpTransport())
    except (psycopg.Error, AppleRevocationError, ProviderTransportError) as error:
        print(f"Apple was not confirmed as disconnected ({type(error).__name__}). Run this again.", file=sys.stderr)
        return 1
    print("Apple is disconnected." if done else
          "No Apple authorization is stored for a request in review. The person removes Vayad in Apple settings.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
