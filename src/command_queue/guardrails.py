"""Safety-adjacent guardrail: detect contradictory concurrent overrides.

The PRD reports incidents of "rerouting the same robot in opposite directions
during override contention". This module spots that pattern so the dispatcher
can either warn (default) or require explicit confirmation.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional

from .domain import OverrideCommand


@dataclass(frozen=True)
class ConflictWarning:
    """Emitted when two operators contradict each other on the same robot."""

    robot_id: str
    incoming: OverrideCommand
    conflicting: OverrideCommand
    message: str


class ConflictDetector:
    """Flag contradictory overrides for the same robot within a short window.

    A pair of commands is *contradictory* when they hit the same robot, come
    from **different** operators, request **different** targets, and were issued
    within ``window_seconds`` of one another. Two commands asking for the *same*
    target reinforce each other and are never flagged.
    """

    def __init__(self, window_seconds: float = 2.0) -> None:
        self.window_seconds = window_seconds
        self._recent: Dict[str, List[OverrideCommand]] = {}

    def check(self, cmd: OverrideCommand) -> Optional[ConflictWarning]:
        """Register ``cmd`` and return a warning if it contradicts a recent one."""

        recent = self._recent.setdefault(cmd.robot_id, [])
        # Keep only commands still inside the window relative to this one.
        recent[:] = [
            c for c in recent if abs(cmd.issued_at - c.issued_at) <= self.window_seconds
        ]

        warning: Optional[ConflictWarning] = None
        for other in recent:
            if other.operator_id != cmd.operator_id and other.target != cmd.target:
                warning = ConflictWarning(
                    robot_id=cmd.robot_id,
                    incoming=cmd,
                    conflicting=other,
                    message=(
                        f"Contradictory override for {cmd.robot_id}: "
                        f"{cmd.operator_id}->{cmd.target} conflicts with "
                        f"{other.operator_id}->{other.target} "
                        f"(within {self.window_seconds:g}s)"
                    ),
                )
                break

        recent.append(cmd)
        return warning
