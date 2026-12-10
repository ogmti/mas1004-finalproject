# 휴대폰 확인용 서버: 같은 와이파이의 기기에서 접속할 수 있고, 브라우저가 옛 파일을 기억해 두지 않게 한다.
# 실행: python3 serve.py  → 휴대폰에서 http://(이 컴퓨터의 내부 주소):8001
# (8000은 예전 서버가 파일을 기억해 두게 했던 주소라, 휴대폰이 옛 파일을 쓰지 않게 다른 번호를 쓴다)
# (평소 이 컴퓨터에서만 볼 때는 AGENTS.md의 python3 -m http.server 8000 --bind 127.0.0.1)
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class NoCache(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


ThreadingHTTPServer(('0.0.0.0', 8001), NoCache).serve_forever()
