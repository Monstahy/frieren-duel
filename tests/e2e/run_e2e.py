#!/usr/bin/env python3
"""Standalone stdlib E2E test runner for Frieren — 3D Magic Duel.

Uses Python 3.12 + preinstalled Playwright 1.65.2 + Pillow 13.0.0 (NO pytest).
Automatically serves dist/ on an ephemeral localhost port when --url is omitted,
launches Chromium once per run with SwiftShader flags (isolating each test in a
fresh BrowserContext), prints a structured summary table, optionally emits JSON,
and exits 0 iff all selected tests pass.
"""

from __future__ import annotations

import argparse
import json
import signal
import sys
import time
import traceback
from contextlib import nullcontext
from pathlib import Path
from typing import Any, Callable

# Ensure sibling modules import cleanly regardless of caller CWD.
THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import config  # noqa: E402
import test_tier1_features  # noqa: E402
import test_tier2_boundaries  # noqa: E402
import test_tier3_combinations  # noqa: E402
import test_tier4_scenarios  # noqa: E402
from helpers import RunContext, StaticServer  # noqa: E402

TestEntry = tuple[str, int, str, Callable[[RunContext, Any], None]]


class TestTimeoutError(TimeoutError):
    """Raised when an individual E2E test exceeds --timeout seconds."""


def collect_tests(tier: str, name_filter: str | None) -> list[TestEntry]:
    all_tests: list[TestEntry] = [
        *test_tier1_features.TESTS,
        *test_tier2_boundaries.TESTS,
        *test_tier3_combinations.TESTS,
        *test_tier4_scenarios.TESTS,
    ]
    selected: list[TestEntry] = []
    for entry in all_tests:
        test_id, test_tier, _, _ = entry
        if tier != "all" and str(test_tier) != tier:
            continue
        if name_filter and name_filter.lower() not in test_id.lower():
            continue
        selected.append(entry)
    return selected


def _alarm_handler(signum: int, frame: Any) -> None:
    raise TestTimeoutError("Test exceeded configured per-test timeout")


def run_selected_tests(
    tests: list[TestEntry],
    *,
    base_url: str,
    screenshots_dir: Path,
    timeout_s: float,
    headless: bool,
) -> tuple[list[dict[str, Any]], list[str]]:
    from playwright.sync_api import sync_playwright

    ctx = RunContext(
        base_url=base_url,
        screenshots_dir=screenshots_dir,
        timeout_s=timeout_s,
        headless=headless,
    )
    results: list[dict[str, Any]] = []
    prev_handler = signal.getsignal(signal.SIGALRM)
    signal.signal(signal.SIGALRM, _alarm_handler)

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                headless=headless,
                args=list(config.SWIFTSHADER_ARGS),
            )
            try:
                for test_id, tier_num, desc, fn in tests:
                    t0 = time.monotonic()
                    status = "PASS"
                    error_msg = ""
                    tb_text = ""
                    try:
                        # Isolate WebGL-unavailable stub test in its own launch if ever needed;
                        # fresh BrowserContext already isolates add_init_script cleanly in Playwright.
                        signal.setitimer(signal.ITIMER_REAL, max(1.0, float(timeout_s)))
                        fn(ctx, browser)
                    except BaseException as exc:
                        if isinstance(exc, KeyboardInterrupt):
                            raise
                        status = "FAIL"
                        error_msg = f"{type(exc).__name__}: {exc}"
                        tb_text = traceback.format_exc()
                    finally:
                        signal.setitimer(signal.ITIMER_REAL, 0.0)
                    dur_s = round(time.monotonic() - t0, 2)
                    results.append(
                        {
                            "id": test_id,
                            "tier": tier_num,
                            "description": desc,
                            "status": status,
                            "duration_s": dur_s,
                            "error": error_msg,
                            "traceback": tb_text,
                        }
                    )
                    marker = "PASS" if status == "PASS" else "FAIL"
                    print(f"[{marker}] T{tier_num} {test_id} ({dur_s:.2f}s)")
                    if error_msg:
                        print(f"       -> {error_msg}")
            finally:
                browser.close()
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0.0)
        signal.signal(signal.SIGALRM, prev_handler)

    return results, ctx.captured_screenshots


