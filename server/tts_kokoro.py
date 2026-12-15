"""English narration with Kokoro-82M (Apache-2.0), offline.

Runs as a long-lived worker (the model loads once): reads one JSON request per
line on stdin, {"text", "voice", "speed", "out"}, writes a mono 24 kHz WAV with
the leading/trailing silence trimmed, and answers one JSON line on stdout:
{"ok": true} or {"ok": false, "error": "..."}.
"""
import json
import sys
import warnings

warnings.filterwarnings("ignore")

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402

RATE = 24000
pipes = {}


def speak(text, voice, speed, out):
    from kokoro import KPipeline  # slow import: only once

    lang = voice[0]
    if lang not in pipes:
        pipes[lang] = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M")
    parts = [audio for _, _, audio in pipes[lang](text, voice=voice, speed=speed)]
    if not parts:
        raise RuntimeError("the voice produced no audio")
    audio = np.concatenate([p.numpy() if hasattr(p, "numpy") else np.asarray(p) for p in parts])
    loud = np.flatnonzero(np.abs(audio) > 0.01)
    if loud.size:
        audio = audio[max(0, loud[0] - int(0.02 * RATE)): loud[-1] + int(0.1 * RATE)]
    sf.write(out, audio, RATE, subtype="PCM_16")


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
            speak(text, str(req.get("voice", "am_michael")), float(req.get("speed", 1.0)), req["out"])
            reply = {"ok": True}
        except Exception as e:  # report and keep serving
            reply = {"ok": False, "error": str(e)}
        sys.stdout.write(json.dumps(reply) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
