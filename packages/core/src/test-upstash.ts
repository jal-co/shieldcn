/**
 * shieldcn
 * test-upstash
 *
 * An in-memory Upstash Redis for model tests. It answers the REST calls the
 * real client sends, so the code under test runs unchanged.
 */

type Command = (string | number)[]

interface Entry { value: string; expiresAt: number }

const URL_ = "https://redis.test"
export const UPSTASH_ENV = { UPSTASH_REDIS_REST_URL: URL_, UPSTASH_REDIS_REST_TOKEN: "test-token" }

/** Serves `fetch` from a fresh store. While `down`, every call gets a 500. */
export function startUpstash({ down = false } = {}): void {
  const store = new Map<string, Entry>()

  const live = (key: string) => {
    const entry = store.get(key)
    if (entry && Date.now() < entry.expiresAt) return entry
    store.delete(key)
    return undefined
  }

  const run = ([name, k, ...args]: Command): string | number | null => {
    const key = String(k)
    switch (String(name).toLowerCase()) {
      case "get":
        return live(key)?.value ?? null
      case "set": {
        const ex = args.findIndex((arg) => String(arg).toLowerCase() === "ex")
        const expiresAt = ex === -1 ? Infinity : Date.now() + Number(args[ex + 1]) * 1000
        store.set(key, { value: String(args[0]), expiresAt })
        return "OK"
      }
      case "del":
        return store.delete(key) ? 1 : 0
      case "incr": {
        const entry = live(key) ?? { value: "0", expiresAt: Infinity }
        const next = Number(entry.value) + 1
        store.set(key, { ...entry, value: String(next) })
        return next
      }
      case "expire": {
        const entry = live(key)
        if (entry) entry.expiresAt = Date.now() + Number(args[0]) * 1000
        return entry ? 1 : 0
      }
      default:
        throw new Error(`fake Upstash has no ${name}`)
    }
  }

  const answerRequest: typeof fetch = async (input, init) => {
    const url = String(input)
    if (!url.startsWith(URL_)) throw new Error(`unexpected request to ${url}`)
    if (down) return Response.json({ error: "down" }, { status: 500 })
    const base64 = new Headers(init?.headers).get("upstash-encoding") === "base64"
    const answer = (command: Command) => {
      const result = run(command)
      const isStored = String(command[0]).toLowerCase() === "get" && result !== null
      return { result: base64 && isStored ? Buffer.from(String(result)).toString("base64") : result }
    }
    const body: Command | Command[] = JSON.parse(String(init?.body))
    const isPipeline = (sent: Command | Command[]): sent is Command[] => Array.isArray(sent[0])
    return Response.json(isPipeline(body) ? body.map(answer) : answer(body))
  }
  globalThis.fetch = answerRequest
}
