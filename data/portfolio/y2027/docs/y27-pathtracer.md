# pathtracer: a physically based GPU path tracer checked against Mitsuba

**Goal.** Build a progressive, physically based path tracer that runs on the GPU in Rust with wgpu compute shaders: your own SAH BVH, GGX microfacet and diffuse materials, next-event estimation with multiple importance sampling, and an edge-aware denoiser. Every image is checked against Mitsuba 3 on the same scenes, so correctness is a number, not an impression.

**Why.** Path tracing is the cleanest place to learn Monte Carlo estimation, variance and importance sampling, which come back in September's neural rendering, in diffusion models and in reinforcement learning. It also teaches a senior habit: a pretty picture is not evidence, so you build a reference, an error metric and statistical tests before you trust any change.

**Scope.** Prerequisites: working Rust (February), GPU execution and memory thinking (March), throughput measurement (January), and vectors, dot products and basic probability, which the book reviews. MVP: a CPU reference tracer, a binned SAH BVH traversed in a compute shader, Lambert, GGX conductor and rough dielectric BSDFs, area lights with next-event estimation and MIS, Russian roulette, progressive accumulation, an a-trous denoiser, and a Mitsuba comparison harness. Stretch: a second backend using Vulkan hardware ray queries, a wide (four-child) BVH, blue-noise sampling. Out of scope: volumes, spectral rendering, animation, textures beyond a base-colour map.

**Architecture.** A Rust host loads an OBJ or simple scene file, builds the BVH on the CPU, and uploads flat buffers for nodes, triangles, materials and lights. Each frame a compute shader traces one path per pixel: it walks the BVH, evaluates the material, samples a light and the BSDF, weights both with MIS, and adds the result to a floating-point accumulation buffer. A second pass writes albedo and normals, and the denoiser filters the running average using them. A Python harness renders the same scene in Mitsuba 3 and compares linear EXR images.

**Stack.** Rust, wgpu, WGSL compute shaders, Mitsuba 3 (reference), OpenEXR, Python (NumPy) for image metrics.

**Milestones.** CPU reference tracer and comparison harness (24 h) · SAH BVH and GPU traversal (30 h) · Microfacet materials and multiple importance sampling (32 h) · Progressive rendering and denoiser (26 h) · Validation against Mitsuba and report (18 h) · Total 130 h.

**Done when.** On three test scenes (a Cornell box, a GGX roughness sweep and a multi-light scene) the converged GPU image has relative MSE below 0.01 against a Mitsuba 3 render of the same scene, with difference images published. Every BSDF sampler passes a chi-square test of its samples against its pdf at five roughness values, and white furnace tests return 1.0 within 1% for a Lambertian surface of albedo 1 and for the GGX weak furnace integral over the full sphere of directions. At equal sample count, MIS gives lower relative MSE than BSDF-only and light-only sampling on the multi-light scene, and the SAH BVH traces more rays per second than the midpoint BVH, both shown in plotted measurements.

**Measure and report.** Relative MSE against Mitsuba as a function of samples per pixel, on a log-log plot (it should fall as one over the sample count); rays per second for primary and bounce rays; BVH build time, node count and SAH cost; denoiser time per frame and error before and after denoising.

**Pitfalls.** Comparing tone-mapped PNGs instead of linear EXRs. Mismatched camera, field of view axis, pixel filter, depth limit or light units between your renderer and Mitsuba, or leaving Mitsuba's rough materials on their default Beckmann distribution instead of GGX with the same separable masking term. A pdf that is off by a constant factor, which looks plausible and is caught only by the furnace and chi-square tests. Self-intersection from missing ray offsets. Reusing the same random sequence in every pixel or every frame.

**References.** pbr-book, rtiow, article-bikker-bvh-part1-basics, paper-veach-guibas-1995-mis, paper-kajiya-rendering-equation, paper-microfacet, paper-svgf, practice-mitsuba3, practice-oidn, learn-wgpu.

**Write-up.** The error-versus-samples plot against Mitsuba first, then the MIS comparison, then the BVH and denoiser measurements, and one bug that the statistical tests caught before your eyes did.
