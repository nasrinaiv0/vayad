"""The music and the sounds of Vayad's introduction, made from numbers alone: no recording of anybody else is in them.

    node --experimental-strip-types tools/film/cues.ts > cues.json
    python tools/film/score.py cues.json score.wav        (needs numpy, scipy and soundfile)

Every sound sits on a time of apps/web/src/features/film/scenes.ts. 100 beats a minute in D major, and the sounds of
the picture are notes of the chord that is playing, so bells, clicks and music are one piece. The music makes room while
the narrator speaks. The result is the same every time.
"""
import json
import pathlib
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfilt

RATE = 44100
BEAT = .6
BAR = 4 * BEAT
rng = np.random.default_rng(8)
film = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
CUES, LENGTH = film["CUES"], film["LENGTH"]
BOXES = {box["icon"]: box for box in film["MAP_BOXES"]}
FILL, RING = film["MAP"]["fill"], film["MAP"]["ring"]
TOTAL = int((LENGTH + .4) * RATE)

NOTE = {name: at for at, name in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])}


def hz(name: str) -> float:
    return 440 * 2 ** ((NOTE[name[:-1]] + 12 * (int(name[-1]) + 1) - 69) / 12)


def clock(seconds: float) -> np.ndarray:
    return np.arange(int(seconds * RATE)) / RATE


def shape(t: np.ndarray, attack: float, fade: float = .02) -> np.ndarray:
    """In and out without a click."""
    return np.clip(t / attack, 0, 1) * np.clip((t[-1] - t) / fade, 0, 1)


def band(x: np.ndarray, low: float, high: float, order: int = 2) -> np.ndarray:
    if low <= 0:
        return sosfilt(butter(order, high, "low", fs=RATE, output="sos"), x)
    return sosfilt(butter(order, [low, high], "band", fs=RATE, output="sos"), x)


class Track:
    """A stereo line that sounds are laid on. `wet` is how much of it goes to the room."""

    def __init__(self, wet: float) -> None:
        self.sound, self.wet = np.zeros((TOTAL, 2)), wet

    def add(self, at: float, x: np.ndarray, level: float = 1, pan: float | np.ndarray = 0) -> None:
        start = int(round(at * RATE))
        x = x[max(0, -start):][:TOTAL - max(0, start)]
        side = np.broadcast_to(np.asarray(pan, dtype=float), x.shape)[:len(x)] if np.ndim(pan) == 0 else np.asarray(pan)[:len(x)]
        angle = (side + 1) * np.pi / 4
        self.sound[max(0, start):max(0, start) + len(x)] += level * np.stack([np.cos(angle), np.sin(angle)], 1) * x[:, None]


# ---- Instruments ------------------------------------------------------------------------------------------------------

def piano(note: str, seconds: float = 2.6, soft: float = .5) -> np.ndarray:
    """Felt between hammer and string: few high partials, a slow bloom, a breath of the hammer."""
    f, t = hz(note), clock(seconds)
    out = np.zeros_like(t)
    for n in range(1, 9):
        partial = f * n * np.sqrt(1 + .0004 * n * n)
        if partial > 9000:
            break
        strength = np.exp(-n * (.55 + soft)) * (1 if n > 1 else 1.25)
        for detune in (-.35, .4):
            out += strength * np.sin(2 * np.pi * (partial + detune) * t + n) * np.exp(-t * (.9 + .55 * n + f / 900))
    hammer = band(rng.standard_normal(len(t)), 200, 1400) * np.exp(-t * 70) * .05
    return (out + hammer) * shape(t, .008, .3)


