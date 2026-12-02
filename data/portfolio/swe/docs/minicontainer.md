# minicontainer: an OCI container runtime

**Goal.** Build a container runtime in Go or Rust that pulls and runs unmodified OCI images with namespaces, cgroups v2 limits, seccomp, dropped capabilities and bridge networking, and measure it against runc.

**Why.** Containers run nearly all production software, and platform teams need people who understand them below the docker command. Running real images from a registry with working limits and isolation is a convincing test, and it explains every container problem you will debug later.

**Scope.** MVP: PID, mount, UTS, IPC, network and user namespaces; pivot_root; an init that reaps children; pulling and verifying OCI images; overlayfs layers with whiteouts; cgroups v2 for memory, CPU and processes; capabilities, seccomp, read-only and masked paths; bridge networking with NAT and published ports; OCI runtime tests; comparison with runc. Stretch: rootless mode or checkpoint and restore. Out of scope: Kubernetes integration, Windows and image building.

**Architecture.** The CLI pulls an image, checks each layer's digest and unpacks it into a content store. To run a container it creates a cgroup, clones a child into new namespaces and writes the child's limits. The child mounts an overlayfs of the image's layers plus a writable layer, pivots its root, applies the seccomp filter and drops capabilities, then executes the entry point. The parent sets up a veth pair into the container's network namespace and a NAT rule for published ports, and reports the exit status.

**Stack.** Go or Rust, Linux namespaces, cgroups v2, overlayfs, seccomp, the OCI image and runtime specifications, veth pairs and a bridge, with runc as the baseline.

**Milestones.** Processes in namespaces (26 h) · Images (28 h) · Resource limits (24 h) · Security and networking (30 h) · Conformance and comparison (32 h) · Total 140 h.

**Done when.** Unmodified nginx, PostgreSQL and Python images pulled from a public registry run under the runtime with published ports. A memory-hungry process is stopped at its cgroup limit and a forbidden system call is blocked by seccomp, each shown in a test. Start-up time and CPU and memory overhead are reported next to runc, with the OCI runtime tests passed and failed listed.

**Measure and report.** Start-up time to the first process against runc; CPU and memory overhead under a benchmark inside the container; image pull and unpack time; OCI runtime tests passed and failed; the security checks and what each blocks.

**Pitfalls.** Mount propagation that leaks container mounts to the host. Forgetting to reap zombies as PID 1. Whiteout files misread when stacking layers. Seccomp profiles that block system calls the image needs. Running everything as root and calling it isolation.

**References.** article-lwn-namespaces-overview, docs-kernel-cgroup-v2, repo-oci-runtime-spec, repo-opencontainers-runc, article-ericchiang-containers-from-scratch, kernel-seccomp-bpf, article-jvns-what-even-is-a-container, docs-man7-namespaces.

**Write-up.** The real-image demo first, then each kernel feature and what it isolates, how layers stack, the limits and seccomp tests, and the comparison with runc.
