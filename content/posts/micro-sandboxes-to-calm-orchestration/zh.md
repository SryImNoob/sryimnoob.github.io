---
title: 从 1.3 KB 墨水屏沙箱到 CALM 分布式编排：AFSM、Vouch 与 dessen 范式的跨尺度架构思考
subtitle: 嵌入式微沙箱和广域并发编排看似“一大一小”，本质上却是在两个尺度解同一道题。结合 AFSM v0.5 与 Vouch S1/K1 现状，梳理跨项目定位、清晰边界与演进蓝图。
date: 2026-12-30
updated: 2026-12-30
series: 跨项目架构笔记
tags: [Architecture, AFSM, Vouch, Concurrency, Embedded]
summary: 一边是 1.3 KB 嵌入式 RISC-V 微沙箱（Free-Ink/dessen），一边是 FSM / Statechart / Petri Net / BSP / CALM 并发编排——看似一大一小，其实在两个尺度上回答同一个核心问题。本文精读 dessen 源码，结合 AFSM v0.5 与 Vouch S1/K1 的实态，给出不重叠、可演进的三轴架构布局。
---

最近翻到一个很喜欢的项目：[Free-Ink/dessen](https://github.com/Free-Ink/dessen)——一个专门为墨水屏阅读器写的 **1.3 KB RISC-V（RV32IM/IMC）微沙箱运行时**，让你不用重刷固件，把编译好的微二进制丢进 `/plugins/` 就能安全运行。

有意思的是，我手里同时在折腾两类看起来“一大一小”、几乎处在系统工程两极的东西：

- **小到极致**：几十 KB RAM 的嵌入式微沙箱、零分配同步状态机核、极小可信计算基（TCB）；
- **大到极致**：并发与分布式编排理论——**FSM、Statechart、Petri Net、BSP（Bulk Synchronous Parallel）、CALM（Consistency As Logical Monotonicity）**，以及面向高保证业务核心的契约验证语言。

但把 [Free-Ink/dessen](https://github.com/Free-Ink/dessen) 的源码逐行读完，再对照我自己的两个仓库——[**AFSM**](https://github.com/PseudoPower/AFSM)（已演进到 `v0.5.0.0` + `kernel-json-ir`）和 [**Vouch**](https://github.com/PseudoPower/vouch)（Design v5，S0/K0 已闭环，S1.1/K1.0 进行中）——我突然意识到：**“一大一小”根本不是两条分裂的兴趣线，而是同一个底层问题在两个尺度上的镜像。**

> **共同的本质问题**：如何把彼此不完全信任、资源受限或可能失速/故障的计算单元，通过极窄的显式消息与能力边界组织起来，同时保持整体行为**可推理、可快照、可验证**？

这篇文章把这次思考系统沉淀下来：先拆 `dessen` 源码里最值钱的五个设计，再把五种并发编排模型串成一条连续谱，最后给 **AFSM**、**Vouch** 和 **`dessen` 范式**划出清晰、正交的长期定位。

---

## 一、精读 `Free-Ink/dessen` 源码：五个超越墨水屏的狠招

外面介绍 `dessen` 时最常提的是“1.3 KB 解释器、免刷机跑插件”，但真正把代码拉下来看，值钱的是它围绕这 1.3 KB 搭起来的**控制流、能力边界和测试纪律**：

### 1. 用 1.3 KB 解释器白嫖出“零染色代数效应 / 无栈协程”

在 [`vm/dessen_vm.h`](https://github.com/Free-Ink/dessen/blob/master/vm/dessen_vm.h) 里，整个 VM 状态只有 6 个扁平字段：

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

注意一个关键细节：触发 `ECALL` 前，解释器会先把 `vm->pc` 推进到下一条指令，再回调 `ecall(vm, ctx)`。这意味着 VM 在任意系统调用点都是**原生可挂起、可恢复的**。

接着看 [`freeink/DessenFreeInk.h`](https://github.com/Free-Ink/dessen/blob/master/freeink/DessenFreeInk.h) 和 [`apps/asynctest.c`](https://github.com/Free-Ink/dessen/blob/master/apps/asynctest.c)：宿主把应用建模成显式 6 态（`Running | Waiting | Busy | Launch | Exited | Faulted`）。应用里写的是完全直白同步的 `dsn_net_request(...)`，但宿主的 `beginNet()` 可以返回 `kBusy` 把 VM 停泊在原地，固件主循环照常按帧 `budget` 轮询网络，等响应回来再把结果写入 `vm->x[10]` 无缝继续！

**同步直觉留给业务，异步编排与防卡死完全收归宿主**——这与 AFSM v0.5 的 `AFSM.Effect`（Pure Outbox 内核 + 宿主 2-phase 异步对账壳）在思想上完全同构。

### 2. 单一事实源 `.api` 驱动双向胶水、边界消毒与零开销测试钩子

[`abi/freeink.api`](https://github.com/Free-Ink/dessen/blob/master/abi/freeink.api) 是整个能力面的唯一真源，`tools/gen_api.py` 从这一份文件同时生成 guest 侧 C/Rust/Zig wrapper 和 host 侧的消毒 dispatch：

- 所有跨界内存参数强约束为 `buf`（只读越界检查）、`out`（可写越界检查）和 `str`（宿主拷贝加 NUL 防 TOCTOU）；
- 所有绘图坐标在 dispatch 层统一经 `clip` / `shape` / `place` 裁剪，绝不信任 guest 传入的数值；
- `[desktop]` 标记的调用（如 `#6 panic`、`#28 describe`）只在桌面测试 runner 中存在，配合 [`host/Describe.h`](https://github.com/Free-Ink/dessen/blob/master/host/Describe.h) 和 [`host/TraceTarget.h`](https://github.com/Free-Ink/dessen/blob/master/host/TraceTarget.h) 录制语义级 UI 断言；真机固件根本不生成对应 case，**0 字节开销**。

### 3. Fail-Closed 能力清单：不认识就拒跑

[`host/Manifest.h`](https://github.com/Free-Ink/dessen/blob/master/host/Manifest.h) 解析应用的 `"requires": [...]` 时，任何宿主不认识的能力词条都会置位 `NeedUnknown = 1u << 31`，让 `meets()` 直接返回 `false` 拒绝启动。**绝不静默降级**——这与 Vouch 的审计红线、AFSM `CircuitSnapshot` 的严格 schema hash 校验完全是一种安全哲学。

### 4. 极小 TCB + 借成熟 ISA 复用工具链

与其发明一门新字节码或塞进带 GC 的脚本引擎，`dessen` 直接选 **RV32IM(C)**，免费复用 C / Rust / Zig 编译器生态，把复杂度推给编译期，把极简留给运行期。[`docs/alternatives.md`](https://github.com/Free-Ink/dessen/blob/master/docs/alternatives.md) 在 ESP32-C3 `-Os` 下的实测数据非常有冲击力：

| 方案 | 产物形态 | 引擎 Flash 体积 | 权衡结论 |
| --- | --- | --- | --- |
| **dessen** | 编译态 RV32IM `.bin` | **~9.6 KB**（1.3 KB VM + 8.1 KB 绑定） | 零 GC，极小可审计 TCB；可选 `-DDVM_RVC=1`（+0.7 KB Flash 换约 21% app RAM 节省） |
| **wasm3** | `.wasm` | ~74 KB（另需 8.1 KB 绑定） | 约 9× 体积，同样需要编译器工具链 |
| **Lua 5.4 / MicroQuickJS** | 脚本源文件 | ~119 KB / ~109 KB（另需绑定与堆） | 12–15× 体积，带运行时堆与 GC，难给硬隔离上界 |
| **zForth** | Forth 文本 | ~5 KB | 极小但开发门槛高，反而小到可作为 dessen 应用来跑 |

### 5. 外置非确定性源的确定性测试三件套

[`host/Session.h`](https://github.com/Free-Ink/dessen/blob/master/host/Session.h) 通过 `RunConfig` 把所有非确定性源头（`seed` 随机数、`now` 时钟、`fsRoot`/`netRoot` 与输入事件流）外置注入，同时输出调用轨迹和帧缓冲 PNG——和 AFSM v0.5 的 `AFSM.DST`（SplitMix64 确定性随机 + 虚拟时钟 `SimTime` + 离线 SVG 调试器 `AFSM.Debug.HTML`）异曲同工。

---

## 二、从微观 FSM 到宏观 CALM：并发与状态编排连续谱

把平时容易混在一起讨论的五种编排模型按**尺度与同步语义**排开，它们并不是互相替代的竞争品，而是逐层处理不同难题的连续谱：

| 尺度 | 模型 | 核心原语 | 解决什么痛点 | 代价与边界 | 在当前体系中的现状与演进 |
| --- | --- | --- | --- | --- | --- |
| 微观 | **FSM / Mealy / Moore** | 离散控制态、显式存储 `s` 与转移 `(s, a) -> (s', b)` | 完全确定、零闭包、易快照、可静态查因果环 | 维度一多即**状态爆炸**；无层次、无原生并发 | **AFSM v0.5 已完备**：`PSM` / `CMoore` / `Causality` / `KernelSpec` |
| 微→中 | **Statechart** | 层次嵌套（OR）、正交区域（AND）、历史态、RTC 宏步 | 消除状态爆炸；清晰表达进入/退出生命周期与异常打断 | 依赖**单一逻辑时钟域与共享事件广播** | **AFSM 已有半程**（`modePSM`/`switchPSM` + `****` 正交），待补层次 OR 嵌套与历史态 |
| 中观 | **Petri Net（CPN）** | 库所（Place / 资源代币）、变迁（Transition 原子消费产出） | 显式表达 **Fork/Join、互斥、有界背压、死锁与资源守恒（P-不变量）** | 允许非确定性并发点火；状态可达性分析易爆炸 | **AFSM 已有通道基座**（`BoundedChan`/`AccumChan`/`StagedCircuit`），待补显式库所死锁与守恒静态分析 |
| 中→宏观 | **BSP / 流式 Epoch 屏障** | **超步（Superstep）** = 本地纯计算 + 异步消息 + **一致性屏障** | 把大规模并行折叠回**确定性、可重放、可全局快照**的宏观 Mealy 机 | 屏障木桶效应；网络分区时无法推进 | **AFSM v0.4/v0.5 已落地 Chandy-Lamport Epoch-Barrier + GGPO Rollback + DST**，待补显式多分区 `Superstep` |
| 宏观 | **CALM** | **逻辑单调性（半格 / CRDT）**与**非单调密封切口** | 数学充要条件：单调层**彻底免锁免协调**，把同步精准锁在少数非单调切口 | 真实业务必含非单调操作（扣款、拒单、撤销），必须显式分层 | **下一步关键跃迁**：AFSM 引入 `LatticeChan` 分层标注 + **Vouch 证明单调/交换/结合/幂等前提** |

### 案例透视：用 CALM 重新看 Vouch 的清结算（`settle`）

CALM 定理（*Consistency As Logical Monotonicity*）最迷人的地方，是它把**“业务契约里的代数性质”**直接翻译成了**“分布式架构里的协调边界”**。拿 Vouch 里的清结算契约（`examples/settlement/v1.vch`）来看：

- 跨输入 Law `swap_neighbors` 声明了**交换律（顺序无关）**，`split_two` 声明了**可加性**；
- 这直接说明：**“各账户净额增量累加 + 非法交易布尔单调位（`True → False`）”是一个 100% 逻辑单调的可交换半格**。在并发/分布式场景下，这一层可以完全无协调、乱序、容错地分片聚合（对应 AFSM 的 `AccumChan` / 规划中的 `LatticeChan`）；
- 然而 `DEC-003`（有效前缀之后只要混入一笔非法自转，整批结果就从 `Commit` 翻转为 `Reject`）以及“期末所有账户余额非负”的判定，本质上是**逻辑非单调的**——新增一条输入可以推翻之前的提交结论。

CALM 定理因此给出了铁律：**单调累加层可以彻底去锁，但 `Commit / Reject` 裁决点必须坐落在密封切口（批次截断、Epoch-Barrier / BSP 屏障或共识点）上。**

<figure class="diagram">
<svg viewBox="0 0 760 250" role="img" aria-label="CALM 单调与非单调分层图：清结算示例">
  <defs>
    <marker id="arrow-zh-calm" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
    </marker>
  </defs>
  <!-- Left: Monotonic Stratum -->
  <rect x="14" y="18" width="320" height="214" rx="12" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.5" stroke-dasharray="6 4" />
  <text x="30" y="44" fill="var(--tip-border)" font-size="13" font-weight="700">CALM 单调无协调层（免锁 · 可乱序 · 可重试）</text>
  <rect x="30" y="60" width="288" height="62" rx="8" fill="var(--surface)" stroke="var(--border)" stroke-width="1.2" />
  <text x="44" y="83" fill="var(--text)" font-size="12.5" font-weight="700">分片增量聚合 · AccumChan / LatticeChan</text>
  <text x="44" y="104" fill="var(--muted)" font-size="11.5">Δ(acct) += amount（swap_neighbors 交换律 · split_two 可加）</text>
  <rect x="30" y="136" width="288" height="62" rx="8" fill="var(--surface)" stroke="var(--border)" stroke-width="1.2" />
  <text x="44" y="159" fill="var(--text)" font-size="12.5" font-weight="700">合法性单调半格（True → False）</text>
  <text x="44" y="180" fill="var(--muted)" font-size="11.5">all_valid &amp;= (amt &gt; 0 &amp;&amp; from != to &amp;&amp; known)</text>
  <text x="30" y="218" fill="var(--muted)" font-size="11">由 Vouch Laws 证明半格代数前提（交换 · 结合 · 幂等/单调）</text>

  <!-- Middle: Barrier -->
  <line x1="334" y1="125" x2="386" y2="125" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-zh-calm)" />
  <rect x="392" y="28" width="92" height="194" rx="10" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.8" />
  <text x="438" y="96" text-anchor="middle" fill="var(--warn-border)" font-size="12.5" font-weight="700">密封切口</text>
  <text x="438" y="118" text-anchor="middle" fill="var(--text)" font-size="11.5">Epoch-Barrier</text>
  <text x="438" y="136" text-anchor="middle" fill="var(--text)" font-size="11.5">/ BSP 屏障</text>
  <text x="438" y="160" text-anchor="middle" fill="var(--muted)" font-size="10.5">AFSM 并发层</text>
  <line x1="484" y1="125" x2="532" y2="125" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-zh-calm)" />

  <!-- Right: Non-monotonic Decision -->
  <rect x="538" y="18" width="208" height="214" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="1.5" />
  <text x="554" y="44" fill="var(--accent)" font-size="13" font-weight="700">非单调裁决核（Vouch）</text>
  <rect x="554" y="62" width="176" height="72" rx="8" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.2" />
  <text x="566" y="85" fill="var(--text)" font-size="12" font-weight="700">settle 终态判定</text>
  <text x="566" y="104" fill="var(--muted)" font-size="11">all_valid ∧ nonnegative</text>
  <text x="566" y="121" fill="var(--muted)" font-size="11">⇒ Commit / Reject (DEC-003)</text>
  <rect x="554" y="148" width="176" height="66" rx="8" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.2" />
  <text x="566" y="170" fill="var(--text)" font-size="12" font-weight="700">AdapterOk + Outbox</text>
  <text x="566" y="189" fill="var(--muted)" font-size="11">拒绝必保持 old(ledger)</text>
  <text x="566" y="205" fill="var(--muted)" font-size="11">提交写 WAL + 幂等外部效应</text>
</svg>
<figcaption>图 1：CALM 定理如何把 Vouch 的清结算业务规则切分为“无协调单调聚合层”与“受屏障保护的非单调裁决核”。</figcaption>
</figure>

---

## 三、跨项目地图：AFSM v0.5 与 Vouch 如何划界而不打架？

> [!IMPORTANT] 必须先划清的核心分水岭
> 拉取最新代码后可以看到：**AFSM v0.5** 已经拥有 `AFSM.Verify`（有界 BFS 时序检验）和 `AFSM.Kernel`（零 UB 多后端编译到 C99/Rust/Wasm，且 `kernel-json-ir` 分支已有面向 ESP32 ELF 的无 libc freestanding C99）。
> 如果不把边界说透，AFSM 和 Vouch 很容易长重。其实两者的目标域完全正交：
> **AFSM 管“跨时间、跨阶段、跨故障的状态机编排与零 UB 标量同步核编译”**；
> **Vouch 管“单步复杂业务规则（动态集合、关系契约、原地修改、不可信高速候选）的契约先行探索与数学证明”**。

<figure class="diagram">
<svg viewBox="0 0 760 365" role="img" aria-label="Vouch × AFSM v0.5 × dessen 三轴架构全景图">
  <defs>
    <marker id="arrow-zh-arch" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
    </marker>
  </defs>
  <!-- Axis 1: Vouch -->
  <rect x="24" y="14" width="712" height="92" rx="12" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.5" />
  <text x="42" y="40" fill="var(--info-border)" font-size="14" font-weight="700">轴 1 · 语义真值与契约证明：Vouch（Rust · S0/K0 已闭环，S1.1/K1.0 进行中）</text>
  <text x="42" y="64" fill="var(--text)" font-size="12">面向动态集合（任意精度 Int / List / BTreeMap）、无实现歧义探针（probe / diff）、版本化人类裁决（DEC）</text>
  <text x="42" y="86" fill="var(--muted)" font-size="11.5">独立一阶小核 VCL · inout + via 观察桥与 AdapterOk · VIR→安全 Rust 与 Witness Checker 验收</text>

  <!-- Arrow Vouch -> AFSM -->
  <line x1="250" y1="106" x2="250" y2="136" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-zh-arch)" />
  <text x="262" y="126" fill="var(--muted)" font-size="11.5">复杂业务转移核 / Witness Checker / CALM 代数前提证书</text>

  <!-- Axis 2: AFSM -->
  <rect x="24" y="140" width="712" height="100" rx="12" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.8" />
  <text x="42" y="166" fill="var(--accent)" font-size="14" font-weight="700">轴 2 · 状态编排、容错运行时与标量核编译：AFSM（Haskell · v0.5.0.0 + kernel-json-ir）</text>
  <text x="42" y="190" fill="var(--text)" font-size="12">已落地：PSM / CircuitF / 热带半环 Causality / BFS Verify / 原子 WAL / Outbox Effect / 混沌 DST / GGPO Rollback</text>
  <text x="42" y="210" fill="var(--text)" font-size="12">Chandy-Lamport Epoch-Barrier 并发快照 · 零 UB KernelSpec（C99 / freestanding ESP32 / Rust no_std / Wasm+TS）</text>
  <text x="42" y="229" fill="var(--muted)" font-size="11.5">v0.6 演进：层次 Statechart · 显式 Petri Net 静态属性 · 多分区 BSP Superstep · CALM LatticeChan 分层</text>

  <!-- Arrow AFSM -> dessen -->
  <line x1="250" y1="240" x2="250" y2="270" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-zh-arch)" />
  <text x="262" y="260" fill="var(--muted)" font-size="11.5">freestanding C99 (kernel/1) 零 libc 直出微二进制 · 宿主按 budget 步进驱动</text>

  <!-- Axis 3: dessen -->
  <rect x="24" y="274" width="712" height="78" rx="12" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.5" />
  <text x="42" y="300" fill="var(--text)" font-size="14" font-weight="700">轴 3 · 极小 TCB 执行壳：dessen 范式（按需嵌入，不单开重型通用平台）</text>
  <text x="42" y="322" fill="var(--muted)" font-size="12">~1.3 KB RV32IM(C) 解释器 · 单一 .api 双向生成 + Fail-Closed Manifest · 线性内存 + fuel 限额 + kBusy 异步挂起</text>
  <text x="42" y="341" fill="var(--muted)" font-size="11.5">向下：承接 AFSM freestanding C99 免刷机跑上 ESP32/墨水屏 · 向上：反哺 Vouch S2 Witness 不可信候选硬沙箱</text>
</svg>
<figcaption>图 2：Vouch、AFSM v0.5 与 dessen 执行壳的三轴正交分工。</figcaption>
</figure>

把 AFSM v0.5 和 Vouch 放在同一张表里对比，各自的护城河一目了然：

| 对比维度 | **AFSM（v0.5.0.0 + `kernel-json-ir`）** | **Vouch（Design v5 · S0/K0 → S1.1/K1.0）** |
| --- | --- | --- |
| **核心问题域** | 长生命周期反应式状态机、多阶段流水线、崩溃持久化、Outbox 副作用、混沌仿真与预测回滚 | 高保证复杂业务核心（清结算、风控、规划）、无实现先行的契约探索与 AI 候选验收 |
| **数据与语义域** | 固定宽度标量寄存器（`I32`/`I64`/`KFixed64`/`F64`/`Enum`）、离散时钟流、同步电路组合 | 任意精度 `Int`、动态有限 `List<T>` / 规范序 `Map<K, V>`、代数类型、关系契约（`@deterministic`/`@nondet`） |
| **验证手段** | 热带半环静态因果检查 + 有界 BFS 时序检验 + 4 路位级差分验证 + 种子混沌 DST | 无实现 `probe`/`diff --semantic` + 版本化人类裁决 DEC + 独立小核 `VCL` 证书 + `via`/`AdapterOk` + Witness Checker |
| **代码生成与运行时** | 零 UB `KernelSpec`（`kernel/1` JSON IR）→ ISO C99（含无 libc freestanding）、Rust `#![no_std]`、零工具链 Wasm+TS；配 WAL/Outbox/Epoch-Barrier | `SIR → VIR` → `#![forbid(unsafe_code)]` 安全 Rust（+ 规划 WASM / 极小 RV32 Witness 沙箱），显式化原地更新、增量隔离与回退 |

### 三处最具化学反应的结合点

1. **向下直通嵌入式（今天就能打通）：`AFSM kernel-json-ir` → `Free-Ink/dessen`**
   AFSM 的 `origin/kernel-json-ir` 分支已经提供了无 libc 的 `freestandingC99Options`（仅允许白名单 libgcc 符号，面向 ESP32 RISC-V / Xtensa ELF）以及 `memcpy` 平铺结构体。把它接上 `dessen` 的 `.api` 薄壳编译成 RV32IM(C) `.bin`，意味着**在 Haskell 里经 `Causality`、`Verify` 和 `DST` 验过的零 UB 状态机核，可以直接免刷机跑上墨水屏，并且自带深睡状态快照与确定性桌面回归测试**。
2. **向上打通并发编排：Vouch Laws → AFSM 分层并发引擎**
   AFSM v0.4/v0.5 已经有了 `StagedCircuit` 的 Chandy-Lamport Epoch-Barrier、WAL 持久化和 Outbox 效应对账；当它进一步引入 CALM `LatticeChan` 时，**“这个合并算子到底是不是合法的交换/结合/幂等半格？”**正好交给 Vouch 用契约、反例搜索和小核证明把关。
3. **反向武装 Witness Runtime：`dessen` 微沙箱 → Vouch S2**
   Vouch 的愿景之一是让 AI 生成高速候选实现，由经验证的小 Checker（如 `executes_to`）验收，失败则回退。把不可信外部候选丢进几百行 `#![forbid(unsafe_code)]` Rust 实现的 RV32IM 微沙箱：
   - 物理级防止候选在提交前泄漏 I/O 或污染宿主 `Ledger`；
   - 检查失败直接 O(1) 清空沙箱内存切回 `fallback_fn`；
   - 把 Vouch 账本里长期处于 `Unknown` 的 `resource_bound` 升级为确定性、跨平台的 **RAM + `fuel` 运行期硬上限**。

---

## 四、演进路线与三条冷静红线

### 分阶段推进路线

- [ ] **阶段 1 · Vouch S1/K1 主线闭环**：完成正在进行的 S1.1/K1.0（`inout`、`via` 观察桥、`AdapterOk` 变异回归、`vouch-vir` → `vouch-codegen-rust` 三路对拍），推进 S1.2/K1.1（反例缩减、SAT/SMT 有限行为表与 `.vpf` 归纳证明）。同时顺手埋入 fail-closed 外部能力清单，并补充一个半格/单调合并算子示例。
- [ ] **阶段 2 · AFSM v0.6 双向伸展**：小端合入 `kernel-json-ir`，打通 `freestandingC99Options` → `dessen` RV32IM(C) `.bin` 的最小可运行闭环；大端在已有 `StagedCircuit` + Epoch-Barrier 之上补齐层次 Statechart、显式 Petri Net 静态检查、多分区 `Superstep` 与 `LatticeChan`（CALM 单调区 vs 屏障切口标注）。
- [ ] **阶段 3 · “一大一小”标志性汇合 Demo**：做一个**离线边缘微设备记账 + 分布式周期清算**闭环——边缘端在 `dessen` 沙箱里跑 AFSM 编译出的零 UB Statechart 内核记录单调离线日志 → 联网后经 AFSM `LatticeChan` 无协调汇聚 + `Durable`/`Effect` 持久化 → 周期过 Epoch-Barrier 运行 Vouch 验证的 `settle` 核；复杂路由优化器（`plan`）以不可信微二进制运行在 RV32 沙箱内并由 Vouch `executes_to` 验收，整条链路交由 `AFSM.DST` 做丢包、乱序、重放与崩溃混沌验证。

> [!WARNING] 不应越界的三条冷静红线
> 1. **生产高频热路径不用字节解释器**：`dessen` 解释器服务低频事件、边缘设备、不可信插件和确定性审计对拍绰绰有余，但 Vouch 的高频 `settlement_fast` 与 AFSM 的高频交易内核热路径仍走原生 C99 / 安全 Rust。
> 2. **形式化证明不下沉到机器码层**：Vouch `VCL` 的清晰与可审计性来自任意精度数学值语义，不要把证明义务压进 32 位回绕寄存器和原始指针。微沙箱只负责**执行隔离与小 TCB 运行时**。
> 3. **绝不强行合并 `AFSM.Kernel` 与 `Vouch VIR`**：前者面向零分配固定宽度标量同步电路（追求 4 后端位级零 UB），后者面向动态集合、任意精度整数与增量 CoW / Witness 隔离。两者通过窄契约协作，远胜强行合一导致双向退化。

---

## 参考与代码基线

- [Free-Ink/dessen](https://github.com/Free-Ink/dessen)（`v0.2.0` `master`，`vm/dessen_vm.h`、`freeink/DessenFreeInk.h`、`abi/freeink.api`、`host/Manifest.h`、`host/Session.h`、`docs/alternatives.md`）
- [PseudoPower/AFSM](https://github.com/PseudoPower/AFSM)（`v0.5.0.0` 及 `kernel-json-ir` 分支：`AFSM.Para`、`AFSM.Circuit.Concurrent`、`AFSM.Effect`、`AFSM.DST`、`AFSM.Rollback`、`AFSM.Kernel`、`AFSM.Codegen.C99`）
- [PseudoPower/vouch](https://github.com/PseudoPower/vouch)（Design v5 · S0/K0 Prototype 与进行中的 S1.1/K1.0：`vouch-kernel`、`vouch-vir`、`vouch-codegen-rust`、`docs/mvp-architecture.md`）
