// Zero-dependency browser host for bloodblit WebAssembly games.
// Features: event.code physical key mapping, blur handling, AudioWorklet mixer with native
// sampleRate, Gamepad polling, touch-safe pointer events, integer scaling, fullscreen, and
// optional localStorage save persistence.

export const CODE_TO_KEY_ID = Object.freeze({
  KeyA: 0, KeyB: 1, KeyC: 2, KeyD: 3, KeyE: 4, KeyF: 5, KeyG: 6, KeyH: 7,
  KeyI: 8, KeyJ: 9, KeyK: 10, KeyL: 11, KeyM: 12, KeyN: 13, KeyO: 14, KeyP: 15,
  KeyQ: 16, KeyR: 17, KeyS: 18, KeyT: 19, KeyU: 20, KeyV: 21, KeyW: 22, KeyX: 23,
  KeyY: 24, KeyZ: 25,
  Digit0: 26, Digit1: 27, Digit2: 28, Digit3: 29, Digit4: 30,
  Digit5: 31, Digit6: 32, Digit7: 33, Digit8: 34, Digit9: 35,
  ArrowLeft: 36, ArrowRight: 37, ArrowUp: 38, ArrowDown: 39,
  Space: 40, Enter: 41, Escape: 42, Tab: 43, Backspace: 44,
  ShiftLeft: 45, ShiftRight: 46, ControlLeft: 47, ControlRight: 48,
  AltLeft: 49, AltRight: 50,
  F1: 51, F2: 52, F3: 53, F4: 54, F5: 55, F6: 56,
  F7: 57, F8: 58, F9: 59, F10: 60, F11: 61, F12: 62,
  Minus: 63, Equal: 64, BracketLeft: 65, BracketRight: 66, Backslash: 67,
  Semicolon: 68, Quote: 69, Backquote: 70, Comma: 71, Period: 72, Slash: 73,
  Delete: 74, Home: 75, End: 76, PageUp: 77, PageDown: 78,
  CapsLock: 79, Insert: 80,
})

const WORKLET_CODE = `
class BloodblitAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.queue = []
    this.offset = 0
    this.buffered = 0
    this.port.onmessage = (ev) => {
      const chunk = ev.data
      if (chunk && chunk.length > 0) {
        this.queue.push(chunk)
        this.buffered += chunk.length >> 1
      }
    }
  }
  process(inputs, outputs) {
    const out = outputs[0]
    if (!out || out.length < 2) return true
    const left = out[0]
    const right = out[1]
    const frames = left.length
    let i = 0
    while (i < frames && this.queue.length > 0) {
      const head = this.queue[0]
      left[i] = head[this.offset]
      right[i] = head[this.offset + 1]
      this.offset += 2
      this.buffered -= 1
      i += 1
      if (this.offset >= head.length) {
        this.queue.shift()
        this.offset = 0
      }
    }
    while (i < frames) {
      left[i] = 0
      right[i] = 0
      i += 1
    }
    if (this.buffered < 2048) {
      this.port.postMessage(this.buffered)
    }
    return true
  }
}
registerProcessor('bloodblit-audio', BloodblitAudioProcessor)
`

function bytesToBase64(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin)
}

function base64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

