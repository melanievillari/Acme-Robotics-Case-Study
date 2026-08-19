"""Shift-change contention simulation.

Reproduces the reported failure mode -- concurrent operator overrides during a
shift-change window -- and compares two designs:

* **naive**: a single global FIFO worker that only acknowledges a command once
  it has been fully processed, with no deterministic conflict resolution;
* **deterministic**: the :class:`~command_queue.dispatcher.CommandDispatcher`,
  which acknowledges on ingestion and collapses per-robot contention to a
  single last-writer-wins winner.

The module is import-safe (used by the tests) and also runnable as a script to
print a human-readable report.
"""

from __future__ import annotations

import argparse
import random
from dataclasses import dataclass
from typing import Dict, List, Tuple

from command_queue import CommandDispatcher, OverrideCommand

# Scenario / timing defaults, chosen so the naive design reproduces the
# reported 4-8s latency spikes while the deterministic design stays well inside
# the PRD's assumed SLOs (ack < 1s, apply < 2s).
DEFAULT_ROBOTS = 12
DEFAULT_OPERATORS = 6
DEFAULT_COMMANDS = 48
DEFAULT_WINDOW_SECONDS = 3.0
DEFAULT_SERVICE_SECONDS = 0.2
DEFAULT_INGESTION_SECONDS = 0.005
DEFAULT_TARGETS = ("DOCK_A", "DOCK_B", "BAY_1", "BAY_2", "CHARGER", "HOLD")


@dataclass(frozen=True)
class ProcessorMetrics:
    """Latency and correctness metrics for one design."""

    name: str
    p95_ack_seconds: float
    p95_apply_seconds: float
    max_ack_seconds: float
    deterministic: bool
    conflict_warnings: int


@dataclass(frozen=True)
class SimulationReport:
    naive: ProcessorMetrics
    deterministic: ProcessorMetrics
    n_commands: int
    n_robots: int


def _percentile(values: List[float], pct: float) -> float:
    """Nearest-rank percentile; returns 0.0 for an empty input."""

    if not values:
        return 0.0
    ordered = sorted(values)
    rank = max(1, int(round(pct / 100.0 * len(ordered))))
    return ordered[min(rank, len(ordered)) - 1]


