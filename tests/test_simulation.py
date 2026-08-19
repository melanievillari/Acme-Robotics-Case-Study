"""Tests for the shift-change simulation and its SLO claims."""

from simulation.shift_change_sim import (
    DEFAULT_SERVICE_SECONDS,
    _percentile,
    run_simulation,
)


def test_percentile_nearest_rank():
    assert _percentile([], 95) == 0.0
    assert _percentile([1.0], 95) == 1.0
    assert _percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95) == 10


def test_naive_design_reproduces_latency_spike():
    report = run_simulation(seed=7)
    # The reported failure mode: multi-second command latency under contention.
    assert report.naive.p95_ack_seconds >= 4.0


def test_deterministic_design_meets_slo_targets():
    report = run_simulation(seed=7)
    assert report.deterministic.p95_ack_seconds < 1.0
    assert report.deterministic.p95_apply_seconds < 2.0
    assert report.deterministic.p95_apply_seconds == DEFAULT_SERVICE_SECONDS


def test_deterministic_design_is_order_independent():
    report = run_simulation(seed=7)
    assert report.deterministic.deterministic is True


def test_naive_design_can_diverge_on_arrival_order():
    """The naive worker's outcome depends on arrival order for this scenario."""

    report = run_simulation(seed=7)
    assert report.naive.deterministic is False


def test_contention_produces_conflict_warnings():
    report = run_simulation(seed=7)
    assert report.deterministic.conflict_warnings > 0


def test_deterministic_beats_naive_on_ack_latency():
    report = run_simulation(seed=7)
    assert report.deterministic.p95_ack_seconds < report.naive.p95_ack_seconds
