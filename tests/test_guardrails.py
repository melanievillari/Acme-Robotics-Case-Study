"""Tests for the contradictory-override guardrail."""

from command_queue import CommandDispatcher, OverrideCommand
from command_queue.guardrails import ConflictDetector
from command_queue.domain import CommandState


def test_detects_contradictory_override_within_window():
    detector = ConflictDetector(window_seconds=2.0)
    assert detector.check(OverrideCommand("a", "r1", "op-1", "DOCK_A", 1.0)) is None
    warning = detector.check(OverrideCommand("b", "r1", "op-2", "DOCK_B", 1.5))
    assert warning is not None
    assert warning.robot_id == "r1"
    assert "conflicts with" in warning.message


def test_same_target_is_not_a_conflict():
    detector = ConflictDetector(window_seconds=2.0)
    detector.check(OverrideCommand("a", "r1", "op-1", "DOCK_A", 1.0))
    assert detector.check(OverrideCommand("b", "r1", "op-2", "DOCK_A", 1.2)) is None


def test_same_operator_is_not_a_conflict():
    detector = ConflictDetector(window_seconds=2.0)
    detector.check(OverrideCommand("a", "r1", "op-1", "DOCK_A", 1.0))
    assert detector.check(OverrideCommand("b", "r1", "op-1", "DOCK_B", 1.2)) is None


def test_outside_window_is_not_a_conflict():
    detector = ConflictDetector(window_seconds=2.0)
    detector.check(OverrideCommand("a", "r1", "op-1", "DOCK_A", 1.0))
    assert detector.check(OverrideCommand("b", "r1", "op-2", "DOCK_B", 5.0)) is None


def test_default_mode_warns_but_still_applies():
    dispatcher = CommandDispatcher(require_confirmation=False)
    dispatcher.submit(OverrideCommand("a", "r1", "op-1", "DOCK_A", 1.0))
    winner = dispatcher.submit(OverrideCommand("b", "r1", "op-2", "DOCK_B", 1.5))
    dispatcher.commit_all()
    assert winner.state is CommandState.APPLIED
    assert dispatcher.route_of("r1") == "DOCK_B"
    assert len(dispatcher.warnings) == 1
    assert winner.warnings  # warning attached to the contending command


def test_require_confirmation_rejects_contending_command():
    dispatcher = CommandDispatcher(require_confirmation=True)
    dispatcher.submit(OverrideCommand("a", "r1", "op-1", "DOCK_A", 1.0))
    contender = dispatcher.submit(OverrideCommand("b", "r1", "op-2", "DOCK_B", 1.5))
    assert contender.state is CommandState.REJECTED
    assert "confirmation required" in contender.reason
    # The unconfirmed conflicting command must not change the route.
    assert dispatcher.route_of("r1") == "DOCK_A"
