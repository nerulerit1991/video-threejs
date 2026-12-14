"""Natural narrator voices with Microsoft Edge speech (edge-tts), free and key-free.

Runs as a long-lived worker: reads one JSON request per line on stdin,
{"text", "voice", "speed", "mood", "pause", "out"}, writes a mono 24 kHz WAV,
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
MOODS = {
    "story": dict(rate=-6, pitch=-1, volume=0),  # a storyteller: calm and clear
    "warm": dict(rate=-4, pitch=2, volume=0),
    "calm": dict(rate=-12, pitch=-2, volume=-6),
    "happy": dict(rate=6, pitch=6, volume=2),
    "excited": dict(rate=14, pitch=10, volume=6),
    "sad": dict(rate=-16, pitch=-4, volume=-6),
    "scary": dict(rate=-14, pitch=-6, volume=-4),
}

# how long to wait after a phrase, in milliseconds
# (kept short: a longer gap sounds like the narrator lost his place)
PAUSES = {".": 220, "!": 240, "?": 260, "…": 420, "—": 200}
BREATH = 600  # a new line in the text

# A phrase is a sentence (commas stay inside it), then the marks that end it.
# A new line is a break.
SPLIT = re.compile(r"([^…—.!?\n]+)([…—.!?]*)|(\n)")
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

    The phrase keeps "." "!" "?" (the voice needs them to end the sentence
    well). The pause marks "…" and "—" are cut out of it: the silence is ours.
    """
    parts = []
    for m in SPLIT.finditer(normalize(text)):
        if m.group(3):  # a new line: a full breath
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
        end = marks[-1] if marks else ""
        said = word + (end if end in ".!?" else "")
        # "Mr." or "Dr." belongs with the name that follows it
        if parts and parts[-1]["end"] == "." and len(parts[-1]["text"]) <= 4:
            parts[-1]["text"] += " " + said
            parts[-1]["pause"] = pause
            parts[-1]["end"] = end
            continue
        if parts and end == "." and len(word) <= 3:
            parts[-1]["text"] += " " + said
            parts[-1]["pause"] = max(parts[-1]["pause"], pause)
            parts[-1]["end"] = end
        else:
            parts.append({"text": said, "pause": pause, "end": end})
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


def speak(text, voice, speed, mood_name, pause, out):
    mood = MOODS.get(mood_name, MOODS["story"])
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
            whole.extend(trim(read_pcm(wav)))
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
            )
            reply = {"ok": True}
        except Exception as e:  # report and keep serving
            reply = {"ok": False, "error": str(e)}
        sys.stdout.write(json.dumps(reply) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
