import fs from 'node:fs'
import path from 'node:path'

const wasmPath = process.argv[2] ?? path.resolve('web/brickout.wasm')
const bytes = fs.readFileSync(wasmPath)
const { module, instance } = await WebAssembly.instantiate(bytes, {})
const imports = WebAssembly.Module.imports(module)
if (imports.length !== 0) {
  throw new Error(`Expected zero Wasm imports, got: ${imports.map(i => `${i.module}.${i.name}`).join(', ')}`)
}

const e = instance.exports
if (typeof e.__wasm_call_ctors === 'function') {
  e.__wasm_call_ctors()
}

const width = 320
const height = 240
const rgbaLen = width * height * 4
const audioFrames = 512
const audioLen = audioFrames * 2 // stereo interleaved f32
const audioBytes = audioLen * 4

const handle = e.bb_create(width, height)
if (!handle || handle === 0n) {
  throw new Error(`bb_create(${width}, ${height}) returned invalid handle: ${handle}`)
}

const rgbaPtr = e.blood_alloc(rgbaLen, 16) >>> 0
if (!rgbaPtr) throw new Error('blood_alloc failed for RGBA buffer')
const audioPtr = e.blood_alloc(audioBytes, 16) >>> 0
if (!audioPtr) throw new Error('blood_alloc failed for audio buffer')

// Press Space (code 32 / DOM code Space -> mapped index 41 in our JS host, or pass key enum tag)
// Check bb_key(handle, domKeyCode, down)
e.bb_key(handle, 32, 1) // Space down (launch ball)
e.bb_step(handle, 1 / 60, rgbaPtr, rgbaLen)
e.bb_key(handle, 32, 0) // Space up

// Move paddle right and step several frames
e.bb_key(handle, 39, 1) // ArrowRight down
for (let i = 0; i < 12; i++) {
  const ok = e.bb_step(handle, 1 / 60, rgbaPtr, rgbaLen)
  if (!ok) throw new Error(`bb_step returned 0 on frame ${i + 1}`)
}
e.bb_key(handle, 39, 0)

const rgba = new Uint8Array(e.memory.buffer, rgbaPtr, rgbaLen)
const colorSet = new Set()
let nonZero = 0
for (let i = 0; i < rgbaLen; i += 4) {
  const r = rgba[i]
  const g = rgba[i + 1]
  const b = rgba[i + 2]
  const a = rgba[i + 3]
  if (r || g || b || a) nonZero++
  if (colorSet.size < 64) {
    colorSet.add((r << 24) | (g << 16) | (b << 8) | a)
  }
}

if (nonZero < width * height * 0.9) {
  throw new Error(`Expected rendered frame to fill screen, got only ${nonZero}/${width * height} non-zero pixels`)
}
if (colorSet.size < 4) {
  throw new Error(`Expected at least 4 distinct colors in Brickout frame, got ${colorSet.size}`)
}

const mixed = e.bb_audio(handle, audioPtr, audioLen)
const pcm = new Float32Array(e.memory.buffer, audioPtr, audioLen)
for (let i = 0; i < pcm.length; i++) {
  if (!Number.isFinite(pcm[i]) || pcm[i] < -1.01 || pcm[i] > 1.01) {
    throw new Error(`Invalid audio sample at ${i}: ${pcm[i]}`)
  }
}

e.blood_free(audioPtr, audioBytes)
e.blood_free(rgbaPtr, rgbaLen)
e.bb_destroy(handle)

console.log(`WASM smoke OK: ${bytes.byteLength} B, ${colorSet.size}+ colors, ${mixed} audio samples mixed`)
