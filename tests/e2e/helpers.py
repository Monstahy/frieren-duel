"""Shared Playwright, Pillow, static-server, and read-only telemetry helpers."""

from __future__ import annotations

import io
import math
import re
import socket
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterable, Sequence

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import Page, sync_playwright

import config


@dataclass
class ErrorCollector:
    """Collects console errors, uncaught page errors, and failed HTTP responses."""

    console_errors: list[str] = field(default_factory=list)
    page_errors: list[str] = field(default_factory=list)
    http_errors: list[str] = field(default_factory=list)
    request_failures: list[str] = field(default_factory=list)

    def attach(self, page: Page) -> None:
        def _on_console(msg: Any) -> None:
            if msg.type == "error":
                self.console_errors.append(msg.text)

        def _on_pageerror(err: Any) -> None:
            self.page_errors.append(str(err))

        def _on_response(resp: Any) -> None:
            try:
                status = int(resp.status)
            except Exception:
                return
            if status >= 400:
                self.http_errors.append(f"{status} {resp.url}")

        def _on_request_failed(req: Any) -> None:
            # Ignore deliberate aborted requests if any browser teardown happens.
            failure = req.failure or "failed"
            if "ERR_ABORTED" in str(failure):
                return
            self.request_failures.append(f"{failure} {req.url}")

        page.on("console", _on_console)
        page.on("pageerror", _on_pageerror)
        page.on("response", _on_response)
        page.on("requestfailed", _on_request_failed)

    def assert_clean(
        self,
        *,
        allow_webgl_console_errors: bool = False,
        context: str = "",
    ) -> None:
        console_errs = self.console_errors
        if allow_webgl_console_errors:
            filtered: list[str] = []
            for err in console_errs:
                low = err.lower()
                if any(tok in low for tok in ("webgl", "three", "context", "gpu")):
                    continue
                filtered.append(err)
            console_errs = filtered

        problems: list[str] = []
        if console_errs:
            problems.append(f"console.error ({len(console_errs)}): {console_errs[:5]}")
        if self.page_errors:
            problems.append(f"pageerror ({len(self.page_errors)}): {self.page_errors[:5]}")
        if self.http_errors:
            problems.append(f"HTTP>=400 ({len(self.http_errors)}): {self.http_errors[:5]}")
        if self.request_failures:
            problems.append(
                f"requestfailed ({len(self.request_failures)}): {self.request_failures[:5]}"
            )
        if problems:
            prefix = f"[{context}] " if context else ""
            raise AssertionError(prefix + " | ".join(problems))


