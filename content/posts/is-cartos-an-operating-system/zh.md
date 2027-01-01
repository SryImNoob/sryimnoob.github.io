---
title: CartOS 算操作系统吗？从一首没停的歌说起
subtitle: 按一下 Home，看看谁调度线程，谁为位图分配内存，以及我为什么把 README 里的「微内核」改成了「应用运行核心」。
date: 2027-01-01
updated: 2027-01-01
series: 跨项目架构笔记
tags: [CartOS, Architecture, Embedded, E-Ink, RISC-V]
summary: 在 CartOS 里，音乐应用退出后，歌还在放。顺着一次应用切换，看看谁在给前台派发事件、谁还持有上一页的位图、谁能打断死循环，再和 Linux、seL4、Android、CrossPoint Reader 做个对照。
---

在 [CartOS](https://github.com/PseudoPower/cartos) 的桌面宿主里，打开「音乐」，点播放，按 H 回到桌面，再点「阅读」。翻两页书，音乐还在放。

听起来挺平常。手机上每天都这么干。

麻烦在于，我给 CartOS 定了一条很省内存的规矩。**一个宿主实例同时只跑一个前台应用。** 进桌面时，音乐应用的状态已经释放了。再进阅读器，连桌面也卸载了。

那谁还在放歌？

下文用到的桌面回放和真机代码都取自 [CartOS 的同一版源码](https://github.com/PseudoPower/cartos/tree/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55)。

## 回到桌面时，音乐应用去了哪里

我很喜欢[桌面回放测试](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/tests/desktop/replay/tour.txt#L66-L74)里的这一小段。下面是测试脚本的原文。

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

最有意思的是挨在一起的两行，`app launcher` 和 `audio playing`。前者问「现在谁在前台」，后者问「播放器在干什么」。这两个问题可以分开问，因为答案分别由两个地方保存。

音乐应用持有播放按钮、时间显示和其他界面状态。点播放时，它通过 `audio.v1` 向宿主的音频服务发请求。后者持有播放位置、打开的文件和音频缓冲区。切换应用时，CartOS Core 回收旧应用的句柄，通知 UI 服务拆掉界面。音频服务的工作记在独立的后台账户里，照常继续。

<figure class="diagram">
<svg viewBox="0 0 540 228" role="img" aria-label="音乐应用、桌面和阅读器依次占据前台，宿主音频服务的播放跨过了两次切换。">
  <g fill="var(--muted)" font-size="18" font-weight="600">
    <text x="6" y="25">前台应用</text>
    <text x="534" y="25" text-anchor="end">时间 →</text>
    <text x="6" y="149">宿主音频服务</text>
  </g>
  <g text-anchor="middle" fill="var(--text)" font-size="22" font-weight="650">
    <rect x="6" y="42" width="166" height="60" rx="9" fill="var(--warn-bg)" stroke="var(--warn-border)" stroke-width="1.5"/>
    <text x="89" y="80">音乐</text>
    <rect x="187" y="42" width="166" height="60" rx="9" fill="var(--info-bg)" stroke="var(--info-border)" stroke-width="1.5"/>
    <text x="270" y="80">桌面</text>
    <rect x="368" y="42" width="166" height="60" rx="9" fill="var(--tip-bg)" stroke="var(--tip-border)" stroke-width="1.5"/>
    <text x="451" y="80">阅读器</text>
  </g>
  <path d="M179.5 39 V220 M360.5 39 V220" stroke="var(--muted)" stroke-dasharray="4 6" opacity=".55"/>
  <rect x="6" y="163" width="528" height="56" rx="9" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.5"/>
  <path d="M30 187v8 M38 182v18 M46 186v10 M54 178v26 M62 185v12 M70 175v32 M78 182v18 M86 187v8 M94 184v14 M102 178v26 M110 183v16 M118 186v10 M126 184v14 M134 173v36 M142 180v22 M150 177v28 M158 183v16 M166 185v12 M174 188v6 M182 187v8 M190 180v22 M198 175v32 M206 184v14 M214 179v24 M222 177v28 M230 187v8 M238 184v14 M246 186v10 M254 181v20 M262 174v34 M270 177v28 M278 185v12 M286 181v20 M294 187v8 M302 185v12 M310 183v16 M318 175v32 M326 183v16 M334 180v22 M342 181v20 M350 188v6 M358 186v10 M366 179v24 M374 185v12 M382 176v30 M390 174v34 M398 184v14 M406 185v12 M414 182v18 M422 179v24 M430 186v10 M438 182v18 M446 176v30 M454 180v22 M462 187v8 M470 188v6 M478 181v20 M486 184v14 M494 179v24 M502 186v10 M510 187v8" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/>
</svg>
<figcaption>切换两次前台，播放的始终是同一首歌。下方波形为示意。</figcaption>
</figure>

再打开音乐应用，新的界面向服务查询当前状态就行了。代价也很具体。如果想让阅读器回来时仍停在原来那一页，就得保存阅读进度。上一次运行留下的局部变量已经没了。

[另一个测试](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/tests/desktop/test_audio.c#L461-L475)把这件事做得更狠一点。它用真实工作线程播放一段 WAV，来回切换前台 100 次，最后检查曲目没变、播放位置在前进，模拟音频输出端记录的断流次数为零。这个数字来自桌面测试，真机时序还得在板子上单独验证。

## 操作系统的活儿都由谁来干

我最初在 README 里把 CartOS Core 叫作「纯 C11 微内核」。可一翻代码，线程调度、内存分配、设备驱动怎么全在别处？如果这些事情都让固件干了，名字里的 OS 指什么？

先把固件拆开看。按[墨水屏阅读器移植方案](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/docs/m4-plan.md)，烧进设备的一份镜像里，会同时有 FreeRTOS、板级支持包、产品自己的启动和电源管理代码、CartOS，以及若干内置应用。到了 macOS 和 Linux 上，同一套 CartOS Core 可以链接进一个普通桌面程序。

我现在更愿意这样介绍它。

> **CartOS 是面向嵌入式设备的应用运行平台。** 对应用开发者，它规定应用怎么启动、能用哪些服务、退出时哪些东西会被收走。对做设备的人，它是一组可以嵌进现有系统的库。

### 两层调度，谁能打断死循环

[桌面主循环](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/hosts/desktop/desk.c#L483-L506)每轮都会碰到这行代码。

```c
const cart_pump_result_t r = cart_host_pump(d->host, 50000u, 4000u);
```

底层操作系统先决定哪个线程拿到 CPU。主循环拿到 CPU 之后，Core 再决定是处理新事件，还是接着跑上次没完成的工作。这里给执行器的指令预算是 50,000 条，单轮的时间预算是 4 毫秒。

假设应用写了一个 `while (1) {}`，4 毫秒后会发生什么？

- **内置原生应用**直接调用 C 函数。底层系统可以抢占这个线程，安排音频线程继续工作。等 UI 线程重新拿到 CPU，它仍在那个循环里。Core 只能等回调返回，界面可能一直卡着。
- **VM 卡带**的指令由解释器分段执行。[执行器](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/runtime/runners/rv32vm/rv32vm_runner.c#L274-L302)每次最多交给解释器 1,024 条指令，然后再看时间。单轮预算用完就把控制权交回宿主，下一轮可以续跑。单个事件持续超时，Core 可以终止该应用，整机模式下回到内置桌面。

所以 4 毫秒是执行预算。它并不保证每次调用都会在 4 毫秒内返回，尤其是 VM 已经进入同步原生服务时。服务里要是做了一个很慢的阻塞读，解释器也得等。

### 阅读器到底要 24 KiB，还是 4 MiB

翻开[阅读器的清单](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/apps/inkbook_reader/inkbook_reader.json)，三个数字写在一起，很容易让人犯嘀咕。

| 字段 | 声明值 | 用途 |
|---|---:|---|
| `ram_bytes` | 24 KiB | VM 卡带自己的可写区，包括栈和数据 |
| `host_memory_min_bytes` | 1 MiB | 应用运行所需的最低宿主服务额度 |
| `host_memory_preferred_bytes` | 4 MiB | 希望拿到的宿主服务额度，宽裕时可以多做预渲染 |

在[上一篇写 InkBook 的文章](../../why-i-designed-inkbook/zh/)里，我关心的是怎样少读几次 SD 卡。等到一页书已经排好，问题就变成了这张位图由谁持有、何时能释放。应用只需要一个页面句柄，真正占地方的像素留在原生服务里。

假设产品给所有前台应用共留了 4 MiB，刚退出的应用还有一张 512 KiB 的位图正在被显示端读取。这时候新应用希望拿满 4 MiB，最多也只能获批 **3.5 MiB**。旧句柄可以立即失效，像素得等最后一个读取者放手。即使下一毫秒就还了这 512 KiB，已经发给新应用的额度也不会自动上涨。

这就是 [Core 的资源账本](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/core/src/cart_mem.c#L47-L65)要管的事。应用、系统共享缓存、后台工作分别记账。额度规定允许用多少，实际分配还要看底层堆有没有合适的空间。到了 ESP32 上，能不能用于 DMA、该放片内还是 PSRAM，又是 [ESP-IDF 分配器](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/system/mem_alloc.html)要回答的问题。

### 同一台真机，秒表能跑，阅读器为什么跑不了

现在 [M5Stack Cardputer ADV 上的播放器](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/hosts/cardputer_adv/main/main.c#L440-L498)已经能在真机上运行。固件启动时扫描 microSD 卡的 `apps` 目录，可以从桌面打开 [`stopwatch.cart`](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/apps/stopwatch/stopwatch.json)。主任务处理输入、绘制界面、调用 `cart_host_pump()`，另一个 FreeRTOS 任务负责音频解码。

这台机器上恰好有两个 **48 KiB**。[卡带可写区上限](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/hosts/cardputer_adv/main/main.c#L42-L46)是 48 KiB，[前台应用的宿主服务额度上限](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/profiles/cart_profile.c#L40-L69)也是 48 KiB。秒表只要 12 KiB 可写区和 UI、定时器两项服务。阅读器的 24 KiB 也能通过第一项检查，接下来却要至少 1 MiB 服务额度，还依赖这台播放器没有装配的 `reader.v1`。

这就是我想让应用清单回答的问题。用户点开一个图标时，桌面应该能说清楚缺了什么，原来正在播放的音乐也应该照常继续。

### 翻页键按下去，谁知道这是一块墨水屏

阅读器向 `reader.v1` 请求排版，把页面句柄交给 `ui.tree.v1`，提交界面时还可以表达这次更看重速度还是画质。UI 后端通过 [`cart_panel_t`](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/modules/include/cart_panel.h) 输出像素。

在电脑上，这条路通向 SDL2 窗口。按墨水屏阅读器的移植方案，它会通向面板适配器和驱动，由板级实现处理刷新波形与时序。换一块屏幕，阅读器仍然只需要知道用户想翻到哪一页。

## 把 CartOS 和四种系统放在一起

以前我会数一个项目实现了多少种 OS 功能。现在我更想先问两件事。谁能决定下一个拿到 CPU 的线程？谁定义一个应用可以依赖的接口？

| 系统 | 机器资源由谁管 | 应用或服务怎样组织 |
|---|---|---|
| 传统宏内核系统，以 Linux 为例 | 内核调度线程、管理虚拟内存，多数驱动在内核态 | 用户进程通过系统调用访问资源，应用框架可以独立选择 |
| 微内核系统，以 seL4 为例 | 特权内核提供线程调度、地址空间操作和进程间通信 | 驱动、文件系统等服务可放在相互隔离的用户态组件里 |
| Android | Linux 内核提供调度、保护与驱动 | 框架和系统服务管理应用组件，应用默认有独立进程和用户身份 |
| CartOS | 宿主 OS、平台库和板级驱动 | 一个前台实例，多个共享服务，原生应用与 VM 卡带共用 ABI |
| CrossPoint Reader | ESP32 固件使用 FreeRTOS 任务和板级接口 | 内置 Activity 组织阅读流程，部分构建还能运行 Dessen 应用 |

### 为什么我改掉了「微内核」

[Linux](https://docs.kernel.org/admin-guide/mm/concepts.html) 和 [seL4](https://www.sel4.systems/About/seL4-whitepaper.pdf) 对哪些功能留在内核里有不同取舍。即使把驱动搬到用户态，seL4 仍然直接[调度线程](https://docs.sel4.systems/Tutorials/threads.html)，控制[硬件页表操作](https://docs.sel4.systems/Tutorials/mapping.html)。

CartOS 借鉴了把通用机制和具体服务分开的思路。但把排版引擎注册成一个服务，只能说明调用方和实现方约定了接口。它跟 Core 通常还住在同一个地址空间里。原生排版引擎写坏了内存，整个宿主都有可能跟着崩。

所以我把 `cart_host` 改称**应用运行核心**。微内核这个词很容易让读者以为服务之间也有独立的保护域。现有的 VM 访存检查能约束卡带代码，保护范围到不了那些原生模块。

### Android 给了我一个更贴切的参照

把 [Android 的架构图](https://source.android.com/docs/core/architecture)从应用这一端往下看，能找到不少熟悉的分工。APK 和 Manifest 描述应用，ART 运行代码，框架管理组件，应用通过系统服务使用设备能力。CartOS 这边能对应上 `.cart` 和清单、CartVM、Core 的生命周期管理，以及 SDK 和服务 ABI。

这个类比在隔离机制上就得停了。Android 的[应用沙箱](https://source.android.com/docs/security/app-sandbox)由 Linux 进程、UID 和 SELinux 等机制支撑，原生代码也受约束。CartOS 把原生入口留给受信任的内置代码，独立分发的卡带交给 VM。一次服务调用也可以只是同进程里的 C 回调。

### CrossPoint Reader 离得最近

之前[写小型 RISC-V 沙箱](../../micro-sandboxes-to-calm-orchestration/zh/)时，我提到过 dessen。再去看 CrossPoint Reader，发现两条路在这里碰上了。

CrossPoint 用 [ActivityManager](https://github.com/crosspoint-reader/crosspoint-reader/blob/develop/src/activities/ActivityManager.cpp) 组织首页、阅读和设置。它的 [SD 卡插件](https://github.com/crosspoint-reader/crosspoint-reader/blob/develop/docs/sd-plugins.md)可以提供书目和下载，也可以附带在浏览器中运行的脚本。再往前一步，`develop` 分支中启用了 Dessen 的构建可以运行 `app.bin`、替换桌面，甚至在自定义桌面失效时回退。[执行器](https://raw.githubusercontent.com/crosspoint-reader/crosspoint-reader/develop/src/activities/plugins/DessenAppActivity.cpp)也给应用设了内存和指令预算。

我觉得最能区分两者的问题是，**去掉阅读功能之后，还剩下什么？**

CrossPoint 的导航和内容处理围绕阅读器产品展开。CartOS 则把阅读做成一个依赖 `reader.v1` 的应用。产品可以换一个兼容的排版引擎，也可以干脆拿掉阅读服务，留下音频，做一台播放器。Cardputer ADV 就是这么来的。

## 哪些变化值得刷一次固件

如果明天换了一块屏幕，我愿意更新驱动。如果两款阅读应用都需要更好的中文断行，我希望只维护一份排版引擎。如果只是微信读书改了一个接口字段，我希望用户换一份 `weread.cart` 就能继续读书。

最后一件事还是[设计目标](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/docs/design.md#64-weread-与-libweread-的方案-c)。它的前提是宿主已经提供足够的网络、存储和排版能力。目前 macOS 和 Linux 桌面宿主、Cardputer ADV 播放器都可以混用内置应用与 VM 卡带。ESP32 墨水屏阅读器的移植仍在计划里。

这也是我给 CartOS 划的界线。**退出音乐应用，播放应该继续。换一个书源，屏幕驱动也应该原封不动。** 哪些东西能独立变化，比名字里有没有 OS 更能检验这套设计。

[在电脑上试用 CartOS](https://github.com/PseudoPower/cartos#在电脑上试用) · [仓库里的架构定位文档](https://github.com/PseudoPower/cartos/blob/9cb69abca74e12fe8bbd4f3744d8fcc0ff0aee55/docs/positioning.md)
