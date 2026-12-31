---
title: 为什么给墨水屏造一个新电子书格式？拆解 InkBook（.ikb / .ikc）的二进制设计
subtitle: 当阅读器跑在只有几百 KB SRAM、慢速 SD 卡和 16 阶灰阶墨水屏的 MCU 上时，EPUB 太重、TXT 太糙。这篇笔记拆解纯 C11 零依赖格式 InkBook v1.0 背后的七个核心工程决策。
date: 2026-12-30
updated: 2026-12-30
series: 墨水屏与极简格式
tags: [InkBook, Binary Format, Embedded, C11, E-Ink]
summary: 为 ESP32-S3 / ESP32-S31 墨水屏阅读器设计的纯 C11 零依赖电子书格式 InkBook（.ikb 整书 + .ikc 单章）：同构嵌套与零转码互转、开章零读图、I4 灰度正交压缩、四级按需 CRC-32 与 GF(2) 合并、512 B 栈帧约束、TEXT_VERBATIM 等长进度映射与 FatFS 掉电原子落盘。
---

如果你在 macOS 或手机上做电子书阅读器，EPUB 几乎是默认答案——解压 ZIP、解析 XHTML/CSS、丢给系统文字排版和图片解码库，几毫秒搞定。

但一旦把场景换到**资源受限的墨水屏 MCU**（比如 ESP32-S3 / ESP32-S31 + SD 卡 FatFS + 16 阶灰阶 E-Ink 面板），EPUB 立刻暴露出一连串让人抓狂的现实痛点：

1. **解析链太重**：每次开章都要扫 ZIP Central Directory、流式解 DEFLATE、跑 XHTML 词法清洗，再把标题、引用、代码块、脚注和插图重新拼回内存。
2. **彩色图片现场解码吃爆内存与延迟**：哪怕排版阶段只是想知道一张插图的宽高，也得打开图片文件、软件跑 JPEG IDCT 或 PNG inflate、缩放再转灰度——动辄几百毫秒卡顿和数 MB PSRAM 峰值。
3. **纯 TXT 又太糙**：单次顺序读确实秒开，但标题层级、引用、代码块、脚注、行内小图和插图全丢光了。
4. **“在线按章流式缓存”与“本地整书归档”天然割裂**：在线阅读客户端需要按章下载、断点续传、边读边下（允许缺章）；本地传书与归档需要单文件整书容器。如果两头各用一套格式，合并与拆章就得反复转码。

