"""Natural narrator voices with Microsoft Edge speech (edge-tts), free and key-free.

Runs as a long-lived worker: reads one JSON request per line on stdin,
{"text", "voice", "speed", "mood", "pause", "pitch", "out"}, writes a mono 24 kHz WAV,
and answers one JSON line on stdout: {"ok": true} or {"ok": false, "error": "..."}.

A line is said one phrase at a time, so we control two things a plain read
cannot:
  - emotion: each mood sets the reading rate, pitch and loudness, and the voice
    lifts on "!" and "?", and settles down at the end of a sentence.
  - pauses: the voice reads a whole sentence at once, commas included, so it
    flows like real speech (commas get the voice's own short breath). Between
    sentences, and at "…" or "—", we add a short silence of our own.
    A new line in the text gets a longer breath.
The phrases are joined with real silence, so the pauses are exact.

Tagalog (fil-PH) and English voices are the same neural voices Azure sells;
the Edge read-aloud endpoint serves them without a key. Only the text leaves
this PC.
"""
import asyncio
import array
import json
import os
import re
import subprocess
import sys
import tempfile
import warnings
import wave

warnings.filterwarnings("ignore")

import edge_tts  # noqa: E402

FFMPEG = os.environ.get("FFMPEG_PATH", "ffmpeg")
RATE = 24000
TIMEOUT = 45  # seconds per phrase

# mood: reading rate (%), pitch (Hz), loudness (%)
# A storyteller is not slow: he keeps the story moving and changes his voice
# with the moment (each line gets its own mood, see toneFor in the app).
MOODS = {
    "story": dict(rate=-2, pitch=0, volume=0),  # telling a story: clear, alive, moving on
    "warm": dict(rate=-4, pitch=2, volume=0),
    "calm": dict(rate=-10, pitch=-2, volume=-6),
    "happy": dict(rate=6, pitch=6, volume=2),
    "excited": dict(rate=14, pitch=10, volume=6),
    "sad": dict(rate=-14, pitch=-4, volume=-6),
    "scary": dict(rate=-12, pitch=-6, volume=-4),
    "mysterious": dict(rate=-8, pitch=-5, volume=-6),  # leaning in, lower, slower
    "tense": dict(rate=-4, pitch=-3, volume=-2),  # holding the breath
    "urgent": dict(rate=16, pitch=5, volume=6),  # running, danger: fast and loud
    "whisper": dict(rate=-8, pitch=-4, volume=-22),
    "angry": dict(rate=8, pitch=2, volume=8),
}

# Pauses only where the text asks for one: "…" (a held breath, for drama),
# "—" (a short break) and a new line. Sentences inside a line are read in one
# go, so the voice flows and breathes between them by itself.
PAUSES = {"…": 320, "—": 150}
BREATH = 380  # a new line in the text

# A phrase runs to the next "…", "—" or new line (full stops stay inside it).
SPLIT = re.compile(r"([^…—\n]+)([…—]*)|(\n)")
MAX_PARTS = 60


def normalize(text):
    """Turn the marks people type into the two marks we handle.

    "..." and "...." become an ellipsis, "--" "---" and a dash with spaces
    become a dash. Those marks are never sent to the voice: it would read them
    aloud ("---" comes out as a strange word). We only use them as a pause.
    """
    t = text.replace("\r\n", "\n")
    t = re.sub(r"\.{3,}", " … ", t)
    t = re.sub(r"\s*(?:—|–|-{2,})\s*", " — ", t)
    t = re.sub(r"\s+-\s+", " — ", t)
    t = re.sub(r"[ \t]+([,.!?;:…])", r"\1", t)
    return t


def scale(pause):
    return {"short": 0.65, "normal": 1.0, "long": 1.5}.get(pause, 1.0)


def phrases(text):
    """Split the text into phrases, each with the pause that follows it (ms).

    A phrase keeps its sentences and their "." "!" "?" (the voice reads them
    together, naturally). The pause marks "…" and "—" are cut out: the silence
    after them is ours, and only there.
    """
    parts = []
    for m in SPLIT.finditer(normalize(text)):
        if m.group(3):  # a new line: a breath
            if parts:
                parts[-1]["pause"] = max(parts[-1]["pause"], BREATH)
            continue
        word = m.group(1).strip()
        marks = m.group(2) or ""
        pause = max([PAUSES[c] for c in marks] or [0])
        if not word:
            if parts:  # a mark on its own only lengthens the last pause
                parts[-1]["pause"] = max(parts[-1]["pause"], pause)
            continue
        end = word[-1] if word[-1] in ".!?" else ("…" if "…" in marks else "")
        parts.append({"text": word, "pause": pause, "end": end})
    return parts[:MAX_PARTS]


async def synth(text, voice, rate, pitch, volume, path, attempts=3):
    last = None
    for attempt in range(attempts):
        try:
            tts = edge_tts.Communicate(text, voice, rate=f"{rate:+d}%", pitch=f"{pitch:+d}Hz", volume=f"{volume:+d}%")
            await asyncio.wait_for(tts.save(path), TIMEOUT)
            if os.path.getsize(path) < 1200:
                raise RuntimeError("the voice produced no audio")
            return
        except Exception as e:  # network hiccup: wait, then retry
            last = e
            await asyncio.sleep(1 + attempt * 2)
    raise RuntimeError(f"Edge speech failed: {last}")


