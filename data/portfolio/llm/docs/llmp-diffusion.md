# diffusion: Diffusion: DDPM to a latent Diffusion Transformer

**Goal.** In three steps: a DDPM with a U-Net on MNIST and CIFAR-10, the same model retrained with flow matching, then a class-conditional Diffusion Transformer in a VAE latent space with classifier-free guidance, finished with a speed pass.

**Why.** Diffusion models drive image and video generation and are a large share of GPU inference. Ending with a speed pass ties them to the rest of the path.

**Scope.** MVP: DDPM, flow matching, a latent class-conditional DiT with guidance, and a speed pass. Stretch: distillation to a few-step sampler. Out of scope: text-to-image and video.

**Architecture.** Training adds noise to images at random strengths and teaches a network to predict that noise, or for flow matching the velocity toward data. Sampling starts from pure noise and steps back toward an image. In the latent version a pretrained VAE compresses images first, and the DiT works on patches of the latent with the class as a condition.

**Stack.** PyTorch, a pretrained VAE, torch.compile, bf16, FID evaluation.

**Milestones.** DDPM with a U-Net (12 h) · Flow matching (8 h) · Latent DiT (15 h) · Speed pass (10 h) · Total 45 h.

**Done when.** FID is reported for the DDPM, flow-matching and DiT models. A sample grid is published for each step. A sampling-speed table shows images per second before and after each optimization.

**Measure and report.** FID for each model; images per second and seconds per image at each sampler setting; memory use; the effect of guidance scale on FID.

**Pitfalls.** FID computed on too few samples to compare. Guidance scales tuned on the same samples used for the final FID. Speed numbers that include the first, compiling call.

**References.** course-mit-6s184-flow-matching-diffusion, fastai-part-2, ddpm, dit, harvard-stat-110.

**Write-up.** The FID and speed tables first, then the flow-matching versus DDPM comparison, and why transformers replaced U-Nets.
