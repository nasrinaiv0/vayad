"""Carry out one approved account deletion.

    uv run --locked python -m tools.delete_account REQUEST_ID               only looks, and says what it would do
    uv run --locked python -m tools.delete_account REQUEST_ID --carry-out   deletes, after a typed confirmation

For any database that isn't on this computer, add --live. A business with issued invoices and no other member is kept,
without the person, only with --keep-business-records.

Needs VAYAD_PRIVACY_DATABASE_URL, for a login that can assume only vayad_privacy_reviewer. It also needs the server's
VAYAD_APPLE_* settings when Apple's access is stored, and VAYAD_MAIL_CREDENTIAL_* when a Google mailbox or a Telegram bot is
connected.
Prints no personal data. After any failure, run the same command again: no step harms when it is repeated.
"""
import argparse
import os
import sys
from collections.abc import Sequence
from datetime import date
from typing import Any
from uuid import UUID

import psycopg
from pydantic import BaseModel, ConfigDict, Field

from services.api.apple_deletion import apple_deletion_setup, disconnect_for_request
from services.api.apple_revocation import AppleRevocationError
from services.api.channels import Provider, telegram, wire
from services.api.channels.accounts import Binding
from services.api.channels.accounts import unseal as open_message_access
from services.api.google_revocation import withdraw_google
from services.api.mail import MailCredentialUnavailable, Transport
from services.api.mail_connections import credential_keys
from services.api.mail_vault import MailCredentialKeys
from services.api.mailbox_vault import MailboxBinding, OAuthAccess, unseal
from services.api.provider_http import ProviderHttpTransport, ProviderTransportError
from tools.privacy_database import is_on_this_computer, reviewer_database

# Tests replace these two. They only ever reach the addresses in provider_http.py and channels/wire.py.
transport: Transport = ProviderHttpTransport()
message_wire: wire.Wire = wire.https

RECORDS = {
    "public.invoice_drafts": "Drafts", "public.workspace_clients": "Clients", "public.business_profiles": "Business details",
    "public.recurring_draft_rules": "Repeating drafts", "public.recurring_draft_runs": "Repeating draft history",
    "public.workspace_members": "Places in a business", "vayad_private.personal_mailboxes": "Connected mailboxes",
    "vayad_private.personal_mailbox_states": "Mailbox sign-ins under way", "vayad_private.personal_mailbox_attempts": "Mailbox connection attempts",
    "vayad_private.personal_mailbox_sends": "Codes of sent emails", "vayad_private.follow_ups": "Follow-ups",
    "vayad_private.follow_up_settings": "Follow-up settings", "vayad_private.client_designs": "Client designs",
    "vayad_private.deleted_draft_revisions": "Numbers of deleted drafts", "vayad_private.subscription_entitlements": "Plan",
    "vayad_private.terms_acceptances": "Accepted terms", "vayad_private.message_plans": "Planned reminders",
    "vayad_private.message_accounts": "Connected message accounts", "vayad_private.message_agreements": "Clients' answers about automatic reminders",
    "vayad_private.message_approvals": "Automatic reminders turned on", "vayad_private.message_sends": "Automatic reminders sent",
}
STOPS = {
    "not_in_review": "The request is not in review ({}). Start the review in the console first.",
    "on_hold": "On hold ({}). Release it in the console first.",
    "console_owner": "This account runs Vayad. Give the console to another account first.",
    "backup_copy": "{} old copy of the tables still holds this person's records. Remove the vayad_backup schema first, with the owner's approval.",
    "business_needs_owner": "{} shared business would have no owner. Its members need another owner first.",
    "business_has_invoices": "{} business has issued invoices and no other member. Decide first. --keep-business-records keeps it without the person.",
    "stored_files": "{} stored files belong to this account. Remove them first.",
    "no_delete_rule": "{} has no rule for what happens when an account goes. It needs a migration first.",
    "no_right_to_delete": "The database's owner has no right to delete a sign-in account. Nothing can be deleted from here.",
}
# What only the person can do, because the provider lets nobody else do it.
BY_THE_PERSON = {
    "apple": "They sign in with Apple and didn't confirm there: they remove Vayad under Apple Account, Sign in with Apple.",
    "gmail": "Google: they remove Vayad at myaccount.google.com/connections.",
    "outlook": "Microsoft: they remove Vayad at account.live.com/consent/Manage.",
    "password": "They delete the app password they made for Vayad, at Yahoo, iCloud or their own mail service.",
    "telegram": "Telegram: they delete the bot in BotFather, or change its token there.",
    "whatsapp": "WhatsApp: they remove Vayad's address and the access token in their app at Meta.",
    "line": "LINE: they remove Vayad's address and renew the access token in the LINE Developers Console.",
    "twilio": "Twilio: they remove Vayad's address from their number and change the auth token.",
}


