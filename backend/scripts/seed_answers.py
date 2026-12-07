"""Answers to each category's default verification questions, for seeded found items.

Each answer fits its question: colour questions get the item's own colour,
"whose name" gets a first name, "how many keys" a number, and so on. The
answer for an item is derived from the item itself, so the seed's claims
(seed_activity) can give the same answers the item's secret was hashed from.
"""
import random

from app.models import Item

NAMES = ["Ahmed", "Fatima", "Mohammed", "Maryam", "Ali", "Noor", "Hassan", "Zainab", "Omar", "Sara", "Khalid", "Layla"]
COLOUR = "item colour"  # use the item's own colour
COLOURS = ["black", "white", "blue", "red", "green", "grey", "brown", "silver", "pink", "yellow"]
WALLPAPERS = ["family photo", "beach", "mountains", "a cat", "football team", "flowers", "the night sky"]
STICKERS = ["NASA", "Python", "Bahrain flag", "university logo", "cartoon cat", "smiley face"]

# category code -> one list of possible answers per default question (same order as the questions).
ANSWERS: dict[str, list[list[str] | str]] = {
    "wallets": [COLOUR, NAMES],
    "phones": [WALLPAPERS, COLOURS + ["clear"]],
    "keys": [["bottle opener", "small teddy bear", "football keychain", "USB stick", "torch"],
             ["one", "two", "three", "four"]],
    "id-cards": [NAMES, COLOURS],
    "bags": [COLOUR, ["a pen", "laptop charger", "notebook", "water bottle", "calculator", "umbrella"]],
    "laptops": [WALLPAPERS, STICKERS],
    "headphones": [COLOUR, [f"{n}'s AirPods" for n in NAMES[:8]]],
    "glasses": [COLOUR, COLOURS],
    "bottles": [COLOUR, STICKERS],
    "clothing": [COLOUR, ["S", "M", "L", "XL"]],
    "jewelry": [["gold", "silver", "rose gold", "leather"], ["forever", "2024", "my initials", "nothing"]],
    "books": [["Calculus", "Physics", "Accounting", "Marketing", "Data Structures", "English"], NAMES],
    "umbrellas": [COLOUR, ["plain", "stripes", "polka dots", "checks", "flowers"]],
    "chargers": [COLOUR, ["USB-C", "Lightning", "Micro-USB"]],
    "watches": [COLOUR, ["analogue hands", "digital time", "step count", "heart rate"]],
}


def answers_for(item: Item) -> list[str]:
    """The answers to the item's category questions, the same every time for the same item."""
    # Only fields that survive a round trip through MongoDB (it keeps dates to the millisecond).
    pick = random.Random(f"{item.title}|{item.date.date().isoformat()}|{item.location.building}")
    out = []
    for pool in ANSWERS[item.category]:
        if pool == COLOUR:
            out.append(item.attributes.color or pick.choice(COLOURS))
        else:
            out.append(pick.choice(pool))
    return out
