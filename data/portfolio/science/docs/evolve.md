# evolve: evolution as an optimiser, against reinforcement learning

**Goal.** Implement a genetic algorithm, NEAT and two evolution strategies from their papers, scale one across many cores, and compare them fairly with PPO on control tasks by return, wall-clock time, samples and robustness.

**Why.** Evolution is one of biology's biggest contributions to computer science, and evolution strategies scale across machines in a way reinforcement learning struggles to. A fair benchmark against PPO shows when search without gradients is the better tool, which robotics and RL teams care about.

**Scope.** MVP: a genetic algorithm with diversity tracking; NEAT with speciation; CMA-ES; the OpenAI-style evolution strategy; checks against reference libraries; distributed evolution with seed sharing; a five-seed comparison with PPO on three tasks. Stretch: novelty search on a deceptive maze. Out of scope: evolving hardware or chemistry.

**Architecture.** Every method shares one interface: ask for candidate solutions, evaluate them, and tell the optimiser the scores. Evaluation runs in worker processes. For the OpenAI-style strategy, each worker regenerates the same random noise from a shared seed, so only seeds and scores cross the network. NEAT keeps a population of networks with genes for nodes and connections, grouped into species by similarity. The benchmark runner fixes seeds, budgets and environment versions for every method.

**Stack.** Python, NumPy and JAX, pycma and neat-python as references, Gymnasium or MuJoCo Playground, a standard PPO implementation, and multiprocessing or Ray.

**Milestones.** Genetic algorithm (16 h) · NEAT (24 h) · Evolution strategies (24 h) · Scaling (18 h) · Against PPO (18 h) · Total 100 h.

**Done when.** Your CMA-ES and NEAT match pycma and neat-python on their reference problems within stated tolerances. The evolution strategy's speed-up from 1 to 64 workers is reported, with communication per step. Return against wall-clock time and against environment steps is plotted for evolution strategies and PPO on three tasks over five seeds.

**Measure and report.** Agreement with reference libraries; return against wall-clock time and against environment steps over five seeds; speed-up and bytes communicated per generation from 1 to 64 workers; performance under added observation noise.

**Pitfalls.** Comparing with a badly tuned PPO. One seed per method. Ignoring wall-clock time and reporting samples only, or the reverse. Genetic algorithms whose diversity collapses early without anyone noticing.

**References.** book-essentials-of-metaheuristics, paper-neat-2002, paper-cma-es-tutorial, paper-evolution-strategies-rl, repo-pycma, repo-neat-python, spinning-up.

**Write-up.** The return-against-time plots first, then what each method borrowed from biology, the seed-sharing trick, and when you would choose evolution over RL.
