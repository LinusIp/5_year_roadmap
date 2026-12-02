# vkrender: a GPU-driven Vulkan renderer

**Goal.** Write a Vulkan renderer in C++ with a render graph, bindless resources, GPU-driven culling and indirect draws, physically based shading with image-based lighting, cascaded shadows and temporal anti-aliasing, and profile a 100,000-object scene pass by pass.

**Why.** Graphics and GPU-software teams, including NVIDIA's, look for engineers who understand the GPU as a machine rather than a drawing API. Explicit synchronisation, memory management and GPU-driven pipelines, backed by frame captures and timings, are direct evidence of that.

**Scope.** MVP: device and swapchain set-up; frames in flight; dynamic rendering; VMA; glTF loading; a render graph with automatic barriers; bindless descriptors; compute culling into indirect draws; PBR with image-based lighting; cascaded shadows; HDR and tone mapping; TAA; GPU timestamps; captures. Stretch: mesh shaders or hardware ray-traced shadows compared with shadow maps. Out of scope: an editor, animation and audio.

**Architecture.** Each frame, passes declare which images and buffers they read and write, and the render graph orders them, allocates transient images and inserts the barriers. All textures and buffers sit in large bindless arrays indexed from shaders. A compute pass tests every object's bounds against the frustum and last frame's depth pyramid and writes the survivors' draw commands into a buffer, which a single indirect draw consumes. Lighting runs physically based shading with prefiltered environment maps, shadows come from cascades fitted to the view, and TAA blends with reprojected history.

**Stack.** C++20, Vulkan 1.3 with dynamic rendering, synchronisation2 and descriptor indexing, GLSL or Slang, VMA, glTF, RenderDoc, Nsight Graphics and Dear ImGui.

**Milestones.** Foundations (26 h) · Render graph and bindless (30 h) · GPU-driven rendering (34 h) · Lighting (34 h) · Profiling (26 h) · Total 150 h.

**Done when.** A 100,000-object scene renders with GPU-driven culling at a reported frame time, next to CPU-driven draws of the same scene. The validation layers report no errors or synchronisation hazards across the whole frame. Per-pass GPU times at 1080p and 4K are reported, with a capture explaining the most expensive pass.

**Measure and report.** Frame time and per-pass GPU time at 1080p and 4K; CPU time per frame and draw calls for CPU-driven against GPU-driven rendering; objects culled by frustum and by occlusion; memory used by images and buffers.

**Pitfalls.** Barriers that are too broad, serialising the GPU, or missing, giving flicker on one vendor only. Measuring frame time with the CPU instead of GPU timestamps. Occlusion culling with a depth pyramid that lags a frame and pops objects. Ignoring the validation layers' synchronisation checks.

**References.** vkguide, khronos-vulkan-tutorial, zeux-efficient-vulkan-renderer, docs-filament-pbr, book-real-time-rendering-4e, docs-vulkan-spec, docs-renderdoc.

**Write-up.** The frame-time table first, then the render graph and how it places barriers, the GPU-driven culling pipeline, an annotated capture of one frame, and what the most expensive pass costs and why.
