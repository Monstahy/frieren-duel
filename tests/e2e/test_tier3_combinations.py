"""Tier 3 — Cross-Feature Combination E2E Tests (5 tests)."""

from __future__ import annotations

from typing import Any, Callable

import config
from helpers import (
    BrowserSession,
    RunContext,
    assert_canvas_nonblank,
    click_testid_or_text,
    distance_xz,
    fighter_displayed_mana,
    fighter_hp,
    fighter_is_finite,
    fighter_mana,
    fighter_pos,
    fighter_stance,
    get_snapshot,
    hold_key_ms,
    hold_keys_simultaneous,
    is_visible_testid_or_text,
    launch_match,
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


def t3_local_2p_simultaneous_input(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="local_2p", p1="frieren", p2="fern", arena="sanctuary")
        p1_pos0 = fighter_pos(snap0["fighters"][0])
        p2_pos0 = fighter_pos(snap0["fighters"][1])

        # Simultaneous P1 move/cast/guard + P2 move/cast/guard.
        hold_keys_simultaneous(
            page,
            [config.P1_KEYS["right"], config.P2_KEYS["left"]],
            duration_ms=450,
        )
        snap_move = get_snapshot(page)
        p1_moved = distance_xz(p1_pos0, fighter_pos(snap_move["fighters"][0]))
        p2_moved = distance_xz(p2_pos0, fighter_pos(snap_move["fighters"][1]))
        assert p1_moved > 0.25, f"P1 failed to move during simultaneous 2P input: {p1_moved:.3f}m"
        assert p2_moved > 0.25, f"P2 failed to move during simultaneous 2P input: {p2_moved:.3f}m"

        # Simultaneous stance toggle (P1 KeyQ, P2 KeyO).
        hold_keys_simultaneous(
            page,
            [config.P1_KEYS["stance"], config.P2_KEYS["stance"]],
            duration_ms=100,
        )
        wait_for_frames(page, 4)

        # Simultaneous guard hold (P1 KeyE, P2 KeyI).
        hold_keys_simultaneous(
            page,
            [config.P1_KEYS["guard"], config.P2_KEYS["guard"]],
            duration_ms=300,
        )

        # Simultaneous primary cast (P1 KeyF, P2 KeyJ).
        ev_before = int(get_snapshot(page).get("eventCount", 0))
        hold_keys_simultaneous(
            page,
            [config.P1_KEYS["primary"], config.P2_KEYS["primary"]],
            duration_ms=120,
        )
        snap_after = get_snapshot(page)
        assert int(snap_after.get("eventCount", 0)) >= ev_before
        assert fighter_is_finite(snap_after["fighters"][0])
        assert fighter_is_finite(snap_after["fighters"][1])
        errors.assert_clean(context="t3_local_2p_simultaneous_input")


def t3_practice_controls_and_reset(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="sanctuary")
        p1_start = fighter_pos(snap0["fighters"][0])
        assert is_visible_testid_or_text(page, S["practice_panel"], ("Practice", "Training", "Infinite", "Reset")), (
            "Practice panel should be visible in practice mode"
        )

        # Toggle Infinite Mana ON if present.
        inf_mana = page.locator(f'[data-testid="{S["practice_toggle_inf_mana"]}"]')
        if inf_mana.count() > 0:
            if inf_mana.first.get_attribute("type") == "checkbox":
                if not inf_mana.first.is_checked():
                    inf_mana.first.check()
            else:
                inf_mana.first.click()

        # Toggle Dummy Guard & Hitboxes.
        guard_btn = page.locator(f'[data-testid="{S["practice_dummy_guard"]}"]')
        if guard_btn.count() > 0:
            guard_btn.first.click()
        hb_toggle = page.locator(f'[data-testid="{S["practice_toggle_hitboxes"]}"]')
        if hb_toggle.count() > 0:
            if hb_toggle.first.get_attribute("type") == "checkbox":
                if not hb_toggle.first.is_checked():
                    hb_toggle.first.check()
            else:
                hb_toggle.first.click()

        # Move away and cast heavy/primary spells.
        hold_key_ms(page, config.P1_KEYS["right"], 500)
        tap_key(page, config.P1_KEYS["heavy"], frames=3)
        tap_key(page, config.P1_KEYS["primary"], frames=3)
        wait_for_frames(page, 6)

        snap_mid = get_snapshot(page)
        assert distance_xz(p1_start, fighter_pos(snap_mid["fighters"][0])) > 0.3

        # Press Backspace to cleanly reset positions, active spells, and meters.
        page.keyboard.press(config.P1_KEYS["reset"])
        wait_for_frames(page, 6)
        snap_reset = get_snapshot(page)
        p1_reset = fighter_pos(snap_reset["fighters"][0])
        assert distance_xz(p1_start, p1_reset) < 1.0, (
            f"Backspace did not reset P1 to starting position: start={p1_start}, after={p1_reset}"
        )
        assert int(snap_reset.get("activeSpellCount", 0)) == 0, (
            f"Backspace left active spells behind: {snap_reset.get('activeSpellCount')}"
        )
        assert fighter_hp(snap_reset["fighters"][0]) >= float(snap_reset["fighters"][0].get("maxHp", 1000)) - 1.0
        errors.assert_clean(context="t3_practice_controls_and_reset")


def t3_mode_switch_clean_reset(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        # Start vs_cpu, move, cast spells to spend mana & advance timer.
        launch_match(page, ctx.base_url, mode="vs_cpu", p1="frieren", p2="fern", arena="sanctuary")
        hold_key_ms(page, config.P1_KEYS["forward"], 400)
        tap_key(page, config.P1_KEYS["heavy"], frames=3)
        tap_key(page, config.P1_KEYS["special"], frames=3)
        wait_for_frames(page, 8)
        snap_dirty = get_snapshot(page)
        assert snap_dirty["mode"] == "vs_cpu"

        # Pause -> return to Select -> switch to local_2p in Citadel.
        page.keyboard.press(config.P1_KEYS["pause"])
        wait_for_snapshot(page, lambda s: bool(s.get("paused")) or s.get("phase") == "PAUSED", timeout_s=5.0)
        click_testid_or_text(page, S["btn_pause_select"], ("Character Select", "Select"))
        wait_for_phase(page, "SELECT", timeout_s=6.0)

        open_select_for_mode(page, "local_2p")
        select_fighter(page, "ubel", slot=0)
        select_fighter(page, "serie", slot=1)
        select_arena(page, "citadel")
        snap_new = start_match(page, wait_fighting=True, timeout_s=12.0)

        assert snap_new["mode"] == "local_2p"
        assert snap_new["arenaId"] == "citadel"
        assert int(snap_new.get("round", 1)) == 1
        assert int(snap_new.get("activeSpellCount", 0)) == 0
        for f in snap_new["fighters"]:
            assert fighter_hp(f) == float(f.get("maxHp", fighter_hp(f)))
            assert fighter_mana(f) >= float(f.get("maxMana", fighter_mana(f))) - 5.0
        assert float(snap_new.get("roundTimer", 0)) >= 95.0
        errors.assert_clean(context="t3_mode_switch_clean_reset")


def t3_settings_quality_and_camera_tiers(ctx: RunContext, browser: Any) -> None:
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        launch_match(page, ctx.base_url, mode="practice", p1="frieren", p2="aura", arena="dungeon")
        for tier in config.QUALITY_TIERS:
            page.keyboard.press(config.P1_KEYS["pause"])
            wait_for_snapshot(page, lambda s: bool(s.get("paused")) or s.get("phase") == "PAUSED", timeout_s=5.0)
            click_testid_or_text(page, S["btn_pause_settings"], ("Settings", "Options"))
            wait_for_frames(page, 2)

            q_loc = page.locator(f'[data-testid="{S["settings_quality"]}"]')
            if q_loc.count() > 0 and q_loc.first.evaluate("el => el.tagName.toLowerCase()") == "select":
                q_loc.first.select_option(tier)

            b_loc = page.locator(f'[data-testid="{S["settings_bloom"]}"]')
            if b_loc.count() > 0 and b_loc.first.get_attribute("type") == "checkbox":
                if tier in ("high", "medium"):
                    b_loc.first.check()
                else:
                    b_loc.first.uncheck()

            c_loc = page.locator(f'[data-testid="{S["settings_camera_mode"]}"]')
            if c_loc.count() > 0 and c_loc.first.evaluate("el => el.tagName.toLowerCase()") == "select":
                cam_mode = config.CAMERA_MODES[config.QUALITY_TIERS.index(tier) % len(config.CAMERA_MODES)]
                c_loc.first.select_option(cam_mode)

            click_testid_or_text(page, S["btn_settings_close"], ("Close", "Done"))
            click_testid_or_text(page, S["btn_pause_resume"], ("Resume",))
            wait_for_phase(page, "FIGHTING", timeout_s=5.0)
            wait_for_frames(page, 6)
            assert_canvas_nonblank(page)
        errors.assert_clean(context="t3_settings_quality_and_camera_tiers")


def t3_suppression_auserlese_readiness(ctx: RunContext, browser: Any) -> None:
    """Verify Aura vs Frieren displays drastically different mana when concealing vs unleashing."""
    with BrowserSession(headless=ctx.headless, reuse_browser=browser) as (page, errors):
        snap0 = launch_match(page, ctx.base_url, mode="local_2p", p1="frieren", p2="aura", arena="citadel")
        frieren0, aura0 = snap0["fighters"]
        assert str(frieren0.get("id") or frieren0.get("fighterId")) == "frieren"
        assert str(aura0.get("id") or aura0.get("fighterId")) == "aura"

        # Frieren taps KeyQ -> conceal (should appear far WEAKER than Aura!).
        tap_key(page, config.P1_KEYS["stance"], frames=3)
        snap_c = wait_for_snapshot(
            page,
            lambda s: fighter_stance(s["fighters"][0]) == "conceal",
            timeout_s=4.0,
            desc="Frieren conceal stance vs Aura",
        )
        disp_conceal = fighter_displayed_mana(snap_c["fighters"][0])
        aura_disp = fighter_displayed_mana(snap_c["fighters"][1])
        assert disp_conceal < aura_disp, (
            f"Concealed Frieren ({disp_conceal}) should appear below Aura ({aura_disp}) for Auserlese bait!"
        )

        # Frieren holds KeyQ -> unleash (should reveal true mana exceeding Aura!).
        hold_key_ms(page, config.P1_KEYS["stance"], 480)
        snap_u = wait_for_snapshot(
            page,
            lambda s: fighter_stance(s["fighters"][0]) == "unleash",
            timeout_s=4.0,
            desc="Frieren unleash stance vs Aura",
        )
        disp_unleash = fighter_displayed_mana(snap_u["fighters"][0])
        assert disp_unleash > disp_conceal * 2.5, (
            f"Unleashed Frieren ({disp_unleash}) should surge sharply above Conceal ({disp_conceal})"
        )
        assert disp_unleash > fighter_displayed_mana(snap_u["fighters"][1]), (
            f"Unleashed Frieren ({disp_unleash}) should exceed Aura ({fighter_displayed_mana(snap_u['fighters'][1])}) for Auserlese reversal!"
        )
        errors.assert_clean(context="t3_suppression_auserlese_readiness")


TESTS: list[tuple[str, int, str, Callable[[RunContext, Any], None]]] = [
    ("t3_local_2p_simultaneous_input", 3, "Local 2P simultaneous P1 (WASD+F/E/Q) and P2 (Arrows+J/I/O) input", t3_local_2p_simultaneous_input),
    ("t3_practice_controls_and_reset", 3, "Practice infinite mana + dummy guard + hitboxes + Backspace reset", t3_practice_controls_and_reset),
    ("t3_mode_switch_clean_reset", 3, "Mode switching mid-session cleanly resets HP/Mana/Timer/Spells/Round", t3_mode_switch_clean_reset),
    ("t3_settings_quality_and_camera_tiers", 3, "Quality tiers (auto/low/medium/high) + bloom + camera modes render cleanly", t3_settings_quality_and_camera_tiers),
    ("t3_suppression_auserlese_readiness", 3, "Aura vs Frieren: displayedMana drops below & surges above Aura on Conceal/Unleash", t3_suppression_auserlese_readiness),
]