class Stopped(Exception):
    """A message for the operator, without personal data. Nothing was deleted."""


class Report(BaseModel):
    """What vayad_private.deletion_report answers. The email address in it is never read here."""
    model_config = ConfigDict(extra="ignore", hide_input_in_errors=True)
    account: bool
    status: str
    due_on: date
    told: bool = False
    stops: dict[str, int | str] = Field(default_factory=dict)
    removes: dict[str, int] = Field(default_factory=dict)
    usage_records: int = 0
    shared_clients: int = 0
    own_businesses: int = 0
    history_names: int = 0
    kept_references: int = 0
    apple: bool = False
    apple_grant: bool = False


class Mailbox(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)
    id: UUID
    owner: UUID = Field(repr=False)
    provider: str
    address: str = Field(repr=False)
    credential: bytes = Field(repr=False)
    held_elsewhere: bool


class MessageAccount(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)
    id: UUID
    owner: UUID = Field(repr=False)
    provider: Provider
    credential: bytes = Field(repr=False)
    held_elsewhere: bool


Database = psycopg.Connection[tuple[object, ...]]


def read_report(db: Database, request: UUID) -> Report | None:
    row = db.execute("select vayad_private.deletion_report(%s)", (request,)).fetchone()
    return None if row is None or row[0] is None else Report.model_validate(row[0])


def read_mailboxes(db: Database, request: UUID) -> list[Mailbox]:
    rows = db.execute("select id, owner_id, provider, address, credential, held_elsewhere from vayad_private.deletion_mailboxes(%s)",
                      (request,)).fetchall()
    return [Mailbox.model_validate(dict(zip(Mailbox.model_fields, row, strict=True))) for row in rows]


def read_message_accounts(db: Database, request: UUID) -> list[MessageAccount]:
    rows = db.execute("select id, owner_id, provider, credential, held_elsewhere from vayad_private.deletion_message_accounts(%s)", (request,)).fetchall()
    return [MessageAccount.model_validate(dict(zip(MessageAccount.model_fields, row, strict=True))) for row in rows]


def reasons(report: Report, *, keep_business: bool) -> list[str]:
    return [STOPS.get(name, name + ": {}").format(value) for name, value in report.stops.items()
            if not (keep_business and name == "business_has_invoices")]


def describe(report: Report, mailboxes: Sequence[Mailbox], accounts: Sequence[MessageAccount]) -> list[str]:
    counts = {RECORDS.get(name, name): count for name, count in report.removes.items()}
    counts["Clients"] = counts.get("Clients", 0) - report.shared_clients
    counts |= {"AI usage records": report.usage_records, "Businesses with no other member and no invoices": report.own_businesses}
    lines = ["", "Deleted with the account, and everything inside it:"]
    lines += [f"  {name}: {count}" for name, count in counts.items() if count > 0]
    google = sum(box.provider == "gmail" and not box.held_elsewhere for box in mailboxes)
    first = [*(["Apple is disconnected."] if report.apple_grant else []), *([f"Access to {google} Google mailbox is withdrawn at Google."] if google else []),
             *(["Telegram stops passing on what clients write to the bot."] if bots(accounts) else [])]
    if first:
        lines += ["", "Before that:", *(f"  {line}" for line in first)]
    return lines + ["", "Stays, without a link to the person:", *(f"  {line}" for line in kept(report))]


