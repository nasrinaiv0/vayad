"""Signed-in checkout and restore. Test results can never convey paid access."""
from datetime import UTC, datetime
from typing import Annotated, Literal

import jwt
from fastapi import APIRouter, HTTPException
from pydantic import Field

from . import store_delivery as delivery
from .domain import StrictModel
from .personal_drafts import PersonalOwner
from .provider_http import ProviderHttpTransport, ProviderTransportError
from .store_billing import VerificationError
from .store_config import AppleSetup, PlaySetup, Store, test_setup

router = APIRouter(prefix="/api/v1/store")


class CatalogRequest(StrictModel):
    store: Store


class StoreUnavailable(StrictModel):
    mode: Literal["off"] = "off"


class TestCatalog(StrictModel):
    mode: Literal["test"] = "test"
    account: str = Field(repr=False)
    monthly: str
    annual: str


class AppleCatalog(TestCatalog):
    store: Literal["apple"] = "apple"
    group: str


class PlayCatalog(TestCatalog):
    store: Literal["play"] = "play"
    product: str


class LiveCatalog(StrictModel):
    mode: Literal["live"] = "live"
    purchasable: bool
    account: str = Field(repr=False)
    monthly: str
    annual: str


class LiveAppleCatalog(LiveCatalog):
    store: Literal["apple"] = "apple"
    group: str


class LivePlayCatalog(LiveCatalog):
    store: Literal["play"] = "play"
    product: str


class AppleLookup(StrictModel):
    mode: Literal["test", "live"] = "test"
    store: Literal["apple"]
    original_id: str = Field(pattern=r"^[1-9][0-9]{0,31}$", repr=False)
    transaction_id: str = Field(pattern=r"^[1-9][0-9]{0,31}$", repr=False)


class PlayLookup(StrictModel):
    mode: Literal["test", "live"] = "test"
    store: Literal["play"]
    purchase_token: str = Field(pattern=r"^[A-Za-z0-9._~-]{1,4096}$", repr=False)


class TestReceipt(StrictModel):
    mode: Literal["test"] = "test"
    plan: Literal["monthly", "annual"]
    state: str
    expires_at: datetime
    active: bool


class LiveReceipt(StrictModel):
    mode: Literal["live"] = "live"
    plan: Literal["monthly", "annual"]
    state: str
    expires_at: datetime
    active: bool


def live_catalog(store: Store, owner: PersonalOwner) -> StoreUnavailable | LiveAppleCatalog | LivePlayCatalog:
    channel = delivery.configuration(store, owner)
    if channel is None:
        return StoreUnavailable()
    try:
        account = channel.account(owner)
    except delivery.ERRORS:
        return StoreUnavailable()
    available = channel.purchasable(owner)
    if isinstance(channel.catalog, AppleSetup):
        apple = channel.catalog.catalog
        return LiveAppleCatalog(account=account, group=apple.group, monthly=apple.monthly_product,
                                annual=apple.annual_product, purchasable=available)
    play = channel.catalog.catalog
    return LivePlayCatalog(account=account, product=play.product, monthly=play.monthly_base_plan,
                           annual=play.annual_base_plan, purchasable=available)


@router.post("/catalog", operation_id="getStoreTestCatalog")
def store_catalog(body: CatalogRequest, owner: PersonalOwner) -> (
    StoreUnavailable | AppleCatalog | PlayCatalog | LiveAppleCatalog | LivePlayCatalog
):
    config = test_setup(body.store, owner)
    if config is None:
        return live_catalog(body.store, owner)
    account, setup = config
    if isinstance(setup, AppleSetup):
        return AppleCatalog(account=str(account.apple), group=setup.catalog.group,
                            monthly=setup.catalog.monthly_product, annual=setup.catalog.annual_product)
    return PlayCatalog(account=account.play, product=setup.catalog.product,
                       monthly=setup.catalog.monthly_base_plan, annual=setup.catalog.annual_base_plan)


@router.post("/verify", operation_id="verifyStoreTestPurchase")
def verify_store_purchase(body: Annotated[AppleLookup | PlayLookup, Field(discriminator="store")],
                          owner: PersonalOwner) -> TestReceipt | LiveReceipt:
    if body.mode == "live":
        channel = delivery.configuration(body.store, owner)
        if channel is None:
            raise HTTPException(403, "Store verification unavailable")
        try:
            expected = channel.account(owner)
            if isinstance(body, AppleLookup):
                checked = channel.refresh(body.original_id, expected=expected, transaction=body.transaction_id)
            else:
                checked = channel.refresh(body.purchase_token, expected=expected)
            if checked is None:
                raise VerificationError(delivery.UNAVAILABLE)
            return LiveReceipt(plan=checked.plan, state=checked.state, expires_at=checked.end,
                               active=checked.active)
        except delivery.ERRORS:
            raise HTTPException(503, delivery.UNAVAILABLE) from None
    config = test_setup(body.store, owner)
    if config is None:
        raise HTTPException(403, "Store testing unavailable")
    account, setup = config
    http = ProviderHttpTransport()
    now = datetime.now(UTC)
    try:
        if isinstance(body, AppleLookup) and isinstance(setup, AppleSetup):
            result = setup.catalog.testflight(
                body.original_id, transaction_id=body.transaction_id, access_token=setup.bearer(now),
                expected=account.apple, now=now, http=http,
            )
        elif isinstance(body, PlayLookup) and isinstance(setup, PlaySetup):
            if body.purchase_token in {".", ".."}:
                raise HTTPException(422, "Invalid store request")
            result = setup.catalog.license_test(
                body.purchase_token, access_token=setup.bearer(now, http),
                expected_account=account.play, now=now, http=http,
            )
        else:
            raise VerificationError("Store mismatch")
        return TestReceipt(plan=result.plan, state=result.state, expires_at=result.expires_at,
                           active=result.test_access)
    except (ProviderTransportError, ValueError, TypeError, RecursionError, jwt.PyJWTError):
        raise HTTPException(503, "Could not confirm this test purchase") from None
