/**
 * Which addresses a Preview may read. Kura fetches pages for the owner, so it
 * must never become a way to reach a private network, the host itself, or a
 * cloud metadata service. The rule runs on the pasted URL and again on every
 * redirect.
 */

/** Names that only resolve inside a network or on the host. */
const internalSuffixes = [
  '.localhost',
  '.local',
  '.internal',
  '.intranet',
  '.lan',
  '.home.arpa',
  '.corp',
]

/** IPv4 ranges that are not on the public internet: [first octets, prefix length]. */
const privateIpv4: ReadonlyArray<readonly [number, number]> = [
  [ipv4(0, 0, 0, 0), 8], // "this" network
  [ipv4(10, 0, 0, 0), 8],
  [ipv4(100, 64, 0, 0), 10], // carrier-grade NAT
  [ipv4(127, 0, 0, 0), 8], // loopback
  [ipv4(169, 254, 0, 0), 16], // link-local, cloud metadata
  [ipv4(172, 16, 0, 0), 12],
  [ipv4(192, 0, 0, 0), 24],
  [ipv4(192, 0, 2, 0), 24], // documentation
  [ipv4(192, 168, 0, 0), 16],
  [ipv4(198, 18, 0, 0), 15], // benchmarking
  [ipv4(198, 51, 100, 0), 24], // documentation
  [ipv4(203, 0, 113, 0), 24], // documentation
  [ipv4(224, 0, 0, 0), 4], // multicast
  [ipv4(240, 0, 0, 0), 4], // reserved and broadcast
]

function ipv4(a: number, b: number, c: number, d: number): number {
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
}

const inRange = (address: number, [base, bits]: readonly [number, number]) =>
  bits === 0 || address >>> (32 - bits) === base >>> (32 - bits)

/** The WHATWG URL parser already turns `2130706433` and `0x7f.1` into dotted quads. */
const parseIpv4 = (host: string): number | undefined => {
  const parts = host.split('.')
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part))) return undefined
  const octets = parts.map(Number)
  if (octets.some((octet) => octet > 255)) return undefined
  return ipv4(octets[0]!, octets[1]!, octets[2]!, octets[3]!)
}

/** The first 16-bit group of a bracketed IPv6 host, as the URL parser prints it. */
const firstIpv6Group = (host: string): number | undefined => {
  if (!host.startsWith('[') || !host.endsWith(']')) return undefined
  const inner = host.slice(1, -1)
  if (inner.startsWith('::')) return 0
  return Number.parseInt(inner.split(':')[0]!, 16)
}

/**
 * IPv6 literals are allowed only in global unicast, `2000::/3`, minus the
 * documentation block and 6to4, which can carry a private IPv4 address. That
 * refuses loopback, unique-local, link-local, multicast, and the IPv4-mapped
 * and NAT64 forms in one rule.
 */
const publicIpv6 = (host: string, first: number) => {
  if (first < 0x2000 || first > 0x3fff) return false
  if (first === 0x2002) return false
  const second = Number.parseInt(host.slice(1, -1).split(':')[1] ?? '', 16)
  return !(first === 0x2001 && second === 0x0db8)
}

/** Why Kura refuses to read this URL, or `undefined` when it may. */
export const addressRefusal = (url: URL): string | undefined => {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return 'Kura reads only http and https pages.'
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  const refused = 'Kura does not read private or internal addresses.'

  const v6 = firstIpv6Group(host)
  if (v6 !== undefined) return publicIpv6(host, v6) ? undefined : refused

  const v4 = parseIpv4(host)
  if (v4 !== undefined) return privateIpv4.some((range) => inRange(v4, range)) ? refused : undefined

  if (host === 'localhost' || !host.includes('.')) return refused
  if (internalSuffixes.some((suffix) => host.endsWith(suffix))) return refused
  return undefined
}
