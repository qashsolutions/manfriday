"""The voice (14 Dec 2026): Eleven v3 with the voices the user picked by ear,
caption timings that cover the whole take, and slideshows voiced in ONE take
in the brand's voice (reading each slide on its own reset the tone every slide)."""
import subprocess
import sys
import types

import pytest

from conftest import template, values_for
import render.formats as formats
from render.tts import FAL_V2, FAL_V3, FakeTTS, FalTTS, RoutedTTS, TTSResult, _fal_word_times, word_timed


def _v3_pieces(text: str, cuts: list[int]) -> list[dict]:
    """ElevenLabs character alignment, cut into pieces the way v3 sends it."""
    out, t = [], 0.0
    bounds = [0] + cuts + [len(text)]
    for a, b in zip(bounds, bounds[1:]):
        chars = list(text[a:b])
        starts = [round(t + i * 0.05, 3) for i in range(len(chars))]
        ends = [round(s + 0.05, 3) for s in starts]
        t = ends[-1]
        out.append({"characters": chars, "character_start_times_seconds": starts, "character_end_times_seconds": ends})
    return out


def test_every_timing_piece_is_read():
    text = "One: voice notes instead of typing. It doesn't exist yet."
    words = _fal_word_times(_v3_pieces(text, [10, 28]))
    assert [w for w, _, _ in words] == text.split()
    assert words[-1][0] == "yet." and words[-1][2] > words[0][2]


class _FakeFal:
    def __init__(self, text: str):
        self.calls = []
        self.text = text

    def subscribe(self, model, arguments):
        self.calls.append((model, arguments))
        return {"audio": {"url": "https://fal.example/a.mp3"}, "timestamps": _v3_pieces(self.text, [12])}


@pytest.fixture
def fake_fal(monkeypatch, tmp_path):
    for k in ("FAL_TTS_MODEL", "FAL_TTS_VOICE", "FAL_TTS_VOICE_MALE", "FAL_TTS_STABILITY"):
        monkeypatch.delenv(k, raising=False)
    text = "No forms, no fields. It doesn't exist yet."
    fal = _FakeFal(text)
    monkeypatch.setitem(sys.modules, "fal_client", fal)
    mp3 = tmp_path / "tone.mp3"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-t", "2", "-i", "sine=frequency=300", str(mp3)], check=True)
    import requests
    monkeypatch.setattr(requests, "get", lambda url, timeout=0: types.SimpleNamespace(content=mp3.read_bytes()))
    return fal, text


def test_v3_is_the_default_with_the_picked_voices(fake_fal, tmp_path):
    fal, text = fake_fal
    tts = FalTTS()
    assert tts.model == FAL_V3
    assert tts.voices == {"female": "Jessica", "male": "Brian"}
    r = tts.synthesize(text, "en", tmp_path, voice="male")
    model, args = fal.calls[-1]
    assert model == FAL_V3 and args["voice"] == "Brian"
    # v3 takes only stability (0 / 0.5 / 1); the v2 knobs would be refused or ignored
    assert args["stability"] == 0.5
    assert not {"style", "speed", "similarity_boost"} & set(args)
    assert [w for w, _, _ in r.words] == text.split()


def test_a_voice_left_from_the_old_model_is_ignored(fake_fal, monkeypatch):
    monkeypatch.setenv("FAL_TTS_VOICE", "Rachel")  # still in .env.local and maybe Railway
    assert FalTTS().voices == {"female": "Jessica", "male": "Brian"}
    monkeypatch.setenv("FAL_TTS_MODEL", FAL_V3)  # named beside its model, it counts
    assert FalTTS().voices["female"] == "Rachel"


def test_v2_still_works_when_chosen(fake_fal, tmp_path, monkeypatch):
    fal, text = fake_fal
    monkeypatch.setenv("FAL_TTS_MODEL", FAL_V2)
    tts = FalTTS()
    assert tts.voices == {"female": "Rachel", "male": "Adam"}
    tts.synthesize(text, "en", tmp_path, voice="female")
    _, args = fal.calls[-1]
    assert args["voice"] == "Rachel" and args["speed"] == 1.05 and "style" in args


class _Counting:
    """Wraps a test voice and records each call."""

    def __init__(self, inner):
        self.inner = inner
        self.calls = []
        self.WORD_TIMES = getattr(inner, "WORD_TIMES", False)

    def synthesize(self, script, language, outdir, voice=None):
        self.calls.append((script, voice))
        return self.inner.synthesize(script, language, outdir, voice=voice)


class _NoWordTimes(FakeTTS):
    """A voice that gives no word timings (like Sarvam or macOS `say`)."""

    WORD_TIMES = False

    def synthesize(self, script, language, outdir, voice=None):
        r = super().synthesize(script, language, outdir, voice=voice)
        return TTSResult(wav=r.wav, duration=r.duration, chunks=r.chunks)


def test_slideshow_is_voiced_in_one_take_in_the_brand_voice(brand, tmp_path, monkeypatch):
    t = template("listicle-tools-slideshow")
    values = values_for(t)
    voice = _Counting(FakeTTS())
    monkeypatch.setattr(formats, "get_tts", lambda: voice)
    brand.voice = "male"
    r = formats.render_slideshow(t, values, brand, tmp_path, False, "en")
    assert len(voice.calls) == 1, "every slide read on its own resets the tone"
    script, used = voice.calls[0]
    assert used == "male"
    lines = [values[s["text"]["slotRef"]] for s in t["renderPlan"]["slides"]]
    assert all(line.strip().rstrip(".") in script for line in lines)
    # the slides share out the one take: together they last as long as it does, plus a beat
    spoken = FakeTTS().synthesize(script, "en", tmp_path).duration
    assert r["durationSeconds"] == pytest.approx(spoken + 0.45, abs=0.05)


def test_slideshow_without_word_timings_goes_slide_by_slide_in_the_brand_voice(brand, tmp_path, monkeypatch):
    t = template("listicle-tools-slideshow")
    voice = _Counting(_NoWordTimes())
    monkeypatch.setattr(formats, "get_tts", lambda: voice)
    brand.voice = "male"
    formats.render_slideshow(t, values_for(t), brand, tmp_path, False, "en")
    assert len(voice.calls) == len(t["renderPlan"]["slides"])
    assert {v for _, v in voice.calls} == {"male"}, "slideshows used to ignore the brand's voice"


def test_indic_languages_have_no_word_timings():
    routed = RoutedTTS(FakeTTS(), sarvam=object())
    assert word_timed(routed, "en") is True
    assert word_timed(routed, "hi") is False
    assert word_timed(_NoWordTimes(), "en") is False
