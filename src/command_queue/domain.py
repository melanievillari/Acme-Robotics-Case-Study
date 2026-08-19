"""Core domain model for the deterministic command-queue prototype.

This module is intentionally free of any timing or simulation concern. It
describes *what* an override command is, the lifecycle states it can move
through, and the rule that decides which of several competing overrides wins.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import List, Optional, Tuple


class CommandState(str, Enum):
    """Lifecycle states for a single override command.

    The states mirror the "command lifecycle" the PRD asks operators to be able
    to see at a glance, plus the terminal outcomes needed to reason about
    contention.
    """

    RECEIVED = "received"
    QUEUED = "queued"
    ACCEPTED = "accepted"
    EXECUTING = "executing"
    APPLIED = "applied"
    SUPERSEDED = "superseded"
    REJECTED = "rejected"
    FAILED = "failed"


# Allowed forward transitions of the lifecycle state machine. Anything not
# listed here is illegal and raises :class:`IllegalTransition`.
_ALLOWED_TRANSITIONS = {
    CommandState.RECEIVED: {CommandState.QUEUED, CommandState.REJECTED},
    CommandState.QUEUED: {
        CommandState.ACCEPTED,
        CommandState.SUPERSEDED,
        CommandState.REJECTED,
    },
    CommandState.ACCEPTED: {
        CommandState.EXECUTING,
        CommandState.SUPERSEDED,
        CommandState.REJECTED,
    },
    CommandState.EXECUTING: {CommandState.APPLIED, CommandState.FAILED},
    CommandState.APPLIED: set(),
    CommandState.SUPERSEDED: set(),
    CommandState.REJECTED: set(),
    CommandState.FAILED: set(),
}

#: States from which a command can no longer move.
TERMINAL_STATES = frozenset(
    {
        CommandState.APPLIED,
        CommandState.SUPERSEDED,
        CommandState.REJECTED,
        CommandState.FAILED,
    }
)


class IllegalTransition(Exception):
    """Raised when code attempts a lifecycle transition the machine forbids."""


@dataclass(frozen=True)
class OverrideCommand:
    """An operator's request to change a single robot's route target.

    ``issued_at`` is the *logical* time (in seconds) at which the operator
    issued the command. It is the primary ordering key, which is what makes
    conflict resolution converge to the same result no matter what order the
    server happens to receive competing commands in.
    """

    command_id: str
    robot_id: str
    operator_id: str
    target: str
    issued_at: float

    @property
    def resolution_key(self) -> Tuple[float, str, str]:
        """Total order used for last-writer-wins resolution.

        A larger key wins. Ties on ``issued_at`` are broken by operator then
        command id so that two *distinct* commands can never compare equal;
        this keeps the winner well-defined and reproducible.
        """

        return (self.issued_at, self.operator_id, self.command_id)


@dataclass
class CommandRecord:
    """Mutable server-side bookkeeping for one :class:`OverrideCommand`."""

    command: OverrideCommand
    state: CommandState = CommandState.RECEIVED
    server_seq: Optional[int] = None
    reason: Optional[str] = None
    eta_seconds: Optional[float] = None
    warnings: List[str] = field(default_factory=list)

    def transition(self, new_state: CommandState, reason: Optional[str] = None) -> None:
        """Move to ``new_state`` if the transition is allowed.

        Raises :class:`IllegalTransition` otherwise, which guarantees the record
        can never end up in a nonsensical state (e.g. applied then rejected).
        """

        if new_state not in _ALLOWED_TRANSITIONS[self.state]:
            raise IllegalTransition(
                f"illegal transition {self.state.value} -> {new_state.value}"
            )
        self.state = new_state
        if reason is not None:
            self.reason = reason

    @property
    def is_terminal(self) -> bool:
        return self.state in TERMINAL_STATES