def print_summary(results: list[dict[str, Any]], screenshots: list[str]) -> None:
    passed = sum(1 for r in results if r["status"] == "PASS")
    failed = len(results) - passed
    total_s = sum(float(r["duration_s"]) for r in results)

    print()
    print("=" * 78)
    print(f"{'TIER':<5} {'STATUS':<7} {'TIME':>7}  TEST ID")
    print("-" * 78)
    for r in results:
        print(f"T{r['tier']:<4} {r['status']:<7} {r['duration_s']:>6.2f}s  {r['id']}")
    print("-" * 78)
    print(f"TOTAL: {len(results)} | PASSED: {passed} | FAILED: {failed} | DURATION: {total_s:.2f}s")
    if screenshots:
        print(f"SCREENSHOTS ({len(screenshots)}): {', '.join(Path(p).name for p in screenshots)}")
    print("=" * 78)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run standalone Playwright E2E suite for Frieren — 3D Magic Duel."
    )
    parser.add_argument(
        "--url",
        default=None,
        help="Target URL of running app. If omitted, serves dist/ on an ephemeral localhost port.",
    )
    parser.add_argument(
        "--dist",
        type=Path,
        default=config.DEFAULT_DIST_DIR,
        help=f"Directory to serve when --url is omitted (default: {config.DEFAULT_DIST_DIR}).",
    )
    parser.add_argument(
        "--tier",
        choices=("1", "2", "3", "4", "all"),
        default="all",
        help="Run only tests from the specified tier (default: all).",
    )
    parser.add_argument(
        "--filter",
        dest="name_filter",
        default=None,
        help="Run only tests whose ID contains this substring (case-insensitive).",
    )
    parser.add_argument(
        "--list",
        action="store_true",
        help="List all selected test IDs and descriptions without launching Chromium.",
    )
    parser.add_argument(
        "--screenshots",
        type=Path,
        default=config.DEFAULT_SCREENSHOTS_DIR,
        help=f"Output directory for Tier 4 screenshots (default: {config.DEFAULT_SCREENSHOTS_DIR}).",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=config.DEFAULT_TEST_TIMEOUT_S,
        help=f"Per-test timeout in seconds (default: {config.DEFAULT_TEST_TIMEOUT_S}).",
    )
    parser.add_argument(
        "--json-out",
        type=Path,
        default=None,
        help="Optional path to write structured JSON report.",
    )
    parser.add_argument(
        "--headed",
        action="store_true",
        help="Run Chromium with a visible window instead of headless mode.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    tests = collect_tests(args.tier, args.name_filter)

    if args.list:
        print(f"Selected {len(tests)} E2E tests (tier={args.tier}):")
        for test_id, tier_num, desc, _ in tests:
            print(f"  [T{tier_num}] {test_id:<36} {desc}")
        return 0

    if not tests:
        print("ERROR: No tests matched the specified --tier / --filter criteria.", file=sys.stderr)
        return 2

    if args.url:
        server_cm: Any = nullcontext(None)
        base_url = args.url
    else:
        if not args.dist.is_dir():
            print(
                f"ERROR: dist directory not found at '{args.dist}'. "
                "Build the app (`npm run build`) or pass --url <url>.",
                file=sys.stderr,
            )
            return 2
        server_cm = StaticServer(args.dist)
        base_url = ""

    with server_cm as server:
        if server is not None:
            base_url = server.url
            print(f"Serving '{args.dist}' at {base_url}")
        else:
            print(f"Targeting external URL: {base_url}")

        results, screenshots = run_selected_tests(
            tests,
            base_url=base_url,
            screenshots_dir=args.screenshots,
            timeout_s=args.timeout,
            headless=not args.headed,
        )

    print_summary(results, screenshots)

    if args.json_out is not None:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "base_url": base_url,
            "tier": args.tier,
            "total": len(results),
            "passed": sum(1 for r in results if r["status"] == "PASS"),
            "failed": sum(1 for r in results if r["status"] != "PASS"),
            "screenshots": screenshots,
            "results": results,
        }
        args.json_out.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(f"JSON report written to {args.json_out}")

    return 0 if all(r["status"] == "PASS" for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())
