"""A Refund reverses an earlier Purchase, so it belongs in that Purchase's
Category: "AMAZON MKTP REFUND" is Shopping because Amazon purchases are,
whatever its own wording suggests to the predictor."""

import re
from dataclasses import dataclass
from datetime import date

from backend.prediction.base import Prediction, Query
from backend.prediction.examples import clean

# Words a Refund's description adds that don't name the merchant.
_REFUND_WORDS = {"refund", "return", "returned", "credit", "reversal", "adjustment", "adj", "rfnd"}


def merchant(description: str) -> str | None:
    """The first meaningful word of the merchant, "amazon" for both
    "AMAZON MKTP US*2K4" and "AMAZON MKTP REFUND"; None if there's none."""
    for word in clean(description).split():
        word = re.sub(r"[^a-z]", "", word)
        if len(word) >= 3 and word not in _REFUND_WORDS:
            return word
    return None


@dataclass(frozen=True)
class KnownPurchase:
    description: str
    date: date
    category: str
    confidence: float | None
    by_user: bool  # its Category is an Override


def follow_purchases(items: list[Query], predictions: list[Prediction], known: list[KnownPurchase]) -> list[Prediction]:
    """`predictions` with each Refund's Category taken from a Purchase at the
    same merchant: one the user categorised first, else the latest one on or
    before the Refund, else the latest at all. `known` is Purchases outside
    `items`; Purchases inside it use their new prediction."""
    by_merchant: dict[str, list[KnownPurchase]] = {}
    batch = [
        KnownPurchase(description, day, category, confidence, False)
        for (description, _, kind, day), (category, confidence) in zip(items, predictions)
        if kind == "purchase"
    ]
    for purchase in [*known, *batch]:
        key = merchant(purchase.description)
        if key:
            by_merchant.setdefault(key, []).append(purchase)

    followed = []
    for (description, _, kind, day), prediction in zip(items, predictions):
        candidates = by_merchant.get(merchant(description) or "", []) if kind == "refund" else []
        if candidates:
            best = max(candidates, key=lambda p: (p.by_user, p.date <= day, p.date))
            prediction = (best.category, best.confidence)
        followed.append(prediction)
    return followed
