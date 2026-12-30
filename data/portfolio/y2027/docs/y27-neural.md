# neural: a differentiable Gaussian-splatting renderer and a latent flow model

**Goal.** Write a differentiable 3D Gaussian Splatting renderer with your own CUDA tile rasteriser, forward and backward, and train it from photos against gsplat and the original 3DGS code. Then train a small latent flow-matching model that generates novel views of an object from one view and a camera pose, using data rendered by May's path tracer, and show both in a real-time viewer built on May's codebase.

**Why.** Here a renderer becomes a layer you can backpropagate through, and a generative model becomes a source of images. Writing gradients by hand teaches the senior habit of proving them correct before trusting a loss curve; the generative half teaches that a metric must match what you care about.

**Scope.** Prerequisites: CUDA with shared memory and atomics (March), PyTorch training with mixed precision (August), cameras and May's wgpu viewer, Jacobians and the chain rule. MVP: COLMAP poses, a PyTorch reference renderer, a CUDA forward and backward rasteriser, densification, a latent flow model with classifier-free guidance, a viewer and a full evaluation. Stretch: use generated views to fill gaps in a sparse-view splat, anti-aliased splatting, or removing the host copy by porting the forward rasteriser to WGSL. Out of scope: training your own VAE, text conditioning, dynamic scenes.

**Architecture.** COLMAP turns photos into cameras and a sparse point cloud, which seeds the Gaussians. Each step, a projection kernel maps every Gaussian to a 2D ellipse, a binning pass emits one key per tile it touches, a radix sort orders keys by tile then depth, and one thread block per 16x16 tile blends its list front to back in shared memory. The backward pass walks the same lists in reverse. The generator encodes path-traced views with a frozen VAE, and a small transformer learns the velocity field from noise to the target latent, conditioned on the input view and relative pose. The viewer copies each CUDA frame through pinned host memory into a wgpu texture, which a WGSL shader draws in May's renderer.

**Stack.** CUDA, C++17, PyTorch C++/CUDA extensions, wgpu and WGSL (May's viewer), COLMAP, gsplat and original 3DGS (baselines), torchmetrics (PSNR, SSIM, LPIPS, FID).

**Milestones.** Cameras, data and a slow reference (22 h) · CUDA tile rasteriser, forward (34 h) · Backward pass and training (34 h) · Latent flow-matching novel views (36 h) · Real-time viewer and evaluation (24 h) · Total 150 h.

**Done when.** Every CUDA kernel passes gradient checks against the PyTorch reference, and on at least three Mip-NeRF 360 scenes your test PSNR is within 0.5 dB of gsplat trained with the same iterations, resolution and densification settings. Training step time and render frame time at 1920x1080 are reported next to gsplat and the original 3DGS code on the same GPU, and the viewer holds at least 30 frames per second on a trained scene on that GPU. On held-out objects, the flow model's generated views have lower FID than the pixel-regression baseline, with PSNR and LPIPS for both and a plotted sweep of guidance scale against FID.

**Measure and report.** Test PSNR, SSIM and LPIPS per scene; Gaussian count; training time and peak memory; per-kernel time from Nsight Systems; frame time in the viewer; FID, PSNR and LPIPS for the generator against guidance scale and number of sampling steps.

**Pitfalls.** Gradients that look plausible but are wrong in one term, hidden by densification. Comparing against baselines at a different image resolution or iteration count. Tiles overflowing shared memory on large ellipses. FID computed on too few images to be stable. Test objects leaking into the generator's training set.

**References.** paper-3dgs, paper-nerf, repo-gsplat, repo-graphdeco-gaussian-splatting, survey-differentiable-rendering, docs-colmap, course-mit-6s184-flow-matching-diffusion, flow-matching, latent-diffusion, classifier-free-guidance, paper-zero-1-to-3, paper-fid-ttur.

**Write-up.** The PSNR and timing table against gsplat and the original code first, then the gradient-check story, then generated views next to the regression baseline with the guidance sweep, and what surprised you.
