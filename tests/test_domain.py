"""Tests for the lifecycle state machine and ordering rule."""

import pytest

from command_queue.domain import (
    CommandState,
    IllegalTransition,
    OverrideCommand,
    CommandRecord,
    TERMINAL_STATES,
)


def _cmd(**kwargs) -> OverrideCommand:
    base = dict(
        command_id="c1",
        robot_id="robot-1",
        operator_id="op-1",
        target="DOCK_A",
        issued_at=1.0,
    )
    base.update(kwargs)
    return OverrideCommand(**base)


def test_resolution_key_orders_by_time_then_operator_then_id():
    earlier = _cmd(command_id="a", issued_at=1.0)
    later = _cmd(command_id="b", issued_at=2.0)
    assert later.resolution_key > earlier.resolution_key

    # Ties on issued_at fall back to operator then command id, never equal.
    x = _cmd(command_id="a", operator_id="op-1", issued_at=1.0)
    y = _cmd(command_id="b", operator_id="op-1", issued_at=1.0)
    assert x.resolution_key != y.resolution_key
    assert y.resolution_key > x.resolution_key


def test_valid_lifecycle_path():
    record = CommandRecord(command=_cmd())
    for state in (
        CommandState.QUEUED,
        CommandState.ACCEPTED,
        CommandState.EXECUTING,
        CommandState.APPLIED,
    ):
        record.transition(state)
    assert record.state is CommandState.APPLIED
    assert record.is_terminal


def test_illegal_transition_is_rejected():
    record = CommandRecord(command=_cmd())
    with pytest.raises(IllegalTransition):
        record.transition(CommandState.APPLIED)  # cannot skip straight to applied


def test_terminal_states_cannot_move():
    for terminal in TERMINAL_STATES:
        record = CommandRecord(command=_cmd(), state=terminal)
        with pytest.raises(IllegalTransition):
            record.transition(CommandState.QUEUED)


def test_transition_records_reason():
    record = CommandRecord(command=_cmd())
    record.transition(CommandState.REJECTED, reason="nope")
    assert record.reason == "nope"