def kept(report: Report) -> list[str]:
    lines = ["The request itself: its number, its dates and that it was carried out.",
             "Vayad's own log of changes to the plan and the request, without the person.",
             "The email address, only until you have told the person, and never longer than 90 days."]
    if report.shared_clients:
        lines.append(f"{report.shared_clients} shared clients, which belong to a business with other members or with issued invoices.")
    if report.history_names:
        lines.append(f"{report.history_names} lines in the history of a business. They now say “deleted-account”.")
    if report.kept_references:
        lines.append(f"{report.kept_references} approvals or corrections in the books of a business, which can't be changed.")
    if "business_has_invoices" in report.stops:
        lines.append(f"{report.stops['business_has_invoices']} business with issued invoices. Tax law asks to keep them. Its automation is paused.")
    return lines


def by_the_person(report: Report, mailboxes: Sequence[Mailbox], unopened: bool, accounts: Sequence[MessageAccount], bot_left: bool) -> list[str]:
    providers = {box.provider for box in mailboxes}
    needed = {"apple": report.apple and not report.apple_grant,
              "gmail": unopened or any(box.provider == "gmail" and box.held_elsewhere for box in mailboxes),
              "outlook": "outlook" in providers, "password": bool(providers - {"gmail", "outlook"}), "telegram": bot_left}
    # Semaphore calls nobody, and its key is deleted with the account.
    needed |= {account.provider: True for account in accounts if account.provider in ("whatsapp", "line", "twilio")}
    return [BY_THE_PERSON[name] for name, wanted in needed.items() if wanted]


def bots(accounts: Sequence[MessageAccount]) -> list[MessageAccount]:
    """The Telegram bots that only this account uses. Telegram is the one service that Vayad itself told where to pass on replies."""
    return [account for account in accounts if account.provider == "telegram" and not account.held_elsewhere]


def saved_keys(what: str) -> MailCredentialKeys:
    keys = credential_keys()
    if keys is None:
        raise Stopped(f"{what} is connected. Set VAYAD_MAIL_CREDENTIAL_KEYS and VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY, then run this again.")
    return keys


def disconnect_apple(db: Database, request: UUID) -> None:
    setup = apple_deletion_setup()
    if setup is None:
        raise Stopped("Apple's access is stored. Set the VAYAD_APPLE_ settings of the server, then run this again.")
    try:
        done = disconnect_for_request(db, request, setup=setup, apple=transport)
    except (AppleRevocationError, ProviderTransportError):
        raise Stopped("Apple didn't confirm. Nothing was deleted. Run this again in a few minutes.") from None
    if done:
        print("Apple is disconnected.")


def withdraw_mailboxes(mailboxes: Sequence[Mailbox]) -> bool:
    """Withdraw at Google. True when an access couldn't be opened, so that the person has to remove Vayad themselves."""
    google = [box for box in mailboxes if box.provider == "gmail" and not box.held_elsewhere]
    unopened = False
    for box in google:
        keys = saved_keys("A Google mailbox")
        try:
            access = unseal(keys, MailboxBinding(box.owner, box.id, "gmail", box.address), box.credential)
        except MailCredentialUnavailable:
            unopened = True
            continue
        if not isinstance(access, OAuthAccess):
            unopened = True
        elif not withdraw_google(access.refresh, transport):
            raise Stopped("Google didn't confirm. Nothing was deleted. Run this again in a few minutes.")
        else:
            print("Access to a Google mailbox is withdrawn.")
    return unopened


def leave_telegram(accounts: Sequence[MessageAccount]) -> bool:
    """Ask Telegram to pass on nothing more. True when it can't be done from here, so that the person has to do it."""
    left_over = False
    for bot in bots(accounts):
        keys = saved_keys("A Telegram bot")
        try:
            access = open_message_access(keys, Binding(bot.owner, bot.id, bot.provider), bot.credential)
        except MailCredentialUnavailable:
            left_over = True
            continue
        if not isinstance(access, telegram.TelegramAccess):
            left_over = True
            continue
        answer = telegram.leave(message_wire, access)
        if isinstance(answer, wire.Sent):
            raise Stopped("Telegram didn't confirm. Nothing was deleted. Run this again in a few minutes.")
        if answer.status == 200:
            print("Telegram passes on nothing more.")
        else:
            left_over = True
    return left_over