def to_wav(mp3, out):
    proc = subprocess.run(
        [FFMPEG, "-y", "-v", "error", "-i", mp3, "-ac", "1", "-ar", str(RATE), "-c:a", "pcm_s16le", out],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg could not convert the voice: {(proc.stderr.strip().splitlines() or [proc.returncode])[-1]}")


def read_pcm(path):
    with wave.open(path, "rb") as w:
        if w.getframerate() != RATE or w.getnchannels() != 1:
            raise RuntimeError("unexpected voice format")
        pcm = array.array("h")
        pcm.frombytes(w.readframes(w.getnframes()))
    if sys.byteorder == "big":
        pcm.byteswap()
    return pcm


def trim(pcm, lead=0.02, tail=0.06):
    """Cut the silence Edge puts around each phrase, so our pauses are exact."""
    limit = int(32768 * 0.02)  # about -34 dBFS
    loud = [i for i, v in enumerate(pcm) if abs(v) > limit]
    if not loud:
        return pcm
    a = max(0, loud[0] - int(lead * RATE))
    b = min(len(pcm), loud[-1] + int(tail * RATE))
    return pcm[a:b]


GAP_MAX = 0.26  # seconds: the voice's own breaks between sentences are ~1 s; a storyteller's are not
GAP_KEEP = 0.19  # what is left of such a break


def tighten(pcm):
    """Shorten the voice's own silences inside a phrase (between its sentences)
    to a short breath, so the line keeps moving. Only real silence is cut: a
    run quieter than about -40 dB longer than GAP_MAX becomes GAP_KEEP long."""
    win = int(RATE * 0.01)
    limit = int(32768 * 0.01)
    quiet = []
    for i in range(0, len(pcm), win):
        chunk = pcm[i : i + win]
        quiet.append(max((abs(v) for v in chunk), default=0) < limit)
    out = array.array("h")
    i = 0
    n = len(quiet)
    while i < n:
        if not quiet[i]:
            out.extend(pcm[i * win : (i + 1) * win])
            i += 1
            continue
        j = i
        while j < n and quiet[j]:
            j += 1
        run = pcm[i * win : j * win]
        inside = i > 0 and j < n  # leading and trailing silence are trimmed elsewhere
        if inside and (j - i) * 0.01 > GAP_MAX:
            half = int(GAP_KEEP / 2 * RATE)
            out.extend(run[:half])
            out.extend(run[-half:])
        else:
            out.extend(run)
        i = j
    return out


def shape(part, mood, speed, last):
    """The reading for one phrase: mood, plus a lift or a settle at its ending."""
    rate = mood["rate"] + round((float(speed) - 1) * 100)
    pitch = mood["pitch"]
    volume = mood["volume"]
    end = part["end"]
    if end in "!?":
        pitch += 3 if end == "!" else 2
        volume += 3
    if end in ".…":
        pitch -= 2
        rate -= 2
    if last:
        rate -= 2
    return max(-45, min(60, rate)), max(-40, min(40, pitch)), max(-40, min(40, volume))


def speak(text, voice, speed, mood_name, pause, out, shift=0):
    # shift: the character's own pitch (Hz) on top of the mood, so each
    # character keeps one recognisable voice
    mood = dict(MOODS.get(mood_name, MOODS["story"]))
    mood["pitch"] += max(-20, min(40, int(shift)))
    pause_factor = scale(pause)
    # A phrase needs a letter or a number: the voice chokes on marks alone.
    parts = [p for p in phrases(text) if re.search(r"\w", p["text"])]
    if not parts:
        raise ValueError("no text")

    whole = array.array("h")
    tmpdir = tempfile.mkdtemp()
    try:
        for i, part in enumerate(parts):
            rate, pitch, volume = shape(part, mood, speed, i == len(parts) - 1)
            mp3 = os.path.join(tmpdir, f"{i}.mp3")
            wav = os.path.join(tmpdir, f"{i}.wav")
            asyncio.run(synth(part["text"], voice, rate, pitch, volume, mp3))
            to_wav(mp3, wav)
            whole.extend(tighten(trim(read_pcm(wav))))
            if i < len(parts) - 1 and part["pause"]:
                whole.extend(array.array("h", [0] * int(part["pause"] * pause_factor / 1000 * RATE)))
    finally:
        for name in os.listdir(tmpdir):
            try:
                os.remove(os.path.join(tmpdir, name))
            except OSError:
                pass
        try:
            os.rmdir(tmpdir)
        except OSError:
            pass

    if sys.byteorder == "big":
        whole.byteswap()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(whole.tobytes())


def main():
    # the app sends UTF-8 ("…", "—", "ñ"); never read it as the Windows code page
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            text = str(req.get("text", "")).strip()
            if not text:
                raise ValueError("no text")
            speak(
                text,
                str(req.get("voice", "fil-PH-BlessicaNeural")),
                req.get("speed", 1.0),
                str(req.get("mood", "story")),
                str(req.get("pause", "normal")),
                req["out"],
                int(req.get("pitch", 0) or 0),
            )
            reply = {"ok": True}
        except Exception as e:  # report and keep serving
            reply = {"ok": False, "error": str(e)}
        sys.stdout.write(json.dumps(reply) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
