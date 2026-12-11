# mdgpu: a molecular dynamics engine on the GPU

**Goal.** Write a molecular dynamics engine in CUDA for argon and water with neighbour lists, velocity Verlet, thermostats and periodic boxes, validate it against OpenMM, drive it with a machine-learned potential, and profile it against OpenMM's speed.

**Why.** Molecular dynamics is one of the largest scientific uses of GPUs, and its kernels (neighbour search, force evaluation, reductions) are classic GPU programming. Matching OpenMM on physics and measuring the speed gap is direct evidence for scientific-computing and GPU teams.

**Scope.** MVP: a CPU reference for Lennard-Jones argon; GPU cell and neighbour lists; force and integration kernels; a thermostat; rigid water with constraints and simple long-range electrostatics; validation against OpenMM; a MACE-driven run; Nsight profiles. Stretch: particle-mesh Ewald with cuFFT. Out of scope: proteins, free-energy methods and multi-GPU runs.

**Architecture.** Atoms live in structure-of-arrays buffers on the GPU. Each step, atoms are binned into cells; the neighbour list is rebuilt only when an atom has moved more than half the skin distance. The force kernel walks each atom's neighbours and accumulates forces and energies, and the integrator updates velocities and positions. Reductions compute kinetic energy and temperature for the thermostat. For the ML potential, positions go to MACE in one batched call and forces come back.

**Stack.** C++ and CUDA with Python bindings, OpenMM as the baseline, ASE for set-up, a pretrained MACE model, Nsight Compute, NumPy and Matplotlib.

**Milestones.** CPU reference (24 h) · GPU engine (40 h) · Water (30 h) · ML potential (26 h) · Profiling (20 h) · Total 140 h.

**Done when.** Energy drift over a long run and the radial distribution function match OpenMM within stated tolerances for argon and water. Steps per second against system size are reported for the CPU version, your GPU engine and OpenMM on the same GPU. The ML-potential run reports cost per step against classical forces.

**Measure and report.** Energy drift per nanosecond against time step; radial distribution functions and density against OpenMM; steps per second from 1,000 to 1,000,000 atoms for CPU, your GPU engine and OpenMM; neighbour-list rebuild frequency; kernel profiles.

**Pitfalls.** Time steps too large, which shows up as energy drift. Forgetting periodic images in distances. Neighbour lists rebuilt too rarely, which silently drops interactions. Single-precision accumulation errors in energy sums. Comparing with OpenMM at different cut-offs.

**References.** course-krauth-smac, repo-allen-tildesley-examples, docs-openmm, tutorial-gromacs, docs-ase, paper-mace, pmpp-book.

**Write-up.** The validation plots first, then the GPU data layout and neighbour lists, the speed curve against OpenMM, and the ML-potential cost.
