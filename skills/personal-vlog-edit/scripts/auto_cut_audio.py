#!/usr/bin/env python3
"""
自动声学落刀器（auto_cut_audio.py）
解决 AI 剪采访反复出现“吞首字 / 截尾音 / 淡出吃掉最后一个字 / 连读无气口”的顽疾。

用法：
  1. 探测推荐精准切点（50ms RMS 能量谷底吸附 + 物理时长防越界 + 连读无气口预警）：
     python auto_cut_audio.py probe <video_path> <rough_start> <rough_end>
  2. 直接裁切并预处理为标准人声 WAV（48kHz / 2ch / 85Hz高通 / -16 LUFS / 20ms淡入 + 25ms微淡出）：
     python auto_cut_audio.py cut <video_path> <rough_start> <rough_end> <out_wav> [--no-snap]
"""
import array
import json
import math
import subprocess
import sys


def ffprobe_duration(path: str) -> float:
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path],
        text=True,
    ).strip()
    return float(out)


def rms_envelope(path: str, ss: float, dur: float, step_sec: float = 0.05):
    sr = 16000
    raw = subprocess.check_output(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-ss", f"{max(0.0, ss):.3f}", "-t", f"{max(0.05, dur):.3f}", "-i", path,
            "-vn", "-ar", str(sr), "-ac", "1", "-f", "s16le", "-",
        ]
    )
    samples = array.array("h", raw)
    win = int(sr * step_sec)
    pts = []
    for i in range(0, max(1, len(samples) - win + 1), win):
        chunk = samples[i : i + win]
        if not chunk:
            continue
        rms = math.sqrt(sum(x * x for x in chunk) / len(chunk)) / 32768.0
        db = 20.0 * math.log10(rms + 1e-9)
        pts.append((round(max(0.0, ss) + i / sr, 3), round(db, 1)))
    return pts


def find_best_valley(path: str, rough_start: float, rough_end: float, search_pad: float = 0.50):
    real_dur = ffprobe_duration(path)
    safe_max = max(0.05, real_dur - 0.03)
    rough_start = max(0.0, min(rough_start, safe_max - 0.1))
    rough_end = max(rough_start + 0.1, min(rough_end, safe_max))

    # 1. 吸附起点：在 rough_start 前后 search_pad 内找最深谷底（不晚于 rough_start + 0.25）
    s_lo = max(0.0, rough_start - search_pad)
    s_hi = min(safe_max, rough_start + 0.25)
    s_env = rms_envelope(path, s_lo, s_hi - s_lo)
    best_start = min(s_env, key=lambda x: x[1])[0] if s_env else rough_start

    # 2. 吸附终点：在 rough_end 前 0.25s 到后 0.65s 内找最深谷底（防止提前切掉尾音如 'school'）
    e_lo = max(best_start + 0.15, rough_end - 0.25)
    e_hi = min(safe_max, rough_end + 0.65)
    e_env = rms_envelope(path, e_lo, e_hi - e_lo)
    if e_env:
        best_end, best_end_db = min(e_env, key=lambda x: x[1])
        peak_db = max(x[1] for x in e_env)
    else:
        best_end, best_end_db, peak_db = rough_end, -40.0, -20.0

    warnings = []
    if rough_end >= real_dur - 0.08:
        warnings.append(f"物理到顶预警：原片总长仅 {real_dur:.2f}s，请核实末尾是否被摄像头停拍截断")
    if best_end_db > -28.0 and (peak_db - best_end_db) < 12.0:
        warnings.append(f"连读无气口预警：终点谷底仍有 {best_end_db:.1f}dB（峰值 {peak_db:.1f}dB），强切可能听起来戛然而止")

    return {
        "real_dur": round(real_dur, 3),
        "rough": [round(rough_start, 3), round(rough_end, 3)],
        "snapped": [round(best_start, 3), round(min(safe_max, best_end + 0.04), 3)],
        "end_valley_db": best_end_db,
        "warnings": warnings,
    }


def cut_standard_voice(path: str, ss: float, ee: float, out_wav: str):
    dur = max(0.10, ee - ss)
    # 核心铁律：20ms 淡入 + 25ms 微淡出（绝不用 150ms+ 长淡出吞掉尾音！）
    af = (
        f"aresample=48000,aformat=channel_layouts=stereo,highpass=f=85,"
        f"loudnorm=I=-16:TP=-1.5:LRA=7,"
        f"afade=t=in:st=0:d=0.020,afade=t=out:st={max(0.03, dur - 0.025):.3f}:d=0.025"
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{ss:.3f}", "-t", f"{dur:.3f}", "-i", path,
            "-vn", "-af", af, "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", out_wav,
        ],
        check=True,
    )


def main():
    if len(sys.argv) < 5:
        print(__doc__)
        sys.exit(1)
    mode = sys.argv[1]
    path = sys.argv[2]
    r_start = float(sys.argv[3])
    r_end = float(sys.argv[4])

    info = find_best_valley(path, r_start, r_end)
    if mode == "probe":
        print(json.dumps(info, ensure_ascii=False, indent=2))
    elif mode == "cut":
        out_wav = sys.argv[5]
        no_snap = "--no-snap" in sys.argv
        ss, ee = (r_start, r_end) if no_snap else tuple(info["snapped"])
        cut_standard_voice(path, ss, ee, out_wav)
        info["used"] = [round(ss, 3), round(ee, 3)]
        info["out_wav"] = out_wav
        print(json.dumps(info, ensure_ascii=False, indent=2))
    else:
        raise ValueError(f"Unknown mode: {mode}")


if __name__ == "__main__":
    main()
