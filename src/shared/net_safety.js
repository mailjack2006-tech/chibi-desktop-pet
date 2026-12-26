(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ChibiNetSafety = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, () => {
  'use strict';

  const MAX_SAFE_URL_LEN = 2048;

  /**
   * Returns true if the 4 IPv4 octets fall in any private, loopback, CGNAT, link-local,
   * documentation, benchmark, multicast, or reserved range (or are out of bounds).
   * @param {number} a
   * @param {number} b
   * @param {number} c
   * @param {number} d
   * @returns {boolean}
   */
  function isPrivateIpv4Octets(a, b, c, d) {
    if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  /**
   * Parses an IPv6 address (supporting `::` compression and trailing dotted IPv4)
   * into 8 16-bit integer hextets, or returns null if malformed / zone-indexed.
   * @param {string} addr
   * @returns {number[] | null}
   */
  function parseIpv6Hextets(addr) {
    if (!addr || typeof addr !== 'string' || addr.includes('%')) return null;
    let s = addr.toLowerCase();
    // Convert trailing dotted IPv4 (e.g. ::ffff:127.0.0.1) into two hex hextets
    const v4Tail = s.match(/:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (v4Tail) {
      const octs = v4Tail.slice(1).map((x) => Number(x));
      if (octs.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
      const hi = ((octs[0] << 8) | octs[1]).toString(16);
      const lo = ((octs[2] << 8) | octs[3]).toString(16);
      s = s.slice(0, v4Tail.index + 1) + `${hi}:${lo}`;
    }
    const dblParts = s.split('::');
    if (dblParts.length > 2) return null;
    const left = dblParts[0] ? dblParts[0].split(':') : [];
    const right = dblParts.length === 2 && dblParts[1] ? dblParts[1].split(':') : [];
    let groups;
    if (dblParts.length === 2) {
      const missing = 8 - (left.length + right.length);
      if (missing < 1) return null;
      groups = [...left, ...new Array(missing).fill('0'), ...right];
    } else {
      if (left.length !== 8) return null;
      groups = left;
    }
    const out = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  }

  /**
   * Returns true if hostname is an IPv4, IPv6, decimal, or hex IP literal.
   * @param {string} hostname
   * @returns {boolean}
   */
  function isIpLiteral(hostname) {
    const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!h) return false;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) return true;
    if (h.includes(':')) return true;
    if (/^(?:0x[0-9a-f]+|\d+)$/i.test(h)) return true;
    return false;
  }

  /**
   * Anti-SSRF host guard: returns true for localhost, local/internal TLDs,
   * private/reserved IPv4/IPv6 ranges (including IPv4-mapped/6to4/NAT64), single-label
   * hostnames, numeric hostnames, and malformed inputs.
   * @param {string} hostname
   * @returns {boolean}
   */
  function isPrivateOrReservedHost(hostname) {
    const raw = String(hostname || '').trim().toLowerCase();
    if (!raw || /[\s%/?#@\x00-\x1f\x7f]/.test(raw)) return true;
    const h = raw.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!h) return true;

    if (
      h === 'localhost' ||
      h.endsWith('.localhost') ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      h.endsWith('.lan') ||
      h.endsWith('.home.arpa')
    ) {
      return true;
    }

    // Dotted IPv4 literal
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) {
      const parts = h.split('.').map((x) => Number(x));
      return isPrivateIpv4Octets(parts[0], parts[1], parts[2], parts[3]);
    }

    // IPv6 literal
    if (h.includes(':')) {
      const w = parseIpv6Hextets(h);
      if (!w) return true; // Malformed IPv6 -> reject
      const first7Zero =
        w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0 && w[6] === 0;
      if (first7Zero && (w[7] === 0 || w[7] === 1)) return true; // :: and ::1
      const first5Zero = w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0;
      if (first5Zero && w[5] === 0xffff) {
        return isPrivateIpv4Octets(w[6] >> 8, w[6] & 0xff, w[7] >> 8, w[7] & 0xff);
      }
      if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0xffff && w[5] === 0) {
        return isPrivateIpv4Octets(w[6] >> 8, w[6] & 0xff, w[7] >> 8, w[7] & 0xff);
      }
      if (first5Zero && w[5] === 0) return true; // Deprecated IPv4-compatible ::/96
      if ((w[0] & 0xfe00) === 0xfc00) return true; // ULA fc00::/7
      if ((w[0] & 0xffc0) === 0xfe80) return true; // Link-local fe80::/10
      if ((w[0] & 0xffc0) === 0xfec0) return true; // Site-local fec0::/10
      if ((w[0] & 0xff00) === 0xff00) return true; // Multicast ff00::/8
      if (w[0] === 0x0100 && w[1] === 0 && w[2] === 0 && w[3] === 0) return true; // Discard 100::/64
      if (w[0] === 0x2001 && w[1] === 0x0db8) return true; // Documentation 2001:db8::/32
      if (w[0] === 0x2002) {
        return isPrivateIpv4Octets(w[1] >> 8, w[1] & 0xff, w[2] >> 8, w[2] & 0xff);
      }
      if (w[0] === 0x0064 && w[1] === 0xff9b) {
        return isPrivateIpv4Octets(w[6] >> 8, w[6] & 0xff, w[7] >> 8, w[7] & 0xff);
      }
      return false;
    }

    // Reject single-label hostnames (e.g. intranet, router) or numeric hostnames
    if (!h.includes('.') || /^(?:0x[0-9a-f]+|\d+)$/i.test(h)) return true;

    return false;
  }

  /**
   * Validates and normalizes a public HTTP(S) URL with zero embedded credentials
   * and anti-SSRF private-host filtering.
   * @param {string} rawUrl
   * @param {{ maxLength?: number, requireHttps?: boolean, disallowIpLiteral?: boolean }} [options]
   * @returns {{ href: string, host: string, protocol: string } | null}
   */
  function parseSafePublicHttpUrl(rawUrl, options = {}) {
    const maxLength =
      typeof options.maxLength === 'number' && options.maxLength > 0 ? options.maxLength : MAX_SAFE_URL_LEN;
    const s = String(rawUrl || '').trim();
    if (!s || s.length > maxLength || /[\x00-\x1f\x7f\s]/.test(s)) return null;
    if (!/^https?:\/\//i.test(s)) return null;
    try {
      const u = new URL(s);
      if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname) return null;
      if (options.requireHttps && u.protocol !== 'https:') return null;
      if (u.username || u.password) return null;
      if (isPrivateOrReservedHost(u.hostname)) return null;
      if (options.disallowIpLiteral && isIpLiteral(u.hostname)) return null;
      return {
        href: u.href,
        host: u.hostname,
        protocol: u.protocol,
      };
    } catch (_) {
      return null;
    }
  }

  return {
    MAX_SAFE_URL_LEN,
    isPrivateIpv4Octets,
    parseIpv6Hextets,
    isIpLiteral,
    isPrivateOrReservedHost,
    parseSafePublicHttpUrl,
  };
});