@dataclass
class RunContext:
    """Shared context passed to each E2E test function."""

    base_url: str
    screenshots_dir: Path
    timeout_s: float = config.DEFAULT_TEST_TIMEOUT_S
    headless: bool = True
    captured_screenshots: list[str] = field(default_factory=list)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_for_port(host: str, port: int, timeout_s: float = 10.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(0.5)
            if s.connect_ex((host, port)) == 0:
                return
        time.sleep(0.05)
    raise RuntimeError(f"Static server did not bind {host}:{port} within {timeout_s}s")


class StaticServer:
    """Safe subprocess wrapper around `python3 -m http.server` for `dist/`."""

    def __init__(self, directory: Path, port: int | None = None) -> None:
        self.directory = Path(directory).resolve()
        self.port = port or _find_free_port()
        self.proc: subprocess.Popen[bytes] | None = None

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}/"

    def __enter__(self) -> "StaticServer":
        if not self.directory.is_dir():
            raise FileNotFoundError(
                f"Built dist directory not found: {self.directory} (run `npm run build` first or pass --url)"
            )
        cmd = [
            sys.executable,
            "-m",
            "http.server",
            str(self.port),
            "--bind",
            "127.0.0.1",
            "--directory",
            str(self.directory),
        ]
        self.proc = subprocess.Popen(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            _wait_for_port("127.0.0.1", self.port, timeout_s=10.0)
        except Exception:
            self.__exit__(None, None, None)
            raise
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        if self.proc is None:
            return
        try:
            if self.proc.poll() is None:
                self.proc.terminate()
                try:
                    self.proc.wait(timeout=3.0)
                except subprocess.TimeoutExpired:
                    self.proc.kill()
                    self.proc.wait(timeout=2.0)
        finally:
            self.proc = None


class BrowserSession:
    """Context manager launching headless Chromium with SwiftShader + error tracking."""

    def __init__(
        self,
        *,
        viewport: dict[str, int] | None = None,
        headless: bool = True,
        init_scripts: Sequence[str] = (),
        reuse_browser: Any = None,
    ) -> None:
        self.viewport = viewport or dict(config.DEFAULT_VIEWPORT)
        self.headless = headless
        self.init_scripts = tuple(init_scripts)
        self._external_browser = reuse_browser
        self._pw: Any = None
        self._browser: Any = None
        self._context: Any = None
        self.page: Page | None = None
        self.errors = ErrorCollector()

    def __enter__(self) -> tuple[Page, ErrorCollector]:
        if self._external_browser is not None:
            self._browser = self._external_browser
        else:
            self._pw = sync_playwright().start()
            self._browser = self._pw.chromium.launch(
                headless=self.headless,
                args=list(config.SWIFTSHADER_ARGS),
            )
        self._context = self._browser.new_context(viewport=self.viewport)
        self._context.set_default_timeout(config.ACTION_TIMEOUT_MS)
        for script in self.init_scripts:
            self._context.add_init_script(script)
        self.page = self._context.new_page()
        self.errors.attach(self.page)
        return self.page, self.errors

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        try:
            if self._context is not None:
                self._context.close()
        finally:
            if self._external_browser is None and self._browser is not None:
                try:
                    self._browser.close()
                finally:
                    if self._pw is not None:
                        self._pw.stop()


# ---------------------------------------------------------------------------
# Navigation & Read-Only Telemetry Helpers
# ---------------------------------------------------------------------------


def open_game(
    page: Page,
    base_url: str,
    *,
    expect_telemetry: bool = True,
    wait_frames: int = 4,
) -> dict[str, Any] | None:
    """Navigate to game URL and wait for initial mount (+ optional telemetry)."""
    page.goto(base_url, wait_until="domcontentloaded", timeout=config.NAV_TIMEOUT_MS)
    if not expect_telemetry:
        wait_for_frames(page, max(1, wait_frames))
        return None
    wait_for_telemetry(page, timeout_s=12.0)
    wait_for_frames(page, wait_frames)
    return get_snapshot(page)


def wait_for_telemetry(page: Page, timeout_s: float = 12.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        ready = page.evaluate(
            "() => Boolean(window.__FRIEREN_GAME__ && typeof window.__FRIEREN_GAME__.getSnapshot === 'function')"
        )
        if ready:
            return
        page.wait_for_timeout(100)
    raise AssertionError(f"window.__FRIEREN_GAME__.getSnapshot() not available within {timeout_s}s")


def get_handle_keys(page: Page) -> list[str]:
    """Return enumerable own property keys of window.__FRIEREN_GAME__."""
    keys = page.evaluate(
        "() => window.__FRIEREN_GAME__ ? Object.keys(window.__FRIEREN_GAME__) : []"
    )
    return [str(k) for k in keys]


def get_snapshot(page: Page) -> dict[str, Any]:
    """Strictly READ-ONLY snapshot fetch from window.__FRIEREN_GAME__.getSnapshot()."""
    snap = page.evaluate(
        """() => {
            if (!window.__FRIEREN_GAME__ || typeof window.__FRIEREN_GAME__.getSnapshot !== 'function') {
                return null;
            }
            const raw = window.__FRIEREN_GAME__.getSnapshot();
            return JSON.parse(JSON.stringify(raw));
        }"""
    )
    if snap is None or not isinstance(snap, dict):
        raise AssertionError("getSnapshot() returned null or non-object")
    return snap


def wait_for_snapshot(
    page: Page,
    predicate: Callable[[dict[str, Any]], bool],
    *,
    timeout_s: float = 10.0,
    poll_ms: int = 100,
    desc: str = "snapshot condition",
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_s
    last_snap: dict[str, Any] | None = None
    while time.monotonic() < deadline:
        last_snap = get_snapshot(page)
        if predicate(last_snap):
            return last_snap
        page.wait_for_timeout(poll_ms)
    raise AssertionError(f"Timed out waiting for {desc} after {timeout_s}s; last={last_snap}")


def wait_for_frames(page: Page, count: int = 5) -> None:
    """Wait for `count` real browser requestAnimationFrame callbacks."""
    page.evaluate(
        """(n) => new Promise((resolve) => {
            let rem = n;
            function step() {
                if (--rem <= 0) resolve();
                else requestAnimationFrame(step);
            }
            requestAnimationFrame(step);
        })""",
        max(1, int(count)),
    )


def wait_for_phase(
    page: Page,
    phases: str | Iterable[str],
    *,
    timeout_s: float = 10.0,
) -> dict[str, Any]:
    target = {phases} if isinstance(phases, str) else set(phases)
    return wait_for_snapshot(
        page,
        lambda s: str(s.get("phase", "")) in target,
        timeout_s=timeout_s,
        desc=f"phase in {sorted(target)}",
    )


# ---------------------------------------------------------------------------
# Strictly Read-Only Fighter Field Accessors
# ---------------------------------------------------------------------------


def fighter_id(fighter: dict[str, Any]) -> str:
    return str(fighter.get("id") or fighter.get("fighterId") or "")


def fighter_pos(fighter: dict[str, Any]) -> tuple[float, float, float]:
    pos = fighter.get("pos") or {}
    x = float(pos.get("x", 0.0))
    y = float(pos.get("y", 0.0))
    z = float(pos.get("z", 0.0))
    return (x, y, z)


def fighter_vel(fighter: dict[str, Any]) -> tuple[float, float, float]:
    vel = fighter.get("vel") or {}
    return (float(vel.get("x", 0.0)), float(vel.get("y", 0.0)), float(vel.get("z", 0.0)))


def fighter_stance(fighter: dict[str, Any]) -> str:
    if "manaStance" in fighter and fighter["manaStance"]:
        return str(fighter["manaStance"])
    if "stance" in fighter and fighter["stance"]:
        return str(fighter["stance"])
    if fighter.get("isUnleashed"):
        return "unleash"
    if fighter.get("isSuppressed"):
        return "conceal"
    return "normal"


def fighter_guard(fighter: dict[str, Any]) -> float:
    val = fighter.get("guard", fighter.get("barrier", 0.0))
    return float(val)


def fighter_mana(fighter: dict[str, Any]) -> float:
    return float(fighter.get("mana", 0.0))


def fighter_displayed_mana(fighter: dict[str, Any]) -> float:
    return float(fighter.get("displayedMana", fighter.get("mana", 0.0)))


def fighter_hp(fighter: dict[str, Any]) -> float:
    return float(fighter.get("hp", 0.0))


def fighter_is_finite(fighter: dict[str, Any]) -> bool:
    nums = [
        *fighter_pos(fighter),
        *fighter_vel(fighter),
        fighter_hp(fighter),
        fighter_mana(fighter),
        fighter_displayed_mana(fighter),
        fighter_guard(fighter),
    ]
    return all(math.isfinite(v) for v in nums)


def distance_xz(pos_a: tuple[float, float, float], pos_b: tuple[float, float, float]) -> float:
    return math.hypot(pos_a[0] - pos_b[0], pos_a[2] - pos_b[2])


def radius_xz(pos: tuple[float, float, float]) -> float:
    return math.hypot(pos[0], pos[2])


# ---------------------------------------------------------------------------
# Pillow Image & Canvas Metrics
# ---------------------------------------------------------------------------


def get_canvas_locator(page: Page) -> Any:
    tid = page.locator(f'[data-testid="{config.SELECTORS["game_canvas"]}"]')
    if tid.count() > 0:
        return tid.first
    return page.locator("canvas").first


def get_canvas_rect(page: Page) -> dict[str, float]:
    rect = get_canvas_locator(page).bounding_box()
    if rect is None:
        raise AssertionError("Canvas bounding_box() returned None")
    return rect


def capture_canvas_bytes(page: Page) -> bytes:
    """Capture PNG bytes from the WebGL canvas element (falls back to viewport if hidden)."""
    loc = get_canvas_locator(page)
    try:
        if loc.is_visible():
            return bytes(loc.screenshot(type="png"))
    except Exception:
        pass
    return bytes(page.screenshot(type="png"))


def image_stats(png_bytes: bytes) -> dict[str, float]:
    """Compute basic RGB image statistics using Pillow."""
    with Image.open(io.BytesIO(png_bytes)) as img:
        rgb = img.convert("RGB")
        w, h = rgb.size
        stat = ImageStat.Stat(rgb)
        mean_luma = sum(stat.mean) / 3.0
        stddev_rgb = sum(stat.stddev) / 3.0
        # Fast sample diversity metric on downscaled thumbnail.
        thumb = rgb.resize((64, 36))
        colors = thumb.getcolors(maxcolors=64 * 36) or []
        unique_colors = float(len(colors))
        return {
            "width": float(w),
            "height": float(h),
            "mean": mean_luma,
            "stddev": stddev_rgb,
            "unique_colors": unique_colors,
        }


def mean_pixel_delta(png_a: bytes, png_b: bytes) -> float:
    """Compute mean absolute per-channel RGB difference (0..255) between two PNGs."""
    with Image.open(io.BytesIO(png_a)) as ia, Image.open(io.BytesIO(png_b)) as ib:
        ra = ia.convert("RGB")
        rb = ib.convert("RGB")
        if ra.size != rb.size:
            rb = rb.resize(ra.size)
        diff = ImageChops.difference(ra, rb)
        stat = ImageStat.Stat(diff)
        return sum(stat.mean) / 3.0


def changed_pixel_ratio(png_a: bytes, png_b: bytes, threshold: int = 8) -> float:
    """Fraction of pixels where any RGB channel differs by >= threshold."""
    with Image.open(io.BytesIO(png_a)) as ia, Image.open(io.BytesIO(png_b)) as ib:
        ra = ia.convert("RGB")
        rb = ib.convert("RGB")
        if ra.size != rb.size:
            rb = rb.resize(ra.size)
        diff = ImageChops.difference(ra, rb)
        data = diff.getdata()
        total = len(data)
        if total == 0:
            return 0.0
        changed = sum(1 for r, g, b in data if r >= threshold or g >= threshold or b >= threshold)
        return changed / total


def assert_canvas_nonblank(
    page: Page,
    *,
    min_width: int = config.MIN_CANVAS_WIDTH,
    min_height: int = config.MIN_CANVAS_HEIGHT,
    min_stddev: float = config.MIN_STDDEV_NONBLANK,
) -> bytes:
    png = capture_canvas_bytes(page)
    stats = image_stats(png)
    if stats["width"] < min_width or stats["height"] < min_height:
        raise AssertionError(
            f"Canvas too small: {stats['width']:.0f}x{stats['height']:.0f} (expected >= {min_width}x{min_height})"
        )
    if stats["stddev"] < min_stddev:
        raise AssertionError(
            f"Canvas appears blank/flat: RGB stddev={stats['stddev']:.2f} < {min_stddev} "
            f"(mean={stats['mean']:.2f}, unique={stats['unique_colors']:.0f})"
        )
    return png


def save_screenshot(
    page: Page,
    screenshots_dir: Path,
    filename: str,
    *,
    ctx: RunContext | None = None,
) -> Path:
    screenshots_dir.mkdir(parents=True, exist_ok=True)
    out = screenshots_dir / filename
    page.screenshot(path=str(out), type="png")
    if ctx is not None:
        ctx.captured_screenshots.append(str(out))
    return out


# ---------------------------------------------------------------------------
# UI Selector & Interaction Helpers (Canonical testid + graceful fallbacks)
# ---------------------------------------------------------------------------


def is_visible_testid_or_text(
    page: Page,
    testid: str,
    fallback_patterns: Sequence[str] = (),
) -> bool:
    loc = page.locator(f'[data-testid="{testid}"]')
    if loc.count() > 0:
        try:
            if loc.first.is_visible():
                return True
        except Exception:
            pass
    for pat in fallback_patterns:
        fb = page.get_by_text(re.compile(pat, re.IGNORECASE))
        if fb.count() > 0:
            try:
                if fb.first.is_visible():
                    return True
            except Exception:
                pass
    return False


def click_testid_or_text(
    page: Page,
    testid: str,
    fallback_texts: Sequence[str] = (),
    *,
    timeout_ms: int = config.ACTION_TIMEOUT_MS,
) -> None:
    """Click element by canonical data-testid; fall back gracefully to role/text match."""
    tid_loc = page.locator(f'[data-testid="{testid}"]')
    if tid_loc.count() > 0 and tid_loc.first.is_visible():
        tid_loc.first.click(timeout=timeout_ms)
        return

    for text in fallback_texts:
        rx = re.compile(re.escape(text), re.IGNORECASE)
        for role in ("button", "tab", "radio"):
            rloc = page.get_by_role(role, name=rx)
            if rloc.count() > 0 and rloc.first.is_visible():
                rloc.first.click(timeout=timeout_ms)
                return
        tloc = page.get_by_text(rx)
        if tloc.count() > 0 and tloc.first.is_visible():
            tloc.first.click(timeout=timeout_ms)
            return

    # Final attempt with explicit wait on canonical testid for clear error reporting.
    tid_loc.first.click(timeout=timeout_ms)


def focus_game_canvas(page: Page) -> None:
    """Ensure keyboard focus is on the game canvas / document body (not a button)."""
    try:
        page.evaluate(
            "() => { if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur(); }"
        )
    except Exception:
        pass


def hold_key_frames(page: Page, code: str, frames: int = 8) -> None:
    """Hold a key down for `frames` animation frames, then release cleanly."""
    page.keyboard.down(code)
    try:
        wait_for_frames(page, frames)
    finally:
        page.keyboard.up(code)


def hold_key_ms(page: Page, code: str, duration_ms: int) -> None:
    """Hold a key down for `duration_ms` wall time (e.g., 450ms for Unleash)."""
    page.keyboard.down(code)
    try:
        page.wait_for_timeout(duration_ms)
        wait_for_frames(page, 2)
    finally:
        page.keyboard.up(code)


def hold_keys_simultaneous(page: Page, codes: Sequence[str], duration_ms: int = 500) -> None:
    """Hold multiple keys at once (e.g. Local 2P simultaneous inputs)."""
    pressed: list[str] = []
    try:
        for code in codes:
            page.keyboard.down(code)
            pressed.append(code)
        page.wait_for_timeout(duration_ms)
        wait_for_frames(page, 3)
    finally:
        for code in reversed(pressed):
            page.keyboard.up(code)


def tap_key(page: Page, code: str, frames: int = 3) -> None:
    """Short press/release synced to animation frames."""
    hold_key_frames(page, code, frames=frames)


def check_no_scrollbars(page: Page) -> dict[str, int]:
    """Assert document does not overflow horizontally or vertically."""
    metrics = page.evaluate(
        """() => ({
            innerW: window.innerWidth,
            innerH: window.innerHeight,
            scrollW: document.documentElement.scrollWidth,
            scrollH: document.documentElement.scrollHeight,
            scrollX: Math.round(window.scrollX),
            scrollY: Math.round(window.scrollY),
        })"""
    )
    if metrics["scrollW"] > metrics["innerW"] + 2 or metrics["scrollH"] > metrics["innerH"] + 2:
        raise AssertionError(
            f"Viewport overflow detected: scroll={metrics['scrollW']}x{metrics['scrollH']} "
            f"> inner={metrics['innerW']}x{metrics['innerH']}"
        )
    return {k: int(v) for k, v in metrics.items()}


# ---------------------------------------------------------------------------
# Reusable High-Level Navigation Flows
# ---------------------------------------------------------------------------


def open_select_for_mode(page: Page, mode: str) -> None:
    """Navigate from Title (or switch tab on Select) to the given MatchMode."""
    mode_btn_map = {
        "arcade": ("btn_mode_arcade", ("Arcade", "Journey")),
        "vs_cpu": ("btn_mode_vs_cpu", ("VS CPU", "Versus CPU", "Versus")),
        "local_2p": ("btn_mode_local_2p", ("Local 2P", "2P Versus", "2P")),
        "practice": ("btn_mode_practice", ("Practice", "Training")),
    }
    snap = get_snapshot(page)
    if snap.get("phase") == "TITLE":
        sel_key, fallbacks = mode_btn_map[mode]
        click_testid_or_text(page, config.SELECTORS[sel_key], fallbacks)
        wait_for_phase(page, "SELECT", timeout_s=8.0)
        wait_for_frames(page, 2)
    else:
        tab_key = f"mode_tab_{mode}"
        _, fallbacks = mode_btn_map[mode]
        click_testid_or_text(page, config.SELECTORS[tab_key], fallbacks)
        wait_for_frames(page, 2)


def select_fighter(page: Page, fid: str, slot: int = 0) -> None:
    """Select a fighter card for P1 (slot=0) or P2/rival (slot=1)."""
    label = config.FIGHTER_LABELS[fid]
    if slot == 1:
        p2_tid = config.SELECTORS[f"p2_fighter_card_{fid}"]
        if page.locator(f'[data-testid="{p2_tid}"]').count() > 0:
            page.locator(f'[data-testid="{p2_tid}"]').first.click()
            wait_for_frames(page, 1)
            return
        slot_tid = config.SELECTORS["select_slot_p2"]
        if page.locator(f'[data-testid="{slot_tid}"]').count() > 0:
            page.locator(f'[data-testid="{slot_tid}"]').first.click()
            wait_for_frames(page, 1)
    else:
        slot_tid = config.SELECTORS["select_slot_p1"]
        if page.locator(f'[data-testid="{slot_tid}"]').count() > 0:
            page.locator(f'[data-testid="{slot_tid}"]').first.click()
            wait_for_frames(page, 1)

    click_testid_or_text(page, config.SELECTORS[f"fighter_card_{fid}"], (label, fid))
    wait_for_frames(page, 1)


def select_arena(page: Page, arena_id: str) -> None:
    label = config.ARENA_LABELS[arena_id]
    click_testid_or_text(page, config.SELECTORS[f"arena_card_{arena_id}"], (label, arena_id))
    wait_for_frames(page, 1)


def select_difficulty(page: Page, difficulty: str) -> None:
    click_testid_or_text(
        page,
        config.SELECTORS[f"difficulty_{difficulty}"],
        (difficulty.capitalize(), difficulty),
    )
    wait_for_frames(page, 1)


def start_match(page: Page, *, wait_fighting: bool = True, timeout_s: float = 12.0) -> dict[str, Any]:
    """Click Start Match and wait until INTRO/FIGHTING (default: FIGHTING)."""
    click_testid_or_text(
        page,
        config.SELECTORS["btn_start_match"],
        ("Start Duel", "Start Match", "Begin", "Fight", "Play"),
    )
    target = "FIGHTING" if wait_fighting else ("INTRO", "FIGHTING")
    snap = wait_for_phase(page, target, timeout_s=timeout_s)
    focus_game_canvas(page)
    wait_for_frames(page, 2)
    return snap


def launch_match(
    page: Page,
    base_url: str,
    *,
    mode: str = "vs_cpu",
    p1: str = "frieren",
    p2: str | None = "aura",
    arena: str | None = "sanctuary",
    difficulty: str | None = None,
    wait_fighting: bool = True,
) -> dict[str, Any]:
    """Fresh boot from Title -> Select -> Match start."""
    open_game(page, base_url, expect_telemetry=True, wait_frames=4)
    open_select_for_mode(page, mode)
    select_fighter(page, p1, slot=0)
    if p2 is not None and mode != "arcade":
        select_fighter(page, p2, slot=1)
    if arena is not None and mode != "arcade":
        select_arena(page, arena)
    if difficulty is not None and mode in ("vs_cpu", "arcade"):
        select_difficulty(page, difficulty)
    return start_match(page, wait_fighting=wait_fighting)
