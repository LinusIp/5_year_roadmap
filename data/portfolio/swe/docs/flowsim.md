# flowsim: a real-time GPU fluid simulator

**Goal.** A real-time fluid simulator on the GPU: particles in CUDA solved with position-based fluids, rendered with screen-space techniques, checked on a dam break against the SPlisHSPlasH reference, and scaled to a million particles, with a grid-based FLIP or APIC solver as the stretch.

**Why.** It joins GPU programming and simulation, two of the things you most want to be strong at, in one demo. A dam break checked against a reference solver shows you care about correctness, not only pretty water.

**Scope.** MVP: the particle system; grid-based neighbour search; position-based fluids with vorticity and boundaries; screen-space rendering; the dam-break validation; profiling at scale. Stretch: FLIP or APIC. Out of scope: surface meshing for film, two-way coupling with rigid bodies, and multiphase flow.

**Architecture.** Each frame, particles are sorted by grid cell so neighbours sit together in memory. A few solver iterations each compute every particle's density from its neighbours, the position correction that brings density back to water's rest value, and the boundary response. Velocities come from the corrected positions, with vorticity added back. The renderer splats particles as spheres into a depth buffer, smooths it and shades the surface.

**Stack.** CUDA C++ and C++20; OpenGL or Vulkan for rendering; screen-space fluid rendering; SPlisHSPlasH as the reference; Nsight Systems and Nsight Compute.

**Milestones.** Particles and neighbours (22 h) · Position-based fluids (24 h) · Rendering (20 h) · Validation and scale (24 h) · Stretch: FLIP or APIC (20 h) · Total 110 h.

**Done when.** The dam-break front position over time is plotted against SPlisHSPlasH on the same scene, with the average density error reported. A million particles simulate and render at 30 frames per second or more on your GPU, with a per-kernel time breakdown. The neighbour search matches a brute-force CPU version on a test scene.

**Measure and report.** Dam-break front position against time next to the reference; average and maximum density error; frame time split into sort, solve and render at 100,000, 300,000 and a million particles; achieved memory bandwidth per kernel against the device's peak.

**Pitfalls.** Unsorted particles, which make neighbour reads scattered and slow. Too few solver iterations, which let the fluid compress. Comparing with the reference at a different particle spacing or time step. Atomics in the grid build that serialise. Judging correctness by eye.

**References.** paper-macklin-position-based-fluids, bridson-fluid-notes, paper-sph-techniques-tutorial, practice-splishsplash, paper-apic, ten-minute-physics, repo-nvidia-cuda-samples, pmpp-book.

**Write-up.** The validation plot and the speed table first, then how neighbour search works on a GPU, the solver loop, the bug that made the fluid explode, and what FLIP changed.
