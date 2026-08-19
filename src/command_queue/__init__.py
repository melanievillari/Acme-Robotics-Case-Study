"""Deterministic command-queue prototype for safety-adjacent override handling.

This package demonstrates the "Proposed direction" of the PRD *Command queue
latency spikes during shift changes*:

* deterministic resolution of concurrent operator route-overrides,
* a clear command lifecycle (received -> queued -> accepted -> executing ->
  applied, plus superseded / rejected / failed with a reason), and
* a safety-adjacent guardrail that flags contradictory overrides.

The core engine is deliberately time-agnostic; latency behaviour is explored in
the :mod:`simulation` package.
"""

from .domain import (
    CommandRecord,
    CommandState,
    IllegalTransition,
    OverrideCommand,
    TERMINAL_STATES,
)
from .dispatcher import CommandDispatcher
from .guardrails import ConflictDetector, ConflictWarning

__all__ = [
    "CommandDispatcher",
    "CommandRecord",
    "CommandState",
    "ConflictDetector",
    "ConflictWarning",
    "IllegalTransition",
    "OverrideCommand",
    "TERMINAL_STATES",
]