def pad(notes: list[str], seconds: float, bright: float = 900) -> np.ndarray:
    """Bowed air. Two channels come from two different sets of small detunings."""
    t = clock(seconds)
    sides = []
    for side in range(2):
        x = np.zeros_like(t)
        for at, note in enumerate(notes):
            for voice in range(3):
                f = hz(note) * 2 ** ((voice - 1) * .055 / 12 + rng.normal(0, .012) / 12)
                phase = 2 * np.pi * f * t + rng.uniform(0, 6.28) + .25 * np.sin(2 * np.pi * (.11 + .03 * voice) * t + side + at)
                x += sum(np.sin(n * phase) / n ** 1.7 for n in range(1, 7)) / len(notes)
        sides.append(band(x, 90, bright, 1))
    rise = np.clip(t / min(1.4, seconds / 3), 0, 1) ** 1.5 * np.clip((seconds - t) / min(1.3, seconds / 3), 0, 1) ** 1.2
    return np.stack(sides, 1) * rise[:, None]


def pluck(note: str, seconds: float = .7) -> np.ndarray:
    """A soft wooden bar."""
    f, t = hz(note), clock(seconds)
    return (np.sin(2 * np.pi * f * t) * np.exp(-t * 7) + .22 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t * 26)
            + .05 * np.sin(2 * np.pi * f * 9.2 * t) * np.exp(-t * 60)) * shape(t, .003, .1)


def bell(note: str, seconds: float = 2.2, hard: float = .6) -> np.ndarray:
    """The partials of a small cast bell: hum, prime, minor third, fifth, octave and above."""
    f, t = hz(note), clock(seconds)
    out = np.zeros_like(t)
    for ratio, strength, decay in ((.5, .35, 1.6), (1, 1, 2.4), (1.19, .3, 3.4), (1.5, .24, 3.8), (2, .6, 3.6), (2.66, .3 * hard, 6), (4.1, .26 * hard, 9), (5.4, .16 * hard, 13)):
        out += strength * np.sin(2 * np.pi * f * ratio * t + ratio) * np.exp(-t * decay)
    return out * shape(t, .002, .3)


def low(note: str, seconds: float) -> np.ndarray:
    f, t = hz(note), clock(seconds)
    return (np.sin(2 * np.pi * f * t) + .22 * np.sin(4 * np.pi * f * t)) * shape(t, .05, .25) * np.exp(-t * .6)


def boom(seconds: float = 1.8, start: float = 92, end: float = 36) -> np.ndarray:
    t = clock(seconds)
    f = end + (start - end) * np.exp(-t * 11)
    return np.sin(2 * np.pi * np.cumsum(f) / RATE) * np.exp(-t * 2.6) * shape(t, .004, .3)


def air(seconds: float, points: list[tuple[float, float, float]], width: float = .5) -> np.ndarray:
    """Moving air: noise through a band that follows (part of the time, middle in Hz, loudness)."""
    n = int(seconds * RATE)
    noise, size = rng.standard_normal(n + 2048), 1024
    window, out = np.hanning(2048), np.zeros(n + 2048)
    parts, middles, levels = zip(*points, strict=True)
    freqs = np.fft.rfftfreq(2048, 1 / RATE)
    for start in range(0, n, size):
        u = start / n
        middle, level = np.exp(np.interp(u, parts, np.log(middles))), np.interp(u, parts, levels)
        gain = np.exp(-.5 * (np.log(np.maximum(freqs, 20) / middle) / width) ** 2)
        out[start:start + 2048] += np.fft.irfft(np.fft.rfft(noise[start:start + 2048] * window) * gain) * window * level
    return out[:n] * shape(clock(seconds)[:n], .01, .05) * 3


def tap(middle: float, seconds: float = .09, body: float = 0) -> np.ndarray:
    """A small thing touches paper, glass or wood."""
    t = clock(seconds)
    x = band(rng.standard_normal(len(t)), middle * .6, min(middle * 1.7, 19000)) * np.exp(-t * 90)
    return (x + body * np.sin(2 * np.pi * middle * .25 * t) * np.exp(-t * 55)) * shape(t, .0008, .02)


