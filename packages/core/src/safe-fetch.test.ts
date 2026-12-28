/**
 * shieldcn
 * safe-fetch.test
 *
 * The SSRF guard. A badge caller picks the URL, so no spelling of an internal
 * address, no DNS answer and no redirect may lead the server to one.
 */

import { gen, property, type Gen } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, expect, vi } from "vitest"

const dns = vi.hoisted(() => ({ lookup: vi.fn() }))
vi.mock("node:dns/promises", () => dns)

import { assertPublicUrl, ResponseTooLargeError, safeFetch, UnsafeUrlError } from "./safe-fetch"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const dotted = (ip: number) => [ip >>> 24, (ip >>> 16) & 255, (ip >>> 8) & 255, ip & 255].join(".")

const inRange = ([base, bits]: readonly [string, number]): Gen<number> => {
  const start = base.split(".").reduce((n, part) => n * 256 + Number(part), 0)
  return gen.int({ min: 0, max: 2 ** (32 - bits) - 1 }).map((host) => start + host)
}

const privateIp = gen.oneOf<number>(([
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const).map(inRange))
const publicIp = gen.oneOf<number>(([
  ["1.0.0.0", 8], ["11.0.0.0", 8], ["93.0.0.0", 8], ["100.128.0.0", 9], ["172.32.0.0", 11], ["192.169.0.0", 16],
] as const).map(inRange))

/** The ways a URL can spell one IPv4 address. */
const spelled = (ip: Gen<number>): Gen<string> =>
  gen.tuple(ip, gen.int({ min: 0, max: 3 })).map(([n, form]) =>
    [dotted(n), String(n), `0x${n.toString(16)}`, `[::ffff:${dotted(n)}]`][form],
  )

const ip4Hex = (ip: Gen<number>) => ip.map((n) => `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`)
const tail = gen.int({ min: 0, max: 0xffff }).map((n) => n.toString(16))
/** Every way IPv6 has of wrapping an IPv4 address that a tunnel or gateway would unwrap. */
const wrapped = gen.tuple(ip4Hex(privateIp), gen.constantFrom<(v4: string) => string>(
  (v4) => `::${v4}`, (v4) => `2002:${v4}::`, (v4) => `64:ff9b::${v4}`, (v4) => `64:ff9b:1::${v4}`,
)).map(([v4, wrap]) => `[${wrap(v4)}]`)
const privateIpv6 = gen.oneOf(
  gen.tuple(gen.constantFrom("fe80", "febf", "fec0", "fc00", "fdff", "ff02", "ff0e", "100", "2001", "2001:db8", "3fff", "4000"), tail).map(([prefix, n]) => `[${prefix}::${n}]`),
  wrapped,
)
const publicIpv6 = gen.tuple(gen.constantFrom("2001:4860:4860", "2606:4700", "2a00:1450", "2400:cb00"), tail).map(([prefix, n]) => `[${prefix}::${n}]`)

/** A host, and the addresses DNS gives for it. A literal address has none. */
interface Host { host: string; resolves?: string[]; safe: boolean }

const name = gen.int({ min: 0, max: 999 }).map((n) => `host${n}.example.com`)
const safeHost: Gen<Host> = gen.oneOf<Host>([
  spelled(publicIp).map((host) => ({ host, safe: true })),
  gen.tuple(name, gen.array(publicIp, { minLength: 1, maxLength: 3 })).map(([host, ips]) => ({ host, resolves: ips.map(dotted), safe: true })),
])
const unsafeHost: Gen<Host> = gen.oneOf<Host>([
  spelled(privateIp).map((host) => ({ host, safe: false })),
  gen.oneOf(privateIpv6, gen.constantFrom("[::1]", "[::]", "localhost", "a.localhost", "metadata.google.internal"))
    .map((host) => ({ host, safe: false })),
  // One private answer among public ones is enough to be sent there.
  gen.tuple(name, gen.array(publicIp, { maxLength: 2 }), privateIp).map(([host, ips, bad]) => ({ host, resolves: [...ips, bad].map(dotted), safe: false })),
  name.map((host) => ({ host, resolves: [], safe: false })),
])

function useDns(host: Host) {
  dns.lookup.mockImplementation(async () => {
    if (!host.resolves) throw new Error("ENOTFOUND")
    return host.resolves.map((address) => ({ address, family: 4 }))
  })
}

const verdict = (request: Promise<unknown>) => request.then(() => "allowed", (e) => (e instanceof UnsafeUrlError ? "blocked" : `threw ${e}`))

propTest("a host is allowed only when every address it means is public", property(gen.oneOf(safeHost, unsafeHost), async (host) => {
  useDns(host)
  expect(await verdict(assertPublicUrl(`http://${host.host}/x`))).toBe(host.safe ? "allowed" : "blocked")
}))

propTest("an IPv6 address is allowed only when it is public", property(publicIpv6, privateIpv6, async (open, closed) => {
  expect(await verdict(assertPublicUrl(`http://${open}/`))).toBe("allowed")
  expect(await verdict(assertPublicUrl(`http://${closed}/`)), closed).toBe("blocked")
}))

propTest("a name is allowed only when its IPv6 address is public", property(publicIpv6, privateIpv6, async (open, closed) => {
  const ask = (address: string) => {
    useDns({ host: "host.example.com", resolves: [address.slice(1, -1)], safe: true })
    return verdict(assertPublicUrl("http://host.example.com/"))
  }
  expect(await ask(open)).toBe("allowed")
  expect(await ask(closed), closed).toBe("blocked")
}))

propTest("only http and https are fetched, private addresses or not", property(
  gen.constantFrom("ftp://93.184.216.34/", "file:///etc/passwd", "gopher://127.0.0.1/", "data:,x", "not a url", ""),
  gen.bool(),
  async (url, allowPrivate) => {
    vi.stubEnv("SHIELDCN_ALLOW_PRIVATE_FETCH", String(allowPrivate))
    expect(await verdict(assertPublicUrl(url))).toBe("blocked")
  },
))

propTest("a self-hoster can opt in to private addresses", property(unsafeHost, async (host) => {
  vi.stubEnv("SHIELDCN_ALLOW_PRIVATE_FETCH", "true")
  expect(await verdict(assertPublicUrl(`http://${host.host}/`))).toBe("allowed")
}))

propTest("redirects are followed up to the cap and never into a private host", property(
  gen.array(gen.frequency<Host>([[5, safeHost], [1, unsafeHost]]), { minLength: 1, maxLength: 6 }),
  gen.int({ min: 0, max: 4 }),
  async (hosts, maxRedirects) => {
    const chain = hosts.map((host, i) => ({ ...host, url: `https://${host.host}/${i}` }))
    let next = 0
    dns.lookup.mockImplementation(async () => {
      const { resolves } = chain[next]
      return (resolves ?? []).map((address) => ({ address, family: 4 }))
    })
    const fetched: string[] = []
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(new URL(url).pathname)
      next++
      return next < chain.length
        ? new Response(null, { status: 302, headers: { location: chain[next].url } })
        : new Response("done")
    })

    const outcome = await safeFetch(chain[0].url, { maxRedirects }).then((r) => r.text(), (e: Error) => {
      expect(e).toBeInstanceOf(UnsafeUrlError)
      return "blocked"
    })

    const firstUnsafe = chain.findIndex((host) => !host.safe)
    const reachable = Math.min(firstUnsafe === -1 ? chain.length : firstUnsafe, maxRedirects + 1)
    expect(fetched).toEqual(chain.slice(0, reachable).map((_, i) => `/${i}`))
    expect(outcome).toBe(reachable === chain.length ? "done" : "blocked")
  },
))

propTest("a body is read whole or not at all, declared size or not", property(
  gen.array(gen.int({ min: 1, max: 80 }), { maxLength: 5 }),
  gen.int({ min: 1, max: 200 }),
  gen.bool(),
  async (chunks, maxBytes, declared) => {
    const size = chunks.reduce((a, b) => a + b, 0)
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new Uint8Array(chunk))
        controller.close()
      },
    })
    vi.stubGlobal("fetch", async () => new Response(body, declared ? { headers: { "content-length": String(size) } } : {}))
    const read = safeFetch("https://93.184.216.34/", { maxBytes }).then((r) => r.arrayBuffer())
    if (size > maxBytes) await expect(read).rejects.toThrow(ResponseTooLargeError)
    else expect((await read).byteLength).toBe(size)
  },
))
