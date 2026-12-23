import { spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { createServer } from "node:net"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const [major, minor] = process.versions.node.split(".").map(Number)

if (major < 20 || (major === 20 && minor < 9)) {
  console.error(`Logitrack requires Node.js 20.9 or newer. Found ${process.versions.node}.`)
  process.exit(1)
}

const onWindows = process.platform === "win32"
const npm = onWindows ? "npm.cmd" : "npm"
const next = resolve(root, "node_modules/next/dist/bin/next")
const npmOptions = { cwd: root, stdio: "inherit", shell: onWindows }
const install = existsSync(join(root, "package-lock.json")) ? "ci" : "install"
const dependencies = join(root, "node_modules/.package-lock.json")
const lockfile = join(root, "package-lock.json")

function runNpm(args) {
  const result = spawnSync(npm, args, npmOptions)
  if (result.error) console.error(result.error.message)
  if (result.status !== 0) process.exit(result.status ?? 1)
}

if (!existsSync(next) || (existsSync(lockfile) && (!existsSync(dependencies) || statSync(lockfile).mtimeMs > statSync(dependencies).mtimeMs))) {
  runNpm([install])
}

function latestChange(path) {
  if (!existsSync(path)) return 0
  if (!statSync(path).isDirectory()) return statSync(path).mtimeMs
  return Math.max(statSync(path).mtimeMs, ...readdirSync(path).map((entry) => latestChange(join(path, entry))))
}

const buildId = join(root, ".next/BUILD_ID")
const inputs = ["src", "public", "package.json", "package-lock.json", "next.config.ts", "tsconfig.json", "postcss.config.mjs"]
if (!existsSync(buildId) || inputs.some((file) => latestChange(join(root, file)) > statSync(buildId).mtimeMs)) {
  runNpm(["run", "build"])
}

function canListen(port) {
  return new Promise((resolve) => {
    const probe = createServer()
    probe.once("error", () => resolve(false))
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)))
  })
}

let port = 3000
while (port < 65535 && !await canListen(port)) port++
if (port === 65535) {
  console.error("No available local port found.")
  process.exit(1)
}

const url = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: root, stdio: "inherit" })
let exited = false
let serverCode = 1
const lifetime = new Promise((resolve) => {
  server.once("error", (error) => {
    console.error(error.message)
    exited = true
    resolve(1)
  })
  server.once("exit", (code, signal) => {
    exited = true
    serverCode = code ?? (signal ? 0 : 1)
    resolve(serverCode)
  })
})
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.kill(signal))

let ready = false
for (let attempt = 0; attempt < 90 && !exited; attempt++) {
  try {
    const response = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(500) })
    if (response.ok) {
      const health = await response.json()
      ready = health.status === "ok" && health.service === "Logitrack"
    }
    if (ready) break
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 500))
}

if (!ready) {
  if (!exited) server.kill("SIGTERM")
  await lifetime
  console.error("Logitrack did not pass its health check.")
  process.exit(1)
}

const application = readFileSync(join(root, "package.json"), "utf8")
console.log(`${JSON.parse(application).name} is ready at ${url}. Press Ctrl+C to stop.`)
if (!process.argv.includes("--no-open") && !process.argv.includes("--no-browser")) {
  const [browser, args] = onWindows ? ["rundll32.exe", ["url.dll,FileProtocolHandler", url]]
    : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]]
  const window = spawn(browser, args, { detached: true, stdio: "ignore" })
  window.once("error", () => console.log(`Open ${url} in a browser.`))
  window.unref()
}
process.exitCode = await lifetime
