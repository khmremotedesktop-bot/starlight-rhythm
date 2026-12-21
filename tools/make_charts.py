"""Generate 4-lane note charts (easy / normal / hard) from audio files.

Usage: python3 -I tools/make_charts.py assets/songs
Writes <song>.json next to every <song>.mp3 listed in SONGS.

Notes are [time_sec, lane(0-3), hold_sec]. hold_sec == 0 means a tap note.
Two notes with the same time form a chord (동시치기).
"""
import json
import sys
import os

import numpy as np
import librosa

SONGS = [
    ("three-beats-for-the-reveal", "Three Beats for the Reveal", "세 번의 박자, 그리고 공개"),
    ("the-illusionists-flourish", "The Illusionist's Flourish", "마술사의 손짓"),
    ("smoke-and-mirrors", "Smoke and Mirrors", "연기와 거울"),
    ("seven-cards-down", "Seven Cards Down", "일곱 장의 카드"),
    ("the-final-vanishing", "The Final Vanishing", "마지막 사라짐"),
]

SR = 22050
HOP = 256

# per-difficulty settings
DIFF = {
    "easy": dict(sub=2, nps=1.55, min_gap=0.36, chord=0.05, hold=0.10, hold_gap_beats=2.5, jack_gap=0.6),
    "normal": dict(sub=2, nps=2.9, min_gap=0.19, chord=0.09, hold=0.12, hold_gap_beats=2.0, jack_gap=0.3),
    "hard": dict(sub=4, nps=5.0, min_gap=0.095, chord=0.10, hold=0.14, hold_gap_beats=1.5, jack_gap=0.2),
    "vhard": dict(sub=4, nps=7.0, min_gap=0.095, chord=0.17, hold=0.16, hold_gap_beats=1.2, jack_gap=0.2),
}


def find_grid(y):
    """Exact constant tempo + beat phase + bar phase, by comb-filtering the onset envelope."""
    hop = 128
    fr = SR / hop
    oenv = librosa.onset.onset_strength(y=y, sr=SR, hop_length=hop)
    oenv = np.convolve(oenv, np.ones(3) / 3, "same")
    dur = len(y) / SR

    def score(bpm, ph, mult=1):
        p = 60.0 / bpm * mult
        idx = (np.arange(ph, dur, p) * fr).astype(int)
        idx = idx[idx < len(oenv)]
        return oenv[idx].mean()

    best = (-1, 0, 0)
    for bpm in np.arange(120, 180, 0.05):
        p = 60 / bpm
        for ph in np.arange(0, p, 0.008):
            sc = score(bpm, ph)
            if sc > best[0]:
                best = (sc, bpm, ph)
    _, bpm0, _ = best
    best = (-1, 0, 0)
    for bpm in np.arange(bpm0 - 0.1, bpm0 + 0.1, 0.005):
        p = 60 / bpm
        for ph in np.arange(0, p, 0.002):
            sc = score(bpm, ph)
            if sc > best[0]:
                best = (sc, bpm, ph)
    _, bpm, ph = best
    p = 60 / bpm
    # which of the 4 beats starts the bar (strongest bar-level comb)
    bars = [score(bpm, ph + k * p, 4) for k in range(4)]
    ph = ph + int(np.argmax(bars)) * p
    while ph - 4 * p > 0:
        ph -= 4 * p
    return p, ph


def local_norm(x, win):
    """Divide by a rolling 95th percentile so quiet and loud parts both get notes."""
    out = np.zeros_like(x)
    n = len(x)
    for i in range(n):
        a, z = max(0, i - win), min(n, i + win + 1)
        q = np.percentile(x[a:z], 95) + 1e-6
        out[i] = x[i] / q
    return np.clip(out, 0, 1.5)


def analyse(path):
    y, sr = librosa.load(path, sr=SR, mono=True)
    dur = len(y) / sr
    yh, yp = librosa.effects.hpss(y)
    oenv = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP)
    penv = librosa.onset.onset_strength(y=yp, sr=sr, hop_length=HOP)
    period, phase = find_grid(y)
    err = 0.0
    rms = librosa.feature.rms(y=y, hop_length=HOP)[0]
    hrms = librosa.feature.rms(y=yh, hop_length=HOP)[0]
    chroma = librosa.feature.chroma_cqt(y=yh, sr=sr, hop_length=HOP)
    cent = librosa.feature.spectral_centroid(y=yh, sr=sr, hop_length=HOP)[0]
    return dict(y=y, dur=dur, oenv=oenv, penv=penv, period=period, phase=phase, err=err,
                rms=rms, hrms=hrms, chroma=chroma, cent=cent, bpm=60.0 / period)


