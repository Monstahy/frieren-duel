"""Tier 1 — Isolated Happy-Path Feature E2E Tests (18 tests).

Derived strictly from PROJECT.md § Feature Inventory & § Interface Contracts.
Uses real keyboard/mouse input and strictly read-only telemetry.
"""

from __future__ import annotations

import json
from typing import Any, Callable

import config
from helpers import (
    BrowserSession,
    RunContext,
    assert_canvas_nonblank,
    capture_canvas_bytes,
    click_testid_or_text,
    distance_xz,
    fighter_displayed_mana,
    fighter_hp,
    fighter_id,
    fighter_is_finite,
    fighter_mana,
    fighter_pos,
    fighter_stance,
    focus_game_canvas,
    get_handle_keys,
    get_snapshot,
    hold_key_frames,
    hold_key_ms,
    is_visible_testid_or_text,
    launch_match,
    mean_pixel_delta,
    open_game,
    open_select_for_mode,
    select_arena,
    select_fighter,
    start_match,
    tap_key,
    wait_for_frames,
    wait_for_phase,
    wait_for_snapshot,
)

S = config.SELECTORS


def t1_title_screen_loads_and_animates(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap = open_game(page, ctx.base_url, expect_telemetry=True, wait_frames=5)
        assert snap is not None
        assert snap.get("phase") == "TITLE", f"Expected TITLE phase, got {snap.get('phase')}"
        assert is_visible_testid_or_text(
            page, S["title_screen"], ("Frieren", "Magic Duel")
        ), "Title screen UI not visible"

        png_a = assert_canvas_nonblank(page)
        wait_for_frames(page, 12)
        png_b = capture_canvas_bytes(page)
        delta = mean_pixel_delta(png_a, png_b)
        assert delta > config.MIN_ANIMATION_DELTA, (
            f"Title backdrop appears static: mean pixel delta={delta:.3f} <= {config.MIN_ANIMATION_DELTA}"
        )
        errors.assert_clean(context="t1_title_screen_loads_and_animates")


def t1_readonly_telemetry_contract(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap = open_game(page, ctx.base_url, expect_telemetry=True, wait_frames=3)
        assert snap is not None
        keys = set(get_handle_keys(page))
        allowed = {"version", "getSnapshot"}
        extra = keys - allowed
        assert "getSnapshot" in keys, f"Missing getSnapshot on window.__FRIEREN_GAME__: {keys}"
        assert not extra, f"window.__FRIEREN_GAME__ must be strictly read-only, found extra keys: {extra}"
        for field in (
            "phase",
            "mode",
            "arenaId",
            "tick",
            "round",
            "roundTimer",
            "fighters",
            "paused",
        ):
            assert field in snap, f"ReadOnlyGameSnapshot missing required field '{field}'"
        assert isinstance(snap["fighters"], list) and len(snap["fighters"]) == 2
        for f in snap["fighters"]:
            assert fighter_is_finite(f), f"Non-finite values in fighter snapshot: {f}"
        errors.assert_clean(context="t1_readonly_telemetry_contract")


def t1_navigate_to_select(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        open_game(page, ctx.base_url)
        open_select_for_mode(page, "vs_cpu")
        snap = get_snapshot(page)
        assert snap.get("phase") == "SELECT", f"Expected SELECT phase, got {snap.get('phase')}"
        assert is_visible_testid_or_text(
            page, S["select_screen"], ("Select", "Start Duel", "Start Match")
        ), "Select screen UI not visible"
        # Back button returns to Title cleanly.
        click_testid_or_text(page, S["btn_select_back"], ("Back", "Title"))
        snap_back = wait_for_phase(page, "TITLE", timeout_s=6.0)
        assert snap_back.get("phase") == "TITLE"
        errors.assert_clean(context="t1_navigate_to_select")


def t1_select_all_fighters(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        open_game(page, ctx.base_url)
        for fid in config.FIGHTERS:
            open_select_for_mode(page, "practice")
            select_fighter(page, fid, slot=0)
            snap = start_match(page, wait_fighting=False, timeout_s=10.0)
            actual = fighter_id(snap["fighters"][0])
            assert actual == fid, f"Selected P1 '{fid}' but match loaded '{actual}'"
            # Return to select for next fighter check.
            page.keyboard.press(config.P1_KEYS["pause"])
            wait_for_snapshot(page, lambda s: bool(s.get("paused")) or s.get("phase") == "PAUSED", timeout_s=5.0)
            click_testid_or_text(page, S["btn_pause_select"], ("Character Select", "Select", "Change Fighter"))
            wait_for_phase(page, "SELECT", timeout_s=6.0)
        errors.assert_clean(context="t1_select_all_fighters")


def t1_select_all_arenas(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        open_game(page, ctx.base_url)
        for arena_id in config.ARENAS:
            open_select_for_mode(page, "practice")
            select_arena(page, arena_id)
            snap = start_match(page, wait_fighting=False, timeout_s=10.0)
            assert snap.get("arenaId") == arena_id, (
                f"Selected arena '{arena_id}' but match loaded '{snap.get('arenaId')}'"
            )
            page.keyboard.press(config.P1_KEYS["pause"])
            wait_for_snapshot(page, lambda s: bool(s.get("paused")) or s.get("phase") == "PAUSED", timeout_s=5.0)
            click_testid_or_text(page, S["btn_pause_select"], ("Character Select", "Select"))
            wait_for_phase(page, "SELECT", timeout_s=6.0)
        errors.assert_clean(context="t1_select_all_arenas")


def t1_game_mode_switching(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        open_game(page, ctx.base_url)
        for mode in config.MODES:
            open_select_for_mode(page, mode)
            snap = start_match(page, wait_fighting=False, timeout_s=10.0)
            assert snap.get("mode") == mode, f"Expected mode '{mode}', got '{snap.get('mode')}'"
            page.keyboard.press(config.P1_KEYS["pause"])
            wait_for_snapshot(page, lambda s: bool(s.get("paused")) or s.get("phase") == "PAUSED", timeout_s=5.0)
            click_testid_or_text(page, S["btn_pause_title"], ("Title", "Main Menu"))
            wait_for_phase(page, "TITLE", timeout_s=6.0)
        errors.assert_clean(context="t1_game_mode_switching")


def t1_movement_wasd_delta(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        pos0 = fighter_pos(snap0["fighters"][0])
        png0 = assert_canvas_nonblank(page)

        hold_key_frames(page, config.P1_KEYS["right"], frames=16)
        snap1 = get_snapshot(page)
        pos1 = fighter_pos(snap1["fighters"][0])
        png1 = capture_canvas_bytes(page)

        hold_key_frames(page, config.P1_KEYS["forward"], frames=14)
        snap2 = get_snapshot(page)
        pos2 = fighter_pos(snap2["fighters"][0])

        moved_d = distance_xz(pos0, pos1)
        moved_w = distance_xz(pos1, pos2)
        px_delta = mean_pixel_delta(png0, png1)

        assert moved_d > 0.4, f"KeyD failed to move P1 significantly: {pos0} -> {pos1} (d={moved_d:.3f})"
        assert moved_w > 0.3, f"KeyW failed to move P1 significantly: {pos1} -> {pos2} (d={moved_w:.3f})"
        assert px_delta > config.MIN_ACTION_DELTA, (
            f"Movement produced negligible canvas pixel delta: {px_delta:.3f}"
        )
        errors.assert_clean(context="t1_movement_wasd_delta")


def t1_flight_ascend_descend(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="fern", arena="sanctuary")
        y0 = fighter_pos(snap0["fighters"][0])[1]

        hold_key_ms(page, config.P1_KEYS["ascend"], 650)
        snap_up = get_snapshot(page)
        y_up = fighter_pos(snap_up["fighters"][0])[1]
        assert y_up > y0 + 0.4, f"Space failed to ascend P1: y {y0:.2f} -> {y_up:.2f}"

        hold_key_ms(page, config.P1_KEYS["descend"], 750)
        snap_down = get_snapshot(page)
        y_down = fighter_pos(snap_down["fighters"][0])[1]
        assert y_down < y_up - 0.3, f"KeyC failed to descend P1: y {y_up:.2f} -> {y_down:.2f}"
        errors.assert_clean(context="t1_flight_ascend_descend")


def t1_quick_dash(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        pos0 = fighter_pos(snap0["fighters"][0])
        mana0 = fighter_mana(snap0["fighters"][0])

        page.keyboard.down(config.P1_KEYS["right"])
        try:
            wait_for_frames(page, 2)
            tap_key(page, config.P1_KEYS["dash"], frames=4)
            wait_for_frames(page, 10)
        finally:
            page.keyboard.up(config.P1_KEYS["right"])

        snap1 = get_snapshot(page)
        pos1 = fighter_pos(snap1["fighters"][0])
        mana1 = fighter_mana(snap1["fighters"][0])
        dist = distance_xz(pos0, pos1)
        assert dist > 1.5, f"Quick dash (ShiftLeft) did not burst far enough: dist={dist:.2f}m"
        assert mana1 <= mana0, f"Mana unexpectedly rose after dash: {mana0} -> {mana1}"
        errors.assert_clean(context="t1_quick_dash")


def t1_primary_spell_tap_and_beam(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        mana0 = fighter_mana(snap0["fighters"][0])
        events0 = int(snap0.get("eventCount", 0))

        # Tap quick bolt (KeyF).
        page.keyboard.down(config.P1_KEYS["primary"])
        wait_for_frames(page, 3)
        page.keyboard.up(config.P1_KEYS["primary"])
        snap_tap = wait_for_snapshot(
            page,
            lambda s: (
                int(s.get("activeSpellCount", 0)) > 0
                or fighter_mana(s["fighters"][0]) < mana0
                or int(s.get("eventCount", 0)) > events0
            ),
            timeout_s=5.0,
            desc="primary tap spell spawn or mana spend",
        )
        assert (
            fighter_mana(snap_tap["fighters"][0]) < mana0
            or int(snap_tap.get("activeSpellCount", 0)) > 0
        ), f"Primary tap did not spend mana or spawn spell: {snap_tap['fighters'][0]}"

        # Hold for charged beam (~20 frames).
        wait_for_frames(page, 20)
        mana_before_beam = fighter_mana(get_snapshot(page)["fighters"][0])
        hold_key_ms(page, config.P1_KEYS["primary"], 650)
        snap_beam = get_snapshot(page)
        assert (
            fighter_mana(snap_beam["fighters"][0]) < mana_before_beam
            or int(snap_beam.get("eventCount", 0)) > int(snap_tap.get("eventCount", 0))
        ), "Primary hold (charged beam) did not consume mana or emit events"
        errors.assert_clean(context="t1_primary_spell_tap_and_beam")


def t1_heavy_spell(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        mana0 = fighter_mana(snap0["fighters"][0])
        ev0 = int(snap0.get("eventCount", 0))

        tap_key(page, config.P1_KEYS["heavy"], frames=4)
        snap1 = wait_for_snapshot(
            page,
            lambda s: (
                fighter_mana(s["fighters"][0]) < mana0
                or int(s.get("activeSpellCount", 0)) > 0
                or int(s.get("eventCount", 0)) > ev0
            ),
            timeout_s=5.0,
            desc="heavy spell spawn or mana spend",
        )
        assert fighter_mana(snap1["fighters"][0]) < mana0 or int(snap1.get("activeSpellCount", 0)) > 0
        # Ultimate key pressed with <100 Resonance must not crash or deduct HP/NaN.
        tap_key(page, config.P1_KEYS["ultimate"], frames=3)
        snap2 = get_snapshot(page)
        assert fighter_is_finite(snap2["fighters"][0])
        assert fighter_hp(snap2["fighters"][0]) > 0
        errors.assert_clean(context="t1_heavy_spell")


def t1_special_tech(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        mana0 = fighter_mana(snap0["fighters"][0])
        ev0 = int(snap0.get("eventCount", 0))

        tap_key(page, config.P1_KEYS["special"], frames=4)
        snap1 = wait_for_snapshot(
            page,
            lambda s: (
                fighter_mana(s["fighters"][0]) < mana0
                or int(s.get("activeSpellCount", 0)) > 0
                or int(s.get("eventCount", 0)) > ev0
            ),
            timeout_s=5.0,
            desc="special tech (Judradjim) spawn or mana spend",
        )
        assert fighter_mana(snap1["fighters"][0]) < mana0 or int(snap1.get("activeSpellCount", 0)) > 0
        errors.assert_clean(context="t1_special_tech")


def t1_hex_barrier_guard(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        png0 = capture_canvas_bytes(page)

        page.keyboard.down(config.P1_KEYS["guard"])
        try:
            snap_guard = wait_for_snapshot(
                page,
                lambda s: any(
                    tok in str(s["fighters"][0].get("action", "")).lower()
                    for tok in ("guard", "block", "parry", "shield")
                ),
                timeout_s=5.0,
                desc="P1 guard/block/parry action",
            )
            wait_for_frames(page, 4)
            png1 = capture_canvas_bytes(page)
        finally:
            page.keyboard.up(config.P1_KEYS["guard"])

        action = str(snap_guard["fighters"][0].get("action", "")).lower()
        assert any(tok in action for tok in ("guard", "block", "parry", "shield")), (
            f"Expected guard state, got '{action}'"
        )
        assert mean_pixel_delta(png0, png1) > 0.2, "Hex Barrier produced no visible canvas change"
        errors.assert_clean(context="t1_hex_barrier_guard")


def t1_mana_stance_conceal_unleash(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        true0 = fighter_mana(snap0["fighters"][0])
        disp0 = fighter_displayed_mana(snap0["fighters"][0])
        assert disp0 > 0 and true0 > 0

        # Tap KeyQ -> conceal.
        tap_key(page, config.P1_KEYS["stance"], frames=3)
        snap_c = wait_for_snapshot(
            page,
            lambda s: fighter_stance(s["fighters"][0]) == "conceal",
            timeout_s=4.0,
            desc="P1 conceal stance",
        )
        disp_c = fighter_displayed_mana(snap_c["fighters"][0])
        true_c = fighter_mana(snap_c["fighters"][0])
        assert disp_c < true_c * 0.6, (
            f"Conceal should mask displayedMana far below true mana: displayed={disp_c}, true={true_c}"
        )

        # Hold KeyQ 0.45s -> unleash.
        hold_key_ms(page, config.P1_KEYS["stance"], 480)
        snap_u = wait_for_snapshot(
            page,
            lambda s: fighter_stance(s["fighters"][0]) == "unleash",
            timeout_s=4.0,
            desc="P1 unleash stance",
        )
        disp_u = fighter_displayed_mana(snap_u["fighters"][0])
        assert disp_u > disp_c * 1.8, (
            f"Unleash should reveal much higher displayedMana than conceal: conceal={disp_c}, unleash={disp_u}"
        )
        errors.assert_clean(context="t1_mana_stance_conceal_unleash")


def t1_pause_resume_escape(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        focus_game_canvas(page)

        page.keyboard.press(config.P1_KEYS["pause"])
        snap_p1 = wait_for_snapshot(
            page,
            lambda s: bool(s.get("paused")) or s.get("phase") == "PAUSED",
            timeout_s=5.0,
            desc="paused state",
        )
        assert is_visible_testid_or_text(page, S["pause_overlay"], ("Paused", "Resume"))
        tick_paused = int(snap_p1["tick"])
        wait_for_frames(page, 12)
        snap_p2 = get_snapshot(page)
        assert int(snap_p2["tick"]) == tick_paused, (
            f"Simulation tick advanced while paused: {tick_paused} -> {snap_p2['tick']}"
        )

        # Resume via Escape.
        page.keyboard.press(config.P1_KEYS["pause"])
        wait_for_snapshot(
            page,
            lambda s: not bool(s.get("paused")) and s.get("phase") == "FIGHTING",
            timeout_s=5.0,
            desc="resumed FIGHTING state",
        )
        wait_for_snapshot(
            page,
            lambda s: int(s["tick"]) > tick_paused,
            timeout_s=5.0,
            desc="tick advancing after resume",
        )
        errors.assert_clean(context="t1_pause_resume_escape")


def t1_controls_modal_open_close(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        open_game(page, ctx.base_url)
        click_testid_or_text(page, S["btn_controls"], ("Controls", "Keybindings", "How to Play"))
        wait_for_frames(page, 2)
        assert is_visible_testid_or_text(
            page, S["controls_modal"], ("WASD", "Zoltraak", "Hex Barrier", "Controls")
        ), "Controls cheat-sheet modal did not open"

        click_testid_or_text(page, S["btn_controls_close"], ("Close", "Done", "Back"))
        wait_for_frames(page, 2)
        assert not is_visible_testid_or_text(page, S["controls_modal"]), (
            "Controls modal remained visible after close"
        )
        errors.assert_clean(context="t1_controls_modal_open_close")


def t1_settings_persist_across_reload(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        open_game(page, ctx.base_url)
        click_testid_or_text(page, S["btn_settings"], ("Settings", "Options"))
        wait_for_frames(page, 2)
        assert is_visible_testid_or_text(page, S["settings_modal"], ("Settings", "Quality", "Volume"))

        # Quality -> medium (supports <select> or option button).
        q_loc = page.locator(f'[data-testid="{S["settings_quality"]}"]')
        if q_loc.count() > 0:
            tag = q_loc.first.evaluate("el => el.tagName.toLowerCase()")
            if tag == "select":
                q_loc.first.select_option("medium")
            else:
                q_loc.first.click()

        # Camera mode -> over_shoulder.
        c_loc = page.locator(f'[data-testid="{S["settings_camera_mode"]}"]')
        if c_loc.count() > 0 and c_loc.first.evaluate("el => el.tagName.toLowerCase()") == "select":
            c_loc.first.select_option("over_shoulder")

        # Mute toggle.
        m_loc = page.locator(f'[data-testid="{S["settings_mute"]}"]')
        if m_loc.count() > 0:
            if m_loc.first.get_attribute("type") == "checkbox":
                if not m_loc.first.is_checked():
                    m_loc.first.check()
            else:
                m_loc.first.click()

        # Master volume slider.
        v_loc = page.locator(f'[data-testid="{S["settings_master_volume"]}"]')
        if v_loc.count() > 0:
            max_attr = float(v_loc.first.get_attribute("max") or "1")
            target_val = "35" if max_attr > 2 else "0.35"
            v_loc.first.fill(target_val)
            v_loc.first.dispatch_event("change")

        click_testid_or_text(page, S["btn_settings_close"], ("Close", "Done", "Save"))
        wait_for_frames(page, 2)

        # Verify something was persisted to localStorage.
        ls_dump = page.evaluate("() => JSON.stringify(Object.entries(localStorage))")
        entries = dict(json.loads(ls_dump))
        assert entries, "Expected settings to persist into localStorage"
        combined = " ".join(str(v) for v in entries.values()).lower()
        assert "medium" in combined or "over_shoulder" in combined or "true" in combined, (
            f"localStorage missing updated settings values: {entries}"
        )

        # Reload and confirm persistence in UI + telemetry.
        page.reload(wait_until="domcontentloaded")
        open_game(page, ctx.base_url)
        snap = get_snapshot(page)
        assert snap.get("muted") is True, f"Muted setting did not persist across reload: {snap.get('muted')}"
        click_testid_or_text(page, S["btn_settings"], ("Settings", "Options"))
        wait_for_frames(page, 2)
        if page.locator(f'[data-testid="{S["settings_quality"]}"]').count() > 0:
            q2 = page.locator(f'[data-testid="{S["settings_quality"]}"]').first
            if q2.evaluate("el => el.tagName.toLowerCase()") == "select":
                assert q2.input_value() == "medium", f"Quality did not persist: {q2.input_value()}"
        if page.locator(f'[data-testid="{S["settings_camera_mode"]}"]').count() > 0:
            c2 = page.locator(f'[data-testid="{S["settings_camera_mode"]}"]').first
            if c2.evaluate("el => el.tagName.toLowerCase()") == "select":
                assert c2.input_value() == "over_shoulder", (
                    f"Camera mode did not persist: {c2.input_value()}"
                )
        errors.assert_clean(context="t1_settings_persist_across_reload")


def t1_webgl_unavailable_fallback(ctx: RunContext, browser: Any) -> None:
    disable_webgl_js = """
        (() => {
            const orig = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function(type, ...args) {
                if (typeof type === 'string' && type.toLowerCase().includes('webgl')) {
                    return null;
                }
                return orig.call(this, type, ...args);
            };
        })();
    """
    with BrowserSession(
        headless=ctx.headless,
        init_scripts=(disable_webgl_js,),
        reuse_browser=browser,
    ) as (page, errors):
        open_game(page, ctx.base_url, expect_telemetry=False, wait_frames=6)
        assert is_visible_testid_or_text(
            page, S["webgl_fallback"], ("WebGL", "graphics", "unavailable", "not supported")
        ), "Friendly WebGL unavailable fallback UI was not displayed"
        # Uncaught JS exceptions are strictly forbidden even when WebGL fails.
        assert not errors.page_errors, f"Uncaught page errors during WebGL fallback: {errors.page_errors}"
        errors.assert_clean(allow_webgl_console_errors=True, context="t1_webgl_unavailable_fallback")


TESTS: list[tuple[str, int, str, Callable[[RunContext, Any], None]]] = [
    ("t1_title_screen_loads_and_animates", 1, "Title screen loads, non-blank canvas, animated frame delta", t1_title_screen_loads_and_animates),
    ("t1_readonly_telemetry_contract", 1, "window.__FRIEREN_GAME__ is strictly read-only with required keys", t1_readonly_telemetry_contract),
    ("t1_navigate_to_select", 1, "Title -> Select -> Title navigation", t1_navigate_to_select),
    ("t1_select_all_fighters", 1, "Select & load all 5 fighters (frieren, fern, aura, ubel, serie)", t1_select_all_fighters),
    ("t1_select_all_arenas", 1, "Select & load all 3 arenas (sanctuary, dungeon, citadel)", t1_select_all_arenas),
    ("t1_game_mode_switching", 1, "Switch across all 4 modes (vs_cpu, arcade, local_2p, practice)", t1_game_mode_switching),
    ("t1_movement_wasd_delta", 1, "3D movement (WASD) updates position & canvas pixels", t1_movement_wasd_delta),
    ("t1_flight_ascend_descend", 1, "Flight ascend/descend (Space / KeyC) updates Y altitude", t1_flight_ascend_descend),
    ("t1_quick_dash", 1, "Quick dash (ShiftLeft) bursts cleanly & handles mana", t1_quick_dash),
    ("t1_primary_spell_tap_and_beam", 1, "Primary spell (KeyF tap & hold beam) spawns spell & drains mana", t1_primary_spell_tap_and_beam),
    ("t1_heavy_spell", 1, "Heavy spell (KeyG) spawns & spends mana; locked Ult safe", t1_heavy_spell),
    ("t1_special_tech", 1, "Special tech (KeyH) triggers fighter special", t1_special_tech),
    ("t1_hex_barrier_guard", 1, "Hex Barrier guard (KeyE hold) enters guard/block state", t1_hex_barrier_guard),
    ("t1_mana_stance_conceal_unleash", 1, "Mana Stance (KeyQ tap=conceal, hold=unleash) masks/reveals mana", t1_mana_stance_conceal_unleash),
    ("t1_pause_resume_escape", 1, "Pause/Resume (Escape) freezes & resumes sim tick", t1_pause_resume_escape),
    ("t1_controls_modal_open_close", 1, "Controls cheat-sheet modal opens & closes", t1_controls_modal_open_close),
    ("t1_settings_persist_across_reload", 1, "Settings modal changes persist across reload via localStorage", t1_settings_persist_across_reload),
    ("t1_webgl_unavailable_fallback", 1, "WebGL unavailable shows friendly fallback with zero uncaught exceptions", t1_webgl_unavailable_fallback),
]
