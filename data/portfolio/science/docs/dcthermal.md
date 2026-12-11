# dcthermal: power, heat and performance per watt on GPUs

**Goal.** Measure how power and heat limit GPU computing, fit a thermal model that predicts temperature and throttling, build a scheduler that maximises work per joule under a power budget, and relate the results to data-centre design and the physical limit of computation.

**Why.** Power and cooling now limit AI deployments more than chip supply does, and every large GPU cluster is designed around them. Measuring performance per watt and acting on it is systems work grounded in physics, which data-centre and GPU teams need.

**Scope.** MVP: background on data-centre power and Landauer's principle; NVML measurement of power, clocks and temperature under three kernel types and several power caps; a fitted thermal model with validation; a power-aware scheduler; energy and time comparisons. Stretch: include CPU power through RAPL. Out of scope: physical cooling hardware and facility-level measurements.

**Architecture.** A measurement harness launches a kernel and samples NVML sensors at a fixed rate, writing time series. A model fitting step treats the GPU as a heat source with thermal resistance and capacitance, and fits its parameters to temperature against power. The scheduler takes a queue of jobs with measured energy-performance profiles and chooses the order and power cap for each to maximise work done per joule within a power budget.

**Stack.** Python, CUDA kernels for the workloads, NVML through pynvml, nvidia-smi for power limits, SciPy for fitting, a scheduler you write, and Matplotlib.

**Milestones.** Background (18 h) · Measurement (28 h) · Thermal model (24 h) · Power-aware scheduler (30 h) · Report (20 h) · Total 120 h.

**Done when.** Performance per watt against power cap is reported for compute-bound and memory-bound kernels. The thermal model predicts temperature on held-out runs within a stated error. The scheduler's energy and completion time are reported against full-power scheduling on the same job queue.

**Measure and report.** Performance per watt against power cap by kernel type; the knee where extra power stops buying speed; thermal-model error on held-out runs; scheduler energy and completion time against full-power scheduling; the gap between energy per operation and the Landauer bound.

**Pitfalls.** Sampling power too slowly to see short kernels. Comparing runs at different starting temperatures. Confusing board power with chip power. Forgetting that memory-bound kernels do not slow down much under a lower cap, which is the whole opportunity.

**References.** book-datacenter-as-a-computer-3e, paper-bennett-landauer-notes, paper-tpu-v1-datacenter, roofline, cuda-guide.

**Write-up.** The performance-per-watt curves first, then the thermal model, the scheduler's savings, and a short section on the physics of why computation costs energy at all.
