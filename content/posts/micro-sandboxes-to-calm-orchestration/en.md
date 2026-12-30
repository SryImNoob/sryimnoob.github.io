---
title: From 1.3 KB E-Ink Sandboxes to CALM Orchestration: A Cross-Scale Architecture Map for AFSM, Vouch, and the dessen Pattern
subtitle: Tiny embedded RISC-V sandboxes and distributed orchestration models look like opposite ends of systems engineering — until you see they solve the exact same boundary problem at two scales.
date: 2026-12-30
updated: 2026-12-30
series: Cross-Project Architecture
tags: [Architecture, AFSM, Vouch, Concurrency, Embedded]
summary: A 1.3 KB RISC-V sandbox for e-ink readers (Free-Ink/dessen) on one end, and FSM / Statechart / Petri Net / BSP / CALM orchestration on the other. Grounded in dessen's source code, AFSM v0.5, and Vouch S1/K1, this essay maps how all three fit together without overlapping.
---

I recently stumbled onto [Free-Ink/dessen](https://github.com/Free-Ink/dessen) and immediately fell in love with its design: a **1.3 KB sandboxed RISC-V (RV32IM/IMC) runtime** for e-ink readers that lets you drop compiled micro-binaries into `/plugins/` and run them safely without ever reflashing the firmware.

At the same time, my own projects pull me toward the exact opposite scale — concurrent and distributed orchestration models (**FSM, Statechart, Petri Nets, Bulk Synchronous Parallel, and CALM: Consistency As Logical Monotonicity**) alongside contract-first formal verification for business cores.

On the surface, those two interests look miles apart: one tiny (64 KB of RAM on an ESP32 e-reader), one vast (distributed pipelines, consensus boundaries, and proof kernels). Yet reading `Free-Ink/dessen` line by line alongside my two repositories — [**AFSM**](https://github.com/PseudoPower/AFSM) (now at `v0.5.0.0` + `kernel-json-ir`) and [**Vouch**](https://github.com/PseudoPower/vouch) (Design v5, S0/K0 complete, S1.1/K1.0 in progress) — snapped everything into a single frame.

> **The shared underlying question**: How do you compose semi-trusted, resource-bounded, or fault-prone computation units across ultra-narrow explicit boundaries while keeping the whole system **inspectable, snapshottable, and verifiable**?

This post captures that cross-scale architecture map: five sharp lessons straight from `dessen`'s codebase, a unified continuum from FSM to CALM, and a clean division of labor between **AFSM**, **Vouch**, and the **`dessen` execution shell**.

---

## 1. Five Underappreciated Lessons from `Free-Ink/dessen`'s Source Code

The headline number ("1.3 KB interpreter") is catchy, but the real engineering craft lives in how `dessen` structures **control flow, capability boundaries, and deterministic testing** around that core:

### 1. A 1.3 KB Resumable Stepper Gives You Zero-Color Algebraic Effects

In [`vm/dessen_vm.h`](https://github.com/Free-Ink/dessen/blob/master/vm/dessen_vm.h), the entire VM state is six flat fields:

```c
typedef struct dvm {
  uint32_t x[32];      // registers; x[0] stays 0
  uint32_t pc;
  uint8_t *mem;        // guest memory, host-owned
  uint32_t mem_size;   // must be >= 4
  uint64_t icount;     // instructions executed so far
  uint32_t fault_addr; // pc or data address of the last fault
} dvm_t;

int dvm_run(dvm_t *vm, uint32_t budget, dvm_ecall_fn ecall, void *ctx);
```

Notice one subtle guarantee: before invoking `ecall(vm, ctx)`, the interpreter advances `vm->pc` past the `ECALL` instruction. Every single syscall boundary is therefore **natively suspendable and resumable**.

Now look at [`freeink/DessenFreeInk.h`](https://github.com/Free-Ink/dessen/blob/master/freeink/DessenFreeInk.h) and [`apps/asynctest.c`](https://github.com/Free-Ink/dessen/blob/master/apps/asynctest.c): the host models an app as an explicit 6-state machine (`Running | Waiting | Busy | Launch | Exited | Faulted`). Guest code makes a plain synchronous call like `dsn_net_request(...)`, while the host's `beginNet()` returns `kBusy`, parks the VM in place, keeps the UI loop ticking with an instruction `budget`, and writes the result into `vm->x[10]` once the network call completes.

**Straight-line synchronous code inside the guest; async orchestration and runaway-budget protection outside in the host.** That is structurally isomorphic to AFSM v0.5's `AFSM.Effect` (pure Outbox kernel + host-side two-phase crash-reconciling shell).

### 2. Single-Source `.api` Codegen, Forced Sanitization, and Zero-Cost Test Hooks

[`abi/freeink.api`](https://github.com/Free-Ink/dessen/blob/master/abi/freeink.api) is the single source of truth; `tools/gen_api.py` compiles it into both guest wrappers (C, Rust, Zig) and the host-side sanitizing dispatch:

- Cross-boundary buffers are explicitly typed as `buf` (bounds-checked read slice), `out` (bounds-checked write slice), or `str` (copied and NUL-terminated on the host to prevent TOCTOU);
- Drawing coordinates are clipped and range-checked in dispatch — guest values are never trusted directly;
- `[desktop]`-tagged calls (`#6 panic`, `#28 describe`) wire into [`host/Describe.h`](https://github.com/Free-Ink/dessen/blob/master/host/Describe.h) and [`host/TraceTarget.h`](https://github.com/Free-Ink/dessen/blob/master/host/TraceTarget.h) for semantic UI assertions on desktop, while generating **zero bytes** in the device firmware.

### 3. Fail-Closed Capability Manifests

In [`host/Manifest.h`](https://github.com/Free-Ink/dessen/blob/master/host/Manifest.h), any unrecognized token inside `"requires": [...]` sets `NeedUnknown = 1u << 31`, causing `meets()` to reject the app outright. **No silent downgrade** — the exact same safety discipline enforced by Vouch's audit rules and AFSM's schema-hashed `CircuitSnapshot` validation.

### 4. Tiny TCB by Borrowing a Mature Standard ISA

Instead of inventing a bespoke bytecode or embedding a garbage-collected script VM, `dessen` targets **RV32IM(C)** — inheriting C, Rust, and Zig compilers for free while keeping the runtime tiny enough to audit by eye. [`docs/alternatives.md`](https://github.com/Free-Ink/dessen/blob/master/docs/alternatives.md) benchmarks 14 options on ESP32-C3 (`-Os`):

| Engine | Artifact | Engine Flash | Tradeoff |
| --- | --- | --- | --- |
| **dessen** | Compiled RV32IM `.bin` | **~9.6 KB** (1.3 KB VM + 8.1 KB binding) | Zero GC, tiny auditable TCB; optional `-DDVM_RVC=1` (+0.7 KB flash saves ~21% app RAM) |
| **wasm3** | `.wasm` | ~74 KB (+ 8.1 KB binding) | ~9× larger, still requires a compiler toolchain |
| **Lua 5.4 / MicroQuickJS** | Script source | ~119 KB / ~109 KB (+ binding & heap) | 12–15× flash plus GC heap, hard to bound strictly |
| **zForth** | Forth source | ~5 KB | Small enough to run *as a dessen app*, high authoring friction |

### 5. Deterministic Testing by Externalizing Every Source of Non-Determinism

[`host/Session.h`](https://github.com/Free-Ink/dessen/blob/master/host/Session.h) injects `seed` (PRNG), `now` (clock), `fsRoot`/`netRoot`, and input streams through `RunConfig`, emitting both a call trace and a framebuffer PNG — mirroring AFSM v0.5's `AFSM.DST` (SplitMix64 `SimRng` + virtual `SimTime` + offline interactive SVG debugger `AFSM.Debug.HTML`).

---

## 2. The Orchestration Continuum: From FSM to CALM

Seen side by side, the five orchestration models are not rivals — they form a continuum ordered by **scale and coordination semantics**:

| Scale | Model | Core Primitives | Problem Solved | Cost / Limit | Status & Next Step in Our Stack |
| --- | --- | --- | --- | --- | --- |
| Micro | **FSM / Mealy / Moore** | Discrete modes, explicit state `s`, `(s, a) -> (s', b)` | Deterministic, closure-free, trivial to snapshot & statically check causality | **State explosion** as concerns combine; no hierarchy or concurrency | **Complete in AFSM v0.5**: `PSM`, `CMoore`, `Causality`, `KernelSpec` |
| Micro → Meso | **Statechart** | Hierarchical OR-states, orthogonal AND-regions, history, RTC macro-steps | Tames state explosion; clean entry/exit lifecycles & interruption handling | Assumes a **single logical clock & broadcast domain** | **Halfway in AFSM** (`modePSM`/`switchPSM` + `****` orthogonal); add hierarchical OR & history |
| Meso | **Petri Net (CPN)** | Places (resource tokens) & atomic Transitions consuming/producing tokens | Directly models **fork/join, mutual exclusion, bounded backpressure, deadlock & P-invariants** | Non-deterministic firing choices; reachability explosion | **Channels exist in AFSM** (`BoundedChan`/`AccumChan`/`StagedCircuit`); add static deadlock & P-invariant analysis |
| Meso → Macro | **BSP / Streaming Epoch Barriers** | **Superstep** = local pure compute + async messaging + **consistent barrier** | Folds massive parallelism back into a **deterministic, replayable, globally snapshottable** Mealy machine | Straggler latency; stalls under network partitions | **AFSM v0.4/v0.5 ships Chandy-Lamport Epoch-Barrier + GGPO Rollback + DST**; add explicit partitioned `Superstep` |
| Macro | **CALM** | **Logical monotonicity (semilattices / CRDTs)** & **non-monotonic seal points** | Exact theorem: monotonic strata need **zero coordination**; isolate locks/barriers strictly to non-monotonic cuts | Real business logic always contains non-monotonic decisions (debits, rejections) | **Next leap**: AFSM `LatticeChan` stratification + **Vouch proving monotonicity / commutativity / idempotence** |

### A Concrete Bridge: Reading Vouch's Settlement Spec Through CALM

The CALM theorem (*Consistency As Logical Monotonicity*) turns **algebraic laws in a specification** directly into **coordination boundaries in a distributed system**. Take Vouch's clearing example (`examples/settlement/v1.vch`):

- Its cross-input laws `swap_neighbors` (commutativity / order independence) and `split_two` (additivity) reveal that **accumulating per-account net deltas alongside a monotone validity bit (`True → False`) forms a commutative join-semilattice**. That stratum can run completely coordination-free across shards — out-of-order, retried, and parallel (matching AFSM's `AccumChan` / future `LatticeChan`).
- Meanwhile, `DEC-003` (appending one invalid self-transfer after a valid prefix flips the whole batch from `Commit` to `Reject`) and the final non-negative balance check are **logically non-monotonic**: more input can retract an earlier `Commit`.

CALM tells you immediately: **leave aggregation lock-free, and place an explicit seal boundary (batch cut, Epoch-Barrier, or consensus point) right at the `Commit / Reject` decision.**

<figure class="diagram">
<svg viewBox="0 0 760 250" role="img" aria-label="CALM Stratification Applied to Vouch Settlement">
  <defs>
    <marker id="arrow-en-calm" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
    </marker>
  </defs>
  <!-- Left: Monotonic Stratum -->
  <rect x="14" y="18" width="320" height="214" rx="12" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.5" stroke-dasharray="6 4" />
  <text x="28" y="43" fill="var(--tip-border)" font-size="12.5" font-weight="700">CALM Monotonic Stratum (Coordination-Free)</text>
  <rect x="28" y="59" width="292" height="62" rx="8" fill="var(--surface)" stroke="var(--border)" stroke-width="1.2" />
  <text x="42" y="82" fill="var(--text)" font-size="12" font-weight="700">Sharded Delta Fold · AccumChan / LatticeChan</text>
  <text x="42" y="103" fill="var(--muted)" font-size="11">Δ(acct) += amount (swap_neighbors · split_two)</text>
  <rect x="28" y="135" width="292" height="62" rx="8" fill="var(--surface)" stroke="var(--border)" stroke-width="1.2" />
  <text x="42" y="158" fill="var(--text)" font-size="12" font-weight="700">Monotone Validity Semilattice (True → False)</text>
  <text x="42" y="179" fill="var(--muted)" font-size="11">all_valid &amp;= (amt &gt; 0 &amp;&amp; from != to &amp;&amp; known)</text>
  <text x="28" y="218" fill="var(--muted)" font-size="10.5">Vouch laws certify semilattice axioms (comm · assoc · idem)</text>

  <!-- Middle: Barrier -->
  <line x1="334" y1="125" x2="386" y2="125" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-en-calm)" />
  <rect x="392" y="28" width="96" height="194" rx="10" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.8" />
  <text x="440" y="96" text-anchor="middle" fill="var(--warn-border)" font-size="12" font-weight="700">Seal Point</text>
  <text x="440" y="118" text-anchor="middle" fill="var(--text)" font-size="11">Epoch-Barrier</text>
  <text x="440" y="136" text-anchor="middle" fill="var(--text)" font-size="11">/ BSP Cut</text>
  <text x="440" y="160" text-anchor="middle" fill="var(--muted)" font-size="10.5">AFSM Runtime</text>
  <line x1="488" y1="125" x2="534" y2="125" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-en-calm)" />

  <!-- Right: Non-monotonic Decision -->
  <rect x="540" y="18" width="206" height="214" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="1.5" />
  <text x="554" y="43" fill="var(--accent)" font-size="12.5" font-weight="700">Non-Monotonic Core (Vouch)</text>
  <rect x="554" y="61" width="178" height="72" rx="8" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.2" />
  <text x="566" y="84" fill="var(--text)" font-size="12" font-weight="700">settle Final Verdict</text>
  <text x="566" y="103" fill="var(--muted)" font-size="11">all_valid ∧ nonnegative</text>
  <text x="566" y="120" fill="var(--muted)" font-size="11">⇒ Commit / Reject (DEC-003)</text>
  <rect x="554" y="147" width="178" height="66" rx="8" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.2" />
  <text x="566" y="169" fill="var(--text)" font-size="12" font-weight="700">AdapterOk + Outbox</text>
  <text x="566" y="188" fill="var(--muted)" font-size="11">Reject preserves old(ledger)</text>
  <text x="566" y="204" fill="var(--muted)" font-size="11">Commit writes WAL + Outbox</text>
</svg>
<figcaption>Figure 1: How CALM splits Vouch's settlement semantics into a coordination-free monotonic fold and a barrier-sealed non-monotonic verdict.</figcaption>
</figure>

---

## 3. Positioning AFSM v0.5, Vouch, and the `dessen` Shell

> [!IMPORTANT] Keeping AFSM v0.5 and Vouch Strictly Orthogonal
> Since **AFSM v0.5** already includes bounded BFS model checking (`AFSM.Verify`) and zero-UB multi-backend codegen (`AFSM.Kernel` → C99 / freestanding ESP32 / Rust `#![no_std]` / Wasm+TS), it is crucial to keep the boundary with **Vouch** razor-sharp:
> **AFSM** owns *long-lived reactive state orchestration, fault-tolerant runtimes, and zero-UB fixed-width scalar circuit compilation*.
> **Vouch** owns *contract-first specification, ambiguity exploration, mathematical proof, and Witness checking for complex business logic over dynamic collections*.

<figure class="diagram">
<svg viewBox="0 0 760 365" role="img" aria-label="Three-Axis Architecture Map: Vouch, AFSM v0.5, and the dessen Shell">
  <defs>
    <marker id="arrow-en-arch" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
    </marker>
  </defs>
  <!-- Axis 1: Vouch -->
  <rect x="24" y="14" width="712" height="92" rx="12" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.5" />
  <text x="42" y="40" fill="var(--info-border)" font-size="13.5" font-weight="700">Axis 1 · Semantics &amp; Proof Kernel: Vouch (Rust · S0/K0 done, S1.1/K1.0 in progress)</text>
  <text x="42" y="64" fill="var(--text)" font-size="11.8">Dynamic collections (arbitrary-precision Int / List / BTreeMap), bodyless probe/diff, versioned human DEC</text>
  <text x="42" y="86" fill="var(--muted)" font-size="11.3">Standalone first-order VCL kernel · inout + via AdapterOk · VIR→safe Rust &amp; Witness Checker</text>

  <!-- Arrow Vouch -> AFSM -->
  <line x1="230" y1="106" x2="230" y2="136" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-en-arch)" />
  <text x="242" y="126" fill="var(--muted)" font-size="11.2">Verified business transition cores / Witness Checkers / CALM algebraic certificates</text>

  <!-- Axis 2: AFSM -->
  <rect x="24" y="140" width="712" height="100" rx="12" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.8" />
  <text x="42" y="166" fill="var(--accent)" font-size="13.5" font-weight="700">Axis 2 · Orchestration, Fault-Tolerant Runtime &amp; Scalar Kernel Compiler: AFSM (Haskell · v0.5.0.0)</text>
  <text x="42" y="190" fill="var(--text)" font-size="11.8">Shipped: PSM / CircuitF / Tropical Causality / BFS Verify / Atomic WAL / Outbox Effect / Chaos DST / GGPO Rollback</text>
  <text x="42" y="210" fill="var(--text)" font-size="11.8">Chandy-Lamport Epoch-Barrier Snapshots · Zero-UB KernelSpec (C99 / freestanding ESP32 / Rust no_std / Wasm+TS)</text>
  <text x="42" y="229" fill="var(--muted)" font-size="11.3">Next (v0.6): Hierarchical Statecharts · Explicit Petri Net analysis · Partitioned BSP Superstep · CALM LatticeChan</text>

  <!-- Arrow AFSM -> dessen -->
  <line x1="230" y1="240" x2="230" y2="270" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-en-arch)" />
  <text x="242" y="260" fill="var(--muted)" font-size="11.2">Zero-libc freestanding C99 (kernel/1) → micro-binaries · Host-driven budgeted stepping</text>

  <!-- Axis 3: dessen -->
  <rect x="24" y="274" width="712" height="78" rx="12" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.5" />
  <text x="42" y="300" fill="var(--text)" font-size="13.5" font-weight="700">Axis 3 · Tiny-TCB Execution Shell: The dessen Pattern (Embedded on Demand)</text>
  <text x="42" y="322" fill="var(--muted)" font-size="11.8">~1.3 KB RV32IM(C) interpreter · Single-source .api codegen + Fail-Closed Manifest · Linear RAM + fuel + kBusy suspend</text>
  <text x="42" y="341" fill="var(--muted)" font-size="11.3">Downward: runs AFSM freestanding C99 on ESP32/e-ink · Upward: hard-sandboxes untrusted candidates in Vouch S2</text>
</svg>
<figcaption>Figure 2: Orthogonal three-axis positioning across Vouch, AFSM v0.5, and the dessen execution shell.</figcaption>
</figure>

| Dimension | **AFSM (`v0.5.0.0` + `kernel-json-ir`)** | **Vouch (Design v5 · S0/K0 → S1.1/K1.0)** |
| --- | --- | --- |
| **Primary Domain** | Long-lived reactive state machines, staged concurrent pipelines, WAL durability, Outbox effects, chaos DST, speculative rollback | High-assurance business logic (clearing, risk, planning), bodyless contract exploration, and untrusted AI candidate verification |
| **Semantic Universe** | Fixed-width scalar registers (`I32`/`I64`/`KFixed64`/`F64`/`Enum`), discrete signal streams, synchronous circuits | Arbitrary-precision `Int`, finite `List<T>` & canonical `Map<K, V>`, ADTs, relational contracts (`@deterministic` / `@nondet`) |
| **Verification Stack** | Tropical-semiring causality analysis + bounded BFS temporal checking + 4-way bit-exact differential tests + seeded chaos DST | Bodyless `probe` / `diff --semantic` + versioned DEC + standalone first-order `VCL` certificates + `via` `AdapterOk` + Witness Checkers |
| **Codegen & Runtime** | Zero-UB `KernelSpec` (`kernel/1` JSON IR) → ISO C99 (incl. zero-libc freestanding for ESP32), Rust `#![no_std]`, zero-toolchain Wasm+TS; WAL / Outbox / Epoch-Barrier | `SIR → VIR` → `#![forbid(unsafe_code)]` safe Rust (+ planned WASM / tiny RV32 Witness sandbox), explicit in-place isolation & rollback |

### Three High-Leverage Intersections

1. **Downward to Embedded Hardware (Ready Today): `AFSM kernel-json-ir` → `Free-Ink/dessen`**
   AFSM's `origin/kernel-json-ir` branch already emits zero-libc `freestandingC99Options` (allowlisted libgcc symbols only, aimed at ESP32 RISC-V / Xtensa ELF apps) with flat `memcpy`-snapshottable structs. Pairing that output with a thin `dessen` `.api` shell lets you **verify a state machine in Haskell (`Causality` + `Verify` + `DST`), compile it to a few-KB RV32IM(C) `.bin`, drop it onto an e-ink reader without reflashing, and persist flat snapshots across deep sleep**.
2. **Upward to Concurrent Orchestration: Vouch Laws → AFSM Stratification**
   AFSM v0.4/v0.5 already has `StagedCircuit` with Chandy-Lamport Epoch-Barrier snapshots, WAL durability, and Outbox reconciliation. As it adds CALM `LatticeChan` stratification, Vouch serves as the **algebraic certifier** proving that a merge operator truly satisfies commutativity, associativity, idempotence, and monotonicity before the orchestrator drops coordination.
3. **Hard Isolation for Witness Runtime: The `dessen` Pattern → Vouch S2**
   Vouch encourages letting AI or external solvers propose fast, untrusted candidates (such as `plan` transfer optimizers), verified at runtime by a tiny proved Checker (`executes_to`). Running untrusted candidates inside a ~500-line `#![forbid(unsafe_code)]` Rust RV32IM sandbox gives:
   - Physical inability to leak I/O or mutate host `Ledger` before validation;
   - O(1) arena discard and fallback on failure;
   - Turning `resource_bound` (currently `Unknown` in Vouch's evidence ledger) into a **deterministic, portable RAM + instruction-`fuel` hard cap**.

---

## 4. Roadmap & Three Hard Boundaries

### Phased Execution Plan

- [ ] **Phase 1 · Close Vouch S1/K1**: Finish S1.1/K1.0 (`inout`, `via` observation bridge, `AdapterOk` mutation tests, 3-way `SIR ≡ VCL ≡ Rust` differential verification), then advance to S1.2/K1.1 (shrinking, SAT/SMT finite behavior tables, and `.vpf` inductive proofs). Along the way, establish a fail-closed `.api` capability manifest for FFI and add a semilattice/monotonic merge law example.
- [ ] **Phase 2 · Stretch AFSM to v0.6 on Both Ends**: Merge `kernel-json-ir` and ship a minimal `AFSM freestanding C99 → dessen RV32IM(C) .bin` demo with desktop `Session` replay and deep-sleep state restore; on the orchestration end, add hierarchical Statecharts, explicit Petri Net checks, partitioned `Superstep`, and `LatticeChan` (highlighting coordination-free strata vs Epoch-Barrier cuts in circuit diagrams).
- [ ] **Phase 3 · The Unifying Flagship Demo**: **Offline Edge Ledger + Distributed Periodic Clearing**. An edge device inside a `dessen` sandbox runs an AFSM-compiled zero-UB Statechart kernel logging monotonic offline operations → upon reconnection, AFSM `LatticeChan` folds deltas coordination-free (CALM) with `Durable`/`Effect` Outbox persistence → at epoch cut, an AFSM Epoch-Barrier triggers Vouch's verified non-monotonic `settle` core, while an untrusted AI routing optimizer (`plan`) runs inside a fuel-capped RV32 sandbox checked by Vouch's `executes_to` — all stress-tested end-to-end under `AFSM.DST` chaos simulation.

> [!WARNING] Three Hard Boundaries Not to Cross
> 1. **Never put a bytecode interpreter on production hot paths**: A `dessen`-class interpreter shines for low-frequency edge UI, untrusted plugins, and deterministic audit replay, not million-ops/sec clearing hot paths. High-throughput production paths stay on `VIR → safe Rust` and `AFSM.Codegen.C99/Rust`.
> 2. **Never push formal proofs down to machine words**: Vouch's `VCL` stays small and auditable precisely because it reasons over arbitrary-precision math values and canonical `BTreeMap`s. Sandboxing belongs at the execution boundary, never inside the proof kernel.
> 3. **Never fuse `AFSM.Kernel` and `Vouch VIR` into one IR**: `AFSM.Kernel` targets zero-allocation fixed-width scalar circuits with 4-way bit-exact zero-UB codegen; `Vouch VIR` targets dynamic collections, `BigInt`, and incremental CoW/Witness isolation. Let them collaborate across narrow contracts rather than diluting both.

---

## References & Baselines

- [Free-Ink/dessen](https://github.com/Free-Ink/dessen) (`v0.2.0` `master`: `vm/dessen_vm.h`, `freeink/DessenFreeInk.h`, `abi/freeink.api`, `host/Manifest.h`, `host/Session.h`, `docs/alternatives.md`)
- [PseudoPower/AFSM](https://github.com/PseudoPower/AFSM) (`v0.5.0.0` & `kernel-json-ir` branch: `AFSM.Para`, `AFSM.Circuit.Concurrent`, `AFSM.Effect`, `AFSM.DST`, `AFSM.Rollback`, `AFSM.Kernel`, `AFSM.Codegen.C99`)
- [PseudoPower/vouch](https://github.com/PseudoPower/vouch) (Design v5 · S0/K0 Prototype & in-progress S1.1/K1.0: `vouch-kernel`, `vouch-vir`, `vouch-codegen-rust`, `docs/mvp-architecture.md`)