def paper(seconds: float, rough: float = 1) -> np.ndarray:
    """A sheet bends: air with grains in it."""
    x = air(seconds, [(0, 1600, .2), (.3, 3200, 1), (.75, 2300, .7), (1, 1500, 0)], .55)
    n = len(x)
    for at in rng.integers(0, max(1, n - 900), int(46 * seconds * rough)):
        grain = band(rng.standard_normal(700), 1800, 9000) * np.exp(-np.arange(700) / 90)
        x[at:at + 700] += grain * rng.uniform(.1, .6) * np.sin(np.pi * at / n)
    return x


def glide(start: str, end: str, seconds: float) -> np.ndarray:
    t = clock(seconds)
    f = hz(start) * (hz(end) / hz(start)) ** ((t / seconds) ** 1.4)
    phase = 2 * np.pi * np.cumsum(f) / RATE
    return (np.sin(phase) + .2 * np.sin(2 * phase)) * np.sin(np.pi * np.clip(t / seconds, 0, 1)) ** .7


# ---- The music --------------------------------------------------------------------------------------------------------

keys, strings, wood, bass, drums = Track(.5), Track(.35), Track(.32), Track(.04), Track(.12)

# One chord a bar: pad, bass and the four notes the figures are made of.
CHORDS = [(["D3", "A3", "E4", "F#4"], "D2", ["D4", "F#4", "A4", "E5"]), (["B2", "F#3", "D4", "E4"], "B1", ["B3", "D4", "F#4", "E5"]),
          (["G2", "D3", "B3", "F#4"], "G1", ["G4", "B4", "D5", "F#5"]),
          (["D3", "A3", "F#4"], "D2", ["D4", "F#4", "A4", "D5"]), (["C#3", "A3", "E4"], "A1", ["C#4", "E4", "A4", "E5"]), (["B2", "F#3", "D4"], "B1", ["B3", "F#4", "A4", "D5"]),
          (["G2", "D3", "B3", "E4"], "G1", ["G4", "B4", "D5", "E5"]), (["A2", "E3", "C#4"], "A1", ["A4", "C#5", "E5", "A5"]), (["F#2", "D3", "A3", "F#4"], "F#1", ["F#4", "A4", "D5", "F#5"]),
          (["E3", "B3", "D4", "G4"], "E2", ["E4", "G4", "B4", "D5"]), (["G2", "D3", "A3", "B3"], "G1", ["G4", "A4", "B4", "D5"]), (["F#2", "D3", "A3"], "F#1", ["F#4", "A4", "D5", "A5"]),
          (["E3", "B3", "G4"], "E2", ["E4", "G4", "B4", "E5"]), (["G2", "D3", "B3", "E4"], "G1", ["G4", "B4", "D5", "E5"]), (["A2", "E3", "B3", "C#4"], "A1", ["A4", "C#5", "E5", "A5"]),
          (["B2", "F#3", "D4", "A4"], "B1", ["B4", "D5", "F#5", "A5"]),
          (["G2", "D3", "B3", "F#4"], "G1", ["G4", "B4", "D5", "F#5"]), (["A2", "E3", "A3", "D4"], "A1", ["A4", "D5", "E5", "A5"]),
          (["D3", "A3", "D4", "F#4", "E5"], "D2", ["D5", "F#5", "A5", "D6"])]
#        1  2  3 | 4  5  6 | 7  8  9 |10 11 12 13 14 15 16 |17 18 19    how full each bar is
FULL = [.15, .2, .55, .5, .62, .62, .72, .85, .95, .12, .5, .72, .55, .62, .85, .95, .7, 1, .6]

