#!/usr/bin/env python3
"""
零重叠纯单行大字双语字幕生成器（build_clean_ass.py）
彻底杜绝：字幕时间重叠推挤叠字、横向没放满乱转行、手机端看不清、彩色杂乱。

输入 JSON 格式（list）：
[
  {"start": 1.95, "end": 4.30, "zh": "让 Inno-X 再次伟大", "en": "To make Inno-X great again"}
]

用法：
  python build_clean_ass.py <subs.json> <out.ass> [--credit "video by 你的名字"] [--burn <master.mp4> <out.mp4>]
"""
import json
import os
import subprocess
import sys

ASS_HEADER = """[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: ZH_White,Microsoft YaHei,58,&H00FFFFFF,&H000000FF,&H00121212,&H90000000,1,0,0,0,100,100,1,0,1,3.5,1.8,2,30,30,96,1
Style: EN_White,Segoe UI,44,&H00FFFFFF,&H000000FF,&H00121212,&H88000000,1,0,0,0,100,100,0.3,0,1,2.8,1.5,2,30,30,32,1
Style: CreditTop,Microsoft YaHei,56,&H00FFFFFF,&H000000FF,&H00121212,&H90000000,1,0,0,0,100,100,1.5,0,1,3.5,2.0,8,40,40,48,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def fmt_ass_time(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    cs = min(99, int(round((sec - int(sec)) * 100)))
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def build_ass(subs_list, out_ass: str, credit: str = "", min_gap: float = 0.04):
    items = sorted(subs_list, key=lambda x: float(x["start"]))
    cleaned = []
    for i, sb in enumerate(items):
        st = round(float(sb["start"]), 2)
        ed = round(float(sb["end"]), 2)
        if i + 1 < len(items):
            nxt_st = round(float(items[i + 1]["start"]), 2)
            if ed > nxt_st - min_gap:
                ed = round(nxt_st - min_gap, 2)
        if ed <= st + 0.08:
            continue
        zh = str(sb.get("zh", "")).replace("\\N", "").replace("\n", "").strip()
        en = str(sb.get("en", "")).replace("\\N", " ").replace("\n", " ").strip()
        while "  " in en:
            en = en.replace("  ", " ")
        cleaned.append((st, ed, zh, en))

    # 强制零重叠断言
    for i in range(len(cleaned) - 1):
        assert cleaned[i][1] <= cleaned[i + 1][0] - (min_gap - 0.005), f"Subtitle overlap at index {i}"

    lines = [ASS_HEADER.strip()]
    if credit:
        lines.append(f"Dialogue: 2,0:00:00.00,0:00:04.30,CreditTop,,0,0,0,,{{\\fad(200,350)}}{credit}")

    for st, ed, zh, en in cleaned:
        st_s, ed_s = fmt_ass_time(st), fmt_ass_time(ed)
        # 显式固定坐标 \pos 物理免疫 libass 碰撞推挤
        if zh:
            lines.append(f"Dialogue: 1,{st_s},{ed_s},ZH_White,,0,0,0,,{{\\an2\\pos(960,985)\\fad(60,80)}}{zh}")
        if en:
            lines.append(f"Dialogue: 0,{st_s},{ed_s},EN_White,,0,0,0,,{{\\an2\\pos(960,1046)\\fad(60,80)}}{en}")

    with open(out_ass, "w", encoding="utf-8-sig") as f:
        f.write("\n".join(lines) + "\n")
    return len(cleaned)


def burn_ass(master_mp4: str, ass_path: str, out_mp4: str):
    ass_esc = os.path.abspath(ass_path).replace("\\", "/").replace(":", "\\:")
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", master_mp4, "-vf", f"ass='{ass_esc}'",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:a", "copy", "-movflags", "+faststart", out_mp4,
        ],
        check=True,
    )


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    subs_json, out_ass = sys.argv[1], sys.argv[2]
    credit = ""
    if "--credit" in sys.argv:
        credit = sys.argv[sys.argv.index("--credit") + 1]

    subs_list = json.load(open(subs_json, encoding="utf-8"))
    cnt = build_ass(subs_list, out_ass, credit=credit)
    print(f"ASS generated ({cnt} zero-overlap lines): {out_ass}")

    if "--burn" in sys.argv:
        idx = sys.argv.index("--burn")
        burn_ass(sys.argv[idx + 1], out_ass, sys.argv[idx + 2])
        print(f"Burned cleanly (audio stream copy): {sys.argv[idx + 2]}")


if __name__ == "__main__":
    main()
