# imagegen: an image-generation API on your own GPU

**Goal.** An HTTP API that generates and edits images with an open diffusion model on your own GPU: asynchronous jobs with progress, batching on the GPU, LoRA adapters chosen per request, inpainting with masks, credits charged through ledger, workers that scale with the queue, and a report of speed, cost and image quality.

**Why.** Image generation is a GPU-serving problem that LLM serving doesn't fully cover: long jobs, large outputs, and quality that depends on steps and precision. It reuses ledger for credits and visiontrack for masks, it is the engine of the capstone, and it can become the image-generation module you planned for localSpace.

**Scope.** MVP: text-to-image, image-to-image and inpainting; the job API with progress events and signed result URLs; idempotency keys, rate limits and credits; batched GPU workers with cached LoRA adapters; Kubernetes with KEDA; the load test and the quality table. Stretch: few-step sampling. Out of scope: training a base model, video, and a web UI, which the capstone provides.

**Architecture.** The gateway validates a job, charges its credits through ledger with an idempotency key and puts it on a queue. A GPU worker takes jobs that share a resolution and step count as one batch, applies any requested LoRA adapter from its cache, runs the pipeline and reports progress back through the gateway. Finished images go to object storage, and the client fetches them through a signed URL. KEDA watches the queue length and adds or removes workers.

**Stack.** Python, PyTorch and Hugging Face Diffusers; FastAPI; Redis Streams or NATS JetStream; MinIO as S3-compatible storage; Kubernetes with KEDA; Prometheus and Grafana; k6.

**Milestones.** Model and pipelines (22 h) · Job API and queue (24 h) · GPU worker and batching (24 h) · Autoscaling and load test (22 h) · Stretch: few-step sampling (18 h) · Total 110 h.

**Done when.** Throughput, p50 and p95 latency and cost per 1,000 images are reported for unbatched and batched workers. A quality table shows CLIP score and FID on the fixed prompt set for every precision and step count you ship. A retried job with the same key is charged once, and workers scale up from zero with the load and back down.

**Measure and report.** Images per second and p50 and p95 latency at 1, 8 and 32 concurrent users, for unbatched and batched workers; GPU memory and utilisation; cost per 1,000 images at your GPU's hourly price; CLIP score and FID on the fixed prompt set for each precision and step count; cold-start time for a new worker.

**Pitfalls.** Choosing a model without reading its licence. Batching jobs with different sizes or step counts, which forces padding or recompiles. Loading a LoRA from disk on every request. Reporting speed without quality, since fewer steps and lower precision always look faster. Counting a worker's model load inside request latency.

**References.** docs-hf-diffusers, paper-sd3-rectified-flow-transformers, paper-lora, paper-punica-multi-lora, paper-adversarial-diffusion-distillation, paper-fid-ttur, paper-clipscore, docs-keda.

**Write-up.** The speed, cost and quality table first, then the job lifecycle, what batching won and what it cost, how adapters are cached, and where quality fell off as the steps dropped.
