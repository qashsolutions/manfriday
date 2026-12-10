"""Only fetch the public internet.

The worker runs inside Railway's network and the pages it fetches come back to
the user as video frames, so a product URL (or a redirect, an og:image, an
iframe on the page) aimed at a loopback, private, link-local or metadata
address would show the user what's on our side. Convex refuses such addresses
when they're written as IPs or internal names (lib/public-url.ts); this checks
what a name actually resolves to, at every hop.
"""
from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urljoin, urlsplit

import requests

MAX_REDIRECTS = 5
MAX_BYTES = 15 * 1024 * 1024  # a page or image bigger than this isn't a product page

_resolved: dict[str, bool] = {}


class BlockedAddress(Exception):
    pass


def _ip_is_public(raw: str) -> bool:
    ip = ipaddress.ip_address(raw.split("%", 1)[0])
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def host_is_public(host: str | None) -> bool:
    """Every address the host resolves to is on the public internet. Fails
    closed: a name that doesn't resolve is not public."""
    if not host:
        return False
    host = host.strip("[]").lower()
    if host in _resolved:
        return _resolved[host]
    try:
        ok = _ip_is_public(host)
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, None)
            ok = bool(infos) and all(_ip_is_public(info[4][0]) for info in infos)
        except (socket.gaierror, UnicodeError, ValueError):
            ok = False
    _resolved[host] = ok
    return ok


def url_is_public(url: str) -> bool:
    parts = urlsplit(url)
    return parts.scheme in ("http", "https") and host_is_public(parts.hostname)


def safe_get(url: str, *, headers: dict, timeout: float = 30) -> requests.Response:
    """requests.get that refuses non-public addresses at every redirect hop and
    stops reading past MAX_BYTES."""
    for _ in range(MAX_REDIRECTS + 1):
        if not url_is_public(url):
            raise BlockedAddress(f"not a public address: {urlsplit(url).hostname}")
        resp = requests.get(url, headers=headers, timeout=timeout, allow_redirects=False, stream=True)
        location = resp.headers.get("location")
        if resp.status_code in (301, 302, 303, 307, 308) and location:
            resp.close()
            url = urljoin(url, location)
            continue
        body = bytearray()
        for chunk in resp.iter_content(64 * 1024):
            body += chunk
            if len(body) > MAX_BYTES:
                resp.close()
                raise BlockedAddress("response too large")
        resp._content = bytes(body)  # noqa: SLF001 — what .text / .content read
        resp.url = url
        return resp
    raise BlockedAddress("too many redirects")


def guard_browser(context) -> None:
    """Abort every browser request (page, iframe, script, image, fetch,
    websocket) that isn't to a public address."""

    def on_request(route):
        url = route.request.url
        if url.startswith(("data:", "blob:", "about:")) or url_is_public(url):
            route.continue_()
        else:
            route.abort("blockedbyclient")

    def on_socket(ws):
        if url_is_public(ws.url.replace("wss://", "https://", 1).replace("ws://", "http://", 1)):
            ws.connect_to_server()
        else:
            ws.close()

    context.route("**/*", on_request)
    context.route_web_socket("**/*", on_socket)
