// 게임의 읽기 코드(src/chart.js)로 채보를 요약해 JSON 한 줄로 출력한다.
// macOS에 들어 있는 JavaScriptCore(jsc)로 실행한다. tests/compare.py가 부른다.
import { parseOsu, summarizeChart, ChartError } from '../src/chart.js';

for (const path of arguments) {
  try {
    print(JSON.stringify(summarizeChart(parseOsu(readFile(path)))));
  } catch (e) {
    if (!(e instanceof ChartError)) throw e;
    print(JSON.stringify({ error: e.message }));
  }
}
