# g1-gpu: humanoid locomotion trained on the GPU

**Goal.** Train a walking policy for the Unitree G1 with thousands of simulated robots in parallel on one GPU, show that it transfers to CPU MuJoCo and to Isaac Lab, and deploy it through TensorRT at the control rate, with the speed-up over CPU simulation measured.

**Why.** It moves your G1 walking task from CPU MuJoCo onto the GPU simulation stack NVIDIA's Isaac and humanoid-robotics teams use. Wall-clock time to a walking policy, steps per second and the sim-to-sim gap are the numbers those teams discuss, and TensorRT deployment ties it to the inference work in the rest of the set.

**Scope.** MVP: the G1 environment in MuJoCo Playground or mjlab with 4,096 parallel robots; PPO with a velocity-command curriculum and domain randomisation; three seeds; sim-to-sim tests in CPU MuJoCo and Isaac Lab; ONNX and TensorRT deployment with latency measured. Stretch: the real G1 on a gantry, only with the lab's permission and safety rules. Out of scope: manipulation, vision-based policies and imitation from video.

**Architecture.** The GPU simulator steps every robot in one batch. Each robot's observation (base angular velocity, gravity direction, the velocity command, joint positions and velocities, and the last action) goes to the policy network, whose actions are joint position targets that PD controllers track. PPO collects short rollouts from every robot and updates the network many times a minute, while domain randomisation changes friction, masses, motor strength and pushes. The trained network is exported to ONNX, compiled into a TensorRT engine, and run in a fixed-rate control loop against CPU MuJoCo and Isaac Lab.

**Stack.** Python; MuJoCo Playground on MJX, or mjlab on MuJoCo Warp; Isaac Lab; RSL-RL; the unitree_mujoco G1 model; PyTorch; ONNX and TensorRT; a Jetson Orin if available.

**Milestones.** GPU environment (48 h) · Training (56 h) · Sim-to-sim (48 h) · Deployment (40 h) · Stretch: real G1 (32 h) · Total 224 h.

**Done when.** Environment steps per second for 1, 64, 1,024 and 4,096 parallel robots on the GPU are reported next to CPU MuJoCo on the same machine. The policy walks at commanded velocities in CPU MuJoCo and in Isaac Lab, with velocity-tracking error and falls per minute reported for each. The TensorRT policy runs at the control rate, with its p99 inference latency measured.

**Measure and report.** Steps per second at 1, 64, 1,024 and 4,096 robots on the GPU against CPU MuJoCo; wall-clock time to a policy that tracks commands within your error target; velocity-tracking error, falls per minute and energy per metre in each simulator; p50 and p99 TensorRT latency at the control rate; every result over three seeds.

**Pitfalls.** Model mismatches you didn't notice: different joint limits, armature or PD gains between the GPU and CPU models make the sim-to-sim gap meaningless. Rewards the policy games with a shuffle instead of a gait. Reporting one seed. Measuring GPU throughput at tiny batch sizes. Running an untested policy on the real robot without a gantry and an emergency stop.

**References.** paper-learning-to-walk-in-minutes, paper-mujoco-playground, docs-mjwarp, paper-isaac-lab, repo-rsl-rl, practice-unitree-mujoco, paper-tobin-domain-randomization, docs-tensorrt.

**Write-up.** The throughput and transfer tables first, then the reward design, what randomisation fixed, the sim-to-sim gap and its cause, and the deployment loop's latency.
