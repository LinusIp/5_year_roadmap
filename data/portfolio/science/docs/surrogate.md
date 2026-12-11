# surrogate: neural operators that replace a CFD solver

**Goal.** Generate a dataset of 2D flows past shapes with a classical solver, train Fourier neural operators and DeepONets to predict new flows in milliseconds, compare them with a physics-informed network, and measure accuracy, speed-up and where the surrogates fail.

**Why.** Surrogate models let engineering design move at GPU speed, and NVIDIA's scientific-ML teams build exactly these. Measuring where a surrogate fails, and whether it conserves mass, is the part most projects skip and engineers care about most.

**Scope.** MVP: 1,000 simulations; a common grid; a Fourier neural operator and a DeepONet; held-out shapes and Reynolds numbers; a physics-informed baseline; extrapolation tests; conservation checks; drag and lift; speed-up including data cost. Stretch: an active-learning loop that picks the next simulations to run. Out of scope: 3D turbulence and certified engineering use.

**Architecture.** A parameterised generator makes shapes and conditions, and the solver runs each case to a steady or time-averaged state. Fields are interpolated onto a common grid with a mask for the body. The Fourier neural operator learns in frequency space over the whole grid; the DeepONet splits the shape and conditions from the query point. A physics-informed network is trained per case on the governing equations. An evaluation script computes field errors, drag and lift, and divergence of the predicted velocity.

**Stack.** Python, the CFD Python solver extended or OpenFOAM, PyTorch, the neuraloperator library, a DeepONet implementation, a physics-informed network for comparison, NumPy and Matplotlib.

**Milestones.** Data generation (30 h) · Neural operators (32 h) · Physics-informed comparison (22 h) · Failure analysis (22 h) · Speed-up (14 h) · Total 120 h.

**Done when.** Field error and drag error are reported for both operators on held-out shapes inside and outside the training range. The speed-up per prediction and the break-even number of predictions (including data generation) are reported. A plot shows where each surrogate fails, with conservation errors.

**Measure and report.** Relative field error and drag and lift error on held-out cases inside and outside the training range; divergence of predicted velocity; prediction time against solver time; the break-even number of predictions; training cost of each method.

**Pitfalls.** Test shapes too similar to training shapes. Reporting average error and hiding large errors near the body. Ignoring the cost of generating data. Physics-informed networks that train badly on stiff problems, reported without the known failure modes.

**References.** course-cfd-python-12-steps, docs-openfoam-user-guide-v12, fourier-neural-operator, paper-deeponet, docs-neuraloperator, paper-pinn, paper-pinn-failure-modes.

**Write-up.** The error-inside-and-outside-the-range plot first, then the dataset, how the operators differ, the conservation check, and the break-even analysis.
