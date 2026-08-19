# Acme-Robotics-Case-Study

Prototype for the PRD **"Command queue latency spikes during shift changes
(safety-adjacent)"**. It demonstrates deterministic handling of concurrent
operator route-overrides during shift-change contention, a clear command
lifecycle, and a safety-adjacent guardrail for contradictory overrides.

> ⚠️ **Prototype only.** This is a self-contained simulation and reference
> engine, not a production service. It intentionally does not talk to a real
> robot fleet or backend.

## What it shows

The PRD reports that, during shift-change windows, concurrent operator overrides
cause 4–8s command latency, ambiguous "queued vs failed" state, and incidents of
the same robot being rerouted in opposite directions. This prototype implements
the proposed direction:

1. **Deterministic resolution** — concurrent overrides for a robot are resolved
   with a *last-writer-wins* rule keyed on `(issued_at, operator_id,
   command_id)`. The final route is a function of the *set* of commands, not the
   order they arrive in.
2. **Clear command lifecycle** — every command moves through an explicit state
   machine: `received → queued → accepted → executing → applied`, or
   `superseded` / `rejected` / `failed` with a reason. Queued commands expose an
   estimated time-to-apply.
3. **Safety-adjacent guardrail** — contradictory overrides (same robot,
   different operators, different targets, within a short window) raise a
   warning by default, or are held for confirmation in `require_confirmation`
   mode.

## Layout

```
src/command_queue/       # the reference engine (time-agnostic)
  domain.py              #   commands, lifecycle state machine, ordering rule
  guardrails.py          #   contradictory-override detection
  dispatcher.py          #   ingestion, LWW resolution, commit
simulation/              # shift-change contention simulation + metrics
  shift_change_sim.py
tests/                   # unit + scenario tests
```

## Running it

```bash
# unit + scenario tests
pytest

# type check
python -m mypy

# reproduce the shift-change simulation report
PYTHONPATH=src python -m simulation.shift_change_sim --seed 7
```

Example simulation output:

```
design                         p95 ack   p95 apply   max ack  deterministic  warnings
-----------------------------------------------------------------------------------------------
naive (single FIFO worker)      6.494s      6.494s    6.781s          False         0
deterministic dispatcher        0.005s      0.200s    0.005s           True        38

SLO targets (PRD assumption): ack < 1.000s, apply < 2.000s
```

The naive single-worker design reproduces the reported multi-second latency
spike and is order-dependent (`deterministic = False`). The deterministic
dispatcher stays well inside the assumed SLOs (ack < 1s, apply < 2s) and always
produces the same final routes regardless of arrival order.
