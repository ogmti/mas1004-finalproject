"""osu! 기본 모드 채보(.osu)를 읽고 노트 수와 시간 범위를 출력한다.

사용법:
    python3 check.py songs/곡이름/파일.osu
    python3 check.py --json 파일.osu   (tests/compare.py가 게임 코드와 비교할 때 쓴다)

읽는 규칙과 오류 문구는 src/chart.js와 같다. 한쪽을 고치면 다른 쪽도 고치고
`python3 tests/compare.py`로 결과가 같은지 확인한다. 채보 파일은 읽기만 한다.
"""

import json
import re
import sys
from pathlib import Path

NUMBER = re.compile(r"-?\d+(\.\d+)?", re.ASCII)
INTEGER = re.compile(r"-?\d+", re.ASCII)


class ChartError(Exception):
    pass


def num(text):
    value = float(text)
    return int(value) if value.is_integer() else value


def note_type(bits, line_no):
    if bits & 128:
        raise ChartError(f"{line_no}번째 줄: 홀드 노트는 osu!mania 전용이라 쓸 수 없습니다.")
    if bits & 1:
        return "circle"
    if bits & 2:
        return "slider"
    if bits & 8:
        return "spinner"
    raise ChartError(f"{line_no}번째 줄: 알 수 없는 노트 종류({bits})입니다.")


def parse_osu(text):
    if text.startswith("﻿"):
        text = text[1:]
    lines = re.split(r"\r?\n", text)
    if not re.fullmatch(r"osu file format v\d+", lines[0].strip(), re.ASCII):
        raise ChartError('osu! 채보 파일이 아닙니다. 첫 줄이 "osu file format v.."여야 합니다.')

    values = {}  # "섹션.키" -> 값
    notes = []
    timing = []  # {"time", "beatLength"}
    section = ""
    saw_hit_objects = False

    for i in range(1, len(lines)):
        line_no = i + 1
        line = lines[i].strip()
        if line == "" or line.startswith("//"):
            continue
        if line.startswith("[") and line.endswith("]"):
            section = line[1:-1]
            if section == "HitObjects":
                saw_hit_objects = True
            continue
        if section == "HitObjects":
            parts = [p.strip() for p in line.split(",")]
            if len(parts) < 5:
                raise ChartError(f"{line_no}번째 줄: 노트 줄의 칸 수가 모자랍니다.")
            x, y, time, kind = parts[:4]
            if not NUMBER.fullmatch(x) or not NUMBER.fullmatch(y):
                raise ChartError(f"{line_no}번째 줄: 노트 위치가 숫자가 아닙니다.")
            if not NUMBER.fullmatch(time):
                raise ChartError(f"{line_no}번째 줄: 노트 시각이 숫자가 아닙니다.")
            if not INTEGER.fullmatch(kind):
                raise ChartError(f"{line_no}번째 줄: 노트 종류가 정수가 아닙니다.")
            note = {"time": num(time), "x": num(x), "y": num(y),
                    "type": note_type(int(kind), line_no), "line": line_no}
            if note["type"] == "slider":
                if len(parts) < 8:
                    raise ChartError(f"{line_no}번째 줄: 슬라이더 줄의 칸 수가 모자랍니다.")
                if not INTEGER.fullmatch(parts[6]) or int(parts[6]) < 1:
                    raise ChartError(f"{line_no}번째 줄: 슬라이더 반복 횟수가 1 이상의 정수가 아닙니다.")
                if not NUMBER.fullmatch(parts[7]) or float(parts[7]) <= 0:
                    raise ChartError(f"{line_no}번째 줄: 슬라이더 길이가 양수가 아닙니다.")
                note["slides"] = int(parts[6])
                note["length"] = num(parts[7])
            notes.append(note)
        elif section == "TimingPoints":
            parts = [p.strip() for p in line.split(",")]
            if len(parts) < 2 or not NUMBER.fullmatch(parts[0]) or not NUMBER.fullmatch(parts[1]):
                raise ChartError(f"{line_no}번째 줄: 타이밍 포인트가 숫자가 아닙니다.")
            timing.append({"time": num(parts[0]), "beatLength": num(parts[1])})
        elif section in ("General", "Metadata", "Difficulty"):
            colon = line.find(":")
            if colon > 0:
                values[f"{section}.{line[:colon].strip()}"] = line[colon + 1:].strip()

    mode = values.get("General.Mode", "0")
    if mode != "0":
        raise ChartError(f"osu! 기본 모드 채보가 아닙니다(Mode: {mode}). Mapperatorinator에서 gamemode=0으로 만들어 주세요.")
    audio = values.get("General.AudioFilename", "")
    if audio == "":
        raise ChartError("[General]에 AudioFilename이 없습니다.")

    # 오래된 채보는 AR이 없고 OD를 AR로 쓴다. 둘 다 없으면 osu! 기본값 5.
    ar_text = values.get("Difficulty.ApproachRate", values.get("Difficulty.OverallDifficulty", "5"))
    if not NUMBER.fullmatch(ar_text):
        raise ChartError(f"ApproachRate가 숫자가 아닙니다({ar_text}).")
    ar = num(ar_text)
    if ar < 0 or ar > 10:
        raise ChartError(f"ApproachRate는 0~10이어야 합니다({ar_text}).")

    if not saw_hit_objects:
        raise ChartError("[HitObjects] 섹션이 없습니다.")
    if not notes:
        raise ChartError("[HitObjects]에 노트가 하나도 없습니다.")

    notes.sort(key=lambda n: (n["time"], n["line"]))

    # 슬라이더가 끝나는 시각 = 길이 / (SliderMultiplier * 100 * 속도 배율) * 한 박 * 반복 횟수
    sliders = [n for n in notes if n["type"] == "slider"]
    if sliders:
        mult_text = values.get("Difficulty.SliderMultiplier", "1.4")
        if not NUMBER.fullmatch(mult_text) or float(mult_text) <= 0:
            raise ChartError(f"SliderMultiplier가 양수가 아닙니다({mult_text}).")
        beats = [t for t in timing if t["beatLength"] > 0]
        if not beats:
            raise ChartError("[TimingPoints]에 박자가 없어 슬라이더 길이를 알 수 없습니다.")
        for n in sliders:
            # 노트 시각 이전의 마지막 박자. 없으면 첫 박자. 음수 beatLength는 속도 배율(-100/값).
            beat_length, speed = beats[0]["beatLength"], 1
            for t in timing:
                if t["time"] > n["time"]:
                    break
                if t["beatLength"] > 0:
                    beat_length, speed = t["beatLength"], 1
                else:
                    speed = min(10, max(0.1, -100 / t["beatLength"]))
            n["endTime"] = n["time"] + (n["length"] / (float(mult_text) * 100 * speed)) * beat_length * n["slides"]

    return {
        "audioFilename": audio,
        "title": values.get("Metadata.Title", ""),
        "version": values.get("Metadata.Version", ""),
        "approachRate": ar,
        "notes": notes,
    }