for bar, ((chord, root, figure), full) in enumerate(zip(CHORDS, FULL, strict=True)):
    at = bar * BAR
    cloud = pad(chord, BAR + 1.5, 520 + 900 * full)
    strings.sound[int(at * RATE):int(at * RATE) + len(cloud)] += cloud[:max(0, TOTAL - int(at * RATE))] * (.1 + .13 * full)
    keys.add(at, piano(figure[0], 3), .24 + .1 * full, -.18)
    keys.add(at + 2.5 * BEAT if full < .3 else at + 1.5 * BEAT, piano(figure[2], 2.4, .75), .2 + .1 * full, .2)
    if full < .3:
        keys.add(at + 3.5 * BEAT, piano(figure[3], 2.2, .9), .13, .28)
        continue
    bass.add(at, low(root, BAR * .96), .22 + .12 * full)
    for step in range(8):  # The figure of the wooden bars, stronger where the bar leans.
        note = figure[(0, 2, 1, 3, 2, 1, 3, 2)[step]]
        wood.add(at + step * BEAT / 2, pluck(note), (.13 + .1 * full) * (1 if step % 4 == 0 else .62) * rng.uniform(.88, 1.06), .34 * (-1) ** step)
    if full > .6:
        for beat in range(4):
            drums.add(at + beat * BEAT, boom(.32, 118, 47), .22 * full * (1 if beat % 2 == 0 else .55))
        for step in range(8):
            drums.add(at + (step + .5) * BEAT / 2 + .012, tap(7600, .07), .1 * full * (1 if step % 2 else .55), .3)

# The three moments the whole film leans on, each with a breath of air before it.
for at, size, notes in ((CUES["land"], .8, ("G3", "D4", "B4", "F#5")), (CUES["money"], .7, ("A3", "E4", "C#5", "A5")), (CUES["launch"], 1, ("A3", "E4", "A4", "D5"))):
    drums.add(at, boom(2), .72 * size)
    drums.add(at - 1.5, air(1.5, [(0, 300, 0), (.85, 2600, .8), (1, 5200, 1)], .7), .05 * size, np.linspace(-.5, .1, int(1.5 * RATE)))
    for order, note in enumerate(notes):
        keys.add(at + order * .018, piano(note, 3.6, .25), .27 * size, (order - 1.5) * .22)
for order, note in enumerate(("D3", "A3", "F#4", "D5", "A5")):  # Home.
    keys.add(CUES["home"] + order * .05, piano(note, 3, .35), .27, (order - 2) * .2)

# ---- The sounds of the picture ------------------------------------------------------------------------------------------

near, bells, chimes = Track(.14), Track(.42), Track(.3)


def line(start: float, end: float, seconds: float) -> np.ndarray:
    return np.linspace(start, end, int(seconds * RATE))


# 1. The plane comes round the fox, lands, and dives to the message bar.
flight = CUES["land"] - CUES["arrive"]
near.add(CUES["arrive"], air(flight, [(0, 420, 0), (.45, 1500, .9), (.7, 1000, .55), (1, 500, 0)]), .16, line(-.8, .25, flight))
near.add(CUES["land"] - .02, tap(1500, .12, .8), .2)
for order, note in enumerate(("F#6", "B6", "D7")):
    bells.add(CUES["land"] + .05 + order * .09, bell(note, 1.8, .3), .035, .3 * order - .2)
dive = CUES["dock"] - CUES["dive"]
near.add(CUES["dive"], air(dive, [(0, 500, .1), (.35, 1900, 1), (.8, 900, .6), (1, 420, 0)]), .22, line(-.1, .45, dive))
near.add(CUES["dock"], tap(2100, .1, .9), .22, .4)

# 2. Typing, a letter at a time, on small keys. A space is deeper.
for index, letter in enumerate(film["EXAMPLE"]["message"]):
    near.add(CUES["type"] + index * CUES["letter"] + rng.uniform(-.004, .004), tap(1500 if letter == " " else rng.uniform(2700, 3700), .05, .5),
             rng.uniform(.13, .22), rng.uniform(-.25, .25))
near.add(CUES["send"], glide("A4", "E5", .13), .13, .4)
near.add(CUES["send"] + .04, air(.6, [(0, 700, .3), (.5, 2600, 1), (1, 1200, 0)]), .19, line(.4, 0, .6))
near.add(CUES["hit"], paper(.35), .06)
drums.add(CUES["hit"], boom(.6, 100, 60), .2)
for order, note in enumerate(("E5", "A5", "C#6", "E6")):  # The four entries appear on the sheet.
    chimes.add(CUES["hit"] + (.05, .3, .5, .8)[order], pluck(note, .9), .17, (order - 1.5) * .15)
