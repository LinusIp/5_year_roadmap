# epidemic: infection models for networks and gossip protocols

**Goal.** Apply epidemic mathematics to computer systems: simulate SIR spread on different network shapes, model defensively how containment speed limits an outbreak, and build a gossip protocol whose measured spread the same equations predict.

**Why.** Epidemiology gave computer science a way to reason about how worms and failures spread, and gossip protocols that spread updates on purpose. Checking one model against both a simulation and real running code shows modelling skill across fields.

**Scope.** MVP: SIR equations; simulations on random, small-world and scale-free graphs; a defensive containment simulation on synthetic graphs; a push-pull gossip protocol on 50 containers; model predictions against measurements under loss and failures. Stretch: a SWIM-style failure detector. Out of scope: any code that spreads between real machines, and scanning real networks.

**Architecture.** The SIR part solves the differential equations and runs stochastic simulations on generated graphs, recording infected fractions over time. The containment model adds a detection delay and a patch rate to the graph simulation. The gossip protocol runs in containers: every round each node picks random peers and exchanges the updates it knows, and each node logs when it first heard each update. A comparison script fits the epidemic model's rate to the protocol's fan-out and compares curves.

**Stack.** Python with NetworkX, NumPy and SciPy, Go for the gossip protocol, Docker Compose for the cluster, and Matplotlib.

**Milestones.** SIR models (18 h) · Containment simulation (22 h) · Gossip protocol (30 h) · Model against measurement (20 h) · Total 90 h.

**Done when.** Simulated outbreak size on three graph types is reported against infection rate, showing the threshold effect on scale-free graphs. The containment simulation reports final outbreak size against detection delay, with every run on simulated graphs only. Measured gossip spread across 50 nodes is plotted against the model's prediction, with and without loss and failures.

**Measure and report.** Outbreak size against infection rate on three graph types; final size against detection delay; rounds until all nodes have an update, predicted and measured, with 0%, 10% and 30% message loss and with failed nodes.

**Pitfalls.** Mean-field equations applied to graphs where they do not hold. Too few simulation runs for stable averages. Gossip measurements polluted by clock differences between containers. Any experiment that touches real networks.

**References.** paper-demers-epidemic-algorithms, paper-staniford-0wn-internet, paper-epidemic-scale-free-networks, book-strogatz-nonlinear-dynamics-chaos, repo-networkx.

**Write-up.** The predicted-against-measured gossip plot first, then the threshold result on scale-free graphs, what containment speed buys, and why gossip is an epidemic on purpose.
