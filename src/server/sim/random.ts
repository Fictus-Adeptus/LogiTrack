function hash(value: string) {
  let state = 2166136261
  for (const letter of value) state = Math.imul(state ^ letter.charCodeAt(0), 16777619)
  return state >>> 0
}

export function namedRandom(name: string, seed = "logitrack-2026") {
  let state = hash(`${seed}:${name}`)
  return () => {
    state = (state + 0x6D2B79F5) | 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

export function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value))
}
