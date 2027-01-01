"""Tier 4 — Real-World User Journey Scenarios & Visual Screenshots (6 tests)."""

from __future__ import annotations

from typing import Any, Callable

import config
from helpers import (
    BrowserSession,
    RunContext,
    assert_canvas_nonblank,
    check_no_scrollbars,
    click_testid_or_text,
    fighter_id,
    fighter_stance,
    get_canvas_rect,
    get_snapshot,
    hold_key_ms,
    launch_match,
    open_game,
    open_select_for_mode,
    save_screenshot,
    select_arena,
    select_difficulty,
    select_fighter,
    start_match,
    tap_key,
    wait_for_frames,
    wait_for_phase,
    wait_for_snapshot,
)

S = config.SELECTORS


def t4_vs_cpu_frieren_vs_aura_citadel(ctx: RunContext, browser: Any) -> None:
    """Complete VS CPU duel journey capturing 5 core visual screenshots."""
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        open_game(page, ctx.base_url, wait_frames=6)
        assert_canvas_nonblank(page)
        save_screenshot(page, ctx.screenshots_dir, "title.png", ctx=ctx)

        open_select_for_mode(page, "vs_cpu")
        select_fighter(page, "frieren", slot=0)
        select_fighter(page, "aura", slot=1)
        select_arena(page, "citadel")
        select_difficulty(page, "normal")
        save_screenshot(page, ctx.screenshots_dir, "select.png", ctx=ctx)

        snap = start_match(page, wait_fighting=True, timeout_s=12.0)
        assert snap["mode"] == "vs_cpu"
        assert snap["arenaId"] == "citadel"
        assert fighter_id(snap["fighters"][0]) == "frieren"
        assert fighter_id(snap["fighters"][1]) == "aura"
        assert_canvas_nonblank(page)
        save_screenshot(page, ctx.screenshots_dir, "arena_citadel.png", ctx=ctx)

        # Movement + conceal/unleash + spell cast screenshot.
        hold_key_ms(page, config.P1_KEYS["right"], 400)
        tap_key(page, config.P1_KEYS["stance"], frames=3)
        wait_for_snapshot(page, lambda s: fighter_stance(s["fighters"][0]) == "conceal", timeout_s=4.0)
        hold_key_ms(page, config.P1_KEYS["stance"], 480)
        wait_for_snapshot(page, lambda s: fighter_stance(s["fighters"][0]) == "unleash", timeout_s=4.0)

        page.keyboard.down(config.P1_KEYS["primary"])
        wait_for_frames(page, 22)
        save_screenshot(page, ctx.screenshots_dir, "spell_cast.png", ctx=ctx)
        page.keyboard.up(config.P1_KEYS["primary"])
        wait_for_frames(page, 4)

        # Hold Hex Barrier guard and capture barrier screenshot.
        page.keyboard.down(config.P1_KEYS["guard"])
        wait_for_frames(page, 8)
        save_screenshot(page, ctx.screenshots_dir, "hex_barrier.png", ctx=ctx)
        page.keyboard.up(config.P1_KEYS["guard"])
        errors.assert_clean(context="t4_vs_cpu_frieren_vs_aura_citadel")


def t4_arcade_ladder_stage1(ctx: RunContext, browser: Any) -> None:
    """Arcade Journey Duel Stage 1 loads Fern in Shattered Sanctuary Ruins."""
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        open_game(page, ctx.base_url)
        open_select_for_mode(page, "arcade")
        select_fighter(page, "frieren", slot=0)
        snap = start_match(page, wait_fighting=True, timeout_s=12.0)

        assert snap["mode"] == "arcade", f"Expected arcade mode, got {snap['mode']}"
        assert int(snap.get("arcadeStage", 1)) == 1, f"Expected Stage 1, got {snap.get('arcadeStage')}"
        assert fighter_id(snap["fighters"][1]) == "fern", (
            f"Arcade Stage 1 rival should be 'fern', got '{fighter_id(snap['fighters'][1])}'"
        )
        assert snap["arenaId"] == "sanctuary", (
            f"Arcade Stage 1 arena should be 'sanctuary', got '{snap['arenaId']}'"
        )
        assert_canvas_nonblank(page)
        save_screenshot(page, ctx.screenshots_dir, "fight_sanctuary.png", ctx=ctx)
        errors.assert_clean(context="t4_arcade_ladder_stage1")


def t4_ubel_vs_serie_dungeon(ctx: RunContext, browser: Any) -> None:
    """Übel vs Serie matchup in First-Class Exam Dungeon; cast Reelseiden & Sorganeil."""
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap = launch_match(
            page,
            ctx.base_url,
            mode="vs_cpu",
            p1="ubel",
            p2="serie",
            arena="dungeon",
            difficulty="normal",
        )
        assert fighter_id(snap["fighters"][0]) == "ubel"
        assert fighter_id(snap["fighters"][1]) == "serie"
        assert snap["arenaId"] == "dungeon"

        # Cast Reelseiden (KeyF) and Sorganeil (KeyH).
        tap_key(page, config.P1_KEYS["primary"], frames=4)
        wait_for_frames(page, 6)
        tap_key(page, config.P1_KEYS["special"], frames=4)
        wait_for_frames(page, 8)
        assert_canvas_nonblank(page)
        save_screenshot(page, ctx.screenshots_dir, "arena_dungeon.png", ctx=ctx)
        errors.assert_clean(context="t4_ubel_vs_serie_dungeon")


