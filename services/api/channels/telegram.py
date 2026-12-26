"""Telegram's official Bot API. A bot can only write to someone who pressed Start themselves."""
from __future__ import annotations

import hmac
import json
import re
from typing import Literal
from urllib.parse import quote

from pydantic import Field

from ..domain import StrictModel
from .stop_words import meaning
from .wire import Account, Call, Notice, Refused, Reply, Sent, Wire, ask, deliver, field_of, text_of

BASE = "https://api.telegram.org/bot"
SECRET_HEADER = "x-telegram-bot-api-secret-token"
START = re.compile(r"/start ([A-Za-z0-9_-]{32})")


class TelegramAccess(StrictModel):
    provider: Literal["telegram"] = "telegram"
    token: str = Field(repr=False, pattern=r"^[0-9]{5,15}:[A-Za-z0-9_-]{25,60}$")


def _call(access: TelegramAccess, method: str, body: dict[str, object] | None = None) -> Call:
    url = f"{BASE}{access.token}/{method}"  # the token is part of the address, so it is never logged
    if body is None:
        return Call("GET", url)
    return Call("POST", url, {"Content-Type": "application/json"}, json.dumps(body).encode())


def check(wire: Wire, access: TelegramAccess, ours: str) -> Account:
    """Who this bot is. A bot that already answers for another service is left alone. `ours` starts every address of Vayad."""
    reply = ask(wire, _call(access, "getMe"), "Telegram")
    username = field_of(reply.json(), "result", "username")
    if reply.status != 200 or not isinstance(username, str) or not re.fullmatch(r"[A-Za-z0-9_]{3,64}", username):
        raise Refused("Telegram doesn’t know this token. Copy it again from BotFather.")
    elsewhere = field_of(ask(wire, _call(access, "getWebhookInfo"), "Telegram").json(), "result", "url")
    if elsewhere and not (isinstance(elsewhere, str) and elsewhere.startswith(ours)):
        raise Refused("This bot already works for another service. Make a new bot for your reminders in BotFather.")
    return Account(text_of(field_of(reply.json(), "result", "first_name")) or username, "@" + username)


def listen(wire: Wire, access: TelegramAccess, replies: str, secret: str) -> None:
    """Asks Telegram to pass on what clients write to the bot, so that Start and STOP arrive, also a STOP from before."""
    reply = ask(wire, _call(access, "setWebhook", {
        "url": replies, "secret_token": secret, "allowed_updates": ["message", "my_chat_member"], "max_connections": 5,
        "drop_pending_updates": False}), "Telegram")
    if reply.status != 200 or field_of(reply.json(), "ok") is not True:
        raise Refused("Telegram didn’t connect this bot. Try again in a minute.")


def leave(wire: Wire, access: TelegramAccess) -> Reply | Sent:
    return deliver(wire, _call(access, "deleteWebhook", {"drop_pending_updates": False}))


def send(wire: Wire, access: TelegramAccess, to: str, text: str) -> Sent:
    reply = deliver(wire, _call(access, "sendMessage", {"chat_id": int(to), "text": text, "link_preview_options": {"is_disabled": True}}))
    if isinstance(reply, Sent):
        return reply
    answer = reply.json()
    if reply.status == 200:
        number = field_of(answer, "result", "message_id")
        return Sent("accepted", str(number)) if field_of(answer, "ok") is True and isinstance(number, int) else Sent("unknown")
    if reply.status in (401, 404):
        return Sent("reconnect")
    if reply.status == 403:  # the client blocked the bot or left Telegram
        return Sent("blocked")
    about = field_of(answer, "description")
    return Sent("refused", reason="address" if isinstance(about, str) and "chat" in about.casefold() else "text")


def signed(headers: dict[str, str], secret: str) -> bool:
    return hmac.compare_digest(headers.get(SECRET_HEADER, "").encode(), secret.encode())


def notices(body: object) -> list[Notice]:
    number = field_of(body, "update_id")
    if not isinstance(number, int):
        return []
    event = str(number)
    blocked = field_of(body, "my_chat_member")
    if blocked is not None:
        closed = field_of(blocked, "new_chat_member", "status") in ("kicked", "left")
        return [Notice(event, "blocked" if closed else "other", _chat(blocked))]
    message = field_of(body, "message")
    chat, text = _chat(message), field_of(message, "text")
    if not chat or not isinstance(text, str):
        return [Notice(event, "other")]
    if start := START.fullmatch(text.strip()):
        return [Notice(event, "start", chat, start[1])]
    return [Notice(event, meaning(text), chat)]


def _chat(message: object) -> str:
    """Only a chat with one person. A group is never one client."""
    chat = field_of(message, "chat", "id")
    return str(chat) if isinstance(chat, int) and field_of(message, "chat", "type") == "private" else ""


def link(address: str, code: str) -> str:
    return f"https://t.me/{quote(address.removeprefix('@'))}?start={code}"


def answer(chat: str, text: str) -> dict[str, object]:
    """Telegram sends this as the reply to its own notice, so Vayad doesn't have to make a request."""
    return {"method": "sendMessage", "chat_id": int(chat), "text": text}


