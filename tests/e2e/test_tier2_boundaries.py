"""Tier 2 — Boundary, Corner-Case & Resilience E2E Tests (8 tests)."""

from __future__ import annotations

from typing import Any, Callable

import config
from helpers import (
    BrowserSession,
    RunContext,
    check_no_scrollbars,
    distance_xz,
    fighter_is_finite,
    fighter_mana,
    fighter_pos,
    focus_game_canvas,
    get_canvas_rect,
    get_snapshot,
    hold_key_frames,
    hold_key_ms,
    is_visible_testid_or_text,
    launch_match,
    radius_xz,
    tap_key,
    wait_for_frames,
    wait_for_snapshot,
)

S = config.SELECTORS


def t2_viewport_resize_no_scrollbars(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(
        headless=ctx.headless, viewport=config.DEFAULT_VIEWPORT, reuse_browser=browser
    ) as (page, errors):
        launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        check_no_scrollbars(page)
        rect_lg = get_canvas_rect(page)
        assert rect_lg["width"] >= 1000 and rect_lg["height"] >= 600, f"Unexpected 1280x720 canvas rect: {rect_lg}"

        page.set_viewport_size(config.COMPACT_VIEWPORT)
        wait_for_frames(page, 6)
        check_no_scrollbars(page)
        rect_sm = get_canvas_rect(page)
        assert rect_sm["width"] >= 800 and rect_sm["height"] >= 500, f"Unexpected 900x600 canvas rect: {rect_sm}"
        ratio = rect_sm["width"] / max(1.0, rect_sm["height"])
        assert 1.1 <= ratio <= 2.2, f"Distorted aspect ratio after resize: {ratio:.2f}"
        errors.assert_clean(context="t2_viewport_resize_no_scrollbars")


def t2_prevent_default_no_scroll(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="local_2p", p1="frieren", p2="fern", arena="sanctuary")
        focus_game_canvas(page)
        for code in ("ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"):
            hold_key_frames(page, code, frames=5)
        scroll = page.evaluate("() => ({ x: window.scrollX, y: window.scrollY })")
        assert scroll["x"] == 0 and scroll["y"] == 0, f"Page scrolled on game keys: {scroll}"
        errors.assert_clean(context="t2_prevent_default_no_scroll")


def t2_blur_clears_held_keys(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        focus_game_canvas(page)

        # Hold KeyD and simulate window blur without keyup.
        page.keyboard.down(config.P1_KEYS["right"])
        wait_for_frames(page, 6)
        page.evaluate("() => window.dispatchEvent(new Event('blur'))")
        wait_for_frames(page, 4)

        # If the game auto-paused on blur, unpause first so we can verify held key cleared.
        snap_mid = get_snapshot(page)
        if snap_mid.get("paused") or snap_mid.get("phase") == "PAUSED":
            page.keyboard.press(config.P1_KEYS["pause"])
            wait_for_snapshot(page, lambda s: not s.get("paused") and s.get("phase") == "FIGHTING", timeout_s=5.0)

        wait_for_frames(page, 6)
        pos_a = fighter_pos(get_snapshot(page)["fighters"][0])
        wait_for_frames(page, 18)
        pos_b = fighter_pos(get_snapshot(page)["fighters"][0])
        # Release Playwright's internal key state cleanly after assertion.
        page.keyboard.up(config.P1_KEYS["right"])

        drift = distance_xz(pos_a, pos_b)
        assert drift < 1.2, (
            f"Fighter kept accelerating after window.blur (held key not cleared): {pos_a} -> {pos_b} (drift={drift:.2f}m)"
        )
        errors.assert_clean(context="t2_blur_clears_held_keys")


def t2_zero_mana_rapid_spell_mash(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="vs_cpu", p1="frieren", p2="fern", arena="sanctuary")
        # Rapidly mash Heavy, Special, Primary, and Ult to drain mana toward zero.
        for _ in range(18):
            tap_key(page, config.P1_KEYS["heavy"], frames=2)
            tap_key(page, config.P1_KEYS["special"], frames=2)
            tap_key(page, config.P1_KEYS["primary"], frames=2)
            tap_key(page, config.P1_KEYS["ultimate"], frames=1)
            snap = get_snapshot(page)
            p1 = snap["fighters"][0]
            assert fighter_is_finite(p1), f"Non-finite P1 state during spell mash: {p1}"
            assert fighter_mana(p1) >= -0.01, f"Negative mana detected: {fighter_mana(p1)}"
            if snap.get("phase") not in ("FIGHTING", "INTRO"):
                break
        errors.assert_clean(context="t2_zero_mana_rapid_spell_mash")


def t2_rapid_pause_resume_spam(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        focus_game_canvas(page)
        for _ in range(10):
            page.keyboard.press(config.P1_KEYS["pause"])
            wait_for_frames(page, 2)
        snap = get_snapshot(page)
        assert snap.get("phase") in ("FIGHTING", "PAUSED"), f"Unexpected phase after pause spam: {snap.get('phase')}"
        if snap.get("paused") or snap.get("phase") == "PAUSED":
            page.keyboard.press(config.P1_KEYS["pause"])
        resumed = wait_for_snapshot(
            page,
            lambda s: not bool(s.get("paused")) and s.get("phase") == "FIGHTING",
            timeout_s=5.0,
            desc="clean FIGHTING state after pause spam",
        )
        t0 = int(resumed["tick"])
        wait_for_snapshot(page, lambda s: int(s["tick"]) > t0, timeout_s=5.0, desc="tick resumes after spam")
        errors.assert_clean(context="t2_rapid_pause_resume_spam")


def t2_arena_outer_bounds_clamp(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        arena = "dungeon"  # smallest radius (26m) -> fastest edge reach
        max_r = config.ARENA_RADII[arena] + config.ARENA_RADIUS_TOLERANCE
        launch_match(page, ctx.base_url, mode="practice", p1="ubel", p2="serie", arena=arena)
        # Move outward repeatedly using KeyS + Dash to test outer boundary dome clamp.
        for _ in range(6):
            hold_key_ms(page, config.P1_KEYS["back"], 550)
            tap_key(page, config.P1_KEYS["dash"], frames=3)
            wait_for_frames(page, 6)
            snap = get_snapshot(page)
            p1 = snap["fighters"][0]
            assert fighter_is_finite(p1), f"Non-finite P1 pos near wall: {p1}"
            r = radius_xz(fighter_pos(p1))
            assert r <= max_r, f"P1 escaped '{arena}' outer boundary: r={r:.2f}m > {max_r:.2f}m"
        errors.assert_clean(context="t2_arena_outer_bounds_clamp")


def t2_altitude_floor_ceiling_clamp(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        # Push hard upward against ceiling.
        for _ in range(5):
            hold_key_ms(page, config.P1_KEYS["ascend"], 600)
            y_hi = fighter_pos(get_snapshot(page)["fighters"][0])[1]
            assert y_hi <= config.ALTITUDE_MAX + config.ALTITUDE_TOLERANCE, (
                f"Altitude exceeded ceiling {config.ALTITUDE_MAX}m: y={y_hi:.2f}m"
            )
        # Push hard downward against floor.
        for _ in range(5):
            hold_key_ms(page, config.P1_KEYS["descend"], 600)
            y_lo = fighter_pos(get_snapshot(page)["fighters"][0])[1]
            assert y_lo >= config.ALTITUDE_MIN - config.ALTITUDE_TOLERANCE, (
                f"Altitude dropped below floor {config.ALTITUDE_MIN}m: y={y_lo:.2f}m"
            )
        errors.assert_clean(context="t2_altitude_floor_ceiling_clamp")


def t2_webgl_context_lost_recovery(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        page.evaluate(
            """() => {
                const c = document.querySelector('[data-testid="game-canvas"]') || document.querySelector('canvas');
                if (!c) throw new Error('No canvas found');
                const evt = new Event('webglcontextlost', { bubbles: true, cancelable: true });
                c.dispatchEvent(evt);
            }"""
        )
        wait_for_frames(page, 4)
        assert is_visible_testid_or_text(
            page,
            S["webgl_context_lost"],
            ("context lost", "WebGL", "Reload Renderer", "paused"),
        ), "Expected friendly WebGL context-lost recovery banner"
        assert not errors.page_errors, f"Uncaught page errors on webglcontextlost: {errors.page_errors}"
        errors.assert_clean(allow_webgl_console_errors=True, context="t2_webgl_context_lost_recovery")


TESTS: list[tuple[str, int, str, Callable[[RunContext, Any], None]]] = [
    ("t2_viewport_resize_no_scrollbars", 2, "Resize 1280x720 -> 900x600 without scrollbars or distortion", t2_viewport_resize_no_scrollbars),
    ("t2_prevent_default_no_scroll", 2, "Arrow* and Space keys call preventDefault() with zero page scroll", t2_prevent_default_no_scroll),
    ("t2_blur_clears_held_keys", 2, "window.blur clears held movement keys so fighter stops", t2_blur_clears_held_keys),
    ("t2_zero_mana_rapid_spell_mash", 2, "Rapid spell mashing near zero mana causes no negative mana or NaN", t2_zero_mana_rapid_spell_mash),
    ("t2_rapid_pause_resume_spam", 2, "Rapid Pause/Resume toggling keeps simulation state consistent", t2_rapid_pause_resume_spam),
    ("t2_arena_outer_bounds_clamp", 2, "Walking/dashing outward stays clamped within arena radius", t2_arena_outer_bounds_clamp),
    ("t2_altitude_floor_ceiling_clamp", 2, "Flight stays clamped within y in [0, 7.5]", t2_altitude_floor_ceiling_clamp),
    ("t2_webgl_context_lost_recovery", 2, "Simulated webglcontextlost shows friendly recovery banner with zero crash", t2_webgl_context_lost_recovery),
]
