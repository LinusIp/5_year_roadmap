# spiking: from the Hodgkin-Huxley neuron to spiking networks

**Goal.** Simulate real neuron models, from Hodgkin-Huxley to large integrate-and-fire networks on the GPU, then train spiking neural networks and compare them with ordinary networks on accuracy and operations, running one on a neuromorphic framework.

**Why.** Deep learning borrowed its first ideas from neuroscience, and neuromorphic chips borrow them again for energy efficiency. This project covers both directions: computing as a tool to model the brain, and the brain as a design idea for computing.

**Scope.** MVP: Hodgkin-Huxley and integrate-and-fire models; a 100,000-neuron GPU network; surrogate-gradient training on two datasets; ordinary-network baselines; operation counts; a Lava run. Stretch: spike-timing-dependent plasticity for unsupervised feature learning. Out of scope: detailed brain anatomy and claims about energy on hardware you did not measure.

**Architecture.** The neuron models are systems of differential equations stepped with a chosen integrator; the network simulator updates all membrane voltages in parallel and delivers spikes through a sparse connection matrix. For learning, snnTorch unrolls neurons through time and replaces the spike's zero gradient with a smooth surrogate so backpropagation works. A counter records spikes and synaptic operations per inference. The trained weights are exported to Lava's process model.

**Stack.** Python, NumPy with JAX or PyTorch for GPU simulation, snnTorch, Lava, a neuromorphic event dataset and Matplotlib.

**Milestones.** Neuron models (22 h) · Networks on the GPU (24 h) · Training spiking networks (28 h) · Efficiency and Lava (26 h) · Total 100 h.

**Done when.** The Hodgkin-Huxley simulation reproduces the action potential and the firing-rate curve against injected current, with the integrator's error checked. Accuracy and operations per inference are reported for spiking and ordinary networks on two datasets. One network runs in Lava, with its output matching the snnTorch version.

**Measure and report.** Action-potential shape and firing-rate curve against current; integrator error against step size; network regimes against connection strength; accuracy and synaptic operations against multiply-adds for each dataset; agreement between snnTorch and Lava outputs.

**Pitfalls.** Step sizes too large for Hodgkin-Huxley's fast dynamics. Comparing spiking networks with poorly tuned ordinary ones. Counting operations differently for the two. Claiming energy savings without hardware measurements.

**References.** paper-hodgkin-huxley-1952, book-neuronal-dynamics, repo-neuromatch-compneuro, repo-snntorch, repo-lava-nc, paper-hubel-wiesel-1962.

**Write-up.** The accuracy-against-operations table first, then the neuron models from equations to spikes, how surrogate gradients work, and what neuromorphic hardware would change.
