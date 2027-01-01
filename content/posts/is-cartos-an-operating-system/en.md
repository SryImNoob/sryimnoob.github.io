---
title: Is CartOS an Operating System? Follow the Music
subtitle: One press of the Home key explains why CartOS has two levels of scheduling, what a 24 KiB reader does with 4 MiB, and why I took “microkernel” out of the project description.
date: 2027-01-01
updated: 2027-01-01
series: Cross-Project Architecture
tags: [CartOS, Architecture, Embedded, E-Ink, RISC-V]
summary: The music app has exited, but the song keeps playing. Following a single app switch through CartOS reveals who schedules the work, who pays for the pixels, and how the design compares with Linux, seL4, Android, and CrossPoint Reader.
---

Open Music in the [CartOS](https://github.com/PseudoPower/cartos) desktop host, hit Play, press H to go home, then pick up where you left off in a book. Turn a couple of pages. The music keeps playing.

My phone does that every day.

The catch is a rule I put in CartOS to save RAM. **Each host instance runs at most one foreground app at a time.** By the time the launcher appears, the host has freed the music app’s state. By the time the book opens, it has unloaded the launcher too.

So who’s playing the song?

The desktop replay and the device code below come from [the same CartOS revision](https://github.com/PseudoPower/cartos/tree/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55).

## Where Music goes when I press Home

Here’s a stretch of the [desktop replay test](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/tests/desktop/replay/tour.txt#L66-L74). The two taps use the actual UI labels for Play and Read.

```text
tap 播放
key home
app launcher
audio playing
tap 阅读
app inkbook_reader
swipe left
wait 4000
swipe left
```

My favorite lines are the two next to each other. `app launcher` asks which app is in the foreground. `audio playing` asks what the player is doing. We can ask those questions independently because the answers live in different places.

Music owns the play button, the elapsed time display, and the rest of its UI state. Tapping Play sends a request through `audio.v1` to the host’s audio service. That service owns the open file, the playback position, and the audio buffers. On a switch, CartOS Core reclaims the outgoing app’s handles and tells the UI service to tear down its screen. The audio service charges playback to a separate background budget and carries on.

<figure class="diagram">
<svg viewBox="0 0 540 228" role="img" aria-label="Music, Launcher and Reader take turns in the foreground. The host audio service keeps playing across both switches.">
  <g fill="var(--muted)" font-size="18" font-weight="600">
    <text x="6" y="25">Foreground app</text>
    <text x="534" y="25" text-anchor="end">Time →</text>
    <text x="6" y="149">Host audio service</text>
  </g>
  <g text-anchor="middle" fill="var(--text)" font-size="22" font-weight="650">
    <rect x="6" y="42" width="166" height="60" rx="9" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.5"/>
    <text x="89" y="80">Music</text>
    <rect x="187" y="42" width="166" height="60" rx="9" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.5"/>
    <text x="270" y="80">Launcher</text>
    <rect x="368" y="42" width="166" height="60" rx="9" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.5"/>
    <text x="451" y="80">Reader</text>
  </g>
  <path d="M179.5 39 V220 M360.5 39 V220" stroke="var(--muted)" stroke-dasharray="4 6" opacity=".55"/>
  <rect x="6" y="163" width="528" height="56" rx="9" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.5"/>
  <path d="M30 187v8 M38 182v18 M46 186v10 M54 178v26 M62 185v12 M70 175v32 M78 182v18 M86 187v8 M94 184v14 M102 178v26 M110 183v16 M118 186v10 M126 184v14 M134 173v36 M142 180v22 M150 177v28 M158 183v16 M166 185v12 M174 188v6 M182 187v8 M190 180v22 M198 175v32 M206 184v14 M214 179v24 M222 177v28 M230 187v8 M238 184v14 M246 186v10 M254 181v20 M262 174v34 M270 177v28 M278 185v12 M286 181v20 M294 187v8 M302 185v12 M310 183v16 M318 175v32 M326 183v16 M334 180v22 M342 181v20 M350 188v6 M358 186v10 M366 179v24 M374 185v12 M382 176v30 M390 174v34 M398 184v14 M406 185v12 M414 182v18 M422 179v24 M430 186v10 M438 182v18 M446 176v30 M454 180v22 M462 187v8 M470 188v6 M478 181v20 M486 184v14 M494 179v24 M502 186v10 M510 187v8" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/>
</svg>
<figcaption>Two app switches, one track. The waveform illustrates continuity.</figcaption>
</figure>

Open Music again and the new UI can ask the service where the track is. There’s a cost to this arrangement. If I want the reader to reopen on the right page, I have to save the reading position somewhere. The local variable that held it is long gone.

[A second test](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/tests/desktop/test_audio.c#L461-L475) plays a WAV file on a real worker thread, switches foreground apps 100 times, then checks that the track is the same, playback has advanced, and the simulated audio output recorded zero gaps. That gives me a useful desktop regression test. Audio timing on the board still needs a hardware test.

## How much of the OS does the firmware provide?

I originally described CartOS Core in the README as a “pure C11 microkernel.” Then I looked at how much of the work I normally associate with an OS lived elsewhere. Thread scheduling, memory allocation, device drivers. What did the OS in CartOS stand for?

It helps to unpack the word *firmware*. In the [ESP32 e-reader integration plan](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/docs/m4-plan.md), a single flash image will contain FreeRTOS, a board support package, the product’s startup and power management code, CartOS, and a handful of built-in apps. On macOS and Linux, the same CartOS Core links into an ordinary desktop program.

Here’s how I describe it now.

> **CartOS is an application platform for embedded devices.** To an app developer, it defines how an app starts, which services it can use, and what gets reclaimed on exit. To a device builder, it’s a set of libraries that fit into an existing system.

### Which scheduler can stop an infinite loop?

The [desktop event loop](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/hosts/desktop/desk.c#L483-L506) calls this function on each pass.

```c
const cart_pump_result_t r = cart_host_pump(d->host, 50000u, 4000u);
```

The underlying OS decides which thread gets the CPU. Once the event loop has it, Core decides whether to dispatch a new event or resume unfinished work. The host gives the runner a budget of 50,000 guest instructions and a time budget of four milliseconds for this pass.

Suppose the app hits `while (1) {}`. What happens four milliseconds later?

- **A built-in native app** runs as a C callback. The OS can preempt the UI thread and let the audio thread run. When the UI thread gets the CPU back, it’s still in that loop. Core is waiting for the callback to return. The screen can stay frozen indefinitely.
- **A VM cartridge** runs in short bursts. The [runner](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/runtime/runners/rv32vm/rv32vm_runner.c#L274-L302) gives the interpreter at most 1,024 instructions at a time before checking the clock again. When the budget for one pass runs out, the host gets control back. It can resume the cartridge on the next pass. A separate timeout for the whole event lets Core terminate a stuck app and, in launcher mode, return to the built-in home screen.

Four milliseconds is a budget. A synchronous call into a native service can still overrun it. If that service blocks on a slow read, the interpreter has to wait too.

### Does the reader need 24 KiB or 4 MiB?

Three numbers in the [reader’s manifest](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/apps/inkbook_reader/inkbook_reader.json) look odd together.

| Field | Value | What it covers |
|---|---:|---|
| `ram_bytes` | 24 KiB | The VM cartridge’s writable region, including stack and data |
| `host_memory_min_bytes` | 1 MiB | The smallest host service budget the app can run with |
| `host_memory_preferred_bytes` | 4 MiB | The budget the app would like, with room for work such as rendering ahead |

When I [wrote about InkBook](../../why-i-designed-inkbook/en/), I was trying to save trips to the SD card. Once the page is laid out, a different question takes over. Who holds the bitmap, and when can we free it? The app can get by with a handle to the page. The pixels live in native service memory.

Suppose a device sets aside 4 MiB for services working on behalf of foreground apps. The display is still reading a 512 KiB bitmap from the app we just unloaded. The incoming app would like all 4 MiB. The most Core can grant it is **3.5 MiB**. The old handle can expire immediately, but the pixels have to survive until the last reader lets go. Even if that happens a millisecond later, the new app’s grant stays put for this run.

That’s the job of [Core’s memory ledger](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/core/src/cart_mem.c#L47-L65). It tracks app resources, shared system caches, and background work separately. A grant sets a ceiling. The allocator still has to find a suitable block of memory. On ESP32, the [ESP-IDF allocator](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/system/mem_alloc.html) also has to account for requirements such as DMA access and whether the block needs to live in internal RAM or can go in PSRAM.

### Why the stopwatch fits and the reader doesn’t

The [M5Stack Cardputer ADV music player](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/hosts/cardputer_adv/main/main.c#L440-L498) now runs on real hardware. At boot, the firmware scans the microSD card’s `apps` directory. Put [`stopwatch.cart`](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/apps/stopwatch/stopwatch.json) there and you can open it from the launcher. The main task reads keys, draws the UI, and calls `cart_host_pump()`. A separate FreeRTOS task decodes audio.

This device happens to have **two different 48 KiB limits**. One caps [the cartridge’s writable region](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/hosts/cardputer_adv/main/main.c#L42-L46). The other caps [host service memory for a foreground app](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/profiles/cart_profile.c#L40-L69). The stopwatch needs 12 KiB of writable memory and two services, UI and timers. The reader’s 24 KiB fits the first limit too. But its minimum service budget is 1 MiB, and the player doesn’t even ship with `reader.v1`.

That’s what I want the manifest to tell me. When someone taps an icon, the launcher should be able to explain what’s missing while the music keeps playing.

### Who knows this is an e-ink screen?

The reader asks `reader.v1` to lay out a page and hands the resulting handle to `ui.tree.v1`. When it commits the UI, it can hint that speed matters more than image quality this time. The UI backend sends pixels through [`cart_panel_t`](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/modules/include/cart_panel.h).

On a computer, that path ends in an SDL2 window. On the planned reader, it will end in an e-ink adapter and a driver that handle waveform selection and timing. Swap the panel and the app still only needs to know which page the reader wants next.

## CartOS alongside four other systems

I used to count how many OS features a project implemented. Now I start with two questions. Who gets to put a thread on a CPU? Who defines the interface an app can rely on?

| System | Who manages the machine? | How are apps and services organized? |
|---|---|---|
| A traditional monolithic system such as Linux | The kernel schedules threads and manages virtual memory. Most drivers run in kernel space. | Processes use system calls. Different app frameworks can coexist. |
| A microkernel system built on seL4 | The privileged kernel provides scheduling, address space operations, and interprocess communication. | Drivers and file systems can run as isolated user-space components. |
| Android | Linux provides scheduling, memory protection, and drivers. | The framework and system services manage components. Apps get separate processes and identities by default. |
| CartOS | The host OS, platform libraries, and board drivers | One foreground app per instance, shared services, and a common ABI for native apps and VM cartridges. |
| CrossPoint Reader | FreeRTOS tasks and board interfaces in ESP32 firmware | Built-in activities organize reading. Some builds can also run Dessen apps. |

### Why I dropped the microkernel label

[Linux](https://docs.kernel.org/admin-guide/mm/concepts.html) and [seL4](https://www.sel4.systems/About/seL4-whitepaper.pdf) draw the kernel boundary in different places. Even with drivers in user space, seL4 still [schedules threads](https://docs.sel4.systems/Tutorials/threads.html) and controls [hardware page table operations](https://docs.sel4.systems/Tutorials/mapping.html).

CartOS borrows the idea of separating general mechanisms from individual services. Registering the layout engine as a service gives its callers a well-defined interface. The engine usually shares an address space with Core. A bad write in the native layout engine can still take down the host.

That’s why I now call `cart_host` the **application runtime core**. “Microkernel” invites a reader to assume that the services live in separate protection domains. The VM checks the memory accesses of the cartridge it interprets. Those checks don’t extend to the native modules.

### Where Android is a closer match

Read the [Android architecture diagram](https://source.android.com/docs/core/architecture) from the app down and the division of work looks familiar. An APK and its manifest describe the app, ART runs managed code, the framework manages components, and system services expose device capabilities. On the CartOS side, those roles roughly map to the `.cart` file and manifest, CartVM, Core’s lifecycle machinery, and the SDK and service ABI.

The analogy breaks down at isolation. Android’s [app sandbox](https://source.android.com/docs/security/app-sandbox) relies on Linux processes, UIDs, and SELinux, and it covers native code too. CartOS reserves native entry points for trusted built-ins. Independently distributed cartridges run inside the VM. A service call can be as simple as a C callback in the same process.

### The closest neighbor is CrossPoint Reader

I wrote about dessen in [an earlier piece on small RISC-V sandboxes](../../micro-sandboxes-to-calm-orchestration/en/). Looking at CrossPoint Reader again, I found the two stories meeting there.

CrossPoint uses an [ActivityManager](https://github.com/crosspoint-reader/crosspoint-reader/blob/develop/src/activities/ActivityManager.cpp) to organize Home, reading, and settings. Its [SD card plugins](https://github.com/crosspoint-reader/crosspoint-reader/blob/develop/docs/sd-plugins.md) can provide catalogs and downloads, or include scripts that run in a browser. Builds of the `develop` branch with Dessen enabled can run `app.bin`, replace the home screen, and fall back to the built-in launcher. The [Dessen activity](https://raw.githubusercontent.com/crosspoint-reader/crosspoint-reader/develop/src/activities/plugins/DessenAppActivity.cpp) also limits app memory and instruction counts.

The question that best separates the two projects for me is **what’s left if you take out the reader?**

CrossPoint organizes navigation and content around a reading device. In CartOS, the reader is an app that depends on `reader.v1`. A product can swap in a compatible layout engine, or leave out the reading service entirely and build a music player. That’s how the Cardputer ADV player came about.

## What deserves a firmware update?

If I change the panel tomorrow, I’m happy to update the driver. If two reading apps need better Chinese line breaking, I want to maintain one layout engine. If WeRead renames a field in an API response, I’d like the user to replace `weread.cart` and get back to the book.

That last one is still a [design goal](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/docs/design.md#64-weread-与-libweread-的方案-c). It depends on the host already providing enough networking, storage, and layout support. The macOS and Linux hosts and the Cardputer ADV player can already switch between built-in apps and VM cartridges. The ESP32 e-ink reader port is still on the roadmap.

That’s the test I keep coming back to. **Closing Music should leave the song playing. Changing a book source should leave the display driver alone.** What can change independently tells me more about this design than the two letters at the end of its name.

[Try CartOS on a computer](https://github.com/PseudoPower/cartos#在电脑上试用) · [Architecture notes in the repository (Chinese)](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/docs/positioning.md)
