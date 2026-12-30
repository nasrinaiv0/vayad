import json
from hashlib import sha256
from pathlib import Path

from fastapi.testclient import TestClient

from services.api.main import app
from services.api.market_data import CATALOG, CATALOG_PATH, MINOR_UNITS
from services.api.settings_policy import CONTRACTS, translated


def test_settings_status_reports_runtime_capabilities_without_connection_data() -> None:
    client = TestClient(app, base_url="http://localhost")
    capabilities = client.get("/api/v1/capabilities").json()
    response = client.get("/api/v1/settings/status", headers={
        "Authorization": "Bearer unverified",
        "X-Vayad-Workspace": "other-workspace",
    })

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "capabilities": capabilities,
        "ai_setup": {"designs": False, "help": False, "backgrounds": False},
        "automation_mode": "preview-only",
        "providers": [
            {"id": "gmail", "kind": "email", "connection_available": False},
            {"id": "outlook", "kind": "email", "connection_available": False},
            {"id": "paymongo", "kind": "payment", "connection_available": False},
            {"id": "maya", "kind": "payment", "connection_available": False},
        ],
    }


def test_market_review_and_policy_drafts_do_not_enable_regulated_actions() -> None:
    client = TestClient(app, base_url="http://localhost")
    markets = client.get("/api/v1/settings/markets").json()
    assert markets == [{"region": "PH", "name": "Philippines", "stage": "under-review",
                        "tax_issuance": False, "payment_collection": False}]
    for key in ("terms-of-service", "privacy-policy", "retention"):
        response = client.get(f"/api/v1/settings/policies/{key}")
        assert response.status_code == 200
        policy = response.json()
        assert policy["status"] == "published" and policy["version"] == list(PUBLISHED[key])[-1]
        assert all(section["body"] for section in policy["sections"])
    assert client.get("/api/v1/settings/policies/unsupported").status_code == 422


def test_market_catalog_separates_locale_choices_and_available_capabilities() -> None:
    client = TestClient(app, base_url="http://localhost")
    response = client.get("/api/v1/settings/catalog")
    assert response.status_code == 200
    data = response.json()
    assert len({row["code"] for row in data["countries"]}) == 250
    assert len({row["code"] for row in data["languages"]}) == 184
    assert data["ui_translation_languages"] == translated(CONTRACTS / "languages")
    currencies = {row["code"]: row for row in data["currencies"]}
    assert len(currencies) == 178
    assert sum(row["draft_calculation"] for row in currencies.values()) == 165
    assert sum(row["complete_draft_storage"] for row in currencies.values()) == 165
    assert [currencies[code]["minor_units"] for code in ("JPY", "PHP", "KWD", "CLF", "XAU")] == [
        0, 2, 3, 4, None,
    ]



