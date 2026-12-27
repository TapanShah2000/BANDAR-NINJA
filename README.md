# BANDAR-NINJA

A playable browser-based ninja fighting game with original procedural anime-inspired character art, dark mythic backgrounds, cinematic hit effects, AI combat, combos, dodges, blocks, and special attacks. No external assets or dependencies are required.

## Run

Serve the folder with any static file server. For example:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

## Controls

| Action | Keyboard |
| --- | --- |
| Move | `A` / `D` or arrow keys |
| Jump | `W`, `↑`, or `Space` |
| Block | `S` or `↓` |
| Light attack | `J` |
| Heavy attack | `K` |
| Shadow Rush special | `L` with at least 50 focus |
| Dodge | `Shift` with at least 15 focus |
| Pause | `Esc` |

Touch controls appear on touch devices. Win two rounds to defeat Raijin.

## Development

- `index.html` — game shell and menus
- `style.css` — responsive HUD and interface
- `game.js` — canvas renderer, combat, AI, rounds, particles, and synthesized audio
