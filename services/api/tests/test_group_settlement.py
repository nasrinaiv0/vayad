from unittest.mock import MagicMock

import pytest
from psycopg.pq import TransactionStatus

from services.api.group_settlement import reconcile_maya, reconcile_paymongo

from .test_paymongo import AT


def test_production_environment_prevents_provider_and_database_access(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VAYAD_GROUP_SETTLEMENT_SANDBOX", "1")
    monkeypatch.setenv("VERCEL_ENV", "production")
    db, provider = MagicMock(), MagicMock()
    with pytest.raises(PermissionError, match="unavailable"):
        reconcile_paymongo(db, provider, {}, b"{}", AT)
    with pytest.raises(PermissionError, match="unavailable"):
        reconcile_maya(db, provider, b"{}")
    provider.verify.assert_not_called()
    provider.confirm.assert_not_called()
    db.execute.assert_not_called()


def test_maya_inquiry_never_starts_inside_an_uncommitted_database_transaction(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("VAYAD_GROUP_SETTLEMENT_SANDBOX", "1")
    monkeypatch.setenv("VERCEL_ENV", "development")
    db, provider = MagicMock(autocommit=True), MagicMock()
    db.info.transaction_status = TransactionStatus.INTRANS
    with pytest.raises(ValueError, match="idle autocommit"):
        reconcile_maya(db, provider, b"{}")
    provider.confirm.assert_not_called()
