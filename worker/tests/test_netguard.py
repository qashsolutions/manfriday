"""The worker only fetches the public internet (destructive pass, 9 Dec 2026):
no loopback, private, link-local or metadata address, whether written as an IP,
reached by a redirect, named by og:image, or embedded in the page."""
import http.server
import socket
import threading

import pytest

from pipeline import netguard
from pipeline.netguard import BlockedAddress, host_is_public, safe_get


@pytest.fixture(autouse=True)
def fresh_cache():
    netguard._resolved.clear()
    yield
    netguard._resolved.clear()


def fake_dns(monkeypatch, table: dict[str, str]):
    def resolve(host, *_a, **_k):
        if host not in table:
            raise socket.gaierror("unknown")
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (table[host], 0))]

    monkeypatch.setattr(netguard.socket, "getaddrinfo", resolve)


def test_addresses():
    for ip in ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
               "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1"]:
        assert not host_is_public(ip), ip
    for ip in ["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"]:
        assert host_is_public(ip), ip


def test_a_public_name_that_resolves_inside_is_refused(monkeypatch):
    fake_dns(monkeypatch, {"rebind.example": "169.254.169.254", "good.example": "93.184.216.34"})
    assert not host_is_public("rebind.example")
    assert host_is_public("good.example")
    assert not host_is_public("nowhere.example")  # doesn't resolve: fail closed


class FakeResp:
    def __init__(self, status, location=None, body=b"ok"):
        self.status_code = status
        self.headers = {"location": location} if location else {}
        self._body = body

    def iter_content(self, n):
        for i in range(0, len(self._body), n):
            yield self._body[i:i + n]

    def close(self):
        pass

    @property
    def content(self):
        return self._content


def test_a_redirect_into_the_private_network_is_refused(monkeypatch):
    fake_dns(monkeypatch, {"good.example": "93.184.216.34"})
    asked = []

    def get(url, **_k):
        asked.append(url)
        return FakeResp(302, location="http://169.254.169.254/latest/meta-data/")

    monkeypatch.setattr(netguard.requests, "get", get)
    with pytest.raises(BlockedAddress):
        safe_get("https://good.example/", headers={})
    assert asked == ["https://good.example/"]  # the metadata address was never asked


def test_redirects_are_followed_between_public_hosts_and_bodies_are_capped(monkeypatch):
    fake_dns(monkeypatch, {"a.example": "93.184.216.34", "b.example": "93.184.216.35"})
    pages = {"https://a.example/": FakeResp(301, location="https://b.example/home"), "https://b.example/home": FakeResp(200, body=b"<html>hi</html>")}
    monkeypatch.setattr(netguard.requests, "get", lambda url, **_k: pages[url])
    resp = safe_get("https://a.example/", headers={})
    assert resp.content == b"<html>hi</html>" and resp.url == "https://b.example/home"

    monkeypatch.setattr(netguard.requests, "get", lambda url, **_k: FakeResp(200, body=b"x" * (netguard.MAX_BYTES + 1)))
    with pytest.raises(BlockedAddress):
        safe_get("https://a.example/", headers={})


def test_the_browser_never_requests_an_internal_address():
    pw = pytest.importorskip("playwright.sync_api")
    hits = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            hits.append(self.path)
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"secret")

        def log_message(self, *_a):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with pw.sync_playwright() as p:
            try:
                browser = p.chromium.launch()
            except Exception:
                try:  # a dev machine without Playwright's Chromium: the installed Chrome
                    browser = p.chromium.launch(channel="chrome")
                except Exception as exc:
                    pytest.skip(f"no browser on this machine: {exc}")
            try:
                context = browser.new_context(service_workers="block")
                netguard.guard_browser(context)
                page = context.new_page()
                page.set_content(
                    f'<img src="http://127.0.0.1:{port}/img"><iframe src="http://127.0.0.1:{port}/frame"></iframe>'
                    f'<script>fetch("http://127.0.0.1:{port}/fetch").catch(() => {{}});'
                    f'try {{ new WebSocket("ws://127.0.0.1:{port}/ws") }} catch (e) {{}}</script>'
                )
                page.wait_for_timeout(800)
            finally:
                browser.close()
    finally:
        server.shutdown()
    assert hits == []