export async function startBloodblit(wasmUrl, canvas, options = {}) {
  let width = options.width ?? canvas.width
  let height = options.height ?? canvas.height
  const onFps = options.onFps ?? (() => {})
  const integerScale = options.integerScale ?? true
  const saveKey = options.saveKey ?? null
  const saveCap = options.saveCap ?? 4096

  canvas.width = width
  canvas.height = height
  canvas.style.touchAction = 'none'
  canvas.style.userSelect = 'none'
  canvas.style.webkitUserSelect = 'none'

  if (typeof WebAssembly === 'undefined') {
    throw new Error('WebAssembly is not supported or disabled in this browser')
  }

  const ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d')
  if (!ctx) throw new Error('Could not acquire 2D canvas context')

  const response = await fetch(wasmUrl)
  if (!response.ok) {
    throw new Error(`Failed to fetch ${wasmUrl}: HTTP ${response.status}`)
  }
  let result
  if (WebAssembly.instantiateStreaming) {
    try {
      result = await WebAssembly.instantiateStreaming(response.clone(), {})
    } catch (_streamErr) {
      result = await WebAssembly.instantiate(await response.arrayBuffer(), {})
    }
  } else {
    result = await WebAssembly.instantiate(await response.arrayBuffer(), {})
  }
  const e = result.instance.exports
  if (typeof e.__wasm_call_ctors === 'function') {
    e.__wasm_call_ctors()
  }

  const handle = e.bb_create(width, height)
  if (!handle || handle === 0 || (typeof BigInt !== 'undefined' && handle === BigInt(0))) {
    throw new Error('bb_create failed')
  }

  let rgbaLen = width * height * 4
  let rgbaPtr = e.blood_alloc(rgbaLen, 16) >>> 0
  if (!rgbaPtr) throw new Error('blood_alloc failed for framebuffer')

  const savePtr = saveKey && typeof e.bb_save === 'function'
    ? (e.blood_alloc(saveCap, 16) >>> 0)
    : 0

  // Restore saved bytes from localStorage if available
  if (saveKey && typeof e.bb_load === 'function') {
    try {
      const stored = localStorage.getItem(saveKey)
      if (stored) {
        const bytes = base64ToBytes(stored)
        if (bytes.length > 0) {
          const ptr = e.blood_alloc(bytes.length, 16) >>> 0
          if (ptr) {
            new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes)
            e.bb_load(handle, ptr, bytes.length)
            e.blood_free(ptr, bytes.length)
          }
        }
      }
    } catch (_err) {
      // Ignore unavailable/corrupt localStorage entries
    }
  }

  // Audio setup: prefer AudioWorklet at the browser's native sample rate
  const audioFrames = 1024
  const audioLen = audioFrames * 2
  const audioPtr = typeof e.bb_audio === 'function'
    ? (e.blood_alloc(audioLen * 4, 16) >>> 0)
    : 0
  let audioCtx = null
  let audioNode = null
  let audioStarting = false
  let workletUrl = null
  let workletNeedsPump = false

  function pumpWorklet() {
    if (!audioNode || !audioPtr || !audioNode.port) return
    e.bb_audio(handle, audioPtr, audioLen)
    const copy = new Float32Array(audioLen)
    copy.set(new Float32Array(e.memory.buffer, audioPtr, audioLen))
    audioNode.port.postMessage(copy, [copy.buffer])
  }

  async function ensureAudio() {
    if (audioCtx || audioStarting || !audioPtr || typeof e.bb_audio !== 'function') return
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    audioStarting = true
    try {
      const nextCtx = new Ctx()
      if (nextCtx.state === 'suspended') {
        await nextCtx.resume().catch(() => {})
      }
      if (typeof e.bb_set_sample_rate === 'function') {
        e.bb_set_sample_rate(handle, nextCtx.sampleRate >>> 0)
      }
      let node = null
      if (nextCtx.audioWorklet && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try {
          workletUrl = URL.createObjectURL(new Blob([WORKLET_CODE], { type: 'application/javascript' }))
          await nextCtx.audioWorklet.addModule(workletUrl)
          node = new AudioWorkletNode(nextCtx, 'bloodblit-audio', {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          })
          node.port.onmessage = () => {
            workletNeedsPump = true
          }
          node.connect(nextCtx.destination)
          workletNeedsPump = true
        } catch (_workletErr) {
          if (workletUrl) {
            URL.revokeObjectURL(workletUrl)
            workletUrl = null
          }
          node = null
        }
      }
      if (!node) {
        node = nextCtx.createScriptProcessor(audioFrames, 0, 2)
        node.onaudioprocess = (ev) => {
          e.bb_audio(handle, audioPtr, audioLen)
          const src = new Float32Array(e.memory.buffer, audioPtr, audioLen)
          const left = ev.outputBuffer.getChannelData(0)
          const right = ev.outputBuffer.getChannelData(1)
          for (let i = 0; i < audioFrames; i++) {
            left[i] = src[i * 2]
            right[i] = src[i * 2 + 1]
          }
        }
        node.connect(nextCtx.destination)
      }
      audioCtx = nextCtx
      audioNode = node
      if (workletNeedsPump) pumpWorklet()
    } catch (_err) {
      if (workletUrl) {
        URL.revokeObjectURL(workletUrl)
        workletUrl = null
      }
    } finally {
      audioStarting = false
    }
  }

  function applyScale() {
    const isFull = document.fullscreenElement === canvas || document.fullscreenElement === canvas.parentElement
    const narrow = window.innerWidth < 680
    const maxW = isFull ? window.innerWidth : Math.max(1, window.innerWidth - (narrow ? 16 : 64))
    const maxH = isFull ? window.innerHeight : Math.max(1, window.innerHeight - (narrow ? 110 : 140))
    const fitScale = Math.min(maxW / width, maxH / height)
    const scale = integerScale && fitScale >= 1
      ? Math.floor(fitScale)
      : Math.max(0.1, fitScale)
    canvas.style.width = `${Math.floor(width * scale)}px`
    canvas.style.height = `${Math.floor(height * scale)}px`
  }

  function toCanvasPos(ev) {
    const rect = canvas.getBoundingClientRect()
    const sx = width / (rect.width || 1)
    const sy = height / (rect.height || 1)
    return [(ev.clientX - rect.left) * sx, (ev.clientY - rect.top) * sy]
  }

  function onKeyDown(ev) {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(ev.code)) {
      ev.preventDefault()
    }
    ensureAudio()
    const keyId = CODE_TO_KEY_ID[ev.code]
    if (keyId !== undefined) {
      e.bb_key(handle, keyId, 1)
    }
    if (
      typeof e.bb_char === 'function'
      && !ev.ctrlKey && !ev.metaKey && !ev.altKey
      && ev.key && ev.key.length === 1
    ) {
      e.bb_char(handle, ev.key.codePointAt(0) >>> 0)
    }
  }

  function onKeyUp(ev) {
    const keyId = CODE_TO_KEY_ID[ev.code]
    if (keyId !== undefined) {
      e.bb_key(handle, keyId, 0)
    }
  }

  function onBlur() {
    if (typeof e.bb_blur === 'function') {
      e.bb_blur(handle)
    }
  }

  function onVisibilityChange() {
    if (document.hidden) onBlur()
  }

  function onPointerMove(ev) {
    const [x, y] = toCanvasPos(ev)
    if (ev.pointerType === 'touch') {
      ev.preventDefault()
      if (typeof e.bb_touch === 'function') {
        e.bb_touch(handle, ev.pointerId | 0, 1, x, y)
      }
      e.bb_mouse_move(handle, x, y)
    } else {
      e.bb_mouse_move(handle, x, y)
    }
  }

  function onPointerDown(ev) {
    ev.preventDefault()
    ensureAudio()
    try {
      canvas.setPointerCapture?.(ev.pointerId)
    } catch (_err) {
      // Synthetic or unsupported pointer capture
    }
    const [x, y] = toCanvasPos(ev)
    if (ev.pointerType === 'touch') {
      if (typeof e.bb_touch === 'function') {
        e.bb_touch(handle, ev.pointerId | 0, 1, x, y)
      }
      e.bb_mouse_move(handle, x, y)
      e.bb_mouse_button(handle, 0, 1)
    } else {
      e.bb_mouse_move(handle, x, y)
      e.bb_mouse_button(handle, ev.button, 1)
    }
  }

  function onPointerUp(ev) {
    try {
      canvas.releasePointerCapture?.(ev.pointerId)
    } catch (_err) {
      // Ignore if not captured
    }
    const [x, y] = toCanvasPos(ev)
    if (ev.pointerType === 'touch') {
      if (typeof e.bb_touch === 'function') {
        e.bb_touch(handle, ev.pointerId | 0, 0, x, y)
      }
      e.bb_mouse_button(handle, 0, 0)
    } else {
      e.bb_mouse_button(handle, ev.button, 0)
    }
  }

  function onPointerCancel(ev) {
    try {
      canvas.releasePointerCapture?.(ev.pointerId)
    } catch (_err) {
      // Ignore if not captured
    }
    const [x, y] = toCanvasPos(ev)
    if (ev.pointerType === 'touch') {
      if (typeof e.bb_touch === 'function') {
        e.bb_touch(handle, ev.pointerId | 0, 0, x, y)
      }
      e.bb_mouse_button(handle, 0, 0)
    } else {
      e.bb_mouse_button(handle, ev.button ?? 0, 0)
    }
  }

  function onTouchStart(ev) {
    ev.preventDefault()
    ensureAudio()
  }

  function onTouchMove(ev) {
    ev.preventDefault()
  }

  function onContextMenu(ev) {
    ev.preventDefault()
  }

  function onWheel(ev) {
    ev.preventDefault()
    e.bb_mouse_wheel(handle, ev.deltaY)
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  window.addEventListener('resize', applyScale)
  window.addEventListener('orientationchange', applyScale)
  document.addEventListener('visibilitychange', onVisibilityChange)
  document.addEventListener('fullscreenchange', applyScale)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerCancel)
  canvas.addEventListener('touchstart', onTouchStart, { passive: false })
  canvas.addEventListener('touchmove', onTouchMove, { passive: false })
  canvas.addEventListener('contextmenu', onContextMenu)
  canvas.addEventListener('wheel', onWheel, { passive: false })

  applyScale()

  function pollGamepad() {
    if (typeof e.bb_gamepad !== 'function' || typeof navigator.getGamepads !== 'function') return
    let pads
    try {
      pads = navigator.getGamepads()
    } catch (_err) {
      return
    }
    if (!pads) return
    let pad = null
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) {
        pad = pads[i]
        break
      }
    }
    if (!pad) {
      e.bb_gamepad(handle, 0, 0, 0, 0, 0, 0)
      return
    }
    let mask = 0
    const count = Math.min(16, pad.buttons.length)
    for (let i = 0; i < count; i++) {
      if (pad.buttons[i] && pad.buttons[i].pressed) mask |= (1 << i)
    }
    const dz = (v) => (Math.abs(v ?? 0) < 0.08 ? 0 : v)
    e.bb_gamepad(
      handle,
      1,
      mask >>> 0,
      dz(pad.axes[0]),
      dz(pad.axes[1]),
      dz(pad.axes[2]),
      dz(pad.axes[3]),
    )
  }

  let last = performance.now()
  let frames = 0
  let fpsTimer = last
  let rafId = 0
  let stopped = false

  function frame(now) {
    if (stopped) return
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
    last = now

    pollGamepad()
    e.bb_step(handle, dt, rgbaPtr, rgbaLen)
    const view = new Uint8ClampedArray(e.memory.buffer, rgbaPtr, rgbaLen)
    ctx.putImageData(new ImageData(view, width, height), 0, 0)

    if (workletNeedsPump) {
      workletNeedsPump = false
      pumpWorklet()
    }

    if (savePtr && saveKey) {
      const savedLen = e.bb_save(handle, savePtr, saveCap) >>> 0
      if (savedLen > 0) {
        try {
          const bytes = new Uint8Array(e.memory.buffer, savePtr, savedLen)
          localStorage.setItem(saveKey, bytesToBase64(bytes))
        } catch (_err) {
          // Ignore quota/privacy errors
        }
      }
    }

    frames++
    if (now - fpsTimer >= 500) {
      onFps(Math.round((frames * 1000) / (now - fpsTimer)))
      frames = 0
      fpsTimer = now
    }
    rafId = requestAnimationFrame(frame)
  }

  rafId = requestAnimationFrame(frame)

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      return document.exitFullscreen?.()
    }
    return canvas.requestFullscreen?.()
  }

  function resize(newWidth, newHeight) {
    if (newWidth <= 0 || newHeight <= 0) return
    if (newWidth === width && newHeight === height) return
    const nextLen = newWidth * newHeight * 4
    const nextPtr = e.blood_alloc(nextLen, 16) >>> 0
    if (!nextPtr) return
    e.blood_free(rgbaPtr, rgbaLen)
    rgbaPtr = nextPtr
    rgbaLen = nextLen
    width = newWidth
    height = newHeight
    canvas.width = width
    canvas.height = height
    if (typeof e.bb_resize === 'function') {
      e.bb_resize(handle, width, height)
    }
    applyScale()
  }

  function destroy() {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(rafId)
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('resize', applyScale)
    window.removeEventListener('orientationchange', applyScale)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    document.removeEventListener('fullscreenchange', applyScale)
    canvas.removeEventListener('pointermove', onPointerMove)
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointerup', onPointerUp)
    canvas.removeEventListener('pointercancel', onPointerCancel)
    canvas.removeEventListener('touchstart', onTouchStart)
    canvas.removeEventListener('touchmove', onTouchMove)
    canvas.removeEventListener('contextmenu', onContextMenu)
    canvas.removeEventListener('wheel', onWheel)
    if (audioNode) audioNode.disconnect()
    if (audioCtx) audioCtx.close()
    if (workletUrl) URL.revokeObjectURL(workletUrl)
    if (audioPtr) e.blood_free(audioPtr, audioLen * 4)
    if (savePtr) e.blood_free(savePtr, saveCap)
    e.blood_free(rgbaPtr, rgbaLen)
    e.bb_destroy(handle)
  }

  function setKey(code, down) {
    if (down) ensureAudio()
    const keyId = CODE_TO_KEY_ID[code]
    if (keyId !== undefined) {
      e.bb_key(handle, keyId, down ? 1 : 0)
    }
  }

  return { destroy, toggleFullscreen, resize, setKey }
}
