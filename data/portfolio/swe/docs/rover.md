# rover: a ROS 2 robot that finds objects

**Goal.** A simulated mobile robot on ROS 2 that maps a building, navigates with Nav2, and finds an object you name using visiontrack's detector, scored by success rate over 50 randomised runs, then the same stack on a real robot as the stretch.

**Why.** ROS 2 and Nav2 are the common ground of robotics software jobs, and your major is robotics. Reusing visiontrack's detector turns a navigation tutorial into an object-search system with a success rate.

**Scope.** MVP: the robot description and the Gazebo world; SLAM; Nav2; the perception node; the search behaviour tree; the randomised scoring runs. Stretch: a real robot. Out of scope: manipulation, several robots, and learned navigation.

**Architecture.** Gazebo simulates the robot with its lidar and camera. slam_toolbox builds the map from lidar scans and odometry while Nav2 plans and follows paths through it. The perception node runs the detector on camera frames and places each detection on the map using the lidar range along its bearing. A behaviour tree picks frontiers to explore and, once the target is seen with enough confidence, sends Nav2 a goal next to it.

**Stack.** ROS 2 Jazzy, Gazebo, Nav2, slam_toolbox, behaviour trees, C++ and Python nodes, ONNX Runtime, and a differential-drive robot model with a lidar and a camera.

**Milestones.** Robot and simulation (20 h) · Mapping and navigation (22 h) · Perception node (20 h) · Search behaviour and scoring (22 h) · Stretch: real robot (16 h) · Total 100 h.

**Done when.** Success rate, time to find and SPL over 50 randomised simulation runs are reported. Mapping, navigation and the perception node start from one launch file, documented in the README. A video shows the robot finding two different named objects in a world it has not mapped before.

**Measure and report.** Success rate, time to find and success weighted by path length (SPL) over 50 runs; collisions per run; detection precision on the robot's own camera images; CPU load per node; the gap between simulation and the real robot.

**Pitfalls.** Wrong transforms between the camera, lidar and base frames, which put objects in the wrong place. Mixing simulation time with wall time. Tuning Nav2 on one world. A detector trained on desk photos failing at the robot's low camera angle; add some of its images to the training data. Judging from one lucky run.

**References.** ros2-tutorials, docs-nav2, repo-slam-toolbox, tutorial-gazebo-simulation-tutorials, book-probabilistic-robotics, modern-robotics, repo-onnxruntime.

**Write-up.** The success-rate table first, then the system graph, the transform bug you hit, how the behaviour tree explores, and what changed on real hardware.
