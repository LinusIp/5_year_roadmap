# autograd: Autograd engine and a tested tensor library

**Goal.** Build a scalar autograd engine, then extend it to small tensors with broadcasting, matmul, softmax and cross-entropy, every op checked against PyTorch with gradient tests.

**Why.** Every later optimization in this path rests on code you fully understand. Writing backprop by hand shows why computational graphs work and why numerical tricks like log-sum-exp exist.

**Scope.** MVP: scalar autograd, tensor ops with broadcasting, matmul, softmax, cross-entropy, an MLP training loop and gradient tests. Stretch: a log-sum-exp stable softmax ablation showing the overflow it prevents. Out of scope: GPU support and convolution.

**Architecture.** Each value records the op that made it and its inputs, forming a graph. Backward walks the graph in reverse topological order and applies each op's local derivative rule, adding gradients where a value is used twice. Tensor ops follow the same pattern, with broadcasting undone by summing gradients over the broadcast axes.

**Stack.** Python, NumPy, PyTorch (as the reference), pytest.

**Milestones.** Scalar autograd (4 h) · Tensor ops (6 h) · Gradient tests (3 h) · Manual backprop write-up (2 h) · Total 15 h.

**Done when.** Every op has a gradient-check test against PyTorch, and the tests run in CI. A small MLP trains with your engine and its loss matches the same model in PyTorch. A short post on the manual backprop exercise is published.

**Measure and report.** Maximum absolute gradient difference against PyTorch for each op; training loss curves for your engine and PyTorch on the same MLP; test coverage of ops.

**Pitfalls.** Forgetting to accumulate gradients when a value is used twice. Broadcasting rules that pass forward tests but give wrong gradient shapes. Testing only at one input scale, which hides overflow in softmax.

**References.** karpathy-zero-to-hero, repo-micrograd, mml-book, course-harvard-cs50p.

**Write-up.** The manual backprop exercise first, then how broadcasting changes gradients, and the one numerical bug your tests caught.