[**InkBook (`PseudoPower/inkbook`)**](https://github.com/PseudoPower/inkbook) 就是为了解决这一组具体矛盾而冻结的 v1.0 二进制格式标准与纯 C11 零依赖库（`libikb`）。这篇笔记不照抄字段手册，而是把整个格式里最关键的 **7 个工程决策** 拆开讲透。

---

## 一、最核心的一刀：`.ikb` 与 `.ikc` 同构嵌套，零转码互转

InkBook 最有辨识度的设计是**双后缀同构模型**：

- **`.ikc`（魔数 `IKC1`）**：自包含的单章原子块。**块内所有偏移（结构表、字符串池、正文、图片 Blob）都严格相对于本块起点 `0`**，且规范刻意**禁止跨章共享图片池**。
- **`.ikb`（魔数 `IKB1`）**：整书容器。头部之后放元数据（二进制 TLV）、封面、多级目录（TOC）和定长 32 B/条的 Chapter Index，紧接着**按 4 字节对齐逐字节原样嵌入若干 `IKC1` 块**。

这个决定立刻换来三个巨大的工程红利：

1. **零转码合并与拆章**：把多份 `.ikc` 合并成 `.ikb`（或把 `.ikb` 拆回 `.ikc`），只需要 **4 KiB 恒定拷贝缓冲 + `N × 32 B` 索引缓冲**（500 章索引仅 16 KiB）——**零正文解压、零图片重编、零内部偏移改写、零章内 CRC 重算**。
2. **读写路径完全统一**：从整书打开某章（`ikb_open_chapter`）返回的 `ikc_reader_t` 切片句柄，与直接打开独立 `.ikc` 文件得到的句柄**完全一致**。上层排版引擎（[`ibreader`](https://github.com/PseudoPower/ibreader)）根本不关心这一章来自本地整书还是在线缓存目录。
3. **原生支持缺章与缺图占位**：在线阅读器缓存了一半的书也能直接归档成合法 `.ikb`——未下载章节在 Chapter Index 中写入 `offset = 0, size = 0` 的缺章占位并置 `HAS_MISSING_CHAPTERS`；写出时源图暂不可得的插图可标记 `SOURCE_MISSING` 与 `HAS_MISSING_IMAGES`，等网络补齐后原位重生成 `.ikc` 原子替换即可。

<figure class="diagram">
<svg viewBox="0 0 760 340" role="img" aria-label="InkBook IKB1 整书容器与 IKC1 单章原子块物理布局及四级 CRC">
  <defs>
    <marker id="arrow-ikb-zh" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
    </marker>
  </defs>

  <!-- Left: IKB1 Container -->
  <rect x="14" y="14" width="318" height="312" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="1.5" />
  <text x="30" y="38" fill="var(--accent)" font-size="13.5" font-weight="700">.ikb 整书容器（IKB1）</text>

  <rect x="28" y="50" width="290" height="36" rx="6" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.2" />
  <text x="40" y="67" fill="var(--text)" font-size="11.5" font-weight="700">0x00 · IKB1 Header（96 B 固定）</text>
  <text x="40" y="81" fill="var(--muted)" font-size="10.2">L1: header_crc32 覆盖前 92 B · 先验头再分配</text>

  <rect x="28" y="94" width="290" height="44" rx="6" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.1" />
  <text x="40" y="112" fill="var(--text)" font-size="11.5" font-weight="700">Metadata (TLV) · Cover (16B+图) · TOC</text>
  <text x="40" y="129" fill="var(--muted)" font-size="10.2">L2: 各自独立 CRC-32 · 书架只读 Meta+Cover</text>

  <rect x="28" y="146" width="290" height="38" rx="6" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.1" />
  <text x="40" y="164" fill="var(--text)" font-size="11.5" font-weight="700">Chapter Index（N × 32 B）</text>
  <text x="40" y="178" fill="var(--muted)" font-size="10.2">L2: index_crc32 · 镜像章头字段 · 支持缺章占位</text>

  <rect x="28" y="194" width="290" height="44" rx="6" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.5" />
  <text x="40" y="213" fill="var(--text)" font-size="11.5" font-weight="700">Embedded IKC1 #0（4B 对齐，原样嵌入）</text>
  <text x="40" y="229" fill="var(--muted)" font-size="10.2">与独立 .ikc 逐字节等价 · 零转码切片打开</text>

  <rect x="28" y="246" width="290" height="30" rx="6" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.1" stroke-dasharray="4 3" />
  <text x="40" y="265" fill="var(--muted)" font-size="11">Chapter #1：缺章占位（offset=0, size=0）</text>

  <rect x="28" y="284" width="290" height="30" rx="6" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.2" />
  <text x="40" y="303" fill="var(--text)" font-size="11">Embedded IKC1 #2 … （严格偏移递增）</text>

  <!-- Connector Arrow -->
  <path d="M 318 216 C 350 216, 355 150, 390 150" fill="none" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-ikb-zh)" />
  <text x="355" y="138" text-anchor="middle" fill="var(--accent)" font-size="10.5" font-weight="700">相对 0</text>
  <text x="355" y="152" text-anchor="middle" fill="var(--accent)" font-size="10.5" font-weight="700">自包含</text>

  <!-- Right: IKC1 Atomic Chapter -->
  <rect x="396" y="14" width="350" height="312" rx="12" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.6" />
  <text x="412" y="38" fill="var(--accent)" font-size="13.5" font-weight="700">.ikc 单章原子块（IKC1）· 开章零读图</text>

  <rect x="410" y="50" width="322" height="38" rx="6" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.2" />
  <text x="422" y="67" fill="var(--text)" font-size="11.5" font-weight="700">0x00 · IKC1 Header（64 B 固定）</text>
  <text x="422" y="82" fill="var(--muted)" font-size="10.2">L1: header_crc32 (56 B) · meta_text_size 分界线</text>

  <!-- Front Half -->
  <rect x="410" y="96" width="322" height="114" rx="8" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.4" />
  <text x="422" y="114" fill="var(--tip-border)" font-size="11.5" font-weight="700">前半段 [0x40 .. meta_text_size) · 开章一次读完</text>
  <rect x="422" y="122" width="298" height="24" rx="4" fill="var(--surface)" stroke="var(--border)" stroke-width="1" />
  <text x="430" y="138" fill="var(--text)" font-size="10.5">Spans[] (12B) · Footnotes[] (12B) · Images[] (40B 含宽高)</text>
  <rect x="422" y="151" width="298" height="24" rx="4" fill="var(--surface)" stroke="var(--border)" stroke-width="1" />
  <text x="430" y="167" fill="var(--text)" font-size="10.5">StringPool (脚注 / alt 文本) + UTF-8 Text (RAW / LZ4_RAW)</text>
  <text x="422" y="198" fill="var(--muted)" font-size="10.2">L3: meta_text_crc32 覆盖整段 · 排版所需信息 100% 齐备</text>

  <!-- Back Half -->
  <rect x="410" y="218" width="322" height="96" rx="8" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.2" stroke-dasharray="5 3" />
  <text x="422" y="236" fill="var(--text)" font-size="11.5" font-weight="700">后半段 [meta_text_size .. total_size) · 按页懒加载</text>
  <rect x="422" y="246" width="144" height="32" rx="4" fill="var(--surface)" stroke="var(--border)" stroke-width="1" />
  <text x="430" y="260" fill="var(--text)" font-size="10.5">Image Blob #0</text>
  <text x="430" y="273" fill="var(--muted)" font-size="9.5">I4 / I1 / JPEG · L4 CRC</text>
  <rect x="574" y="246" width="146" height="32" rx="4" fill="var(--surface)" stroke="var(--border)" stroke-width="1" />
  <text x="582" y="260" fill="var(--text)" font-size="10.5">Image Blob #1 …</text>
  <text x="582" y="273" fill="var(--muted)" font-size="9.5">坏图仅退化为 alt 框</text>
  <text x="422" y="302" fill="var(--muted)" font-size="10.2">翻到含图页才读对应 Blob；单图损坏不拖垮全章</text>
</svg>
<figcaption>图 1：IKB1 整书容器与 IKC1 单章原子块的同构物理布局，以及四级按需 CRC-32 边界。</figcaption>
</figure>

---

## 二、开章零读图 + E-Ink 原生灰度图像正交编码

在阅读器里，“翻进新的一章有多快”几乎决定了全部体感。InkBook 在 `IKC1` 中用 `meta_text_size` 把一章切成了泾渭分明的两半：

- **前半段 `[0x00 .. meta_text_size)`**：64 B Header + 三张定长小端结构表（`Spans[]` 12 B、`Footnotes[]` 12 B、`Images[]` 40 B）+ `StringPool` + 正文 `Text`。
- **后半段 `[meta_text_size .. total_size)`**：按 `Images[]` 下标紧排、4 字节对齐的图像 Blob。

关键在于：**每张图的编码宽高 `enc_w / enc_h`、原图宽高 `orig_w / orig_h`、像素格式、压缩算法、Blob 偏移与独立 `data_crc32` 全部前置在 `Images[]` 里**。开章时只需调用一次 `ikc_load_meta_and_text()`，读取并校验前半段即可完成整章排版与分页——**完全不碰磁盘上的任何一张图片**。只有真正翻到含图页时，才按需懒加载那一张图的 Blob。

在图像编码上，InkBook 把 **像素格式（`pixel_fmt`）** 和 **压缩算法（`codec`）** 正交解耦：

| `pixel_fmt` | 位深 | 行字节 `stride` | 典型场景 |
| --- | --- | --- | --- |
| `IKB_PIX_I1` | 1 bpp | `(w + 7) / 8` | 黑白线稿、公式、DU/A2 快刷 |
| `IKB_PIX_I2` | 2 bpp | `(w + 3) / 4` | 4 阶简图、极小体积 |
| **`IKB_PIX_I4`** | **4 bpp（默认推荐）** | `(w + 1) / 2` | 精准对应主流 E-Ink 面板 **GC16 16 阶灰阶**，体积比 L8 直接减半 |
| `IKB_PIX_L8` | 8 bpp | `w` | 交给固件按具体面板 LUT 定制抖动 |
| `IKB_PIX_JPEG` / `PNG` | 直通（`RAW`） | `0` | MCU 在线包不转码直落盘，写时从 SOF/IHDR 探测宽高，首次显示该页时经宿主注入解码器解码 |

原生像素格式可以正交搭配三种压缩方式（写端比较 `min(LZ4_RAW, PACKBITS, RAW)` 取最小，绝不膨胀）：

- **`RAW`（0）**：直接拷贝，零 CPU 开销；
- **`PACKBITS`（1）**：约 20 行 C11 的无状态字节 RLE，强制**按行独立编码**，解码工作内存 **0 字节**，适合极小 RAM MCU 逐行流式解码；
- **`LZ4_RAW`（2）**：纯 C11 自研标准 LZ4 Raw Block（遵守块尾 5 字节字面量规则，单测直接与官方 `liblz4` 交叉互操作），**解码工作内存 0 字节**，同时服务于 PC 端正文压缩与原生灰阶图压缩。

> [!TIP] 一个很容易踩的墨水屏坑：为什么默认**不在编码端做抖动**？
> 很多人会直觉地在 `epub2ikb` 转书时给每张图做 Floyd-Steinberg 抖动。但如果你在 PC 端按 640 px 做好了抖动，到了设备端正文区实际只有 612 px 宽需要缩放时，**对已抖动的图直接缩放会产生灾难性的摩尔纹**。
> 因此 InkBook 规范明确约定：默认 `--dither none` 按最近 16 阶灰度量化成 `I4`；只有在编码尺寸恰好等于目标绘制尺寸时才允许置位 `DITHERED`。即便读端真的需要对 `DITHERED` 图缩放，也会先用整数 box 面积平均把原抖动“揉回” `L8`，再按目标帧缓冲重新做 4×4 Bayer 有序抖动。

---

## 三、四级按需 CRC-32 与纯 C `ikb_crc32_combine()`

在慢速 SD 卡上，打开一本几十 MB 的图文书如果先做全盘校验，用户体验直接崩掉；可如果完全不做校验，SD 卡掉电或坏块产生的畸形长度字段又会瞬间把 MCU 打成 OOM 或越界崩盘。

InkBook 用**四级按需 CRC-32**解决了这个两难：

1. **Level 1（文件头）**：`IKB1.header_crc32`（覆盖前 92 B）/ `IKC1.header_crc32`（覆盖前 56 B）。**强制先验头再分配任何内存**。
2. **Level 2（书级元区）**：`meta_crc32`、`cover_crc32`、`toc_crc32`、`index_crc32` 各自独立——进书架只验 Meta + Cover，看目录只验 TOC + Index。
3. **Level 3（开章零读图）**：`IKC1.meta_text_crc32` 覆盖 `[0x40 .. meta_text_size)`，一次顺序读同时保护三张结构表、串池与正文。
4. **Level 4（单图懒校验）**：`Images[i].data_crc32` 翻到哪页验哪张。**单张图坏了只把该图退化成 `alt` 占位框，不拖垮整章文字和其他插图。**

实现上还有两个让我很得意的小洁癖：

- **64 字节 ROM 实现 CRC-32**：不依赖 `zlib`，也不用传统 1 KiB 的 256 项查表，而用 **16 项 nibble 查表（仅 64 B 静态常量表）** 算标准 IEEE 802.3 CRC-32。
- **纯 C 的 `ikb_crc32_combine()`（GF(2) 矩阵合并）**：流式写 `.ikc` 时，正文和图片还没写完前，`Images[]` 表里的 `data_offset / data_size / data_crc32` 还不知道，必须等图片全部流式写完后再回填前半段结构表。有了 GF(2) 矩阵平方实现的 `ikb_crc32_combine(crc_tables, crc_text, text_len)`，写端**不需要把磁盘上的正文再读回来重算 `meta_text_crc32`**——哪怕目标 `ikb_io_t` 压根不提供 `read_at`，也能纯流式写出合法的 `.ikc`！

---

## 四、给 MCU 写的库：`< 512 B` 栈帧门禁与零隐藏分配

很多号称“嵌入式可用”的 C 库，一进真实 MCU 任务（FreeRTOS task 栈常常只有 4–8 KiB）就因为某个函数里顺手开了个 `uint8_t buf[4096]` 爆栈。

`libikb` 把纪律直接写进编译选项与接口契约：

- **硬性编译门禁**：桌面构建默认对 `libs/ikb/src` 开启 `-std=c11 -Wall -Wextra -Werror -Wpedantic -Wshadow` 和 **`-Wframe-larger-than=512`**——任意核心函数栈帧超 512 字节直接编译失败。
- **零外部依赖、零主机假设**：核心只引 `<stdint.h>`、`<stddef.h>`、`<stdbool.h>`、`<string.h>`；所有多字节整数字段显式按字节小端移位解码，**绝不对磁盘缓冲区做结构体指针强转**（告别未对齐访问 UB 和字节序陷阱）；所有区段边界与乘法（如 `span_count * 12`、`stride * enc_h`）全部做 64-bit 防溢出检查。
- **零堆流式扫描**：`ikb_scan_index()` 与 `ikb_verify_index()` 用 256 B 栈上块单遍流式扫完整个 Chapter Index（验证 CRC、缺章约束与偏移严格递增），**0 堆内存、栈 < 512 B**；连 `ikb_read_meta()` 和 `ikb_read_toc()` 在 `scratch_alloc == NULL` 时都支持零堆两遍流式回调！
- **无状态随机 IO 与显式安全预算**：`ikb_io_t` 只暴露 `read_at(offset, buf, n)` / `write_at` / `get_size` / `sync`，不持文件游标，多个切片句柄安全共享；所有内存经调用方注入的 `ikb_alloc_t`（方便把正文和图片定向放到 PSRAM）并受 `ikb_limits_t` 软上限保护，防范畸形文件打爆内存。

---

## 五、躲开在线同步的大坑：`TEXT_VERBATIM` 等长偏移模型

做过在线阅读客户端（比如同步云端阅读进度、划线和想法）的同学一定踩过这个深坑：云端通常用**源文本流的 UTF-16 码元偏移**记阅读进度，一旦你在本地把 `\r\n` 删成 `\n`、折叠了多余空行、为了给插图独段插了额外 `\n` 或剥离了零宽字符，本地位置和云端进度立刻永久错位。

InkBook 专门在 `IKC1.flags` 中设计了 **`TEXT_VERBATIM`（bit4）** 来从根源解决它：

1. **控制字符只做等长替换，绝不删除**：`\r\n` 中的 `\r` 替换为 `U+200B`，孤立 `\r` 替换为 `\n`，代码块外的 `\t` 替换为空格，其余非法控制字符等长替换为 `U+200B`——UTF-16 长度一分不差。
2. **保留源段落分隔但零高度渲染**：`\n\n` 原样留在 `Text` 里占位，但在 `TEXT_VERBATIM` 模式下读端把空段落（含仅剩 `U+200B` 的段）按**零高度**排版，既不破坏偏移，也不多出奇怪空行。
3. **块级插图不强插换行**：普通模式下块级图 `U+FFFC` 必须独段；但在 `TEXT_VERBATIM` 下允许 `U+FFFC` 留在段落中间，由排版器就地视觉拆分，不为了排版污染偏移。
4. **精确可逆公式**：由于除每张图插入 1 个 `U+FFFC`（UTF-16 占 1 码元）外其余映射全部等长，任意本地 UTF-8 偏移 `p` 到外部无图 UTF-16 进度的换算精确成立：

```text
ext_utf16(p) = utf16(p) - count(i where Images[i].text_offset < p)
```

---

## 六、面向掉电与演进的现实主义：FatFS 原子发布 & Compat/Incompat 标志

真正跑在带电池的 SD 卡阅读器上，文件格式规范绝不能假装“写文件不会中途断电”，也不能假装“v1 永远不会演进”：

- **针对 FatFS 的双文件原子替换**：在 POSIX 上写 `<name>.tmp` + `fsync` + `rename` 就能原子覆盖；但嵌入式 **FatFS 的 `f_rename` 在目标已存在时会直接失败**！因此规范 §6.3 定死了 `.tmp` + `.bak` 四步发布协议（写 `.tmp` 刷盘 → 旧文件改名 `.bak` → `.tmp` 改名正式名 → 删除 `.bak`）与开机恢复规则，并严格规定**只扫描 `*.ikb` / `*.ikc` 及其 `.tmp`/`.bak`**，绝不误伤宿主其他模块有意保留的 `.bak` 备份。
- **Compat / Incompat 标志位切分**：借鉴 ext4 / Git 的经验，`IKB1` 和 `IKC1` 的 `flags` 低 8 位（`bit 0..7`）为 **compat 位**（旧读端不认识直接忽略），高 8 位（`bit 8..15`）为 **incompat 位**（旧读端看到未知置位必须 fail-closed 返回 `IKB_ERR_UNSUPPORTED`）。Span `kind` 和 Metadata TLV `tag` 同样支持未知安全跳过与私有扩展区。
- **逐字节确定性（Reproducible Output）**：所有对齐填充字节必须清 `0x00`；默认不写入 `CREATED_AT` 时间戳（仅当设置 `SOURCE_DATE_EPOCH` 或显式传 `--timestamp` 时写入）。同一输入跑两次 `epub2ikb` 或 `txt2ikb`，SHA-256 逐字节一致——CI 回归与跨端比对极度省心。

---

## 七、克制的“非目标”与五仓生态中的位置

一个二进制格式能长寿，往往不是靠“什么都塞进去”，而是靠**明确什么坚决不放进来**。InkBook v1 写死了五条“非目标”：

> [!WARNING] InkBook 坚决不放进格式里的五样东西
> 1. **不嵌字体文件**：格式只描述语义与内容，不绑定任何字体与字号；
> 2. **不把整页预渲染位图当主格式**：用户随时会调字号、换边距；
> 3. **不把分页/排版缓存写回 `.ikb`/`.ikc`**：保持书文件不可变与设备无关，易失分页缓存由宿主单放缓存目录；
> 4. **不做跨章共享图片池**：换取 `.ikc` 100% 自包含与 `.ikc ↔ .ikb` 零转码互转的极简优雅；
> 5. **不内建 DRM / 加密**：加解密与在线协议由上层处理，展开后才是干净透明的 `.ikc` / `.ikb`。

正是因为这份克制，整个墨水屏阅读器生态得以拆成职责极度干净的**五仓单向依赖架构**：

<figure class="diagram">
<svg viewBox="0 0 760 220" role="img" aria-label="InkBook 在五仓跨平台墨水屏生态中的位置">
  <defs>
    <marker id="arrow-eco-zh" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
    </marker>
  </defs>

  <!-- Sources -->
  <rect x="14" y="24" width="154" height="170" rx="10" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.3" />
  <text x="91" y="48" text-anchor="middle" fill="var(--muted)" font-size="11.5" font-weight="700">上游内容源</text>
  <rect x="28" y="62" width="126" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="91" y="82" text-anchor="middle" fill="var(--text)" font-size="11">txt2ikb / epub2ikb</text>
  <rect x="28" y="104" width="126" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="91" y="124" text-anchor="middle" fill="var(--text)" font-size="11">libweread (.wrz→.ikc)</text>
  <rect x="28" y="146" width="126" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="91" y="166" text-anchor="middle" fill="var(--text)" font-size="11">ikb-merge 零转码打包</text>

  <line x1="168" y1="109" x2="196" y2="109" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-eco-zh)" />

  <!-- inkbook core -->
  <rect x="202" y="24" width="166" height="170" rx="10" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.8" />
  <text x="285" y="52" text-anchor="middle" fill="var(--warn-border)" font-size="13.5" font-weight="700">inkbook (libikb)</text>
  <text x="285" y="75" text-anchor="middle" fill="var(--text)" font-size="11.2">纯 C11 零外部依赖</text>
  <text x="285" y="96" text-anchor="middle" fill="var(--muted)" font-size="10.8">.ikb (IKB1) + .ikc (IKC1)</text>
  <text x="285" y="116" text-anchor="middle" fill="var(--muted)" font-size="10.8">CRC-32+combine · LZ4 · RLE</text>
  <text x="285" y="136" text-anchor="middle" fill="var(--muted)" font-size="10.8">I1/I2/I4/L8 · 栈 &lt; 512 B</text>
  <text x="285" y="172" text-anchor="middle" fill="var(--warn-border)" font-size="10.5" font-weight="700">不绑字体 · 不绑分辨率</text>

  <line x1="368" y1="109" x2="396" y2="109" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-eco-zh)" />

  <!-- ibreader -->
  <rect x="402" y="24" width="164" height="170" rx="10" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.5" />
  <text x="484" y="52" text-anchor="middle" fill="var(--info-border)" font-size="13.5" font-weight="700">ibreader</text>
  <text x="484" y="75" text-anchor="middle" fill="var(--text)" font-size="11.2">排版 · 软光栅 · PAL · UI</text>
  <text x="484" y="96" text-anchor="middle" fill="var(--muted)" font-size="10.8">零浮点 CJK 避头尾混排</text>
  <text x="484" y="116" text-anchor="middle" fill="var(--muted)" font-size="10.8">I4/I1 软光栅 + 锚点重排</text>
  <text x="484" y="136" text-anchor="middle" fill="var(--muted)" font-size="10.8">ibr_provider_t 插件 ABI</text>
  <text x="484" y="172" text-anchor="middle" fill="var(--info-border)" font-size="10.5" font-weight="700">桌面与真机同源渲染</text>

  <line x1="566" y1="109" x2="594" y2="109" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-eco-zh)" />

  <!-- Targets -->
  <rect x="600" y="24" width="146" height="170" rx="10" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.4" />
  <text x="673" y="48" text-anchor="middle" fill="var(--tip-border)" font-size="11.5" font-weight="700">多端宿主</text>
  <rect x="612" y="62" width="122" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="673" y="82" text-anchor="middle" fill="var(--text)" font-size="10.8">ESP32-S3 / S31 固件</text>
  <rect x="612" y="104" width="122" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="673" y="124" text-anchor="middle" fill="var(--text)" font-size="10.8">树莓派 Linux E-Ink</text>
  <rect x="612" y="146" width="122" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="673" y="166" text-anchor="middle" fill="var(--text)" font-size="10.8">macOS/Linux SDL2</text>
</svg>
<figcaption>图 2：inkbook 作为纯数据格式层，向上游统一本地与在线源，向下游支撑桌面仿真器、树莓派与 ESP32 墨水屏硬件的同源渲染。</figcaption>
</figure>

写完整个格式规范和三轮评审（还配齐了 `fuzz_codec` / `fuzz_ikc` / `fuzz_ikb` 模糊测试与 ASan/UBSan），回头看最让我开心的事其实特别简单：**一个足够克制、自包含、对边界诚实的二进制格式，会反过来把整个阅读器架构的复杂度砍掉一大半。**

如果你也在折腾墨水屏阅读器、ESP32 固件或者喜欢看紧凑的 C11 二进制格式设计，欢迎去仓库逛逛：

- 格式核心与转换工具：[PseudoPower/inkbook](https://github.com/PseudoPower/inkbook)（规范全文见 `docs/design.md`）
- 跨平台排版与软光栅阅读引擎：[PseudoPower/ibreader](https://github.com/PseudoPower/ibreader)
