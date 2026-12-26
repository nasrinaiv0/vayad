"""The apps a message can go through, and which of them an automation can send with.

Reminders a person sends themselves use the same list. Nothing is imported here, because the
automation rules and the mailbox code both read it.
"""
from typing import Literal

Channel = Literal["email", "whatsapp", "messenger", "instagram", "viber", "telegram", "line", "sms"]


def channel_ready(channel: Channel) -> bool:
    """Whether an automation has a sender for this channel. The only place that decides it.

    Ready is not live: email delivery stays behind its own switch. Every other channel can be
    planned and previewed, and its steps are held until a sender exists and this says so.
    """
    return channel == "email"
