# IronLog (my-desktop-app) Project Rules

## Local Toolchain & Verification
- Homebrew `rustup` is keg-only on this Mac. Prefix Cargo/Tauri shell commands with:
  `export PATH="/opt/homebrew/opt/rustup/bin:/opt/homebrew/bin:$PATH"`
- Before committing frontend changes, run `npm test && npm run build`.
- Before committing Rust/Tauri changes, also run `cd src-tauri && cargo test && cargo check` and ensure zero compiler warnings.
- Remind the user to restart `npm run tauri dev` or `npm run tauri ios dev` whenever new or modified Rust IPC commands are added.

## UI & Backend Guardrails
- Keep `.safe-top` and `.safe-bottom` iOS safe-area classes outside `@layer base` in `src/index.css` so Tailwind padding utilities do not override them.
- For numeric inputs in React forms (Settings, Profile), allow temporary empty string edits while typing and clamp/commit on `onBlur` or submit (never clamp mid-keystroke on `onChange`).
- When applying Supabase migrations via MCP, prefer purely additive DDL (`CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE`) and avoid destructive `DROP` statements.