def test_review_policies_disclose_actual_draft_and_provider_boundaries() -> None:
    client = TestClient(app, base_url="http://localhost")

    def sections(document: str) -> dict[str, str]:
        response = client.get("/api/v1/settings/policies/" + document)
        assert response.status_code == 200
        assert response.json()["status"] == "published"
        return {section["heading"]: section["body"] for section in response.json()["sections"]}

    privacy = sections("privacy-policy")
    terms = sections("terms-of-service")
    retention = sections("retention")
    weather = privacy["Optional weather background"]
    assert "web feature" not in weather
    for fact in ("off by default", "one tenth of a degree", "MET Norway", "IP address", "logs", "signing out"):
        assert fact in weather
    ai = privacy["Assistant and AI providers"]
    # What a chat sends, where it goes, what stays out and how to stop: a reader must find all four.
    for fact in ("off until you allow them", "up to 12 messages", "today’s date", "OpenRouter", "What you type yourself",
                 "does not add your name, email address, client list", "turn AI answers off at any time"):
        assert fact in ai
    assert "not a person" in ai and "not a person" in terms["Suggestions and AI"]
    assert "You check it, choose the person and send it yourself" in terms["Messages in other apps"]
    assert "does not send on these apps by itself" in privacy["Messages in other apps"]
    assert "read on your device and is not sent to us" in privacy["Invoices, client records and profiles"]
    assert "Browser print" in privacy["PDF export and sharing"]
    assert "They do not come from a bank, a payment company or a tax authority" in privacy["Personal dashboard"]
    refunds = terms["Canceling and refunds"]
    assert "through Apple" in refunds and "use Google Play" in refunds
    assert "Vayad cannot cancel a store subscription or issue a store refund" in refunds
    assert "Opening Compare plans or previewing a design costs nothing" in terms["Plans and charges"]
    assert "does not delete the account immediately" in retention["Recurring invoices and request history"]
    designs = privacy["Optional design generation"]
    for fact in ("off until you allow them", "the look you describe", "OpenRouter", "turn AI designs off at any time"):
        assert fact in designs
    assert "bank name, account name and account number" in privacy["Invoices, client records and profiles"]
    assert "United States" in privacy["Hosting and identity providers"]
    assert "Sydney, Australia" in privacy["Hosting and identity providers"]
    assert "cookie" in privacy["Storage and sign-in protection"]
    assert "at least 18" in terms["Who can use Vayad"]
    # The page itself carries no disclaimer (owner's decision, 26 December 2026), so the terms must say what an invoice is.
    assert "does not register or certify invoices with a tax authority" in terms["Your invoices"]
    assert "does not collect payments" in terms["Your invoices"]
    assert "not an official receipt or proof that a payment was made" in terms["Your invoices"]
    assert "[OWNER" not in str([privacy, terms, retention]) and "[LEGAL" not in str([privacy, terms, retention])
    assert "no promise of immediate backup erasure" in retention["Backups and signed-out devices"]


def test_help_distinguishes_a_recorded_payment_from_a_bank_transfer() -> None:
    published = json.loads((CATALOG_PATH.parents[1] / "policies/documents.json").read_text("utf-8"))
    answers = {row["heading"]: row["body"] for row in published["support"]["sections"]}
    paid = answers["How do I note that a client paid me?"]
    assert "paid in full" in paid and "pauses email follow-ups" in paid
    assert "does not check your bank or wallet" in paid
    follow_ups = answers["How do automatic follow-ups work?"]
    for phrase in ("balance", "already being sent", "all follow-ups to that address", "check your bank"):
        assert phrase in follow_ups
    assert "goes on until you remove it" not in paid


def test_public_help_preserves_contact_and_explains_support_limits() -> None:
    published = json.loads((CONTRACTS / "policies/documents.json").read_text("utf-8"))
    answers = {row["heading"]: row["body"] for row in published["support"]["sections"]}
    assert "personalized email support" in answers["What do Free and Premium include?"]
    contact = answers["How do I contact support?"]
    for fact in ("without signing in", "billing", "privacy", "support@nasrinai.com"):
        assert fact in contact
    deletion = {row["heading"]: row["body"] for row in published["delete-account"]["sections"]}
    assert "MET Norway" in deletion["Which data is affected"]


