"""The apps a message can go through, and which of them can send by itself.

Reminders a person sends themselves use the same list. Only the standard library is imported here, because the
automation rules and the mailbox code both read it.
"""
import os
from collections.abc import Collection
from typing import Literal

Channel = Literal["email", "whatsapp", "messenger", "instagram", "viber", "telegram", "line", "sms"]
Way = Literal["telegram", "whatsapp", "line", "sms"]
"""The apps whose makers offer a business an official way to send by itself."""
Provider = Literal["telegram", "whatsapp", "line", "semaphore", "twilio"]
"""The service behind a way. Only SMS has a choice."""

SWITCHES: dict[Provider, str] = {
    "telegram": "VAYAD_TELEGRAM_ENABLED", "whatsapp": "VAYAD_WHATSAPP_ENABLED", "line": "VAYAD_LINE_ENABLED",
    "semaphore": "VAYAD_SEMAPHORE_ENABLED", "twilio": "VAYAD_TWILIO_ENABLED",
}


def way_of(provider: Provider) -> Way:
    return "sms" if provider == "semaphore" or provider == "twilio" else provider


def providers_on() -> tuple[Provider, ...]:
    """The services this installation may use. None until the owner of Vayad turns on the main switch and one of their own."""
    if os.getenv("VAYAD_MESSAGES_ENABLED") != "1":
        return ()
    return tuple(provider for provider, switch in SWITCHES.items() if os.getenv(switch) == "1")


def channel_ready(channel: Channel, connected: Collection[Channel] = ()) -> bool:
    """Whether an automation may send with this channel. The only place that decides it.

    Email is ready, and its delivery stays behind its own switch. Every other app has to be switched on here and
    connected by the business itself. A business workspace has no message account yet, so nobody passes one for it:
    its steps are planned and previewed, and held when their day comes.
    """
    return channel == "email" or (channel in connected and any(way_of(provider) == channel for provider in providers_on()))
