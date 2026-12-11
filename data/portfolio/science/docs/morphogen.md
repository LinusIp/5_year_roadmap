# morphogen: Turing patterns and self-repairing neural cellular automata

**Goal.** Implement Turing's reaction-diffusion patterns as an interactive GPU simulator, then train neural cellular automata that grow an image from one cell and repair it after damage, and measure the repair.

**Why.** Reaction-diffusion and cellular automata are where biology gave computing the idea that simple local rules can build global structure. That idea now appears in graphics, swarm robotics and self-repairing systems, and this short project covers it with GPU code and learning.

**Scope.** MVP: the Gray-Scott model on the GPU; a parameter map; an interactive web page; a neural cellular automaton that grows and persists; regeneration experiments. Stretch: a 3D version or a cellular automaton that classifies digits by consensus. Out of scope: modelling a specific organism.

**Architecture.** The simulator keeps two chemical concentrations per grid cell in GPU textures and updates them each frame from a diffusion term and a reaction term, swapping buffers between steps. The neural cellular automaton gives each cell a small state vector; at each step every cell looks at its neighbours through fixed filters, a small shared network computes an update, and a random subset of cells applies it. Training unrolls many steps and compares the result with the target image.

**Stack.** WebGPU or CUDA, TypeScript or Python, PyTorch for training, and a small web page for the demo.

**Milestones.** Turing patterns (18 h) · Interactive simulator (12 h) · Neural cellular automata (22 h) · Regeneration (8 h) · Total 60 h.

**Done when.** A parameter map shows which Gray-Scott settings give spots, stripes and waves. The simulator runs interactively in the browser at a stated grid size and frame rate. Regeneration error over time is reported for models trained with and without damage.

**Measure and report.** The parameter map of pattern types; grid size and frame rate of the simulator; growth loss during training; regeneration error over time after several kinds of damage, with and without damage in training.

**Pitfalls.** Time steps too large, which make the simulation blow up. Reading and writing the same buffer in one step. Cellular automata that grow the image but explode afterwards because persistence was not trained.

**References.** paper-turing-morphogenesis-1952, article-distill-growing-ca, pmpp-book, book-strogatz-nonlinear-dynamics-chaos.

**Write-up.** The interactive demo and the regeneration plot first, then Turing's idea in plain words, and how the cellular automaton learns a growth rule.
