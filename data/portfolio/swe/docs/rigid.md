# rigid: a 3D rigid-body physics engine

**Goal.** A 3D rigid-body physics engine in C++ that stacks boxes stably, simulates joints, replays bit for bit from the same inputs, and is measured against Jolt Physics on the same scenes for stability and speed.

**Why.** Physics engines sit under games, robot simulators and the sim-to-real work in your robotics major. A tall stack of boxes standing still is the classic test that separates a toy from an engine, and Jolt is a strong open baseline to measure against.

**Scope.** MVP: four shape types; a dynamic AABB tree; GJK and EPA; persistent contact manifolds; a sequential-impulse solver with warm starting and friction; islands and sleeping; three joint types; deterministic replay; the scene regression suite; the Jolt comparison. Stretch: continuous collision and a browser demo. Out of scope: soft bodies, fluids and an editor.

**Architecture.** Each step, the broad phase refits the AABB tree and reports overlapping pairs. The narrow phase runs GJK and EPA on each pair and updates its contact manifold, keeping last frame's points when their features match. The solver groups bodies into islands, warm-starts every contact with last frame's impulses, iterates the velocity constraints, corrects positions and integrates. Bodies that stay at rest long enough go to sleep.

**Stack.** C++20 and CMake; Tracy for profiling; raylib or your own OpenGL renderer for the viewer; Emscripten for the browser demo; Jolt Physics for the comparison.

**Milestones.** Broad phase and shapes (24 h) · Narrow phase (26 h) · Solver (28 h) · Joints, determinism and Jolt (26 h) · Stretch: browser demo and CCD (16 h) · Total 120 h.

**Done when.** A 20-layer box pyramid stands still for 60 seconds at 60 Hz, and the README reports the solver iterations it needed next to Jolt on the same scene. Replaying a recorded scene gives bitwise-identical positions after 10,000 steps. Step time is reported for 1,000, 5,000 and 10,000 bodies, next to Jolt on the same machine.

**Measure and report.** Time to rest and maximum drift of the pyramid over 60 seconds at several iteration counts, next to Jolt; step time and its split into broad phase, narrow phase and solver at 1,000, 5,000 and 10,000 bodies; energy over time in a pendulum chain; replay checksums.

**Pitfalls.** Dropping contact points every frame, which defeats warm starting and makes stacks jitter. Position correction that adds energy. Non-determinism from unordered containers and parallel loops, so sort pairs before solving. Comparing with Jolt at a different time step or iteration count. Tuning on one scene only.

**References.** slides-catto-sequential-impulses-gdc2006, catto-box2d-publications, slides-catto-gjk-gdc2010, ericson-rtcd, video-muratori-implementing-gjk, box2d-lite, docs-jolt-architecture, practice-jolt-physics.

**Write-up.** The stability and speed table against Jolt first, then the solver loop, why warm starting matters, a jitter bug traced to its cause, and how determinism was kept.
