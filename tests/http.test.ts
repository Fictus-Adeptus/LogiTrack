import { describe, expect, it } from "vitest"
import { z } from "zod"
import { maxJsonBodyBytes, parseBody } from "../src/server/http"

const schema = z.strictObject({ message: z.string() })
const request = (body: string, headers?: HeadersInit) => new Request("http://localhost/api/test", {
  method: "POST", body, headers,
})

describe("JSON request validation", () => {
  it("accepts a valid UTF-8 payload", async () => {
    expect(await parseBody(request('{"message":"Bonjour 🌍"}'), schema)).toEqual({ message: "Bonjour 🌍" })
  })

  it("rejects malformed JSON and unexpected fields", async () => {
    for (const body of ["{", '{"message":"ok","unknown":true}']) {
      const result = await parseBody(request(body), schema)
      expect(result).toBeInstanceOf(Response)
      expect((result as Response).status).toBe(400)
    }
  })

  it("rejects oversized declared and actual bodies", async () => {
    const declared = await parseBody(request("{}", { "Content-Length": String(maxJsonBodyBytes + 1) }), schema)
    expect((declared as Response).status).toBe(413)
    const actual = await parseBody(request("x".repeat(maxJsonBodyBytes + 1)), schema)
    expect((actual as Response).status).toBe(413)
  })
})
