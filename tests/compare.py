"""게임의 읽기 코드(src/chart.js)와 check.py가 같은 결과를 내는지 확인한다.

사용법:
    python3 tests/compare.py              tests 안의 모든 .osu
    python3 tests/compare.py 파일.osu ...  지정한 파일 (예: songs/*/*.osu)

tests/*.osu는 읽혀야 하고, tests/bad/*.osu는 오류가 나야 한다.
JavaScript는 macOS에 들어 있는 JavaScriptCore(jsc)로 실행한다.
"""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import check  # noqa: E402

JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"


def js_results(paths):
    out = subprocess.run([JSC, "-m", str(ROOT / "tests/chart_summary.mjs"), "--", *map(str, paths)],
                         capture_output=True, text=True, check=True).stdout
    return [json.loads(line) for line in out.splitlines()]


def py_result(path):
    try:
        return check.summarize(check.parse_osu(path.read_text(encoding="utf-8")))
    except check.ChartError as e:
        return {"error": str(e)}


def main(args):
    if args:
        paths = [Path(a).resolve() for a in args]
    else:
        paths = sorted((ROOT / "tests").glob("*.osu")) + sorted((ROOT / "tests/bad").glob("*.osu"))
    failed = 0
    for path, js in zip(paths, js_results(paths)):
        py = py_result(path)
        problems = []
        if js != py:
            problems.append(f"결과가 다름\n    js: {js}\n    py: {py}")
        if "error" not in py:
            lines = check.count_hit_object_lines(path.read_text(encoding="utf-8"))
            if lines != py["count"]:
                problems.append(f"노트 수 {py['count']} != HitObjects 줄 수 {lines}")
        if not args:
            expect_error = path.parent.name == "bad"
            if expect_error != ("error" in py):
                problems.append("오류가 나야 함" if expect_error else "읽혀야 함")
        name = path.relative_to(ROOT) if path.is_relative_to(ROOT) else path
        status = py.get("error", f"노트 {py.get('count')}개")
        print(f"{'OK  ' if not problems else 'FAIL'} {name}: {status}")
        for p in problems:
            print("     " + p)
        failed += bool(problems)
    print(f"\n{len(paths) - failed}/{len(paths)} 통과")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
