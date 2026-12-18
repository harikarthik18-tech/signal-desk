import asyncio
import socket

import pytest

from app.services.extractor import extract_and_hash, extract_readable_text
from app.services.url_guard import UnsafeURLError, validate_public_url


@pytest.mark.parametrize(
    "bad_url",
    [
        "http://127.0.0.1/admin",
        "http://localhost:8000/health",
        "http://sub.localhost/test",
        "http://[::1]/",
        "http://10.0.0.1/internal",
        "http://172.16.0.10/metrics",
        "http://192.168.1.1/",
        "http://169.254.169.254/latest/meta-data/",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://[::ffff:127.0.0.1]/",
        "http://100.100.100.200/latest/meta-data/",
        "file:///etc/passwd",
        "http://user:pass@example.com/",
    ],
)
def test_validate_public_url_blocks_private_loopback_and_metadata(bad_url: str) -> None:
    with pytest.raises(UnsafeURLError):
        asyncio.run(validate_public_url(bad_url))


def test_validate_public_url_blocks_dns_resolving_to_private_ip(monkeypatch) -> None:
    def fake_getaddrinfo(host, port, *args, **kwargs):
        return [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", port)),
        ]

    monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo)
    with pytest.raises(UnsafeURLError, match="non-public"):
        asyncio.run(validate_public_url("https://rebind.competitor.example/pricing"))


def test_validate_public_url_allows_public_ip(monkeypatch) -> None:
    def fake_getaddrinfo(host, port, *args, **kwargs):
        return [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port)),
        ]

    monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo)
    result = asyncio.run(validate_public_url("https://competitor.example/pricing"))
    assert result == "https://competitor.example/pricing"


def test_clean_source_text_reads_markdown_tables_and_drops_junk() -> None:
    from app.services.extractor import clean_source_text

    raw = """# India Tokenization Market to 2032
## Overview
The India Tokenization Market is expected to reach 294.18 USD Million by 2032.

## India Tokenization Market Data Coverage Insights
|  |  |
| --- | --- |
| Study Period | 2024-2032 |
| Market Value in 2024 | **90.19 USD Million** |
| Market Segments Covered | Offering,Organization Size,Deployment,End User |
| Hidden Row | [...] |

no-access
Unlock Premium
Related industry reports
Some unrelated report title

Contact Us
Help Center
[Support](https://support.example/help)
"""
    out = clean_source_text(raw)
    assert "Study Period: 2024-2032" in out
    assert "Market Value in 2024: 90.19 USD Million" in out
    assert "Market Segments Covered: Offering, Organization Size, Deployment, End User" in out
    assert "|" not in out and "#" not in out and "**" not in out
    assert "no-access" not in out
    assert "Unlock Premium" not in out
    assert "Some unrelated report title" not in out
    assert "Contact Us" in out
    assert "Help Center" in out
    assert "[Support](https://support.example/help)" in out


def test_clean_source_text_strips_rss_and_trailing_footer() -> None:
    from app.services.extractor import clean_source_text

    raw = (
        "<rss><channel><item><title>Acme launches clinic notes tool</title>"
        "<description><![CDATA[<p>Acme built **AI notes** for &amp; solo therapists.</p>]]></description>"
        "</item></channel></rss>\n"
        "Article body long enough line that explains the product in detail for therapists everywhere.\n"
        "Help Center\nContact Us\nSubscribe\nInstagram\n© 2026 Acme. All rights reserved."
    )
    out = clean_source_text(raw)
    assert "Acme launches clinic notes tool" in out
    assert "Acme built AI notes for & solo therapists." in out
    assert "<" not in out and "&amp;" not in out
    assert "Help Center" in out and "Contact Us" in out
    assert "Subscribe" not in out and "Instagram" not in out and "All rights reserved" not in out


def test_extract_readable_text_strips_navigation_scripts_and_footers() -> None:
    html = """
    <!doctype html>
    <html>
      <head>
        <title>Acme Pricing</title>
        <style>.banner { color: red; }</style>
        <script>console.log("ignore analytics script");</script>
      </head>
      <body>
        <header>Acme Logo | Sign In | Start Free Trial</header>
        <nav>Home | Docs | Blog</nav>
        <div role="navigation">Sidebar Nav</div>
        <main>
          <h1>Pricing Plans</h1>
          <p>Pro Plan: $49/month per seat.</p>
          <p>Enterprise Plan: Custom SSO and audit logs.</p>
        </main>
        <aside>Cookie consent banner</aside>
        <div aria-hidden="true">Hidden screenreader noise</div>
        <footer>Copyright 2026 Acme Inc. Privacy Policy</footer>
      </body>
    </html>
    """
    text, content_hash = extract_and_hash(html)
    assert "Pricing Plans" in text
    assert "Pro Plan: $49/month per seat." in text
    assert "Enterprise Plan: Custom SSO and audit logs." in text

    assert "ignore analytics script" not in text
    assert "Sign In" not in text
    assert "Sidebar Nav" not in text
    assert "Cookie consent banner" not in text
    assert "Hidden screenreader noise" not in text
    assert "Privacy Policy" not in text
    assert len(content_hash) == 64

    # Deterministic hash
    assert extract_readable_text(html) == text
    assert extract_and_hash(html)[1] == content_hash
