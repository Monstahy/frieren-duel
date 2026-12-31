# Frieren — 3D Magic Duel

A zero-external-asset 3D magic fighting game that runs in the browser, inspired by *Frieren: Beyond Journey's End*.

Built with **Three.js**, procedural **GLSL shaders**, synthesized **Web Audio**, and a pure deterministic **60 Hz** simulation engine (`src/sim/`).

## Features
- **5 Playable Mages:** Frieren, Fern, Aura, Übel, and Serie — each with signature spells and unique mechanics (e.g., *Zoltraak*, *Auserlese* Scales of Obedience, *Sorganeil*, *Mistilziela*, mana concealment & unleashing).
- **3 Arenas:** Sanctuary ruins, Dungeon, and Citadel.
- **Game Modes:** Versus CPU, Arcade Ladder, Local 2P, and Practice Mode.
- **Zero External Assets:** Procedural 3D rigs, textures, shaders, and Web Audio sound/music synthesized entirely in code.
- **Auto-Tier Rendering:** Automatically adapts visual quality for hardware GPUs and software WebGL renderers.

## Run Locally

```bash
npm install
npm run dev
```

Open the printed local URL in your browser.

## Scripts

- `npm run dev` — start Vite dev server
- `npm run build` — build production bundle to `dist/`
- `npm start` — serve built `dist/` via `server.mjs` (used for Cloud Run)
- `npm run typecheck` — run TypeScript type checking
- `npm test` — run Vitest unit tests (`64/64` passing)

## Controls (Player 1)

| Action | Key |
| :--- | :--- |
| Move | `W A S D` (or `Arrow Keys` in 1P) |
| Ascend / Flight / Descend | `Space` / `C` |
| Dash / Evade | `Left Shift` |
| Primary Spell (tap / hold to charge) | `F` (alias `J`) |
| Heavy / Guard-Break | `G` (alias `K`) |
| Special / Signature Tech | `H` (alias `L`) |
| Barrier / Perfect Parry | `E` (alias `I`) |
| Mana Stance (tap conceal / hold unleash) | `Q` (alias `O`) |
| Ultimate (at 100% Resonance) | `R` (alias `U`) |
| Pause | `Esc` or `P` |
