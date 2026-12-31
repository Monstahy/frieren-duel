"""Configuration, SwiftShader flags, constants, and canonical UI selectors.

Matches /home/antigravity/TEST_INFRA.md and /home/antigravity/PROJECT.md.
"""

from __future__ import annotations

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DIST_DIR = PROJECT_ROOT / "dist"
DEFAULT_SCREENSHOTS_DIR = Path(__file__).resolve().parent / "screenshots"

# Preinstalled Chromium software WebGL (SwiftShader) launch flags.
SWIFTSHADER_ARGS: list[str] = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
]

DEFAULT_VIEWPORT = {"width": 1280, "height": 720}
COMPACT_VIEWPORT = {"width": 900, "height": 600}

DEFAULT_TEST_TIMEOUT_S = 45.0
NAV_TIMEOUT_MS = 15_000
ACTION_TIMEOUT_MS = 8_000

# Pixel metric thresholds (Pillow RGB 0..255).
MIN_CANVAS_WIDTH = 640
MIN_CANVAS_HEIGHT = 360
MIN_STDDEV_NONBLANK = 4.0
MIN_ANIMATION_DELTA = 0.25
MIN_ACTION_DELTA = 0.45

# Authoritative domain constants from PROJECT.md.
FIGHTERS: tuple[str, ...] = ("frieren", "fern", "aura", "ubel", "serie")
FIGHTER_LABELS: dict[str, str] = {
    "frieren": "Frieren",
    "fern": "Fern",
    "aura": "Aura",
    "ubel": "Übel",
    "serie": "Serie",
}

ARENAS: tuple[str, ...] = ("sanctuary", "dungeon", "citadel")
ARENA_RADII: dict[str, float] = {
    "sanctuary": 28.0,
    "dungeon": 26.0,
    "citadel": 30.0,
}
ARENA_LABELS: dict[str, str] = {
    "sanctuary": "Sanctuary",
    "dungeon": "Dungeon",
    "citadel": "Citadel",
}

MODES: tuple[str, ...] = ("vs_cpu", "arcade", "local_2p", "practice")
MODE_LABELS: dict[str, str] = {
    "vs_cpu": "VS CPU",
    "arcade": "Arcade",
    "local_2p": "Local 2P",
    "practice": "Practice",
}

DIFFICULTIES: tuple[str, ...] = ("easy", "normal", "hard", "archmage")
QUALITY_TIERS: tuple[str, ...] = ("auto", "low", "medium", "high")
CAMERA_MODES: tuple[str, ...] = ("dynamic", "over_shoulder", "side_bias")

# Altitude & hurtbox allowances from PROJECT.md / Frieren spec.
ALTITUDE_MIN = 0.0
ALTITUDE_MAX = 7.5
ALTITUDE_TOLERANCE = 0.35
ARENA_RADIUS_TOLERANCE = 1.0  # hurtbox + minor bounce tolerance

# Frozen control bindings from PROJECT.md § Interface Contracts.
P1_KEYS = {
    "forward": "KeyW",
    "left": "KeyA",
    "back": "KeyS",
    "right": "KeyD",
    "ascend": "Space",
    "descend": "KeyC",
    "dash": "ShiftLeft",
    "primary": "KeyF",
    "heavy": "KeyG",
    "special": "KeyH",
    "guard": "KeyE",
    "stance": "KeyQ",
    "ultimate": "KeyR",
    "pause": "Escape",
    "reset": "Backspace",
}

P2_KEYS = {
    "forward": "ArrowUp",
    "left": "ArrowLeft",
    "back": "ArrowDown",
    "right": "ArrowRight",
    "ascend": "Enter",
    "descend": "Period",
    "dash": "ShiftRight",
    "primary": "KeyJ",
    "heavy": "KeyK",
    "special": "KeyL",
    "guard": "KeyI",
    "stance": "KeyO",
    "ultimate": "KeyU",
    "pause": "Escape",
}