def erase(db: Database, request: UUID, *, keep_business: bool) -> None:
    try:
        db.execute("select vayad_private.erase_account(%s, %s)", (request, keep_business)).fetchone()
    except psycopg.errors.ObjectNotInPrerequisiteState:
        raise Stopped("Something changed while this ran. Nothing was deleted. Run this again without --carry-out to see what.") from None
    after = read_report(db, request)
    if after is None or after.account or after.status != "completed":
        raise Stopped("The account is still there. Run this again without --carry-out to see why.")


def confirmed(request: UUID, *, live: bool) -> bool:
    phrase = f"delete {str(request)[:8]}" + (" on the live service" if live else "")
    try:
        return input(f"\nThis can't be undone. Type “{phrase}” to go on: ").strip() == phrase
    except EOFError:
        return False


def carry_out(db: Database, request: UUID, *, live: bool, act: bool, keep_business: bool) -> int:
    report = read_report(db, request)
    if report is None:
        print("No account deletion request has that number.", file=sys.stderr)
        return 2
    print(f"Request {request}, due on {report.due_on}, {report.status.replace('_', ' ')}.")
    if not report.account:
        if report.status == "completed":
            print("The account is already deleted." + ("" if report.told else " Write to the person from the console, then mark it there."))
        elif act:
            erase(db, request, keep_business=keep_business)
            print("The account was already gone. The request is now completed.")
        else:
            print("The account is already gone. --carry-out marks the request as completed.")
        return 0

    mailboxes, accounts = read_mailboxes(db, request), read_message_accounts(db, request)
    print("\n".join(describe(report, mailboxes, accounts)))
    stops = reasons(report, keep_business=keep_business)
    if stops:
        print("\n".join(["", "Not possible yet:", *(f"  {line}" for line in stops)]), file=sys.stderr)
        return 1
    if not act:
        print("\nNothing was changed. Compare the request in the console, then add --carry-out.")
        return 0
    if not confirmed(request, live=live):
        print("Nothing was changed.", file=sys.stderr)
        return 1

    if report.apple_grant:
        disconnect_apple(db, request)
    unopened, bot_left = withdraw_mailboxes(mailboxes), leave_telegram(accounts)
    erase(db, request, keep_business=keep_business)
    print("The account is deleted. The request is completed.")
    print("\n".join(["", "Write to the person from the console, then mark it there. Tell them what is left for them:",
                     *(f"  {line}" for line in by_the_person(report, mailboxes, unopened, accounts, bot_left) or ["Nothing."])]))
    return 0


def arguments(values: list[str]) -> argparse.Namespace | None:
    parser = argparse.ArgumentParser(prog="python -m tools.delete_account", description="Carry out one approved account deletion.")
    parser.add_argument("request", type=UUID, metavar="REQUEST_ID")
    parser.add_argument("--carry-out", action="store_true", help="delete, after a typed confirmation")
    parser.add_argument("--live", action="store_true", help="the database is not on this computer")
    parser.add_argument("--keep-business-records", action="store_true", help="keep a business that has issued invoices and no other member")
    try:
        return parser.parse_args(values)
    except SystemExit as leave:
        if leave.code == 0:
            raise
        return None


def main(values: list[str]) -> int:
    chosen: Any = arguments(values)
    if chosen is None:
        return 2
    url = os.getenv("VAYAD_PRIVACY_DATABASE_URL", "")
    try:
        live = not is_on_this_computer(url)
    except ValueError:
        print("Set VAYAD_PRIVACY_DATABASE_URL to the reviewer's database address.", file=sys.stderr)
        return 2
    if live and not chosen.live:
        print("That database is not on this computer. Add --live if you mean the live service.", file=sys.stderr)
        return 2
    try:
        with reviewer_database(url) as db:
            return carry_out(db, chosen.request, live=live, act=chosen.carry_out, keep_business=chosen.keep_business_records)
    except Stopped as reason:
        print(reason, file=sys.stderr)
    except psycopg.Error as error:
        # The database's own words can hold a person's address.
        print(f"The database didn't answer as expected ({type(error).__name__}). Run this again without --carry-out to see where it stands.",
              file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
