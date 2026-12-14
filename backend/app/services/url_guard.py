import asyncio
import ipaddress
import socket
from typing import List, Union
from urllib.parse import urlparse

IPAddress = Union[ipaddress.IPv4Address, ipaddress.IPv6Address]

_BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "metadata",
        "metadata.google.internal",
        "metadata.goog",
        "169.254.169.254",
        "100.100.100.200",
    }
)

_BLOCKED_SUFFIXES = (".localhost", ".local", ".internal")
_CGNAT_NETWORK = ipaddress.ip_network("100.64.0.0/10")


class UnsafeURLError(ValueError):
    """Raised when a URL targets a private, loopback, metadata, or invalid destination."""


def _is_disallowed_ip(ip: IPAddress) -> bool:
    """Return True if the IP is private, loopback, link-local, CGNAT, or non-global."""
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        if _is_disallowed_ip(ip.ipv4_mapped):
            return True

    if isinstance(ip, ipaddress.IPv4Address) and ip in _CGNAT_NETWORK:
        return True

    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or not ip.is_global
    )


def _check_hostname_string(hostname: str) -> None:
    normalized = hostname.rstrip(".").lower()
    if not normalized:
        raise UnsafeURLError("URL must contain a valid hostname.")
    if normalized in _BLOCKED_HOSTNAMES or normalized.endswith(_BLOCKED_SUFFIXES):
        raise UnsafeURLError(f"Blocked internal or metadata hostname: {hostname}")


def _resolve_hostname_sync(hostname: str, port: int) -> List[IPAddress]:
    try:
        addr_info = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise UnsafeURLError(f"Could not resolve hostname '{hostname}': {exc}") from exc

    ips: List[IPAddress] = []
    for _family, _socktype, _proto, _canonname, sockaddr in addr_info:
        raw_ip = sockaddr[0]
        # Strip IPv6 zone ID if present (e.g., fe80::1%eth0)
        raw_ip = raw_ip.split("%", 1)[0]
        ips.append(ipaddress.ip_address(raw_ip))

    if not ips:
        raise UnsafeURLError(f"No IP addresses resolved for hostname '{hostname}'.")
    return ips


async def _resolve_hostname_async(hostname: str, port: int) -> List[IPAddress]:
    loop = asyncio.get_running_loop()
    try:
        addr_info = await loop.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise UnsafeURLError(f"Could not resolve hostname '{hostname}': {exc}") from exc

    ips: List[IPAddress] = []
    for _family, _socktype, _proto, _canonname, sockaddr in addr_info:
        raw_ip = sockaddr[0].split("%", 1)[0]
        ips.append(ipaddress.ip_address(raw_ip))

    if not ips:
        raise UnsafeURLError(f"No IP addresses resolved for hostname '{hostname}'.")
    return ips


def _parse_and_validate_parts(url: str) -> tuple[str, int]:
    parsed = urlparse(url)
    scheme = (parsed.scheme or "").lower()
    if scheme not in {"http", "https"}:
        raise UnsafeURLError(f"Unsupported URL scheme '{parsed.scheme}'. Only HTTP(S) is allowed.")
    if parsed.username or parsed.password:
        raise UnsafeURLError("URLs with embedded credentials are not allowed.")
    if not parsed.hostname:
        raise UnsafeURLError("URL must include a hostname.")

    _check_hostname_string(parsed.hostname)
    port = parsed.port or (443 if scheme == "https" else 80)
    return parsed.hostname, port


def validate_public_url_sync(url: str) -> str:
    """Validate URL syntax and ensure all resolved IPs are public."""
    hostname, port = _parse_and_validate_parts(url)
    try:
        ip_literal = ipaddress.ip_address(hostname)
        ips = [ip_literal]
    except ValueError:
        ips = _resolve_hostname_sync(hostname, port)

    for ip in ips:
        if _is_disallowed_ip(ip):
            raise UnsafeURLError(
                f"Blocked non-public destination IP {ip} for host '{hostname}'."
            )
    return url


async def validate_public_url(url: str) -> str:
    """Asynchronously validate URL syntax and ensure all resolved IPs are public."""
    hostname, port = _parse_and_validate_parts(url)
    try:
        ip_literal = ipaddress.ip_address(hostname)
        ips = [ip_literal]
    except ValueError:
        ips = await _resolve_hostname_async(hostname, port)

    for ip in ips:
        if _is_disallowed_ip(ip):
            raise UnsafeURLError(
                f"Blocked non-public destination IP {ip} for host '{hostname}'."
            )
    return url
