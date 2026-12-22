"""Loading the SMS Spam Collection, and a small made-up corpus for the tests (Chapter 49). Complete."""

import pathlib

import numpy as np

from fetch import PATH


def load_sms(path=PATH):
    """Returns (texts, labels): a list of messages, and an array of 1 for spam and 0 for ham.

    Each line of the file is a label, a tab, and the message. Run fetch.py first.
    """
    path = pathlib.Path(path)
    if not path.exists():
        raise FileNotFoundError(f"{path} is missing: run `uv run python fetch.py` first")
    texts, labels = [], []
    for line in path.read_text(encoding="utf-8").splitlines():
        label, text = line.split("\t", 1)
        texts.append(text)
        labels.append(1 if label == "spam" else 0)
    return texts, np.array(labels)


HAM = [
    "ok see you at {time}",
    "can you pick up {item} on the way home",
    "sorry i'll call you later, in a meeting",
    "are we still on for {day}?",
    "lol that was so {adj}",
    "i'm at the {place}, where are you",
    "thanks for the {item}, it was {adj}",
    "are you free on {day}? want to get {item}",
    "call me when you get to the {place}",
    "don't forget {item} for {day}",
]
SPAM = [
    "WINNER! you have won a {prize}. call {number} now to claim",
    "FREE {prize} for you! text {code} to {number}",
    "URGENT: your account has a {money} credit. reply {code} to {number}",
    "you have been selected for a {money} award. call {number} today",
    "congratulations! claim your {prize} at {number} before {day}",
    "your {prize} is waiting. call {number} or text {code}",
]
FILL = {
    "time": ["6", "7pm", "noon", "half 8", "the usual time"],
    "item": ["milk", "bread", "the tickets", "pizza", "coffee", "the charger"],
    "day": ["monday", "friday", "saturday", "tomorrow", "the weekend"],
    "adj": ["funny", "weird", "great", "bad", "nice"],
    "place": ["station", "library", "gym", "office", "pub"],
    "prize": ["holiday", "phone", "cash prize", "voucher", "camera"],
    "code": ["WIN", "CLAIM", "YES", "GO", "PRIZE"],
}


def make_messages(n, seed=0, spam_share=0.15, repeat_share=0.1):
    """n made-up messages: (texts, labels). About spam_share are spam, and about repeat_share are
    exact copies of an earlier message, as the real collection has. Seeded, so the same every run."""
    rng = np.random.default_rng(seed)
    texts, labels = [], []
    for _ in range(n):
        if texts and rng.random() < repeat_share:
            i = int(rng.integers(len(texts)))
            texts.append(texts[i])
            labels.append(labels[i])
            continue
        spam = rng.random() < spam_share
        template = (SPAM if spam else HAM)[int(rng.integers(len(SPAM if spam else HAM)))]
        values = {key: options[int(rng.integers(len(options)))] for key, options in FILL.items()}
        values["number"] = str(int(rng.integers(10000, 99999)))
        values["money"] = f"£{int(rng.integers(1, 50)) * 100}"
        texts.append(template.format(**values))
        labels.append(int(spam))
    return texts, np.array(labels)
