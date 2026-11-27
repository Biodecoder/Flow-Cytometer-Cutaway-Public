#!/usr/bin/env python3
"""Open the bundled production application on its stable local archive origin."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from sys import argv
from urllib.request import urlopen
import webbrowser

DIST = Path(__file__).resolve().parent / 'dist'
URL = 'http://127.0.0.1:5187/'

if not (DIST / 'index.html').is_file():
    raise SystemExit('Build the app first with npm ci followed by npm run build.')

class Assets(SimpleHTTPRequestHandler):
    def end_headers(self):
        if self.path.startswith('/models/') or self.path in ('/', '/index.html'):
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

try:
    server = ThreadingHTTPServer(('127.0.0.1', 5187), partial(Assets, directory=str(DIST)))
except OSError as error:
    try:
        with urlopen(URL, timeout=2) as response:
            existing = '<title>Flow cytometer · Cytometry Lab</title>' in response.read(8192).decode('utf-8')
    except (OSError, UnicodeError):
        existing = False
    if not existing:
        raise SystemExit('Port 5187 is in use by another app. Close it and reopen this launcher.') from error
    if '--no-open' not in argv:
        webbrowser.open(URL)
else:
    print('Cytometry Lab is running at ' + URL, flush=True)
    if '--no-open' not in argv:
        webbrowser.open(URL)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
