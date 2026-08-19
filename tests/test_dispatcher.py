"""Tests for the deterministic dispatcher: ordering, idempotency, lifecycle."""

import random

from command_queue import CommandDispatcher, OverrideCommand
from command_queue.domain import CommandState


def make_commands():
    """Three overrides for the same robot from two operators."""

    return [
        OverrideCommand("c1", "robot-1", "op-1", "DOCK_A", issued_at=1.0),
        OverrideCommand("c2", "robot-1", "op-2", "DOCK_B", issued_at=1.5),
        OverrideCommand("c3", "robot-1", "op-1", "BAY_1", issued_at=2.0),
    ]


def test_final_route_is_last_writer_wins():
    dispatcher = CommandDispatcher()
    for cmd in make_commands():
        dispatcher.submit(cmd)
    # c3 has the greatest issued_at, so it wins.
    assert dispatcher.route_of("robot-1") == "BAY_1"
    assert dispatcher.winner_of("robot-1").command.command_id == "c3"


def test_resolution_is_order_independent():
    """Feeding the same commands in any order yields the same final route."""

    outcomes = set()
    commands = make_commands()
    for _ in range(20):
        shuffled = commands[:]
        random.shuffle(shuffled)
        dispatcher = CommandDispatcher()
        for cmd in shuffled:
            dispatcher.submit(cmd)
        outcomes.add(dispatcher.route_of("robot-1"))
    assert outcomes == {"BAY_1"}


def test_dominated_command_is_superseded():
    dispatcher = CommandDispatcher()
    records = {cmd.command_id: dispatcher.submit(cmd) for cmd in make_commands()}
    dispatcher.commit_all()
    assert records["c3"].state is CommandState.APPLIED
    assert records["c1"].state is CommandState.SUPERSEDED
    assert records["c2"].state is CommandState.SUPERSEDED


def test_stale_override_arriving_late_does_not_win():
    dispatcher = CommandDispatcher()
    # Winner arrives first, an older (stale) command arrives afterwards.
    dispatcher.submit(OverrideCommand("c-new", "robot-1", "op-1", "BAY_1", 2.0))
    stale = dispatcher.submit(OverrideCommand("c-old", "robot-1", "op-2", "DOCK_A", 1.0))
    assert dispatcher.route_of("robot-1") == "BAY_1"
    assert stale.state is CommandState.SUPERSEDED


def test_submit_is_idempotent():
    dispatcher = CommandDispatcher()
    cmd = OverrideCommand("c1", "robot-1", "op-1", "DOCK_A", 1.0)
    first = dispatcher.submit(cmd)
    second = dispatcher.submit(cmd)
    assert first is second
    assert len(dispatcher.audit_log()) == 1
    assert dispatcher.route_of("robot-1") == "DOCK_A"


def test_accepted_command_exposes_eta_and_seq():
    dispatcher = CommandDispatcher(service_estimate_seconds=0.2)
    record = dispatcher.submit(OverrideCommand("c1", "robot-1", "op-1", "DOCK_A", 1.0))
    assert record.eta_seconds == 0.2
    assert record.server_seq == 1


def test_independent_robots_do_not_interfere():
    dispatcher = CommandDispatcher()
    dispatcher.submit(OverrideCommand("a", "robot-1", "op-1", "DOCK_A", 1.0))
    dispatcher.submit(OverrideCommand("b", "robot-2", "op-2", "BAY_2", 1.0))
    assert dispatcher.route_of("robot-1") == "DOCK_A"
    assert dispatcher.route_of("robot-2") == "BAY_2"
