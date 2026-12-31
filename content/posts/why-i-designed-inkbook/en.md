---
title: Why I Designed a New E-Book Format for E-Ink Readers: Inside InkBook (.ikb / .ikc)
subtitle: When your e-reader runs on a tiny MCU with a slow SD card and a 16-level grayscale panel, EPUB is way too heavy and plain TXT throws everything away. Here are the seven engineering decisions behind InkBook v1.0.
date: 2026-12-30
updated: 2026-12-30
series: E-Ink & Tiny Formats
tags: [InkBook, Binary Format, Embedded, C11, E-Ink]
summary: A deep dive into InkBook (.ikb whole book + .ikc atomic chapter), a zero-dependency C11 binary e-book format built for ESP32-S3/S31 e-ink readers: zero-transcode nesting, zero-image-read chapter open, orthogonal I4 grayscale codecs, 4-level CRC-32 with GF(2) combine, < 512 B stack frames, TEXT_VERBATIM cloud sync, and FatFS crash-safe writes.
---

Building an e-book reader on a phone or laptop is almost unfairly easy: unzip an EPUB, parse the XHTML and CSS, hand the text to the OS layout engine, decode the JPEGs, done in milliseconds.

Now shrink the hardware down to an **ESP32-S3 or ESP32-S31 microcontroller** wired to a FatFS SD card and a 16-level grayscale e-ink panel — and suddenly every comforting assumption falls apart:

1. **EPUB parsing is painfully heavy**: opening a chapter means scanning a ZIP Central Directory, running software DEFLATE, cleaning XHTML, and reconstructing headings, blockquotes, code blocks, footnotes, and illustrations from scratch.
2. **On-the-fly color image decoding wrecks latency and RAM**: even when the layout engine only wants an image's `(width, height)` to paginate a chapter, opening a JPEG/PNG means software IDCT/inflate, downscaling, and RGB-to-grayscale conversion — hundreds of milliseconds of stutter and megabytes of PSRAM spikes.
3. **Plain `.txt` throws away the book**: sure, a single sequential read opens fast, but headings, footnotes, quotes, code blocks, inline graphics, and figures vanish completely.
4. **Online streaming caches and local book archives split into two worlds**: an online client wants per-chapter atomic caching, resumable downloads, and missing-chapter placeholders; local transfer wants a single portable book file. Without a shared representation, you end up transcoding back and forth.