for order, note in enumerate(("F#6", "D7")):  # Checked.
    chimes.add(CUES["check"] + order * .11, pluck(note, .8), .12, .15)

# 3. Two looks slide over the sheet and the logo lands on it.
for at, start, end in ((CUES["calm"], -.55, .5), (CUES["bold"], -.55, .5)):
    near.add(at, paper(.98), .1, line(start, end, .98))
near.add(CUES["logo"] - .08, glide("A4", "A5", .1), .12, -.35)
near.add(CUES["logo"], tap(1300, .1, 1), .16, -.35)
chimes.add(CUES["logo"], pluck("E6", 1), .15, -.35)
chimes.add(CUES["logo"] + .15, pluck("A6", 1), .11, -.3)

# 4. The light leaves the sheet and opens the app. The sheet drops into its folder, and the map grows row by row.
near.add(CUES["spark"], glide("D6", "B5", CUES["wait"] - CUES["spark"]), .028, line(-.4, 0, CUES["wait"] - CUES["spark"]))
bells.add(CUES["wait"], bell("B5", 2, .15), .05)
near.add(CUES["app"], air(.9, [(0, 400, .2), (.4, 1700, 1), (1, 700, 0)]), .14)
near.add(CUES["app"], glide("G4", "D5", .7), .05)
near.add(CUES["file"] - .7, paper(.7, .7), .09, line(-.6, 0, .7))
near.add(CUES["file"], tap(620, .16, 1.5), .26)
chimes.add(CUES["file"] + .02, pluck("G4", .9), .16)
near.add(CUES["near"], air(1.3, [(0, 260, 0), (.5, 820, .8), (1, 380, 0)]), .11)
for icon, note in (("before", "D5"), ("due", "G5"), ("person", "F#5"), ("group", "A5"), ("all", "D6"), ("check", "A4"), ("paid", "D5"), ("review", "F#5"), ("mail", "A5"), ("overdue", "D6")):
    if icon not in BOXES:  # The finished sound was made while the map still had a box for groups.
        continue
    box = BOXES[icon]
    chimes.add(box["shows"], pluck(note, .7), .13, .4 * box["column"])
    near.add(box["shows"] + .03, tap(1500, .06, .7), .07, .4 * box["column"])
chimes.add(CUES["plus"], pluck("F#6", .4), .05, .3)
near.add(CUES["press"], tap(1700, .1, 1), .2, .5)
near.add(CUES["grows"], glide("F#4", "A5", .5), .05, .5)
# The light of the test: it travels, touches a circle, the circle fills on a rising note, and the icon rings.
for wire in film["MAP_WIRES"]:
    for run in wire["run"]:
        take = run["to"] - run["from"]
        near.add(run["from"], air(take, [(0, 900, .1), (.6, 3300, 1), (1, 1500, .3)], .35), .085, line(0, .4 * run.get("side", 0), take))
for icon, note in (("before", "E6"), ("due", "G6"), ("overdue", "B6"), ("person", "D6"), ("group", "G6"), ("all", "B6"), ("check", "D6"), ("mail", "E6")):
    if icon not in BOXES:
        continue
    box, alone = BOXES[icon], icon in ("check", "mail")
    level = 1 if alone else .5
    near.add(box["hit"], tap(1100, .1, 1), .17 * level, .4 * box["column"])
    near.add(box["hit"], glide(note[:-1] + "4", note[:-1] + "5", FILL), .085 * level, .4 * box["column"])
    for order, strike in enumerate((.1, .28, .44, .6)):  # As often as the icon swings, weaker each time.
        bells.add(box["hit"] + RING + strike + .015 * box["column"], bell(note, 2), .15 * level * .62 ** order, .4 * box["column"] + .12 * (-1) ** order)
# The money: two bright notes, and the circle of the payment fills. Then the reminders go quiet.
for at, note, level in ((.06, "A6", .1), (.17, "E7", .085)):
    bells.add(CUES["money"] + at, bell(note, 2.2, .9), level, .2)
