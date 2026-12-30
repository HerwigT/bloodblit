# bloodblit

[![CI](https://github.com/HerwigT/bloodblit/actions/workflows/ci.yml/badge.svg)](https://github.com/HerwigT/bloodblit/actions/workflows/ci.yml)

A raylib-inspired, **pure-Blood** 2D game development library for [`anomalyco/blood`](https://github.com/anomalyco/blood) (`v0.0.28`).

- **Zero C bindings required** in the core library (`caps: []`, zero FFI, zero `std.Unsafe`)
- **macOS (`arm64`) & Linux (`x86_64` / `arm64`)** desktop windows via Blood's native GPU `ui` package (single reused texture slot, zero slot leaks)
- **WebAssembly (`wasm32-unknown-unknown`)** browser support with zero imports and a tiny ES module canvas/WebAudio host
- **Deterministic headless testing** (`HeadlessRunner`) so you can test gameplay, collisions, input, and rendered pixels in `blood test` without a display

## Features (`packages/bloodblit`)

- **Color & Palette** (`color.blood`): RGBA8 `Color`, hex/float constructors, `fade`, `lerp`, `tint`, straight-alpha blending, raylib-style palette constants + `BLOOD` (`#B91C1C`).
- **2D Math & Camera** (`math2d.blood`): `Vec2`, `Rect`, `Circle`, `Camera2D` (`world_to_screen`, `screen_to_world`), scalar helpers.
- **2D Collision** (`collision.blood`): `check_collision_recs`, `check_collision_circles`, `check_collision_circle_rec`, `check_collision_point_rec`, `check_collision_point_circle`, `check_collision_point_triangle`, `check_collision_lines`, `get_collision_rec`.
- **Input** (`input.blood`): frame-buffered keyboard & mouse state (`is_key_down`, `is_key_pressed`, `is_key_released`, `mouse_pos`, `mouse_delta`, `mouse_wheel`).
- **Timing & RNG** (`time.blood`): `FrameInfo`, `FixedStep` accumulator, deterministic SplitMix64 `Rng`.
- **Images & Textures** (`image.blood`): RGBA8 `Image` (solid, checker, circle sprites, PPM export), `TextureId`, `TextureStore`.
- **Built-in Bitmap Font** (`font.blood`): crisp 8×8 ASCII font (`32..=126`) with multi-line `measure_text` — zero external font files needed.
- **Immediate-Mode DrawList** (`draw.blood`): `clear`, `draw_line`, `draw_rect`, `draw_rect_lines`, `draw_rect_rounded`, `draw_rect_pro`, `draw_circle`, `draw_circle_lines`, `draw_triangle`, `draw_poly`, `draw_text`, `draw_text_centered`, `draw_texture*`, `begin_mode_2d` / `end_mode_2d`, `begin_scissor` / `end_scissor`.
- **Software Renderer** (`software.blood`): fast pure-Blood RGBA8 rasterizer shared across macOS, Linux, headless tests, and `wasm32`.
- **Procedural Audio** (`audio.blood`): retro waveforms (`Sine`, `Square`, `Triangle`, `Saw`, `Noise`), ready-made SFX (`sfx_jump`, `sfx_coin`, `sfx_hit`, `sfx_laser`, `sfx_explosion`), zero-allocation 16-voice stereo `AudioMixer`.

## Quick Start

```blood
// In your game package (depends on `bloodblit`):
fn update(mut s: State, input: bloodblit.Input, info: bloodblit.FrameInfo) -> bool {
    if input.is_key_pressed(.Escape) { return false }
    if input.is_key_down(.Right) { s.x = s.x + 200.0 * info.dt }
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
  bloodblit_desktop/           # Native macOS & Linux backend via pkg/ui
  bloodblit_web/               # Pure-Blood Wasm32 surface helper
examples/
  brickout/                    # Shared Brickout arcade game + headless tests
  brickout_desktop/            # Native macOS/Linux Brickout launcher
  brickout_wasm/               # Wasm32 @export C-ABI Brickout module (std.hot)
web/
  bloodblit.js                 # Zero-dependency browser canvas/WebAudio host
  index.html                   # Brickout browser demo page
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

- Native GPU triangle/quad batching backend (bypassing software rasterizer for high-sprite-count scenes)
- Native desktop audio output backend
- Optional pure-Blood TrueType font rendering via `pkg/text/font`
- 2D sprite animation sheets, tilemaps, and particle emitters
- 3D math/projection & basic software/WGPU 3D mode

## License

MIT — see [LICENSE](LICENSE).