[**InkBook (`PseudoPower/inkbook`)**](https://github.com/PseudoPower/inkbook) is my answer: a frozen v1.0 binary format specification paired with a zero-dependency C11 core library (`libikb`). Instead of reciting every byte offset like a dry manual, let's walk through the **seven engineering choices** that give InkBook its personality.

---

## 1. The Signature Move: Isomorphic `.ikb` + `.ikc` Nesting With Zero-Transcode Conversion

InkBook uses **two file extensions backed by one isomorphic structure**:

- **`.ikc` (magic `IKC1`)**: a completely self-contained, position-independent atomic chapter block. **Every internal offset — tables, string pool, text, image blobs — is strictly relative to `0` (the start of that `IKC1` block)**, and the spec intentionally **forbids cross-chapter shared image pools**.
- **`.ikb` (magic `IKB1`)**: a whole-book container. After its 96-byte header, binary TLV metadata, optional cover, multi-level TOC, and fixed 32-byte Chapter Index, it **embeds `IKC1` blocks verbatim at 4-byte alignment**.

That single choice unlocks three huge wins:

1. **Zero-transcode pack & split**: merging N `.ikc` chapters into an `.ikb` (or splitting an `.ikb` back out) requires only a **constant 4 KiB copy buffer plus `N × 32 B` for the index** (just 16 KiB for a 500-chapter book) — **zero text decompression, zero image re-encoding, zero offset patching, and zero chapter CRC recomputation**.
2. **One reader codepath everywhere**: opening a chapter slice inside an `.ikb` (`ikb_open_chapter`) returns the exact same `ikc_reader_t` handle as opening a standalone `.ikc` file. The layout engine ([`ibreader`](https://github.com/PseudoPower/ibreader)) neither knows nor cares whether a chapter came from a local archive or a streaming cache directory.
3. **First-class partial books & repairable missing images**: a half-downloaded online book can still be packaged into a valid `.ikb` using explicit missing-chapter slots (`offset = 0, size = 0`, flagged `HAS_MISSING_CHAPTERS`), and images whose upstream source wasn't available yet carry `SOURCE_MISSING` / `HAS_MISSING_IMAGES` so the host can atomically regenerate that single `.ikc` later.

<figure class="diagram">
<svg viewBox="0 0 760 340" role="img" aria-label="InkBook IKB1 book container and IKC1 atomic chapter layout with 4-level CRCs">
  <defs>
    <marker id="arrow-ikb-en" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
    </marker>
  </defs>

  <!-- Left: IKB1 Container -->
  <rect x="14" y="14" width="318" height="312" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="1.5" />
  <text x="30" y="38" fill="var(--accent)" font-size="13.5" font-weight="700">.ikb Book Container (IKB1)</text>

  <rect x="28" y="50" width="290" height="36" rx="6" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.2" />
  <text x="40" y="67" fill="var(--text)" font-size="11.5" font-weight="700">0x00 · IKB1 Header (96 B fixed)</text>
  <text x="40" y="81" fill="var(--muted)" font-size="10">L1: header_crc32 (92 B) · Verify before allocating</text>

  <rect x="28" y="94" width="290" height="44" rx="6" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.1" />
  <text x="40" y="112" fill="var(--text)" font-size="11.5" font-weight="700">Metadata (TLV) · Cover (16B+img) · TOC</text>
  <text x="40" y="129" fill="var(--muted)" font-size="10">L2: Per-section CRC-32 · Shelf reads Meta+Cover only</text>

  <rect x="28" y="146" width="290" height="38" rx="6" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.1" />
  <text x="40" y="164" fill="var(--text)" font-size="11.5" font-weight="700">Chapter Index (N × 32 B)</text>
  <text x="40" y="178" fill="var(--muted)" font-size="10">L2: index_crc32 · Mirrors chapter headers + holes</text>

  <rect x="28" y="194" width="290" height="44" rx="6" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.5" />
  <text x="40" y="213" fill="var(--text)" font-size="11.5" font-weight="700">Embedded IKC1 #0 (4B aligned, verbatim)</text>
  <text x="40" y="229" fill="var(--muted)" font-size="10">Byte-identical to standalone .ikc · Zero-transcode slice</text>

  <rect x="28" y="246" width="290" height="30" rx="6" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.1" stroke-dasharray="4 3" />
  <text x="40" y="265" fill="var(--muted)" font-size="10.8">Chapter #1: Missing placeholder (offset=0, size=0)</text>

  <rect x="28" y="284" width="290" height="30" rx="6" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.2" />
  <text x="40" y="303" fill="var(--text)" font-size="10.8">Embedded IKC1 #2 … (strictly increasing offsets)</text>

  <!-- Connector Arrow -->
  <path d="M 318 216 C 350 216, 355 150, 390 150" fill="none" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-ikb-en)" />
  <text x="355" y="138" text-anchor="middle" fill="var(--accent)" font-size="10" font-weight="700">Base 0</text>
  <text x="355" y="151" text-anchor="middle" fill="var(--accent)" font-size="10" font-weight="700">Self-cont.</text>

  <!-- Right: IKC1 Atomic Chapter -->
  <rect x="396" y="14" width="350" height="312" rx="12" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.6" />
  <text x="412" y="38" fill="var(--accent)" font-size="13.5" font-weight="700">.ikc Atomic Chapter (IKC1) · Zero Image Read</text>

  <rect x="410" y="50" width="322" height="38" rx="6" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.2" />
  <text x="422" y="67" fill="var(--text)" font-size="11.5" font-weight="700">0x00 · IKC1 Header (64 B fixed)</text>
  <text x="422" y="82" fill="var(--muted)" font-size="10">L1: header_crc32 (56 B) · meta_text_size boundary</text>

  <!-- Front Half -->
  <rect x="410" y="96" width="322" height="114" rx="8" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.4" />
  <text x="422" y="114" fill="var(--tip-border)" font-size="11.3" font-weight="700">Front Half [0x40 .. meta_text_size) · Single Chapter Read</text>
  <rect x="422" y="122" width="298" height="24" rx="4" fill="var(--surface)" stroke="var(--border)" stroke-width="1" />
  <text x="430" y="138" fill="var(--text)" font-size="10.2">Spans[] (12B) · Footnotes[] (12B) · Images[] (40B w/ dims)</text>
  <rect x="422" y="151" width="298" height="24" rx="4" fill="var(--surface)" stroke="var(--border)" stroke-width="1" />
  <text x="430" y="167" fill="var(--text)" font-size="10.2">StringPool (footnotes / alt) + UTF-8 Text (RAW / LZ4_RAW)</text>
  <text x="422" y="198" fill="var(--muted)" font-size="10">L3: meta_text_crc32 · Full pagination info, zero image I/O</text>

  <!-- Back Half -->
  <rect x="410" y="218" width="322" height="96" rx="8" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.2" stroke-dasharray="5 3" />
  <text x="422" y="236" fill="var(--text)" font-size="11.3" font-weight="700">Back Half [meta_text_size .. total_size) · Lazy Per Page</text>
  <rect x="422" y="246" width="144" height="32" rx="4" fill="var(--surface)" stroke="var(--border)" stroke-width="1" />
  <text x="430" y="260" fill="var(--text)" font-size="10.5">Image Blob #0</text>
  <text x="430" y="273" fill="var(--muted)" font-size="9.5">I4 / I1 / JPEG · L4 CRC</text>
  <rect x="574" y="246" width="146" height="32" rx="4" fill="var(--surface)" stroke="var(--border)" stroke-width="1" />
  <text x="582" y="260" fill="var(--text)" font-size="10.5">Image Blob #1 …</text>
  <text x="582" y="273" fill="var(--muted)" font-size="9.5">Corrupt img → alt box only</text>
  <text x="422" y="302" fill="var(--muted)" font-size="10">Blobs loaded only when visible; bad blob never kills text</text>
</svg>
<figcaption>Figure 1: Isomorphic IKB1/IKC1 physical layout and four-level on-demand CRC-32 coverage.</figcaption>
</figure>

---

## 2. Zero-Image-Read Chapter Open & Orthogonal E-Ink Grayscale Codecs

How snappy a reader feels when entering a new chapter comes down to one boundary: `meta_text_size`.

- **Front half `[0x00 .. meta_text_size)`**: 64 B header + three fixed-stride tables (`Spans[]` 12 B, `Footnotes[]` 12 B, `Images[]` 40 B) + `StringPool` + UTF-8 `Text`.
- **Back half `[meta_text_size .. total_size)`**: tightly packed, 4-byte-aligned image blobs.

Because every image's `enc_w`, `enc_h`, `orig_w`, `orig_h`, `pixel_fmt`, `codec`, `data_offset`, `data_size`, and `data_crc32` live in the **front half**, `ikc_load_meta_and_text()` loads and verifies everything needed to paginate the entire chapter in one read — **never touching a single image blob on disk**. Blobs are fetched lazily only when the reader turns to a page containing them.

For pixels, InkBook decouples **pixel format (`pixel_fmt`)** from **compression codec (`codec`)**:

| `pixel_fmt` | Depth | Row `stride` | Best For |
| --- | --- | --- | --- |
| `IKB_PIX_I1` | 1 bpp | `(w + 7) / 8` | Line art, math formulas, fast DU/A2 refresh |
| `IKB_PIX_I2` | 2 bpp | `(w + 3) / 4` | 4-level diagrams, tiny footprint |
| **`IKB_PIX_I4`** | **4 bpp (default)** | `(w + 1) / 2` | Matches mainstream **GC16 16-level e-ink panels** at half the size of L8 |
| `IKB_PIX_L8` | 8 bpp | `w` | Device-side custom panel dithering |
| `IKB_PIX_JPEG` / `PNG` | Passthrough (`RAW`) | `0` | MCU online clients drop raw images straight to flash, probe dims from SOF/IHDR, and decode lazily via a host-injected decoder |

Native grayscale formats pair orthogonally with whichever of `RAW`, `PACKBITS`, or `LZ4_RAW` is smallest (guaranteed never to bloat):

- **`PACKBITS` (1)**: ~20 lines of C11 stateless byte RLE, strictly **row-independent** (no run crosses a row boundary), **0 bytes of decode scratch RAM**.
- **`LZ4_RAW` (2)**: pure C11 standard LZ4 Raw Block (adhering to the official last-5-literals rule and cross-tested directly against reference `liblz4`), **0 bytes of decode scratch RAM**, shared between PC-generated text and grayscale bitmaps.

> [!TIP] A Classic E-Ink Trap: Why Default Encoding Skips Dithering
> Pre-dithering illustrations at 640 px during `epub2ikb` conversion sounds clever — right up until a device with a 612 px text column has to downscale that dithered bitmap and turns it into psychedelic moiré stripes.
> InkBook therefore defaults to `--dither none` (nearest 16-level `I4` quantization). Writers should only set `DITHERED` when encoding at exact 1:1 target draw width — and if a reader ever *must* rescale a `DITHERED` image, it first box-averages the dither pattern back into smooth `L8` before re-quantizing with 4×4 Bayer dithering.

---

## 3. Four-Level On-Demand CRC-32 & Pure-C GF(2) `ikb_crc32_combine()`

Scanning a 50 MB illustrated book end-to-end on a slow SD card just to verify checksums ruins open time; skipping checksums lets a single torn write turn an untrusted length field into an MCU crash.

InkBook splits integrity into **four surgical tiers**:

1. **Level 1 (Headers)**: `IKB1.header_crc32` (92 B) and `IKC1.header_crc32` (56 B). **Headers are always verified before allocating a single byte.**
2. **Level 2 (Book Sections)**: independent CRCs for Metadata, Cover, TOC, and Chapter Index — the bookshelf only verifies Meta + Cover; the TOC screen only verifies TOC + Index.
3. **Level 3 (Chapter Front Half)**: `IKC1.meta_text_crc32` covers `[0x40 .. meta_text_size)`, verifying tables, string pool, and text without touching image blobs.
4. **Level 4 (Per-Image Blob)**: `Images[i].data_crc32` is checked lazily per visible figure. **A corrupted image degrades gracefully into an `alt` placeholder box without breaking the chapter.**

Two favorite low-level implementation details:

- **64-byte ROM CRC-32**: zero `zlib`, and instead of a 1 KiB 256-entry lookup table, `libikb` uses a **16-entry nibble table (just 64 bytes of const data)** for standard IEEE 802.3 CRC-32.
- **Pure-C `ikb_crc32_combine()` via GF(2) matrix squaring**: when streaming an `.ikc` out to a write-only sink, the `Images[]` table can't be finalized with `data_offset`/`data_size`/`data_crc32` until after the blobs are written. With `ikb_crc32_combine(crc_tables, crc_text, text_len)`, `ikc_write()` patches the finalized table CRC together with the already-computed text CRC in O(log len) — **never requiring `read_at` on the output stream!**

---

## 4. Built for Real MCUs: `< 512 B` Stack Gate & Zero Hidden Allocations

Plenty of "embedded-friendly" C libraries quietly blow up a 4–8 KiB FreeRTOS task stack with a casual `uint8_t buf[4096]` local variable.

`libikb` puts its discipline straight into the build flags and API surface:

- **Compile-time stack gate**: desktop builds enforce `-std=c11 -Wall -Wextra -Werror -Wpedantic -Wshadow` and **`-Wframe-larger-than=512`** on every core translation unit — any core function exceeding a 512-byte stack frame fails the build.
- **Zero external deps, zero host assumptions**: only `<stdint.h>`, `<stddef.h>`, `<stdbool.h>`, and `<string.h>`. Every multi-byte field is decoded with explicit little-endian shifts (**zero unaligned struct casts**), and every range and multiplication (`span_count * 12`, `stride * enc_h`) is checked in 64-bit math against overflow.
- **Zero-heap streaming scans**: `ikb_scan_index()` and `ikb_verify_index()` validate the entire Chapter Index in one O(n) pass using a 256 B stack buffer (**0 heap, `< 512 B` stack**). Even `ikb_read_meta()` and `ikb_read_toc()` support a zero-heap two-pass streaming mode when `scratch_alloc == NULL`.
- **Stateless I/O & explicit budgets**: `ikb_io_t` exposes only `read_at(offset, buf, n)` / `write_at` / `get_size` / `sync` with no hidden cursor, so chapter slices safely share one handle; allocations go through caller-injected `ikb_alloc_t` (for PSRAM routing) bounded by `ikb_limits_t`.

---

## 5. Solving the Cloud Sync Nightmare: `TEXT_VERBATIM` Length-Preserving Offsets

Anyone who has synced reading positions or highlights with an online reading service knows this pain: cloud backends track progress using **UTF-16 code-unit offsets into an upstream text stream**. The moment a converter deletes `\r` from `\r\n`, collapses blank lines, strips zero-width characters, or injects extra `\n` around block images, local offsets permanently drift from the cloud.

InkBook tackles this directly with `IKC1.flags` bit4 — **`TEXT_VERBATIM`**:

1. **Length-preserving sanitization**: forbidden control characters are replaced 1-for-1 instead of deleted (`\r` in `\r\n` → `U+200B`, lone `\r` → `\n`, out-of-code-block `\t` → space, other illegal controls → `U+200B`), keeping UTF-16 length invariant.
2. **Preserve blank-line separators, render at zero height**: original `\n\n` stays in `Text` to preserve offsets, while readers render empty paragraphs (including paragraphs containing only default-ignorable `U+200B`) at **zero height** under `TEXT_VERBATIM`.
3. **Inline-split block images**: block images don't force synthetic `\n` insertions under `TEXT_VERBATIM`; the layout engine splits the surrounding paragraph visually at render time.
4. **Exact bidirectional offset formula**: since every transform except inserting one `U+FFFC` (1 UTF-16 code unit) per image preserves length, mapping local UTF-8 offset `p` back to an image-free external UTF-16 offset is exact:

```text
ext_utf16(p) = utf16(p) - count(i where Images[i].text_offset < p)
```

---

## 6. Pragmatism for Power Loss & Future Evolution: FatFS Atomic Publish + Compat/Incompat Flags

Real battery-powered SD-card readers lose power mid-write, and real formats evolve past v1:

- **FatFS-aware two-file atomic publish**: POSIX gives you atomic overwrite via `rename(tmp, name)`, but **FatFS's `f_rename` fails if the destination already exists**! Spec §6.3 standardizes a `.tmp` + `.bak` protocol (write `.tmp` & sync → rename old to `.bak` → rename `.tmp` to live → unlink `.bak`) paired with boot-time recovery strictly scoped to `*.ikb`/`*.ikc` so it never clobbers unrelated `.bak` files owned by other firmware modules.
- **Compat vs Incompat flags**: taking a page from ext4 and Git, `flags` bits `0..7` are **compat** (unknown bits ignored by older readers) while bits `8..15` are **incompat** (unknown bits fail closed with `IKB_ERR_UNSUPPORTED`). Unknown Span `kind`s and Metadata TLV `tag`s are skipped gracefully, with dedicated private-extension ranges.
- **Byte-for-byte reproducibility**: all alignment padding bytes must be `0x00`, and `CREATED_AT` is omitted by default unless `SOURCE_DATE_EPOCH` or `--timestamp` is supplied. Run `epub2ikb` or `txt2ikb` twice on the same input and you get the exact same SHA-256.

---

## 7. Deliberate Non-Goals & Where InkBook Sits in the Five-Repo Stack

Formats age gracefully not because of everything you cram into them, but because of what you **refuse to include**. InkBook v1 draws five firm lines:

> [!WARNING] Five Things InkBook Refuses to Put in the Format
> 1. **No embedded fonts**: the format encodes content and semantics, never font binaries or point sizes.
> 2. **No pre-rendered page bitmaps as the primary representation**: font size, margins, and line spacing belong to the reader.
> 3. **No layout caches written back into `.ikb`/`.ikc`**: book files stay immutable and device-independent; volatile pagination caches live in a separate host cache directory.
> 4. **No cross-chapter shared image pool**: keeping every `.ikc` 100% self-contained is what makes zero-transcode `.ikc ↔ .ikb` conversion effortless.
> 5. **No built-in DRM/encryption**: transport encryption and online protocols live upstream; InkBook stays clean plaintext binary once unpacked.

That restraint lets the whole e-ink ecosystem stay cleanly layered into five unidirectional repositories:

<figure class="diagram">
<svg viewBox="0 0 760 220" role="img" aria-label="InkBook inside the five-repository cross-platform e-ink stack">
  <defs>
    <marker id="arrow-eco-en" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
    </marker>
  </defs>

  <!-- Sources -->
  <rect x="14" y="24" width="154" height="170" rx="10" fill="var(--surface-alt)" stroke="var(--border)" stroke-width="1.3" />
  <text x="91" y="48" text-anchor="middle" fill="var(--muted)" font-size="11.5" font-weight="700">Upstream Sources</text>
  <rect x="28" y="62" width="126" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="91" y="82" text-anchor="middle" fill="var(--text)" font-size="11">txt2ikb / epub2ikb</text>
  <rect x="28" y="104" width="126" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="91" y="124" text-anchor="middle" fill="var(--text)" font-size="10.8">libweread (.wrz→.ikc)</text>
  <rect x="28" y="146" width="126" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="91" y="166" text-anchor="middle" fill="var(--text)" font-size="10.8">ikb-merge (zero-copy)</text>

  <line x1="168" y1="109" x2="196" y2="109" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-eco-en)" />

  <!-- inkbook core -->
  <rect x="202" y="24" width="166" height="170" rx="10" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.8" />
  <text x="285" y="52" text-anchor="middle" fill="var(--warn-border)" font-size="13.5" font-weight="700">inkbook (libikb)</text>
  <text x="285" y="75" text-anchor="middle" fill="var(--text)" font-size="11">Pure C11 · Zero External Deps</text>
  <text x="285" y="96" text-anchor="middle" fill="var(--muted)" font-size="10.5">.ikb (IKB1) + .ikc (IKC1)</text>
  <text x="285" y="116" text-anchor="middle" fill="var(--muted)" font-size="10.5">CRC-32+combine · LZ4 · RLE</text>
  <text x="285" y="136" text-anchor="middle" fill="var(--muted)" font-size="10.5">I1/I2/I4/L8 · Stack &lt; 512 B</text>
  <text x="285" y="172" text-anchor="middle" fill="var(--warn-border)" font-size="10.3" font-weight="700">Font- &amp; Screen-Agnostic</text>

  <line x1="368" y1="109" x2="396" y2="109" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-eco-en)" />

  <!-- ibreader -->
  <rect x="402" y="24" width="164" height="170" rx="10" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.5" />
  <text x="484" y="52" text-anchor="middle" fill="var(--info-border)" font-size="13.5" font-weight="700">ibreader</text>
  <text x="484" y="75" text-anchor="middle" fill="var(--text)" font-size="11">Layout · Raster · PAL · UI</text>
  <text x="484" y="96" text-anchor="middle" fill="var(--muted)" font-size="10.5">Integer CJK Kinsoku + Latin</text>
  <text x="484" y="116" text-anchor="middle" fill="var(--muted)" font-size="10.5">I4/I1 Raster + Anchor Reflow</text>
  <text x="484" y="136" text-anchor="middle" fill="var(--muted)" font-size="10.5">ibr_provider_t Plugin ABI</text>
  <text x="484" y="172" text-anchor="middle" fill="var(--info-border)" font-size="10.3" font-weight="700">Pixel-Identical Everywhere</text>

  <line x1="566" y1="109" x2="594" y2="109" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrow-eco-en)" />

  <!-- Targets -->
  <rect x="600" y="24" width="146" height="170" rx="10" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.4" />
  <text x="673" y="48" text-anchor="middle" fill="var(--tip-border)" font-size="11.5" font-weight="700">Host Targets</text>
  <rect x="612" y="62" width="122" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="673" y="82" text-anchor="middle" fill="var(--text)" font-size="10.5">ESP32-S3 / S31 FW</text>
  <rect x="612" y="104" width="122" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="673" y="124" text-anchor="middle" fill="var(--text)" font-size="10.5">Raspberry Pi E-Ink</text>
  <rect x="612" y="146" width="122" height="32" rx="6" fill="var(--surface)" stroke="var(--border)" />
  <text x="673" y="166" text-anchor="middle" fill="var(--text)" font-size="10.5">macOS/Linux SDL2</text>
</svg>
<figcaption>Figure 2: InkBook as a pure data layer — unifying local and streaming sources upstream while feeding identical rendering across desktop, Linux e-ink, and ESP32 hardware.</figcaption>
</figure>

After three rounds of spec reviews, ASan/UBSan runs, and fuzz targets (`fuzz_codec`, `fuzz_ikc`, `fuzz_ikb`), my biggest takeaway is refreshingly simple: **a disciplined, self-contained binary format that stays honest about its boundaries quietly deletes half the complexity of everything built on top of it.**

If you're tinkering with e-ink readers, ESP32 firmware, or just have a soft spot for tight C11 binary formats, come poke around the repos:

- Format spec, C11 core & CLI converters: [PseudoPower/inkbook](https://github.com/PseudoPower/inkbook) (full spec in `docs/design.md`)
- Cross-platform layout & software rasterizer engine: [PseudoPower/ibreader](https://github.com/PseudoPower/ibreader)