near.add(BOXES["paid"]["hit"], glide("A4", "A5", FILL), .085, -.4)
for order, note in enumerate(("C#6", "E6", "A6")):
    chimes.add(BOXES["paid"]["hit"] + FILL * .6 + order * .07, pluck(note, 1), .15, -.3)
chimes.add(CUES["stops"], pluck("A4", .6), .12, .3)
chimes.add(CUES["stops"] + .14, pluck("E4", .7), .12, .3)
near.add(CUES["far"], air(1.1, [(0, 380, 0), (.5, 900, .8), (1, 300, 0)]), .11)

# 5. The sheet folds, flies up, and the plane lands beside the fox.
near.add(CUES["back"], air(1.2, [(0, 350, 0), (.5, 900, .7), (1, 420, 0)]), .1)
near.add(CUES["back"], paper(.6, .8), .09)
chimes.add(CUES["pdf"], pluck("B5", .8), .15)
for order, at in enumerate((0, .3, .62)):
    near.add(CUES["fold"] + at, paper(.34, 1.6), .13 - order * .015, (-.3, .3, 0)[order])
    near.add(CUES["fold"] + at + .24, tap(2400, .06, .4), .1, (-.3, .3, 0)[order])
climb = CUES["home"] - CUES["launch"]
near.add(CUES["launch"] - .05, air(climb, [(0, 380, .3), (.18, 2300, 1), (.5, 1300, .4), (.8, 1000, .35), (1, 500, 0)]), .3, np.sin(np.linspace(0, 2 * np.pi, int(climb * RATE))) * .7)
near.add(CUES["home"], tap(1500, .12, .8), .2)
for order, note in enumerate(("A5", "D6", "F#6", "A6", "D7")):
    bells.add(CUES["home"] + .06 + order * .11, bell(note, 2.4, .3), .05, (order - 2) * .22)

# ---- The room and the mix ----------------------------------------------------------------------------------------------

t = clock(2.3)
room = np.stack([band(rng.standard_normal(len(t)), 180, 5200, 1) * np.exp(-t * 3.1) * np.clip(t / .015, 0, 1) for _ in range(2)], 1)
room /= np.sqrt((room ** 2).sum(0))


def mixed(tracks: list[tuple[Track, float]]) -> np.ndarray:
    dry = sum(level * track.sound for track, level in tracks)
    sent = sum(level * track.wet * track.sound for track, level in tracks)
    return dry + np.stack([fftconvolve(sent[:, side], room[:, side])[:TOTAL] for side in range(2)], 1)


speaking = np.zeros(TOTAL)
for scene in film["SCENES"]:
    for said in scene["said"]:
        speaking[int((said["at"] - .12) * RATE):int((said["until"] + .1) * RATE)] = 1
hold = int(.28 * RATE)
speaking = fftconvolve(speaking, np.hanning(hold) / np.hanning(hold).sum())[hold // 2:hold // 2 + TOTAL]
music = mixed([(keys, .8), (strings, .8), (wood, .62), (bass, .7), (drums, .7)]) * (1 - .4 * speaking)[:, None]
sounds = mixed([(near, 1.7), (bells, 2.2), (chimes, 1.7)]) * (1 - .22 * speaking)[:, None]
out = music + sounds
seconds = np.arange(TOTAL) / RATE
out *= (np.clip(seconds / .5, 0, 1) * np.clip((LENGTH + .35 - seconds) / 1.1, 0, 1) ** 1.3)[:, None]
out -= out.mean(0)
loudest = np.abs(out).max()
out = np.tanh(out / loudest * 1.5) / np.tanh(1.5) * .8
sf.write(sys.argv[2], out.astype("float32"), RATE)
if len(sys.argv) > 3:  # The parts, to look at them one by one.
    for name, part in (("music", music), ("sounds", sounds)):
        sf.write(f"{sys.argv[3]}-{name}.wav", (part / loudest * 1.5 / np.tanh(1.5) * .8).astype("float32"), RATE)