# What each published version said. Add a line for a new version and never change one: people agreed to these words, and
# someone may ask which text was in force on a certain day.
PUBLISHED = {
    "terms-of-service": {
        "2026-12-26.1": "087cee2810ffb9b07b03b092e3fa0f04ae7a5d7745180b5d0e5d01617d79e527",
        "2026-12-26.2": "6ccef8d937a27ea59eb151e5f39167447afc1db18974246aca1ba47d12d3c160",
        "2026-12-26.3": "9a0716abc4ed0eac82da38f8df0d17c41078107ef4cb7491ddff7013a20b3f50",
        "2026-12-28.1": "2f51d1bf7481bf68544853ed2b272bf37a7b978311319c04c8dcc33d0fd10650",
        "2026-12-29.1": "934d155f0614a4c29b992f275d91a81a99ee8a33908753255a60aa1801b109e0",
        "2026-12-30.1": "5ba6f8562ee581eb9442a8abae19e0fc0f909e8489add3f6c3fb6ad836a7f042",
    },
    "privacy-policy": {
        "2026-12-26.1": "3d3b0e623afe03773e9b4bafb2892768b3b161da8816fb8bf4aeb27ea7df4b5c",
        "2026-12-26.2": "60e8a70ed5d50cc86c6eedb4a7dff663c65df3e376ee331ae4d7e80b6c156f51",
        "2026-12-26.3": "0be69c16e823f93f1519b512d4076bc502ffccaf860e5f0a44ef057fb72a2133",
        "2026-12-28.1": "2e9314a3952bcf751a785152482b81e60b03092afdb3cf2b3dd621eb662ffc76",
        "2026-12-29.1": "88b9512a23ddc026bd3dac0ed8bc8d2a26cefc75ba950e1536b9229a102e800e",
        "2026-12-30.1": "9a820b87d84a1f1b206d25ff8c41badacbcb5bdf5b2043589c9d5fb68f7e127b",
        "2026-12-30.2": "5252064f2a100c4171b3d1f97708d66c85a2053173a65db65ac08955c4eb1653",
    },
    "retention": {
        "2026-12-26.1": "17a87ac4af914657d4474b2b24eccb4de166a72d998c7a89a04afb46788ac1f5",
        "2026-12-26.2": "f29207ea9be8b9b9df9a85833236670d6418355a41dbeeb9d85c30e33206093e",
        "2026-12-26.3": "1882b22fb31833b303e329f3c0a2ed0856ec40d4676f76eea7d4654a6a2ab601",
        "2026-12-28.1": "739b437954d86ab6417be5f76c9ef26633d03372e8dcb2047d916273d01ec3ec",
        "2026-12-30.1": "4eb31dfe2f44cd7075f945c8ca4065027c8c9bb74353aa475211567aa3f7084f",
    },
    "delete-account": {
        "2026-12-26.1": "65cfdfd7cf5e6c363d32a4fcf808067162f9fd55b0d32021149de7aeeffd5b09",
        "2026-12-26.2": "ebf7228ba75b182e3051f551ecfe9ff91e1e20277017f6c3af3ad3f78e47bfa7",
        "2026-12-26.3": "086ab2772bb43cfa084e2dc86fcc07bf7e91b56faf38a6b05f6e9c73bc9b980c",
        "2026-12-28.1": "11ef926cc4dba346f1e464947be05b65f0637658b5d8032ad7f93c69ca5c7dd9",
        "2026-12-29.1": "0bb91825b00b689b7ff567827a34d3f7a9ab72a2a4becdcf0a3fe7611d1dc25b",
        "2026-12-30.1": "f96991edc6aeb60482843f17023721455c60fc3b72683ffbc64c0124b378907a",
        "2026-12-30.2": "e059926eee67cec692e91d1a6bfbd5b3fc28db4128403a44c90c08c9cb01b19f",
    },
}


def test_a_policy_never_changes_without_a_new_version() -> None:
    published = json.loads((CATALOG_PATH.parents[1] / "policies/documents.json").read_text("utf-8"))
    assert set(PUBLISHED) == {name for name, document in published.items() if "version" in document}
    for name, versions in PUBLISHED.items():
        document = published[name]
        words = json.dumps([document["title"], document["sections"]], ensure_ascii=False, sort_keys=True)
        assert versions.get(document["version"]) == sha256(words.encode()).hexdigest(), f"Give {name} a new version and add its line here"
        assert document["version"] == list(versions)[-1], f"{name} went back to an older version"


def test_policies_keep_one_promise_on_time_and_name_where_to_complain() -> None:
    """The privacy team counts 30 calendar days. A page that says anything else would break that promise."""
    client = TestClient(app, base_url="http://localhost")

    def text(document: str) -> str:
        return "\n".join(row["body"] for row in client.get("/api/v1/settings/policies/" + document).json()["sections"])

    published = json.loads((Path(__file__).resolve().parents[3] / "contracts/policies/documents.json").read_text("utf-8"))
    everything = json.dumps(published, ensure_ascii=False)
    assert "working days" not in everything
    assert "within 30 days" in text("privacy-policy")
    for document in ("delete-account", "support"):
        assert "within 30 days" in json.dumps(published[document], ensure_ascii=False)
    assert published["delete-account"]["version"] == published["privacy-policy"]["version"]
    rights = next(row["body"] for row in published["privacy-policy"]["sections"] if row["heading"] == "Rights where you live")
    places = [paragraph.split(":")[0] for paragraph in rights.split("\n\n") if ": " in paragraph]
    assert places == [
        "Philippines", "European Union, EEA and Switzerland", "United Kingdom", "California", "Other US states", "Brazil",
        "Canada", "Australia and New Zealand", "Singapore", "Everywhere else",
    ]
    for promise in ("certified", "guarantee compliance", "fully compliant"):
        assert promise not in everything.lower()


