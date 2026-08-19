"""Deterministic command dispatcher.

The dispatcher is the *source of truth* for override handling. It:

* assigns a monotonic server sequence number to every command (used for the
  audit log and ack ordering, **not** for conflict resolution),
* resolves concurrent overrides per robot with a last-writer-wins rule keyed on
  :attr:`OverrideCommand.resolution_key`, which is convergent and idempotent,
* collapses a robot's contention window to a single *leading candidate*, marking
  the overtaken commands ``SUPERSEDED`` before they ever reach the robot, and
* commits (applies) only that winning candidate, and
* runs the conflict guardrail, attaching a warning (default) or rejecting the
  contending command when ``require_confirmation`` is enabled.

It is deliberately time-agnostic: latency behaviour is modelled by the
:mod:`simulation` package, not here.
"""

from __future__ import annotations

from typing import Dict, List, Optional

from .domain import CommandRecord, CommandState, OverrideCommand
from .guardrails import ConflictDetector, ConflictWarning


class CommandDispatcher:
    """Ingest override commands and keep a deterministic final route per robot."""

    def __init__(
        self,
        conflict_window_seconds: float = 2.0,
        require_confirmation: bool = False,
        service_estimate_seconds: float = 0.2,
    ) -> None:
        self._detector = ConflictDetector(window_seconds=conflict_window_seconds)
        self._require_confirmation = require_confirmation
        self._service_estimate = service_estimate_seconds

        self._records: Dict[str, CommandRecord] = {}
        self._winner: Dict[str, CommandRecord] = {}
        self._route: Dict[str, str] = {}
        self._warnings: List[ConflictWarning] = []
        self._seq = 0

    # -- public API ---------------------------------------------------------

    def submit(self, cmd: OverrideCommand) -> CommandRecord:
        """Ingest ``cmd`` and return its (possibly updated) record.

        Idempotent: submitting a command whose ``command_id`` was already seen
        returns the existing record without changing any robot's route.
        """

        existing = self._records.get(cmd.command_id)
        if existing is not None:
            return existing

        record = CommandRecord(command=cmd)
        self._records[cmd.command_id] = record

        self._seq += 1
        record.server_seq = self._seq

        # Immediate acknowledgement: the command is durably queued the moment it
        # is received, so the operator never has to guess "queued vs failed".
        record.transition(CommandState.QUEUED)
        record.eta_seconds = self._estimate_eta(cmd.robot_id)

        warning = self._detector.check(cmd)
        if warning is not None:
            record.warnings.append(warning.message)
            self._warnings.append(warning)
            if self._require_confirmation:
                record.transition(
                    CommandState.REJECTED,
                    reason="contradictory override: operator confirmation required",
                )
                return record

        record.transition(CommandState.ACCEPTED)
        self._register_candidate(record)
        return record

    def commit(self, robot_id: str) -> Optional[CommandRecord]:
        """Apply the winning candidate for ``robot_id`` and return it.

        Models "end of the contention window": the single surviving candidate is
        executed and applied. Idempotent -- committing again is a no-op.
        """

        record = self._winner.get(robot_id)
        if record is None:
            return None
        if record.state is CommandState.ACCEPTED:
            record.transition(CommandState.EXECUTING)
            record.transition(CommandState.APPLIED)
        return record

    def commit_all(self) -> None:
        """Commit the winning candidate for every robot seen so far."""

        for robot_id in list(self._winner):
            self.commit(robot_id)

    def route_of(self, robot_id: str) -> Optional[str]:
        """Return the current authoritative route target for ``robot_id``.

        This reflects the leading candidate as soon as it is accepted, so an
        operator sees the projected final route without waiting for commit.
        """

        return self._route.get(robot_id)

    def winner_of(self, robot_id: str) -> Optional[CommandRecord]:
        """Return the record currently determining ``robot_id``'s route."""

        return self._winner.get(robot_id)

    def record_for(self, command_id: str) -> Optional[CommandRecord]:
        return self._records.get(command_id)

    @property
    def warnings(self) -> List[ConflictWarning]:
        return list(self._warnings)

    def audit_log(self) -> List[CommandRecord]:
        """All records in the order the server accepted them."""

        return sorted(
            self._records.values(),
            key=lambda r: r.server_seq if r.server_seq is not None else 0,
        )

    # -- internals ----------------------------------------------------------

    def _register_candidate(self, record: CommandRecord) -> None:
        """Track the leading (winning) candidate for a robot via last-writer-wins.

        Because the leading key only ever moves *up*, the projected route is a
        function of the *set* of commands, not the order they arrived in. Any
        candidate that is overtaken before being committed is superseded, so the
        robot only ever executes the single surviving winner.
        """

        cmd = record.command
        current = self._winner.get(cmd.robot_id)

        if current is None or cmd.resolution_key > current.command.resolution_key:
            if current is not None and current.state is CommandState.ACCEPTED:
                current.transition(
                    CommandState.SUPERSEDED,
                    reason="dominated by a newer override (last-writer-wins)",
                )
            self._winner[cmd.robot_id] = record
            self._route[cmd.robot_id] = cmd.target
        else:
            record.transition(
                CommandState.SUPERSEDED,
                reason="dominated by a newer override (last-writer-wins)",
            )

    def _estimate_eta(self, robot_id: str) -> float:
        """Rough time-to-apply estimate surfaced to the operator when queued.

        The per-robot queue collapses to a single winning command, so the
        estimate is the base service time rather than a function of global load.
        """

        return self._service_estimate
