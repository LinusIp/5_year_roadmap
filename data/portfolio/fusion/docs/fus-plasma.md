# Step 3: a first real plasma course

**Goal.** Read Chen's Introduction to Plasma Physics and Controlled Fusion with its problems, using free MIT notes beside it, then write a one-dimensional particle-in-cell code that shows the two-stream instability.

**Why.** This is the step where plasma physics starts. Chen is the usual first book because it explains the picture before the algebra. A particle-in-cell code is also where your programming gives you an edge over most students meeting this material. Prerequisites: step 2.

**Scope.** MVP: the book's core chapters with problems, and a tested one-dimensional code. Stretch: none. Out of scope: collisions in the code, two or three dimensions, and full electromagnetic fields.

**Architecture.** Particles carry position and velocity on a periodic line. Each step spreads their charge onto a grid, solves Poisson's equation for the electric field, interpolates the field back to the particles and pushes them. A diagnostics module records field and kinetic energy. A fitting script reads the growth rate from the straight part of the field energy on a logarithmic plot and compares it with theory.

**Stack.** Python, NumPy, Matplotlib.

**Milestones.** Single-particle motion and fluids (40 h) · Waves, diffusion and resistivity (40 h) · Stability and kinetic theory (40 h) · One-dimensional particle-in-cell (20 h) · Total 140 h.

**Done when.** You can derive the plasma frequency and the Debye length from scratch. Your code's two-stream growth rate is within about 10% of cold-beam theory, and the total energy stays steady when the time step is halved.

**Measure and report.** Measured and predicted growth rate; energy drift at two time steps; how the noise changes with particles per cell; problems solved per chapter.

**Pitfalls.** Reading Chen without doing problems. A grid that does not resolve the Debye length, which heats the plasma artificially. Fitting the growth rate after the instability has saturated. Forgetting that field energy grows at twice the rate of the field.

**References.** book-chen-plasma-physics-controlled-fusion, notes-hutchinson-intro-plasma-physics, repo-pic-python, edupic-introductory-pic-code.

**Write-up.** Three frames of the phase-space picture as the beams roll up, the growth-rate plot with the theory line, and a page on what the particles are doing.