def frame(t):
    return int(round(t * SR / HOP))


def env_at(env, t, w=0.03):
    a, z = max(0, frame(t - w)), min(len(env), frame(t + w) + 1)
    return float(env[a:z].max()) if z > a else 0.0


def make_grid(A):
    """All 16th-note grid points inside the audible part of the song."""
    period, phase = A["period"], A["phase"]
    step = period / 4
    k0 = int(np.ceil((1.2 - phase) / step))
    pts = []
    rms = A["rms"]
    loud = rms.max() * 0.04
    k = k0
    while True:
        t = phase + k * step
        if t > A["dur"] - 1.0:
            break
        if t >= 1.2 and rms[min(len(rms) - 1, frame(t))] > loud:
            pts.append((t, k % 16))  # position inside a 4/4 bar
        k += 1
    return pts


def strengths(A, pts):
    o = np.array([env_at(A["oenv"], t) for t, _ in pts])
    p = np.array([env_at(A["penv"], t) for t, _ in pts])
    raw = 0.55 * o / (np.percentile(o, 98) + 1e-6) + 0.45 * p / (np.percentile(p, 98) + 1e-6)
    loc = local_norm(raw, 48)  # ~3 bars of 16ths on each side
    return 0.6 * loc + 0.4 * np.clip(raw, 0, 1.5)


def pos_weight(pos, sub):
    if pos % 16 == 0:
        return 1.35
    if pos % 4 == 0:
        return 1.15
    if pos % 2 == 0:
        return 0.9 if sub >= 2 else 0.0
    return 0.62 if sub >= 4 else 0.0


def pick(pts, s, cfg, dur):
    target = int(cfg["nps"] * dur)
    cand = []
    for i, ((t, pos), v) in enumerate(zip(pts, s)):
        w = pos_weight(pos, cfg["sub"])
        if w > 0 and v > 0.12:
            cand.append((v * w, t, pos, v))
    cand.sort(reverse=True)
    chosen = []
    times = np.array([])
    for score, t, pos, v in cand:
        if len(chosen) >= target:
            break
        if times.size and np.min(np.abs(times - t)) < cfg["min_gap"] - 1e-3:
            continue
        chosen.append((t, pos, v))
        times = np.append(times, t)
    chosen.sort()
    return chosen


def pitch_at(A, t):
    f = min(A["chroma"].shape[1] - 1, frame(t + 0.02))
    c = A["chroma"][:, f]
    return int(np.argmax(c)), float(A["cent"][min(len(A["cent"]) - 1, f)])


HAND = [0, 0, 1, 1]


def assign(A, chosen, cfg, rng):
    period = A["period"]
    notes = []  # [t, lane, hold]
    prev_lane, prev_t, prev_pitch = 1, -10.0, None
    hold_until, hold_lane = -1.0, -1
    strong = np.percentile([v for _, _, v in chosen], 100 * (1 - cfg["chord"] * 2.2)) if chosen else 1
    for i, (t, pos, v) in enumerate(chosen):
        pc, cen = pitch_at(A, t)
        gap = t - prev_t
        if prev_pitch is None:
            lane = rng.integers(0, 4)
        else:
            d = (pc - prev_pitch + 6) % 12 - 6
            if d > 0:
                step = 1 if d < 4 else 2
            elif d < 0:
                step = -1 if d > -4 else -2
            else:
                step = 0 if (gap > cfg["jack_gap"] and rng.random() < 0.35) else int(rng.choice([-1, 1]))
            lane = prev_lane + step
            if lane < 0:
                lane = -lane
            if lane > 3:
                lane = 6 - lane
            lane = int(np.clip(lane, 0, 3))
            # fast streams alternate hands, avoid fast jacks
            if gap < 0.16 and HAND[lane] == HAND[prev_lane]:
                lane = lane + 2 if lane < 2 else lane - 2
            if lane == prev_lane and gap < cfg["jack_gap"]:
                lane = (lane + int(rng.choice([1, 3]))) % 4
        holding = t < hold_until - 1e-3
        if holding:
            if HAND[lane] == HAND[hold_lane]:
                lane = (lane + 2) % 4
            if lane == hold_lane:
                lane = (lane + 1) % 4
        nxt = chosen[i + 1][0] if i + 1 < len(chosen) else A["dur"]
        hold = 0.0
        # long note: sustained harmonic energy and enough space before the following notes
        if not holding and pos % 4 == 0 and rng.random() < cfg["hold"] * 2.6:
            h0 = A["hrms"][frame(t + 0.05)]
            room = nxt - t
            max_len = 4 * period
            if cfg["nps"] < 2:  # easy: nothing else happens during a hold
                max_len = min(max_len, room - 0.5 * period)
            elif room < cfg["hold_gap_beats"] * period * 0.5:
                max_len = 0
            end = t + period
            while end + period / 2 <= t + max_len + 1e-6:
                if A["hrms"][min(len(A["hrms"]) - 1, frame(end))] < h0 * 0.55:
                    break
                end += period / 2
            L = end - t
            if period * 0.99 <= L <= max_len + 1e-6:
                hold = round(L, 4)
        notes.append([round(t, 4), int(lane), hold])
        if hold:
            hold_until, hold_lane = t + hold, lane
        # chord
        if not holding and not hold and v >= strong and pos % 4 == 0 and gap > 0.18:
            other = 3 - lane if rng.random() < 0.6 else ((lane + 2) % 4)
            notes.append([round(t, 4), int(other), 0.0])
        prev_lane, prev_t, prev_pitch = lane, t, pc
    # safety: nothing may land on a lane while that lane is held
    notes.sort()
    clean = []
    held = {}
    for t, lane, hold in notes:
        if held.get(lane, -1) > t - 0.05:
            continue
        clean.append([t, lane, hold])
        if hold:
            held[lane] = t + hold
    return clean


