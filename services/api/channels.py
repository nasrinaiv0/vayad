"""The apps a message can go through, and which of them an automation can send with.

message_plans.Channel is the same list, for reminders a person sends themselves. It cannot be
imported here: message_plans reaches the automation rules through the mailbox code.
"""
from typing import Literal

Channel = Literal["email", "whatsapp", "messenger", "instagram", "viber", "telegram", "line", "sms"]


def channel_ready(channel: Channel) -> bool:
    """Whether an automation has a sender for this channel. The only place that decides it.

    Ready is not live: email delivery stays behind its own switch. Every other channel can be
    planned and previewed, and its steps are held until a sender exists and this says so.
    """
    return channel == "email"