def generate_commands(
    *,
    seed: int = 7,
    n_robots: int = DEFAULT_ROBOTS,
    n_operators: int = DEFAULT_OPERATORS,
    n_commands: int = DEFAULT_COMMANDS,
    window_seconds: float = DEFAULT_WINDOW_SECONDS,
    targets: Tuple[str, ...] = DEFAULT_TARGETS,
) -> List[OverrideCommand]:
    """Generate a burst of overrides concentrated on a few "hot" robots.

    Biasing traffic toward a small subset of robots is what creates the
    contention (and therefore the conflicting overrides) the PRD describes.
    """

    rng = random.Random(seed)
    hot_robots = [f"robot-{i}" for i in range(max(1, n_robots // 3))]
    all_robots = [f"robot-{i}" for i in range(n_robots)]
    operators = [f"op-{i}" for i in range(n_operators)]

    commands: List[OverrideCommand] = []
    for i in range(n_commands):
        # 70% of traffic hits the hot robots to force contention.
        robot = rng.choice(hot_robots if rng.random() < 0.7 else all_robots)
        commands.append(
            OverrideCommand(
                command_id=f"cmd-{i}",
                robot_id=robot,
                operator_id=rng.choice(operators),
                target=rng.choice(targets),
                issued_at=round(rng.uniform(0.0, window_seconds), 4),
            )
        )
    return commands


def _naive_run(
    commands: List[OverrideCommand],
) -> Tuple[Dict[str, str], List[float], List[float]]:
    """Model the naive single-worker FIFO design.

    Commands are processed **in the order given** (their arrival order) on one
    server. A command is only acknowledged when it finishes processing, and
    whichever command finishes last wins the robot's route -- so the final
    outcome depends on arrival order, not on when the operator issued it.
    """

    server_free = 0.0
    ack_latencies: List[float] = []
    apply_latencies: List[float] = []
    routes: Dict[str, str] = {}

    for cmd in commands:
        start = max(cmd.issued_at, server_free)
        finish = start + DEFAULT_SERVICE_SECONDS
        server_free = finish
        latency = finish - cmd.issued_at
        ack_latencies.append(latency)
        apply_latencies.append(latency)
        routes[cmd.robot_id] = cmd.target  # last processed wins

    return routes, ack_latencies, apply_latencies


def _deterministic_run(
    commands: List[OverrideCommand],
) -> Tuple[Dict[str, str], List[float], List[float], int]:
    """Model the deterministic dispatcher's timing and outcome.

    Ack happens on ingestion (a cheap, near-constant cost). Apply runs on an
    independent per-robot worker, and superseded commands cost no apply time,
    so per-robot work collapses to the single winning command.
    """

    dispatcher = CommandDispatcher()
    for cmd in commands:
        dispatcher.submit(cmd)

    # Ack latency: a fast ingestion server shared across all commands.
    ingestion_free = 0.0
    ack_latencies: List[float] = []
    for cmd in commands:
        start = max(cmd.issued_at, ingestion_free)
        finish = start + DEFAULT_INGESTION_SECONDS
        ingestion_free = finish
        ack_latencies.append(finish - cmd.issued_at)

    # Apply latency: only the winner per robot is executed, on its own worker.
    apply_latencies: List[float] = []
    routes: Dict[str, str] = {}
    for robot_id in {c.robot_id for c in commands}:
        winner = dispatcher.winner_of(robot_id)
        if winner is None:
            continue
        routes[robot_id] = winner.command.target
        apply_latencies.append(DEFAULT_SERVICE_SECONDS)

    return routes, ack_latencies, apply_latencies, len(dispatcher.warnings)


def _is_order_independent(commands, router, seed: int, trials: int = 8) -> bool:
    """True if several shuffled arrival orders all yield the same final routes."""

    rng = random.Random(seed)
    results = []
    for _ in range(trials):
        shuffled = list(commands)
        rng.shuffle(shuffled)
        results.append(router(shuffled))
    return all(r == results[0] for r in results)


def run_simulation(seed: int = 7, **kwargs) -> SimulationReport:
    """Run both designs over one generated scenario and return the metrics."""

    commands = generate_commands(seed=seed, **kwargs)
    # Headline metrics use the "well-behaved" case where arrival order matches
    # issue order; the determinism checks below probe arrival-order sensitivity.
    canonical = sorted(commands, key=lambda c: c.issued_at)

    _, naive_ack, naive_apply = _naive_run(canonical)
    _, det_ack, det_apply, warnings = _deterministic_run(canonical)

    naive_deterministic = _is_order_independent(
        commands, lambda cs: _naive_run(cs)[0], seed
    )
    det_deterministic = _is_order_independent(
        commands, lambda cs: _deterministic_run(cs)[0], seed
    )

    n_robots = len({c.robot_id for c in commands})
    return SimulationReport(
        naive=ProcessorMetrics(
            name="naive (single FIFO worker)",
            p95_ack_seconds=_percentile(naive_ack, 95),
            p95_apply_seconds=_percentile(naive_apply, 95),
            max_ack_seconds=max(naive_ack) if naive_ack else 0.0,
            deterministic=naive_deterministic,
            conflict_warnings=0,
        ),
        deterministic=ProcessorMetrics(
            name="deterministic dispatcher",
            p95_ack_seconds=_percentile(det_ack, 95),
            p95_apply_seconds=_percentile(det_apply, 95),
            max_ack_seconds=max(det_ack) if det_ack else 0.0,
            deterministic=det_deterministic,
            conflict_warnings=warnings,
        ),
        n_commands=len(commands),
        n_robots=n_robots,
    )


def format_report(report: SimulationReport) -> str:
    lines = [
        "Shift-change command-queue simulation",
        "=" * 44,
        f"commands: {report.n_commands}   robots: {report.n_robots}",
        "",
        f"{'design':<28}{'p95 ack':>10}{'p95 apply':>12}"
        f"{'max ack':>10}{'deterministic':>15}{'warnings':>10}",
        "-" * 95,
    ]
    for m in (report.naive, report.deterministic):
        lines.append(
            f"{m.name:<28}{m.p95_ack_seconds:>9.3f}s{m.p95_apply_seconds:>11.3f}s"
            f"{m.max_ack_seconds:>9.3f}s{str(m.deterministic):>15}{m.conflict_warnings:>10}"
        )
    lines.extend(
        [
            "",
            "SLO targets (PRD assumption): ack < 1.000s, apply < 2.000s",
        ]
    )
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=7)
    args = parser.parse_args()
    print(format_report(run_simulation(seed=args.seed)))


if __name__ == "__main__":
    main()
