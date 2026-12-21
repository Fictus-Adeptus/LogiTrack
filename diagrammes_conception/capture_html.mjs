import { spawn } from "node:child_process"
import { writeFileSync } from "node:fs"
const [url, out, w = "1400", h = "900", waitMs = "4000"] = process.argv.slice(2)
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--remote-debugging-port=9334", `--user-data-dir=${out}.prof`, "--hide-scrollbars", "about:blank"], { stdio: "ignore" })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
let targets
for (let i = 0; i < 40; i++) { try { targets = await (await fetch("http://127.0.0.1:9334/json/list")).json(); break } catch { await sleep(250) } }
const ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl)
await new Promise(r => ws.onopen = r)
let id = 0; const pending = new Map()
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) } }
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
await send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: 1.5, mobile: false })
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] })
await send("Page.enable"); await send("Page.navigate", { url }); await sleep(+waitMs)
const r = await send("Page.captureScreenshot", { format: "png" })
writeFileSync(out, Buffer.from(r.result.data, "base64")); console.log("saved", out)
ws.close(); chrome.kill()