def level(notes, dur):
    nps = len(notes) / dur
    return int(np.clip(round(nps * 2.2), 1, 15))


def preview_start(A):
    rms = A["rms"]
    win = frame(15.0)
    c = np.convolve(rms, np.ones(win), mode="valid")
    f = int(np.argmax(c[: max(1, len(c) - frame(5))]))
    t = librosa.frames_to_time(f, sr=SR, hop_length=HOP)
    # snap to a bar
    bar = A["period"] * 4
    return round(A["phase"] + round((t - A["phase"]) / bar) * bar, 3)


def short_end(A, lo=72.0, hi=92.0):
    """숏 버전 끝나는 곳: 72~92초 사이 4마디 경계 중 소리가 가장 크게 잦아드는 곳."""
    bar = A["period"] * 4
    rms = A["rms"]
    best, best_t = -1, None
    k = int(np.ceil((lo - A["phase"]) / (bar * 4)))
    while True:
        t = A["phase"] + k * bar * 4
        if t > hi:
            break
        before = rms[frame(t - 4 * bar):frame(t)].mean()
        after = rms[frame(t):frame(t + 2 * bar)].mean() + 1e-6
        score = before / after - abs(t - 84) / 60
        if score > best:
            best, best_t = score, t
        k += 1
    return round(best_t, 3)


def main(folder):
    index = []
    for sid, title, ko in SONGS:
        path = os.path.join(folder, sid + ".mp3")
        A = analyse(path)
        pts = make_grid(A)
        s = strengths(A, pts)
        out = dict(id=sid, title=title, titleKo=ko, artist="Original Soundtrack",
                   bpm=round(A["bpm"], 2), offset=round(A["phase"], 4), duration=round(A["dur"], 3),
                   preview=preview_start(A), shortEnd=short_end(A), charts={})
        for di, (dname, cfg) in enumerate(DIFF.items()):
            rng = np.random.default_rng(sum(map(ord, sid)) * 7 + di)
            chosen = pick(pts, s, cfg, A["dur"])
            notes = assign(A, chosen, cfg, rng)
            out["charts"][dname] = dict(level=level(notes, A["dur"]), notes=notes)
            holds = sum(1 for n in notes if n[2])
            times = [n[0] for n in notes]
            chords = len(times) - len(set(times))
            print(f"{sid:32s} {dname:6s} notes={len(notes):4d} holds={holds:3d} chords={chords:3d} lv={out['charts'][dname]['level']}")
        print(f"   bpm={A['bpm']:.2f} phase={A['phase']:.3f} grid_err={A['err']*1000:.1f}ms preview={out['preview']} short_end={out['shortEnd']}")
        with open(os.path.join(folder, sid + ".json"), "w") as fh:
            json.dump(out, fh, separators=(",", ":"))
        index.append(dict(id=sid, title=title, titleKo=ko, bpm=out["bpm"], duration=out["duration"],
                          preview=out["preview"], shortEnd=out["shortEnd"], levels={k: v["level"] for k, v in out["charts"].items()}))
    with open(os.path.join(folder, "index.json"), "w") as fh:
        json.dump(index, fh, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "assets/songs")
