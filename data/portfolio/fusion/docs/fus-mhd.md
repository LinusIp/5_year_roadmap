# Step 5: the theory of fusion machines

**Goal.** Work through Freidberg's MIT course on the MHD theory of fusion systems, use his book Ideal MHD beside it, and write a solver for the equilibrium of a tokamak plasma.

**Why.** Magnetohydrodynamics treats the plasma as one conducting fluid. It sets the hard limits on pressure and current that every magnetic fusion machine lives within. This is graduate material, so leave it until steps 2 and 3 feel comfortable. Prerequisites: step 3, vector calculus and partial differential equations.

**Scope.** MVP: the course with problem sets and exams, and a fixed-boundary equilibrium solver. Stretch: none. Out of scope: a stability code, turbulence, and time-dependent simulation.

**Architecture.** The solver works on a rectangular grid in major radius and height. An operator module builds the Grad-Shafranov operator as a sparse matrix. A profile module supplies the pressure and current functions. A Picard loop solves, updates the source and repeats until the flux stops changing. A checker compares the result with an exact solution, and a plotting script draws the flux surfaces.

**Stack.** Python, NumPy, SciPy, Matplotlib.

**Milestones.** The MHD model and equilibrium (50 h) · Stability (50 h) · Exams and review (30 h) · Ideal MHD, selected chapters (50 h) · Grad-Shafranov solver (40 h) · Total 220 h.

**Done when.** You can explain the kink and ballooning limits with a sketch and no notes. Your solver matches a Solov'ev solution with an error that falls by about four each time the grid spacing is halved.

**Measure and report.** Error against grid spacing on a log plot, with its slope; iterations to converge; the safety factor profile; differences from FreeGS for a similar plasma.

**Pitfalls.** Starting before vector calculus is solid. Treating the operator as an ordinary Laplacian, when the radius changes one term. Checking only that the picture looks right, instead of measuring the error.

**References.** mit-22-615-mhd-fusion-systems, freidberg-ideal-mhd, repo-freegs.

**Write-up.** The flux-surface plot, the convergence plot, and two pages on what limits the pressure in a tokamak.