def summarize(chart):
    notes = chart["notes"]
    by_type = {"circle": 0, "slider": 0, "spinner": 0}
    for n in notes:
        by_type[n["type"]] += 1
    xs = [n["x"] for n in notes]
    ys = [n["y"] for n in notes]

    min_gap = None
    for a, b in zip(notes, notes[1:]):
        gap = b["time"] - a["time"]
        if min_gap is None or gap < min_gap["ms"]:
            min_gap = {"ms": gap, "at": a["time"]}

    outside = sum(1 for n in notes if n["x"] < 0 or n["x"] > 512 or n["y"] < 0 or n["y"] > 384)
    holds = [n["endTime"] - n["time"] for n in notes if n["type"] == "slider"]
    return {
        "audioFilename": chart["audioFilename"],
        "title": chart["title"],
        "version": chart["version"],
        "approachRate": chart["approachRate"],
        "count": len(notes),
        "byType": by_type,
        "firstTime": notes[0]["time"],
        "lastTime": notes[-1]["time"],
        "x": [min(xs), max(xs)],
        "y": [min(ys), max(ys)],
        "minGap": min_gap,
        "outside": outside,
        "sliderMs": [min(holds), max(holds)] if holds else None,
        "repeats": sum(1 for n in notes if n.get("slides", 1) > 1),
    }


def count_hit_object_lines(text):
    """parse_osu와 따로, [HitObjects] 아래의 빈 줄과 주석이 아닌 줄을 센다."""
    count, inside = 0, False
    for raw in re.split(r"\r?\n", text.lstrip("﻿")):
        line = raw.strip()
        if line.startswith("[") and line.endswith("]"):
            inside = line == "[HitObjects]"
        elif inside and line and not line.startswith("//"):
            count += 1
    return count


def clock(ms):
    m, s = divmod(ms / 1000, 60)
    return f"{int(m)}:{s:06.3f}"


def main(argv):
    as_json = "--json" in argv
    paths = [a for a in argv if a != "--json"]
    if len(paths) != 1:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    path = Path(paths[0])
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as e:
        print(f"오류: 파일을 읽을 수 없습니다: {e}", file=sys.stderr)
        return 1

    try:
        s = summarize(parse_osu(text))
    except ChartError as e:
        if as_json:
            print(json.dumps({"error": str(e)}, ensure_ascii=False))
        else:
            print(f"오류: {e}", file=sys.stderr)
        return 1

    if as_json:
        print(json.dumps(s, ensure_ascii=False))
        return 0

    lines = count_hit_object_lines(text)
    audio = path.parent / s["audioFilename"]
    t = s["byType"]
    print(f"파일        {path}")
    print(f"곡          {s['title'] or '(제목 없음)'} [{s['version'] or '-'}]")
    print(f"음악 파일   {s['audioFilename']}" + ("" if audio.exists() else "  (같은 폴더에 없음)"))
    print(f"AR          {s['approachRate']}")
    print(f"노트 수     {s['count']}  (원 {t['circle']}, 슬라이더 {t['slider']}, 스피너 {t['spinner']})")
    print(f"HitObjects  {lines}줄  " + ("일치" if lines == s["count"] else "불일치!"))
    print(f"첫 노트     {s['firstTime']} ms ({clock(s['firstTime'])})")
    print(f"마지막 노트 {s['lastTime']} ms ({clock(s['lastTime'])})")
    print(f"x 범위      {s['x'][0]} ~ {s['x'][1]}  (osu! 영역 0~512)")
    print(f"y 범위      {s['y'][0]} ~ {s['y'][1]}  (osu! 영역 0~384)")
    if s["minGap"] is None:
        print("가장 짧은 간격  - (노트가 하나)")
    else:
        g = s["minGap"]
        print(f"가장 짧은 간격  {g['ms']} ms ({g['at']} ms 노트 다음)")
    if s["sliderMs"]:
        print(f"슬라이더 길이  {s['sliderMs'][0]:.0f} ~ {s['sliderMs'][1]:.0f} ms  (되돌아오는 것 {s['repeats']}개)")
    if s["outside"]:
        print(f"주의: 영역 밖 노트 {s['outside']}개")
    return 0 if lines == s["count"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
