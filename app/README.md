# TONE3000 DIY Pedal Loader

Companion web app for the TONE3000 × Daisy DIY Pedal (T3K Pedal). It loads NAM
captures and cab IRs from [TONE3000](https://www.tone3000.com) onto the pedal's
presets over USB. 

## Flow

1. **Log in.** TONE3000 OAuth (PKCE), redirecting in the same tab. The session is stored, so returning
   users go straight to the presets.
2. **Pick a preset.** Click it in the list. The list starts with four and takes up
   to 128; add, remove and reorder presets below it, and
   name each one (31 ASCII characters; left empty, the first model's name is used). The stock firmware and its
   rotary switch only reach the first four.
3. **Build the chain.** Each preset is one or two blocks: an A2-Lite NAM capture on
   block 1, and on block 2 either a second A2-Lite capture (e.g. a drive pedal into
   an amp) or a cab IR. Clicking an empty block opens the TONE3000 select flow:
   block 1 is filtered to A2 NAM tones, block 2 to NAM and IR tones of every gear
   except spaces, and the tone's files decide which it becomes. NAM models are
   validated against the pedal's fixed A2-Lite architecture (1871 weights). Click a filled
   block to step through the tone's models, swap the tone, or remove it. The play button
   under the chain previews the whole preset in the browser (`neural-amp-modeler-wasm`):
   block 1 into block 2, on the same A2-Lite submodel the pedal runs, over a selectable DI
   input.
4. **Flash.** The app converts each `.nam` to `.namb`, packs one bank entry per
   preset (format v2) in list order (empty presets are zero-size entries), and writes it to QSPI
   at `0x90600000` over WebUSB (ST DfuSe). A model that is
   still loading or missing blocks the flash rather than being written as empty.

Preset state is kept in `localStorage`, so coming back in the same browser picks up
where you left off (the `.nam` files are re-downloaded and re-validated on return).
**Sync from pedal** rebuilds the presets from whatever is on a plugged-in pedal: the
bank stores each block's TONE3000 model id, and the app asks the firmware for the
bank directory over Web Serial (`'B'` command), then resolves each id back to its
tone (Get Model → Get Tone → List Models). Blocks that can't be linked (banks packed
from local files without ids, or tones no longer accessible) are left empty, with a
note in the banner. Older firmware without the `'B'` command times out with a message
to update.

## Requirements

- Chrome or Edge (WebUSB and Web Serial).
- Pedal with the Daisy bootloader, running the T3K Pedal firmware or your own
  firmware that reads the same bank. The app only writes preset banks, never firmware.
- A TONE3000 publishable key (`t3k_pub_...`) from Settings > API Keys with
  `http://localhost:3001` as a registered redirect URI.

## Setup

```bash
cd app
npm install
npm run dev           # http://localhost:3001
```

Enter your publishable key with **API key** in the app's header. It is saved in the browser.
`VITE_PUBLISHABLE_KEY` in `.env` (see `env.example`) still works, and a key entered in the app wins over it.

## Deploying

The app lives at <https://www.tone3000.com/diy-pedal/app>. It is a static build:
`.github/workflows/app.yml` builds `app/` on every push that touches it and publishes
`dist/` to this repo's GitHub Pages under `app/`, and the TONE3000 site
(`next.config.mjs` `rewrites()`) proxies `/diy-pedal/app/*` to that Pages origin. The
two deploy independently; changing the app never requires a site deploy.

Production builds use `base: '/diy-pedal/app/'` (see `vite.config.ts`, override with
`VITE_BASE`), and the OAuth redirect URI defaults to the page's own URL, so the build
needs only `VITE_PUBLISHABLE_KEY`. The workflow reads it from the `T3K_PUBLISHABLE_KEY`
secret in the repo's "Pages" environment; that key must have
`https://www.tone3000.com/diy-pedal/app` registered as a redirect URI. One-time setup:
repo Settings > Pages > Source: GitHub Actions.

## Flashing

1. **Flash to pedal** builds the bank image.
2. **DFU mode:** with the pedal plugged in and running, **Send DFU trigger** and pick
   its serial port. The firmware gets a `'D'` byte, blinks the LEDs twice, and resets
   into the bootloader. Or hold BOOT and tap RESET on the Seed.
3. **Connect and flash:** pick the `DFU in FS Mode` device. The app erases and writes
   the bank region, then reboots the pedal.

## Code

- `src/App.tsx`: auth, preset chains, tone loading and model validation, sync and restore.
- `src/components/`: `Splash`, `Header`, `Chain` (NAM / NAM-or-IR tiles), `PresetPreview` (whole-chain
  play button + input select), `BlockDetail` (tone details + model selector), `Pedal` (preset list,
  flash and sync buttons), `FlashDialog`.
- `src/tone3000-client.ts`: PKCE select flow and authenticated API client.
- `src/lib/namb.ts`: port of nam-binary-loader `nam2namb`.
- `src/lib/bank.ts`: port of `pack_models.py` (bank layout, IR pipeline).
- `src/lib/webdfu.ts`: WebUSB port of `pydfu.py`.
- `src/lib/serial.ts`: Web Serial DFU trigger and bank directory reader.
- `src/lib/sync.ts`: pedal bank directory → presets (TONE3000 id resolution).
- `src/lib/store.ts`: `localStorage` persistence of the presets.

## Design

Black and greys with white pill buttons, as in the plugin. Pure red for the LEDs,
pure yellow only for small accents. Rounded cards and tiles, no hover effects.
Arial body, Roboto Mono labels. Logos are
from the [TONE3000 API design requirements](https://www.tone3000.com/api#design-requirements).
Icons are [Lucide](https://lucide.dev). The WASM player ships its own AudioWorklet and wasm
and finds them via `import.meta.url`, so `vite.config.ts` excludes it from dependency
pre-bundling (which would move the module and break those paths in dev).
