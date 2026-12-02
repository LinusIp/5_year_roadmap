# compiler: an optimising compiler for a small language

**Goal.** Design a small typed language and write its compiler: lexer, parser and type checker, an SSA intermediate representation, optimisation passes and a register-allocating back end for x86-64 or RISC-V, tested against an interpreter and benchmarked against clang.

**Why.** Compiler skills are in demand at GPU and ML-compiler teams as well as language teams. An SSA optimiser with a register allocator is the core of LLVM, MLIR and Triton alike, and showing what each pass buys on real programs demonstrates both the theory and the engineering.

**Scope.** MVP: integers, floats, structs, arrays, functions and loops; error messages with locations; an SSA IR with an interpreter; constant propagation, dead-code elimination, global value numbering, loop-invariant code motion and inlining; instruction selection; linear-scan register allocation; the platform calling convention; a test suite and a random program generator; benchmarks. Stretch: an LLVM IR back end for comparison. Out of scope: generics, garbage collection and a standard library beyond printing.

**Architecture.** Source becomes tokens, then an AST, which the type checker annotates. Lowering produces a control-flow graph of basic blocks; SSA construction inserts phi nodes at dominance frontiers so every value has one definition. Each pass is a function from IR to IR, and the interpreter can run the IR after any pass, which makes miscompilations easy to find. The back end selects instructions per block, allocates registers with linear scan over live intervals, inserts spill code and emits assembly.

**Stack.** Rust or C++, your own SSA IR, x86-64 or RISC-V assembly through the system assembler and linker, a differential test runner, clang as the baseline, and LLVM IR for the stretch back end.

**Milestones.** Front end (30 h) · SSA IR (30 h) · Optimisations (38 h) · Back end (38 h) · Testing and benchmarks (24 h) · Total 160 h.

**Done when.** 200 test programs and 10,000 generated ones produce the same output compiled at every optimisation level as in the interpreter. Run times on ten benchmark programs are reported against clang -O0 and -O2, with the effect of each pass switched off. The README walks one function from source through SSA and each pass to assembly.

**Measure and report.** Run time of ten benchmark programs at your -O0 and -O2 against clang's; the speed-up from each pass by switching it off; instructions and spills per function before and after register allocation; compile time per thousand lines.

**Pitfalls.** Passes tested only on hand-written examples. Undefined behaviour in the language that lets passes disagree. Phi nodes handled wrongly when critical edges are not split. A register allocator that ignores caller-saved registers across calls. Benchmarks that the optimiser deletes entirely.

**References.** crafting-interpreters, book-engineering-a-compiler-3e, paper-ghuloum-incremental-compiler, article-sandler-writing-a-c-compiler, docs-llvm-language-reference, article-cfallin-regalloc2.

**Write-up.** The benchmark table first, then one function's journey from source to assembly, how SSA construction works, a miscompilation the random tests found, and what each pass was worth.
