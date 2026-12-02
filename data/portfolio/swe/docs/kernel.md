# kernel: a small RISC-V operating system

**Goal.** Write a small Unix-like kernel for RISC-V that boots in QEMU on several cores and runs a shell and user programs, with paging, processes, a preemptive scheduler, system calls, a crash-safe logging file system and a virtio disk driver.

**Why.** Kernel, embedded and performance teams value people who know how processes, memory and IO really work. Taking xv6's design as a guide but writing every part yourself is the deepest systems project in the catalogue, and debugging without an operating system beneath you is a skill in itself.

**Scope.** MVP: boot through OpenSBI; console; page allocator; Sv39 paging; traps and timer interrupts; processes with fork, exec, exit and wait; a preemptive scheduler; system calls; virtio block driver; buffer cache; a write-ahead log; inodes, directories, file descriptors and pipes; SMP with locks; a shell; tests and a crash test under QEMU. Stretch: copy-on-write fork or mmap. Out of scope: networking, a GUI and running on real hardware.

**Architecture.** OpenSBI hands control to the kernel in supervisor mode on each hart. The kernel builds its page table, starts a timer and enters the scheduler. Every process has its own page table, a kernel stack and a trap frame; a trap saves user registers, runs the handler and returns or switches process. File-system writes go through a log: a system call's blocks are written to the log, committed with one header write, then installed, so a crash leaves either the whole operation or none of it.

**Stack.** Rust with no_std or C, the RISC-V toolchain, QEMU's virt machine, GDB, OpenSBI and virtio, with xv6 as a reference to read, not copy.

**Milestones.** Boot and memory (34 h) · Processes and system calls (40 h) · File system and disk (40 h) · SMP and locking (30 h) · Userland and tests (36 h) · Total 180 h.

**Done when.** The kernel boots in QEMU on four harts to a shell that runs pipelines such as `cat log | grep err | wc`. The crash test kills QEMU during 500 file-system workloads, and every reboot finds a consistent file system. The test suite runs under QEMU in CI, and the README explains the boot path, page tables and the log with diagrams.

**Measure and report.** System-call and context-switch cost in cycles; scheduler fairness across many processes; file-system throughput with and without the log; crash-test runs and inconsistencies found; boot time.

**Pitfalls.** Forgetting to flush the TLB after changing a page table. Interrupts enabled while holding a spinlock. Lock-ordering deadlocks that only appear on four harts. Trusting user pointers in system calls. Copying xv6 line by line, which teaches little.

**References.** book-xv6-riscv, repo-xv6-riscv, ostep, writing-an-os-in-rust, repo-ostep-projects.

**Write-up.** The demo first, then the boot path, how a trap moves between user and kernel, how the log makes the file system crash-safe, and the worst bug and how GDB found it.