def test_revision_is_validated_and_not_taken_from_request() -> None:
    import os
    from unittest.mock import patch

    client = TestClient(app, base_url="http://localhost")
    for revision in ("bad\r\nvalue", "", "f" * 40):
        with patch.dict(os.environ, VERCEL_GIT_COMMIT_SHA=revision):
            for path in ("health", "capabilities", "settings/status"):
                response = client.get("/api/v1/" + path, headers={"X-Vayad-Revision": "0" * 40})
                expected = revision if len(revision) == 40 else None
                assert response.headers.get("x-vayad-revision") == expected


def test_public_operator_and_privacy_channels_are_present_in_every_policy() -> None:
    client = TestClient(app, base_url="http://localhost")
    for document in ("terms-of-service", "privacy-policy", "retention"):
        notice = client.get(f"/api/v1/settings/policies/{document}").json()
        assert notice["version"] == list(PUBLISHED[document])[-1] and notice["status"] == "published"
        text = "\n".join(section["body"] for section in notice["sections"])
        for contact in ("NasrinAI", "support@nasrinai.com", "Nasrin Abubakar", "dpo@nasrinai.com"):
            assert contact in text
        assert "postal contact" not in text.lower(), "The owner does not publish a physical address"
        assert "MOVO" not in text.upper()


def test_every_country_suggests_real_money_a_date_order_and_languages() -> None:
    regions = json.loads((CATALOG_PATH.parent / "regions.json").read_text(encoding="utf-8"))
    assert list(regions) == [row["code"] for row in CATALOG["countries"]]
    for country, region in regions.items():
        assert set(region) == {"currencies", "dates", "languages", "calling"}, country
        assert region["dates"] in {"dmy", "mdy", "ymd"}, country
        assert set(region["currencies"]) <= set(MINOR_UNITS), country
        assert region["calling"] is None or region["calling"].isdecimal(), country
    # Nobody lives there for good.
    assert [c for c in regions if not regions[c]["currencies"]] == ["AQ"]
    assert [c for c in regions if not regions[c]["languages"]] == ["AQ", "HM"]
    # A few that a wrong rule would get wrong: the only one without its own file, own money next to the dollar, thin data.
    assert (regions["US"]["dates"], regions["PH"]["dates"], regions["MT"]["dates"], regions["JP"]["dates"]) == ("mdy", "mdy", "dmy", "ymd")
    assert (regions["HT"]["currencies"][0], regions["PA"]["currencies"][0], regions["XK"]["currencies"][0]) == ("HTG", "PAB", "EUR")
    assert {"en", "fil", "ceb"} <= set(regions["PH"]["languages"])


def test_a_language_counts_once_it_has_a_file(tmp_path: Path) -> None:
    assert translated(tmp_path) == ["en"]
    for name in ("index.json", "fil.json", "ceb.json", "README.md"):
        (tmp_path / name).write_text("{}", encoding="utf-8")
    assert translated(tmp_path) == ["en", "ceb", "fil"]


def test_plan_terms_match_live_checkout_and_essential_support() -> None:
    docs = json.loads((CONTRACTS / "policies/documents.json").read_text("utf-8"))

    def part(doc: str, heading: str) -> str:
        body = next(item["body"] for item in docs[doc]["sections"] if item["heading"] == heading)
        assert isinstance(body, str)
        return body

    plans = part("terms-of-service", "Plans and charges")
    for phrase in ("monthly", "annual", "automatically", "Apple", "Google Play"):
        assert phrase in plans
    for doc in ("terms-of-service", "privacy-policy", "support"):
        assert "Premium is not on sale yet" not in json.dumps(docs[doc])
    purchases = part("privacy-policy", "Purchases")
    for phrase in ("encrypted", "account", "purchase token", "restore", "card"):
        assert phrase in purchases
    assert "45 days" in part("retention", "Subscription records")
    assert "store purchase records" in part("delete-account", "Which data is affected")