def t4_practice_sandbox_workflow(ctx: RunContext, browser: Any) -> None:
    """Practice sandbox toggles, combo/spell casts, screenshot, and Backspace clean reset."""
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="practice", p1="fern", p2="aura", arena="sanctuary")
        for tid in (
            S["practice_toggle_inf_mana"],
            S["practice_toggle_hitboxes"],
        ):
            loc = page.locator(f'[data-testid="{tid}"]')
            if loc.count() > 0:
                if loc.first.get_attribute("type") == "checkbox":
                    loc.first.check()
                else:
                    loc.first.click()
        dummy_guard = page.locator(f'[data-testid="{S["practice_dummy_guard"]}"]')
        if dummy_guard.count() > 0:
            dummy_guard.first.click()

        tap_key(page, config.P1_KEYS["primary"], frames=3)
        wait_for_frames(page, 5)
        tap_key(page, config.P1_KEYS["heavy"], frames=3)
        wait_for_frames(page, 6)
        assert_canvas_nonblank(page)
        save_screenshot(page, ctx.screenshots_dir, "practice.png", ctx=ctx)

        page.keyboard.press(config.P1_KEYS["reset"])
        wait_for_frames(page, 5)
        snap = get_snapshot(page)
        assert int(snap.get("activeSpellCount", 0)) == 0
        errors.assert_clean(context="t4_practice_sandbox_workflow")


def t4_pause_settings_rematch_flow(ctx: RunContext, browser: Any) -> None:
    """Pause -> Settings -> Resume -> Return to Select -> fresh match launch."""
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="vs_cpu", p1="frieren", p2="fern", arena="sanctuary")
        page.keyboard.press(config.P1_KEYS["pause"])
        wait_for_snapshot(page, lambda s: bool(s.get("paused")) or s.get("phase") == "PAUSED", timeout_s=5.0)
        save_screenshot(page, ctx.screenshots_dir, "pause.png", ctx=ctx)

        # Open Settings, toggle damage numbers or quality, close.
        click_testid_or_text(page, S["btn_pause_settings"], ("Settings", "Options"))
        wait_for_frames(page, 2)
        q_loc = page.locator(f'[data-testid="{S["settings_quality"]}"]')
        if q_loc.count() > 0 and q_loc.first.evaluate("el => el.tagName.toLowerCase()") == "select":
            q_loc.first.select_option("low")
        click_testid_or_text(page, S["btn_settings_close"], ("Close", "Done"))

        # Resume.
        click_testid_or_text(page, S["btn_pause_resume"], ("Resume",))
        wait_for_phase(page, "FIGHTING", timeout_s=5.0)
        wait_for_frames(page, 4)

        # Pause again -> Return to Select -> Start rematch.
        page.keyboard.press(config.P1_KEYS["pause"])
        wait_for_snapshot(page, lambda s: bool(s.get("paused")) or s.get("phase") == "PAUSED", timeout_s=5.0)
        click_testid_or_text(page, S["btn_pause_select"], ("Character Select", "Select"))
        wait_for_phase(page, "SELECT", timeout_s=6.0)
        snap2 = start_match(page, wait_fighting=True, timeout_s=12.0)
        assert snap2["phase"] == "FIGHTING"
        assert int(snap2.get("round", 1)) == 1
        errors.assert_clean(context="t4_pause_settings_rematch_flow")


def t4_compact_viewport_900x600(ctx: RunContext, browser: Any) -> None:
    """Responsive small-viewport sanity check at 900x600."""
    with BrowserSession(
        headless=ctx.headless, viewport=config.COMPACT_VIEWPORT, reuse_browser=browser
    ) as (page, errors):
        launch_match(page, ctx.base_url, mode="vs_cpu", p1="frieren", p2="aura", arena="sanctuary")
        check_no_scrollbars(page)
        rect = get_canvas_rect(page)
        assert rect["width"] >= 800 and rect["height"] >= 500
        assert_canvas_nonblank(page)
        save_screenshot(page, ctx.screenshots_dir, "compact_900x600.png", ctx=ctx)
        errors.assert_clean(context="t4_compact_viewport_900x600")


TESTS: list[tuple[str, int, str, Callable[[RunContext, Any], None]]] = [
    ("t4_vs_cpu_frieren_vs_aura_citadel", 4, "VS CPU Frieren vs Aura in Citadel + 5 core screenshots", t4_vs_cpu_frieren_vs_aura_citadel),
    ("t4_arcade_ladder_stage1", 4, "Arcade Stage 1 loads Fern in Sanctuary + fight_sanctuary.png", t4_arcade_ladder_stage1),
    ("t4_ubel_vs_serie_dungeon", 4, "Übel vs Serie in Dungeon + Reelseiden/Sorganeil + arena_dungeon.png", t4_ubel_vs_serie_dungeon),
    ("t4_practice_sandbox_workflow", 4, "Practice sandbox toggles/casts/Backspace reset + practice.png", t4_practice_sandbox_workflow),
    ("t4_pause_settings_rematch_flow", 4, "Pause -> Settings -> Resume -> Select -> Rematch + pause.png", t4_pause_settings_rematch_flow),
    ("t4_compact_viewport_900x600", 4, "Compact 900x600 viewport check + compact_900x600.png", t4_compact_viewport_900x600),
]