# Canonical data-testid selector contract (mirrors TEST_INFRA.md § 4).
SELECTORS: dict[str, str] = {
    # Root / Canvas
    "game_root": "game-root",
    "game_canvas": "game-canvas",
    # Title Screen
    "title_screen": "title-screen",
    "title_heading": "title-heading",
    "btn_mode_arcade": "btn-mode-arcade",
    "btn_mode_vs_cpu": "btn-mode-vs-cpu",
    "btn_mode_local_2p": "btn-mode-local-2p",
    "btn_mode_practice": "btn-mode-practice",
    "btn_controls": "btn-controls",
    "btn_settings": "btn-settings",
    # Select Screen
    "select_screen": "select-screen",
    "btn_select_back": "btn-select-back",
    "btn_start_match": "btn-start-match",
    "select_slot_p1": "select-slot-p1",
    "select_slot_p2": "select-slot-p2",
    "selected_p1_name": "selected-p1-name",
    "selected_p2_name": "selected-p2-name",
    "selected_arena_name": "selected-arena-name",
    # Mode tabs
    "mode_tab_vs_cpu": "mode-tab-vs_cpu",
    "mode_tab_arcade": "mode-tab-arcade",
    "mode_tab_local_2p": "mode-tab-local_2p",
    "mode_tab_practice": "mode-tab-practice",
    # Fighters (shared/P1)
    "fighter_card_frieren": "fighter-card-frieren",
    "fighter_card_fern": "fighter-card-fern",
    "fighter_card_aura": "fighter-card-aura",
    "fighter_card_ubel": "fighter-card-ubel",
    "fighter_card_serie": "fighter-card-serie",
    # Optional explicit P2 cards
    "p2_fighter_card_frieren": "p2-fighter-card-frieren",
    "p2_fighter_card_fern": "p2-fighter-card-fern",
    "p2_fighter_card_aura": "p2-fighter-card-aura",
    "p2_fighter_card_ubel": "p2-fighter-card-ubel",
    "p2_fighter_card_serie": "p2-fighter-card-serie",
    # Arenas
    "arena_card_sanctuary": "arena-card-sanctuary",
    "arena_card_dungeon": "arena-card-dungeon",
    "arena_card_citadel": "arena-card-citadel",
    # Difficulty
    "difficulty_easy": "difficulty-easy",
    "difficulty_normal": "difficulty-normal",
    "difficulty_hard": "difficulty-hard",
    "difficulty_archmage": "difficulty-archmage",
    # HUD
    "hud_root": "hud-root",
    "hud_p1": "hud-p1",
    "hud_p2": "hud-p2",
    "hud_p1_name": "hud-p1-name",
    "hud_p2_name": "hud-p2-name",
    "hud_p1_hp": "hud-p1-hp",
    "hud_p2_hp": "hud-p2-hp",
    "hud_p1_mana": "hud-p1-mana",
    "hud_p2_mana": "hud-p2-mana",
    "hud_p1_stance": "hud-p1-stance",
    "hud_p2_stance": "hud-p2-stance",
    "hud_p1_barrier": "hud-p1-barrier",
    "hud_p2_barrier": "hud-p2-barrier",
    "hud_p1_resonance": "hud-p1-resonance",
    "hud_p2_resonance": "hud-p2-resonance",
    "hud_timer": "hud-timer",
    "hud_stage_badge": "hud-stage-badge",
    "hud_callout": "hud-callout",
    "clash_bar": "clash-bar",
    "btn_hud_pause": "btn-hud-pause",
    # Practice Panel
    "practice_panel": "practice-panel",
    "practice_toggle_inf_hp": "practice-toggle-inf-hp",
    "practice_toggle_inf_mana": "practice-toggle-inf-mana",
    "practice_toggle_inf_ult": "practice-toggle-inf-ult",
    "practice_toggle_hitboxes": "practice-toggle-hitboxes",
    "practice_dummy_stand": "practice-dummy-stand",
    "practice_dummy_guard": "practice-dummy-guard",
    "practice_dummy_evade": "practice-dummy-evade",
    "practice_dummy_counter": "practice-dummy-counter",
    "practice_dummy_conceal": "practice-dummy-conceal",
    "practice_dummy_unleash": "practice-dummy-unleash",
    "practice_btn_reset": "practice-btn-reset",
    # Pause Overlay
    "pause_overlay": "pause-overlay",
    "btn_pause_resume": "btn-pause-resume",
    "btn_pause_controls": "btn-pause-controls",
    "btn_pause_settings": "btn-pause-settings",
    "btn_pause_restart": "btn-pause-restart",
    "btn_pause_select": "btn-pause-select",
    "btn_pause_title": "btn-pause-title",
    # Results Overlay
    "results_overlay": "results-overlay",
    "results_winner": "results-winner",
    "btn_results_rematch": "btn-results-rematch",
    "btn_results_select": "btn-results-select",
    "btn_results_title": "btn-results-title",
    # Controls Modal
    "controls_modal": "controls-modal",
    "btn_controls_close": "btn-controls-close",
    # Settings Modal
    "settings_modal": "settings-modal",
    "settings_quality": "settings-quality",
    "settings_bloom": "settings-bloom",
    "settings_camera_mode": "settings-camera-mode",
    "settings_damage_numbers": "settings-damage-numbers",
    "settings_master_volume": "settings-master-volume",
    "settings_sfx_volume": "settings-sfx-volume",
    "settings_music_volume": "settings-music-volume",
    "settings_mute": "settings-mute",
    "btn_settings_close": "btn-settings-close",
    # Fallback / Context Lost
    "webgl_fallback": "webgl-fallback",
    "webgl_context_lost": "webgl-context-lost",
    "btn_webgl_reload": "btn-webgl-reload",
}
