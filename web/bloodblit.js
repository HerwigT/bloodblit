// Zero-dependency browser host for bloodblit WebAssembly games.
export async function startBloodblit(wasmUrl, canvas, options = {}) {
  const width = options.width ?? canvas.width
  const height = options.height ?? canvas.height
  const onFps = options.onFps ?? (() => {})
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('Could not acquire 2D canvas context')

  const response = await fetch(wasmUrl)
  const result = WebAssembly.instantiateStreaming
    ? await WebAssembly.instantiateStreaming(response, {})
    : await WebAssembly.instantiate(await response.arrayBuffer(), {})
  const e = result.instance.exports
  if (typeof e.__wasm_call_ctors === 'function') {
    e.__wasm_call_ctors()
  }

  const handle = e.bb_create(width, height)
  if (!handle || handle === 0n) {
    throw new Error('bb_create failed')
  }

  const rgbaLen = width * height * 4
  const rgbaPtr = e.blood_alloc(rgbaLen, 16) >>> 0
  if (!rgbaPtr) throw new Error('blood_alloc failed for framebuffer')

  const audioFrames = 1024
  const audioLen = audioFrames * 2
  const audioPtr = e.blood_alloc(audioLen * 4, 16) >>> 0
  let audioCtx = null
  let audioNode = null

  function ensureAudio() {
    if (audioCtx || !audioPtr || typeof e.bb_audio !== 'function') return
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    audioCtx = new Ctx({ sampleRate: 44100 })
    audioNode = audioCtx.createScriptProcessor(audioFrames, 0, 2)
    audioNode.onaudioprocess = (ev) => {
      e.bb_audio(handle, audioPtr, audioLen)
      const src = new Float32Array(e.memory.buffer, audioPtr, audioLen)
      const left = ev.outputBuffer.getChannelData(0)
      const right = ev.outputBuffer.getChannelData(1)
      for (let i = 0; i < audioFrames; i++) {
        left[i] = src[i * 2]
        right[i] = src[i * 2 + 1]
      }
    }
    audioNode.connect(audioCtx.destination)
  }

  function toCanvasPos(ev) {
    const rect = canvas.getBoundingClientRect()
    const sx = width / (rect.width || 1)
    const sy = height / (rect.height || 1)
    return [(ev.clientX - rect.left) * sx, (ev.clientY - rect.top) * sy]
  }

  window.addEventListener('keydown', (ev) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(ev.code)) {
      ev.preventDefault()
    }
    ensureAudio()
    e.bb_key(handle, ev.keyCode, 1)
  })
  window.addEventListener('keyup', (ev) => {
    e.bb_key(handle, ev.keyCode, 0)
  })
  canvas.addEventListener('pointermove', (ev) => {
    const [x, y] = toCanvasPos(ev)
    e.bb_mouse_move(handle, x, y)
  })
  canvas.addEventListener('pointerdown', (ev) => {
    ensureAudio()
    const [x, y] = toCanvasPos(ev)
    e.bb_mouse_move(handle, x, y)
    e.bb_mouse_button(handle, ev.button, 1)
  })
  canvas.addEventListener('pointerup', (ev) => {
    e.bb_mouse_button(handle, ev.button, 0)
  })
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault()
    e.bb_mouse_wheel(handle, ev.deltaY)
  }, { passive: false })

  let last = performance.now()
  let frames = 0
  let fpsTimer = last
  let rafId = 0

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
    last = now
    e.bb_step(handle, dt, rgbaPtr, rgbaLen)
    const view = new Uint8ClampedArray(e.memory.buffer, rgbaPtr, rgbaLen)
    ctx.putImageData(new ImageData(view, width, height), 0, 0)

    frames++
    if (now - fpsTimer >= 500) {
      onFps(Math.round((frames * 1000) / (now - fpsTimer)))
      frames = 0
      fpsTimer = now
    }
    rafId = requestAnimationFrame(frame)
  }

  rafId = requestAnimationFrame(frame)

  return () => {
    cancelAnimationFrame(rafId)
    if (audioNode) audioNode.disconnect()
    if (audioCtx) audioCtx.close()
    if (audioPtr) e.blood_free(audioPtr, audioLen * 4)
    e.blood_free(rgbaPtr, rgbaLen)
    e.bb_destroy(handle)
  }
}
