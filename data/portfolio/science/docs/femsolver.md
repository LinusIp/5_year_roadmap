# femsolver: a finite-element solver for elasticity

**Goal.** Write a finite-element solver for 2D and 3D linear elasticity, with Gmsh meshes, sparse assembly and preconditioned conjugate gradient on CPU and GPU, and verify it with convergence rates and comparisons against FEniCSx or CalculiX.

**Why.** Finite elements design every bridge, car and robot part, and the expensive part is sparse linear algebra, which is GPU work. Verifying convergence rates is the discipline that separates simulation engineering from pretty pictures.

**Scope.** MVP: the weak form; linear triangles, quadrilaterals and tetrahedra; quadrature; sparse assembly; boundary conditions; direct and conjugate-gradient solvers with two preconditioners; stress output; a GPU solver; convergence studies; a reference comparison. Stretch: quadratic elements, or a simple topology-optimisation loop. Out of scope: plasticity, contact and dynamics.

**Architecture.** Gmsh produces the mesh. For each element, the solver computes the element stiffness matrix by Gauss quadrature and adds it into a global sparse matrix. Boundary conditions fix some displacements and apply loads. The linear system is solved directly for small problems and by preconditioned conjugate gradient for large ones, on CPU or GPU. Stresses are computed per element and written in a format ParaView can open.

**Stack.** C++ or Rust, Gmsh, Eigen or your own sparse matrices, CUDA with cuSPARSE for comparison, ParaView-compatible output, and FEniCSx and CalculiX as references.

**Milestones.** Theory (18 h) · 2D solver (28 h) · 3D and iterative solvers (26 h) · GPU (22 h) · Verification (16 h) · Total 110 h.

**Done when.** Error falls at the expected rate under mesh refinement for linear elements, shown on a log-log plot. A 3D bracket's displacements and stresses agree with FEniCSx or CalculiX within a stated tolerance. Solve time against degrees of freedom is reported for CPU and GPU conjugate gradient, with iteration counts per preconditioner.

**Measure and report.** Error against element size on log-log axes; agreement with FEniCSx or CalculiX on the bracket; iterations and time to solve against degrees of freedom for each preconditioner on CPU and GPU.

**Pitfalls.** Element numbering with the wrong orientation, which gives negative volumes. Too few quadrature points. Ill-conditioned systems that conjugate gradient cannot solve without a preconditioner. Showing a nice colour plot as evidence of correctness.

**References.** ocw-mit-2-092-fea-solids-fluids-i, mit-18-085, tutorial-fenicsx-dokken, docs-gmsh-reference-manual, calculix-ccx-manual-2-23, paper-cg-without-agonizing-pain, book-saad-iterative-sparse.

**Write-up.** The convergence plot first, then assembly explained on one element, the reference comparison, and the GPU solver's speed.
