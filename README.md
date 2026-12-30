# bloodblit

[![CI](https://github.com/HerwigT/bloodblit/actions/workflows/ci.yml/badge.svg)](https://github.com/HerwigT/bloodblit/actions/workflows/ci.yml)

A raylib-inspired, **pure-Blood** 2D game development library for [`anomalyco/blood`](https://github.com/anomalyco/blood) (`v0.0.28`).

> **Note:** GitHub Actions CI is currently set to manual `workflow_dispatch` while no free runners are available.

- **Zero C bindings required** in the core library (`caps: []`, zero FFI, zero `std.Unsafe`)
- **WebAssembly (`wasm32-unknown-unknown`)** browser-first support with zero imports, direct-to-buffer rendering (zero extra framebuffer copy), `AudioWorklet` stereo audio, `event.code` keys, multi-touch (`bb_touch`), gamepad, responsive mobile scaling, integer desktop scaling, fullscreen, and optional `localStorage` persistence
- **macOS (`arm64`) & Linux (`x86_64` / `arm64`)** desktop windows via Blood's native GPU `ui` package (single reused texture slot, zero slot leaks, deadline-paced loop, blur/text/resize handling)
- **Deterministic headless testing** (`HeadlessRunner` + FNV-1a framebuffer hashing) so you can test gameplay, collisions, input, audio, and rendered pixels in `blood test` without a display

## Features (`packages/bloodblit`)

- **Color & Blending** (`color.blood`): RGBA8 `Color`, hex/float constructors, `fade`, `lerp`, `tint`, little-endian ABGR `u32` packing, fast integer `blend_packed` with `BlendMode` (`Alpha`, `Additive`, `Multiply`, `Replace`), raylib-style palette constants + `BLOOD` (`#B91C1C`).
- **2D Math & Camera** (`math2d.blood`): `Vec2`, `Rect`, `Circle`, `Camera2D` (`world_to_screen`, `screen_to_world`), scalar helpers.
- **2D Collision** (`collision.blood`): `check_collision_recs`, `check_collision_circles`, `check_collision_circle_rec`, `check_collision_point_rec`, `check_collision_point_circle`, `check_collision_point_triangle`, `check_collision_lines`, `get_collision_rec`.
- **Input** (`input.blood`): 128-slot keyboard state with punctuation/navigation keys, stable `Key.from_id` (`event.code` mapping), blur-safe `clear_held`, `mouse_moved` tracking, multi-touch (`TouchPoint`, `set_touch`, `touch_pos`, `touch_delta`, `was_tapped`), text character queue, and W3C Gamepad API buttons/axes.
- **Timing & RNG** (`time.blood`): `FrameInfo`, `FixedStep` accumulator, deterministic SplitMix64 `Rng`.
- **Images, Assets & Textures** (`image.blood`): RGBA8 `Image` with pure-Blood PNG/JPEG/GIF/WebP/BMP/QOI/PPM/TGA/TIFF decoding & PNG encoding via Blood's `image` package, `Image.from_ascii_art`, error-returning `Image.from_rgba` (no trap), procedural helpers, `TextureId`, `TextureStore`.
- **Sprites & Tilemaps** (`sprite.blood`): `SpriteSheet`, `SpriteAnim`, and view-culled `Tilemap`.
- **Built-in Bitmap Font** (`font.blood`): crisp 8×8 ASCII font (`32..=126`) with multi-line `measure_text` — zero external font files needed.
- **Immediate-Mode DrawList** (`draw.blood`): `Copy` `DrawCmd` with reusable `text_buf` (zero per-draw `str` clones), `clear`, shapes, `draw_text*`, `draw_texture*` (including flip via negative `src.w`/`src.h`), `draw_sprite*`, `begin_mode_2d` / `end_mode_2d`, `begin_scissor` / `end_scissor`, `begin_blend_mode` / `end_blend_mode`.
- **Software Renderer** (`software.blood`): pure-Blood RGBA8 rasterizer with `render_into` (direct-to-slice, zero-copy for Wasm), `render_to_image` (offscreen targets), `u64`/`u32` span fills, scanline circles/rounded rects, merged glyph runs, fast unrotated/unscaled/scaled blits, precomputed affine rotation, and `Framebuffer.hash`.
- **Audio** (`audio.blood`): retro waveforms, ready-made SFX, pure-Blood RIFF/WAVE decoder (`Sound.from_wav`: PCM 8/16/24-bit & float32, mono/stereo), zero-allocation 16-voice stereo `AudioMixer` with sample-rate resampling and looping, and `AudioQueue` so simultaneous sounds are never dropped.
- **Unified `Context` & `HeadlessRunner`** (`app.blood`): single `mut ctx: bloodblit.Context` passed to `update` containing `input`, `info`, `textures`, `audio`, and host save/load bytes.

## Quick Start

```blood
// In your game package (depends on `bloodblit`):
fn update(mut s: State, mut ctx: bloodblit.Context) -> bool {
    if ctx.input.is_key_pressed(.Escape) { return false }
    if ctx.input.is_key_down(.Right) { s.x = s.x + 200.0 * ctx.info.dt }
    true
}

fn draw(s: State, mut dl: bloodblit.DrawList) {
    dl.clear(bloodblit.BLACK)
    dl.draw_rect_rounded(bloodblit.Rect.new(s.x, 120.0, 48.0, 48.0), 8.0, bloodblit.BLOOD)
    dl.draw_text_centered("HELLO BLOODBLIT!", 320.0, 40.0, 24.0, bloodblit.RAYWHITE)
}
```

Add `bloodblit` to a Blood project:

```sh
blood pkg add github:HerwigT/bloodblit@v0.1.0 --path packages/bloodblit
```

## Workspace Layout

```text
workspace.blood                # Pins Blood toolchain 0.0.28
packages/
  bloodblit/                   # Core pure-Blood 2D library (caps: [])
  bloodblit_desktop/           # Package `bloodblit.desktop`: macOS & Linux backend via pkg/ui
  bloodblit_web/               # Package `bloodblit.web`: zero-copy Wasm surface + WebHost<G>
examples/
  brickout/                    # Shared Brickout arcade game + headless tests
  brickout_desktop/            # Native macOS/Linux Brickout launcher
  brickout_wasm/               # Thin Wasm32 @export C-ABI shims over bloodblit.web.host_*
web/
  bloodblit.js                 # Zero-dependency browser host (AudioWorklet, event.code, gamepad, save)
  index.html                   # Brickout browser demo page with fullscreen & integer scaling
scripts/
  build_wasm.sh                # Builds web/brickout.wasm
  test_wasm.mjs                # Node.js Wasm smoke test
```

## Build, Test & Run

### Check & test (headless, no GPU/display required)

```sh
blood pkg lock
blood check
blood test
```

### Run Brickout on macOS (`arm64`)

Requires Xcode Command Line Tools 16.3+.

```sh
blood run brickout_desktop.main
```

### Run Brickout on Linux (`x86_64` / `arm64`)

Headless builds/tests work with no graphics packages installed. Opening a live window requires Clang 19+, a Vulkan driver, `wgpu-native` v29, and development packages for Wayland, XCB, xkbcommon, FreeType, HarfBuzz, and Fontconfig (see Blood's `pkg/ui/README.md`).

```sh
blood build brickout_desktop.main -o brickout-desktop
./brickout-desktop
```

### Build & run Brickout in WebAssembly (`wasm32`)

Requires `wasm-ld` (`lld` on Linux, `brew install llvm lld` on macOS).

```sh
./scripts/build_wasm.sh
node scripts/test_wasm.mjs web/brickout.wasm
python3 -m http.server 8080 -d web
# Open http://localhost:8080
```

## Roadmap

- Native desktop audio output backend
- Native GPU triangle/quad batching backend
- Optional pure-Blood TrueType font rendering via `pkg/text/font`
- Particle emitter helpers & physics conveniences
- SIMD128 software rasterizer fast paths for wasm32

## License

MIT — see [LICENSE](LICENSE).
