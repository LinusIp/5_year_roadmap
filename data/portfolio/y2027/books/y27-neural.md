# Splats, Flows and Pixels: The Intuition Behind Neural Graphics

**Project:** neural, a differentiable Gaussian-splatting renderer with your own CUDA rasteriser, plus a small latent flow-matching model that generates new views, shown in a real-time viewer.

**Month:** September 2027, project 9 of 12 (about 150 hours).

**Who it is for:** you, after eight months of building. You have written CUDA kernels with shared memory and atomics (March), trained models with your own trainer (August), and built a path tracer with a camera, a window and a frame loop (May). You do not need to have read any neural-rendering or diffusion paper before. This book assumes you know what a matrix, a derivative and a Gaussian bell curve are, and builds everything else.

---

## How to read this book

The project has two halves that look unrelated at first. One is a renderer that can be trained. The other is a generative model that can draw. They meet in one idea: **a picture is the output of a function, and if every step of that function has a derivative, you can learn the inputs from pictures.**

The chapters follow the order you will build things:

- Chapters 1 to 3 explain what a radiance field is, why splatting is fast, and how photos become cameras.
- Chapters 4 to 6 are the renderer: the CUDA tile rasteriser, its backward pass, and training.
- Chapters 7 to 9 are the generative half: why you need a generative model at all, flow matching, latent spaces and guidance, and how to measure generated images honestly.
- Chapter 10 joins both halves in May's viewer.
- Chapter 11 is about how a senior engineer would run this project.
- Chapter 12 maps each milestone to the chapters it needs.

Read a chapter before the milestone that needs it, not all at once. Each chapter ends with questions. If you cannot answer one, reread that section before writing code; it is much cheaper than debugging a wrong mental model in a CUDA kernel.

A note on numbers. Where a number comes from a paper or an official codebase, this book says so. Where a number depends on your GPU, the book shows how to measure it instead of guessing.

---

## Chapter 1. What is a radiance field?

**The question:** you have 200 photos of a garden. What would you need to store so that you could render a photo from a position where nobody stood?

### What a photo records

In May you wrote a path tracer. Each pixel shot a ray from the camera into the scene and asked: how much light arrives at the camera along this ray? That quantity is **radiance**: light per unit area per unit solid angle, travelling along one direction from one point.

So a photo is a set of radiance measurements, one per pixel, along the rays through the camera's pixels. A new photo needs radiance along new rays. If you knew the radiance leaving every point in every direction, you could render any view. That function,

```
L(x, y, z, direction) -> colour
```

is what graphics people call a **radiance field**. It has five numbers of input (three for position, two for direction) and three of output (red, green, blue).

May's path tracer computed this function from a known scene: meshes, materials and lights. This month you go the other way. You only have photos, and you want a representation of the scene that reproduces them.

### Volumes instead of surfaces

Learning a mesh from photos is hard. A mesh's topology (how many pieces, where the holes are) is discrete, and a triangle edge is a hard step in the image, which has no useful derivative. NeRF (Mildenhall et al., 2020) sidestepped this by modelling the scene as a fog of varying thickness:

- a **density** sigma(x) at every point: how much light gets absorbed or emitted per unit length there;
- a **colour** c(x, d) at every point, which may depend on the viewing direction d (so shiny things can look different from different angles).

A solid wall is just fog so thick that light stops at once. Empty air has density zero. Because density changes smoothly with the parameters of the model, small changes in parameters cause small changes in the image, which is exactly what gradient descent needs.

### Rendering a fog: the compositing equation

To render a pixel, march along its ray and pick sample points 1, 2, 3, ... at distances delta apart. At each sample, turn density into an **opacity**:

```
alpha_i = 1 - exp(-sigma_i * delta_i)
```

If sigma is zero, alpha is zero (transparent). If sigma * delta is large, alpha approaches 1 (opaque).

Light from sample i reaches the camera only if every sample in front let it through. The fraction that gets through is the **transmittance**:

```
T_i = (1 - alpha_1) * (1 - alpha_2) * ... * (1 - alpha_{i-1})
```

The pixel colour is the sum of each sample's colour, weighted by its own opacity and by how much of it is visible:

```
C = sum over i of  T_i * alpha_i * c_i
```

This one line is the heart of the whole project. Gaussian splatting uses exactly the same sum, only the samples come from a different place.

### A worked example

A ray passes through three samples, front to back:

| sample | alpha | colour |
|---|---|---|
| 1 | 0.2 | red (1, 0, 0) |
| 2 | 0.5 | green (0, 1, 0) |
| 3 | 1.0 | blue (0, 0, 1) |

- T_1 = 1, so weight_1 = 1 * 0.2 = 0.2.
- T_2 = 0.8, so weight_2 = 0.8 * 0.5 = 0.4.
- T_3 = 0.8 * 0.5 = 0.4, so weight_3 = 0.4 * 1.0 = 0.4.

The weights sum to 1.0 (because the last sample is opaque), and the pixel is (0.2, 0.4, 0.4). Notice that the first, quite transparent red sample still gets a fifth of the pixel, and the blue wall at the back gets less than half even though it is fully opaque. Order matters, and so does everything in front.

### How NeRF stores the field

NeRF stores sigma and c inside a multilayer perceptron (MLP). You feed in a position (and a direction for colour), and it returns density and colour. Before entering the network, positions pass through a **positional encoding**, sines and cosines at many frequencies, so the network can represent fine detail; without it, MLPs tend to learn only smooth, blurry functions.

Training is simple to describe. Pick random pixels from the photos, march their rays, render them with the compositing equation, compare with the photo, and backpropagate the error into the MLP weights. The paper used 64 coarse samples and 128 fine samples per ray, and reports that a scene took about one to two days to train on one V100 GPU. Rendering was also slow: every pixel needs hundreds of MLP evaluations.

That slowness is the problem Gaussian splatting solves, and the next chapter explains how.

### Check your understanding

1. Why is a fog-like representation easier to learn from photos than a mesh?
2. In the worked example, what is the pixel colour if sample 1 has alpha 0 instead of 0.2?
3. If sample 3 had alpha 0.5 instead of 1.0, what would the three weights sum to, and what does the missing part mean physically?
4. Why does NeRF need a positional encoding?
5. For a 1920x1080 image with 192 MLP evaluations per pixel, how many evaluations does one frame need?

---

## Chapter 2. Splatting versus ray marching

**The question:** NeRF and 3D Gaussian Splatting use the same compositing equation. Why can one render at real-time rates and the other cannot?

### Two ways to fill a pixel

There are two classic ways to get from a scene to an image.

**Backward mapping (ray marching, ray tracing).** For each pixel, go into the scene and ask what is there. This is what your path tracer and NeRF do. The cost is roughly pixels times samples per ray times cost per sample.

**Forward mapping (rasterisation, splatting).** For each object in the scene, work out which pixels it covers and add its contribution to them. This is what every game GPU pipeline does with triangles. The cost is roughly objects times pixels each object covers.

```
 ray marching                       splatting
 pixel ----> sample sample sample   primitive ---> projected footprint
        (ask the scene, many times)            (touch only covered pixels)
```

NeRF's field is a function you can only query point by point, so it must ray-march. Most of those samples land in empty space or behind a wall and contribute nothing, yet each costs a full network evaluation.

3D Gaussian Splatting (Kerbl, Kopanas, Leimkühler and Drettakis, 2023) stores the scene as an explicit list of primitives instead: millions of small, soft, coloured blobs. Each blob is projected once per frame and touches only the pixels it covers. There is no network to evaluate per sample. The paper reports real-time rendering, at least 30 frames per second at 1080p, with quality comparable to the best NeRF variants of the time.

### What a 3D Gaussian is

Each primitive is a 3D Gaussian, a fuzzy ellipsoid. It has:

- a **mean** mu: its centre (3 numbers);
- a **covariance** Sigma: its shape and orientation (a 3x3 symmetric matrix);
- an **opacity** o between 0 and 1;
- a **colour** that may depend on viewing direction (next section).

The covariance must stay valid (positive semi-definite) during optimisation. If you let gradient descent edit Sigma's nine numbers directly, it will soon produce a matrix that is not a valid ellipsoid. So 3DGS builds Sigma from a scale vector s (3 numbers) and a rotation quaternion q (4 numbers):

```
Sigma = R S S^T R^T      where S = diag(s), R = rotation matrix from q
```

Any s and any non-zero q give a valid ellipsoid. This is a recurring trick: **parameterise so that every value the optimiser can reach is legal.** You will see it again with scale (stored as a log, used through exp) and opacity (stored as a logit, used through a sigmoid).

### From a 3D blob to a 2D footprint

To splat a Gaussian, you need its shape on screen. Three steps:

1. Transform the mean into camera space with the view matrix W, then project it to pixel coordinates.
2. Perspective projection is not linear, but near one point it is close to linear. Its local linear approximation is the Jacobian J of the projection at the mean.
3. A Gaussian pushed through a linear map stays Gaussian. So the screen-space covariance is

```
Sigma_2D = J W Sigma W^T J^T      (keep the top-left 2x2 block)
```

This is the EWA splatting result (Zwicker and colleagues, around 2001) that 3DGS builds on. The approximation is good for small Gaussians and gets worse for big ones near the edges of a wide field of view; later papers such as 3DGUT handle distorted cameras more exactly.

The original 3DGS code adds 0.3 to the diagonal of Sigma_2D, a small blur of roughly a pixel. It stops Gaussians becoming thinner than a pixel, which would alias badly. Mip-Splatting later showed that this fixed blur causes problems when you zoom in or out, and replaced it with a better filter. For this project, copy the original behaviour first so that you can compare fairly, and note it as a known limitation.

### How much a Gaussian covers one pixel

For a pixel at position p, with the projected centre at m, let d = p - m. The Gaussian's opacity at that pixel is

```
alpha = o * exp(-0.5 * d^T Sigma_2D^{-1} d)
```

Store the inverse 2x2 matrix (called the **conic**) once per Gaussian, so each pixel needs only a few multiplies and one exp.

Worked example. A Gaussian with o = 0.8 and Sigma_2D = diag(4, 4) (a circle with a standard deviation of 2 pixels):

- at its centre, d = (0, 0): alpha = 0.8;
- 2 pixels away: exponent = -0.5 * 4/4 = -0.5, alpha = 0.8 * 0.607 = 0.49;
- 6 pixels away (3 standard deviations): exponent = -0.5 * 36/4 = -4.5, alpha = 0.8 * 0.011 = 0.009.

Beyond three standard deviations the contribution is tiny, which is why the rasteriser treats each Gaussian as covering a square of radius about 3 times its largest standard deviation.

### Colour that changes with direction

Real surfaces look different from different angles: highlights move. 3DGS stores colour as **spherical harmonics** (SH), a set of basis functions on the sphere, the spherical version of a Fourier series. Degree 0 is a single constant (colour the same in all directions). Degree 3, the default, uses 16 coefficients per colour channel, 48 numbers per Gaussian. To get a colour, evaluate the basis at the direction from the camera to the Gaussian and take a weighted sum.

Training starts at degree 0 and the original code raises the degree by one every 1,000 iterations, so the model first learns plain colours and then the view-dependent detail.

### Memory, with numbers

Count the floats per Gaussian: 3 (mean) + 3 (scale) + 4 (rotation) + 1 (opacity) + 48 (SH) = 59 floats, or 236 bytes. A scene with 3 million Gaussians holds about 0.7 GB of parameters. Training also stores a gradient and Adam's two moment estimates for every parameter, so roughly four times that, close to 3 GB, before counting images, sort buffers and per-pixel state. This is why large scenes need a large GPU, and why you will start at reduced resolution.

### The same equation, different samples

Once each Gaussian is projected, the renderer sorts the Gaussians covering a pixel by depth and runs the compositing equation from Chapter 1. The samples along the ray are simply the Gaussians in depth order. One honest difference: 3DGS sorts by each Gaussian's centre depth, not by where each pixel's ray actually meets it. Overlapping Gaussians can therefore swap order as the camera moves, which shows up as "popping". The StopThePop paper fixes this with per-pixel sorting; you should know it exists, but it is out of scope.

### Check your understanding

1. Why does ray marching waste work in mostly empty scenes, and why does splatting not?
2. Why do we optimise s and q rather than Sigma directly?
3. Compute alpha at 4 pixels from the centre for the worked example.
4. How many SH coefficients per channel does degree 2 need? (Hint: degree l adds 2l + 1 functions.)
5. Estimate the training memory for 5 million Gaussians.

---

## Chapter 3. From photos to cameras, and a slow reference

**The question:** a pile of phone photos has no positions attached. How does the renderer know where each camera was, and how will you know your fast renderer is right?

### Structure from motion in one paragraph

**Structure from motion** (SfM) recovers camera poses and a sparse 3D point cloud from overlapping photos. It finds distinctive features in each image, matches them between images, and then solves for the camera positions and 3D points that best explain all the matches. COLMAP is the standard tool, and both the original 3DGS code and gsplat read its output. You will not write SfM this month; you will use it carefully.

### What a camera is, in numbers

A pinhole camera has two parts.

- **Extrinsics:** a rotation R and translation t that take a world point into camera space, x_cam = R x_world + t.
- **Intrinsics:** focal lengths fx, fy in pixels and a principal point (cx, cy). A camera-space point (X, Y, Z) lands at pixel u = fx * X/Z + cx, v = fy * Y/Z + cy.

Worked example. fx = fy = 1000, (cx, cy) = (960, 540), and a point at (0.5, -0.2, 5) in camera space lands at u = 1000 * 0.1 + 960 = 1060, v = 1000 * (-0.04) + 540 = 500.

The Jacobian J from Chapter 2 is just the derivative of (u, v) with respect to (X, Y, Z):

```
J = [ fx/Z   0      -fx*X/Z^2 ]
    [ 0      fy/Z   -fy*Y/Z^2 ]
```

Notice the 1/Z: distant Gaussians shrink on screen, as they should.

### Conventions will bite you

Different tools disagree on axes. COLMAP and OpenCV put +Z forward, +Y down. OpenGL puts -Z forward, +Y up. Vulkan's clip space has +Y down again. wgpu, which May's viewer uses, follows WebGPU: normalised device coordinates have +Y up and depth from 0 to 1, while texture and framebuffer rows run top to bottom. COLMAP stores world-to-camera rotations as quaternions with w first. Your May viewer has its own camera convention on top of that.

A senior engineer does not fix these by flipping signs until the picture looks right. Write down one convention for the project, write a single conversion function per external format, and test it: project the COLMAP sparse points into an image with your camera code and draw them over the photo. If the dots sit on the corners they came from, your cameras are right. This test takes an hour and saves days.

Also undistort: phone lenses bend straight lines. COLMAP can write undistorted images and pinhole intrinsics, which is what the 3DGS pipeline expects.

### The data you will use

- **Mip-NeRF 360**: the standard benchmark of nine real scenes (five outdoor, four indoor). Following the Mip-NeRF 360 convention, the 3DGS paper holds out every 8th image for testing, and downsamples outdoor scenes by 4 and indoor scenes by 2. Use the same split and resolution or your numbers will not be comparable.
- **Your own photos**: 100 to 300 photos walking around one object or room, with lots of overlap, fixed exposure if your phone allows, and no moving people. Your own scene is where you learn what breaks.

### Seeding the Gaussians

3DGS starts with one Gaussian per COLMAP sparse point: the point's position as the mean, its colour as the degree-0 SH, a low opacity, and a scale set from the distance to its nearest neighbours. Starting from real geometry matters; starting from random points converges worse on real scenes.

### Why write a slow renderer first

Your CUDA rasteriser will have hand-written gradients for about a dozen intermediate quantities. Each is a place to make a sign error. You need ground truth.

So the first renderer is written in plain PyTorch, as simply as possible, with no tiles and no tricks. PyTorch's autograd then gives correct gradients for free. It will be slow and memory-hungry, so you only run it on tiny images, say 64x64 with a few hundred Gaussians. That is enough to check every kernel.

```python
def render_reference(means2d, conics, opacities, colours, depths, H, W):
    order = torch.argsort(depths)                     # front to back
    ys, xs = torch.meshgrid(torch.arange(H), torch.arange(W), indexing="ij")
    pix = torch.stack([xs, ys], -1).float() + 0.5     # pixel centres
    image = torch.zeros(H, W, 3)
    T = torch.ones(H, W)
    for i in order:
        d = pix - means2d[i]
        a, b, c = conics[i]                           # inverse covariance entries
        power = -0.5 * (a*d[...,0]**2 + 2*b*d[...,0]*d[...,1] + c*d[...,1]**2)
        alpha = torch.clamp(opacities[i] * torch.exp(power), max=0.99)
        image = image + (T * alpha)[..., None] * colours[i]
        T = T * (1 - alpha)
    return image
```

It loops over Gaussians in Python, which is terrible for speed and perfect for clarity. Keep it in the repository forever as the oracle. Add the projection step (3D to 2D covariance, SH to colour) the same way.

Also train gsplat and the original 3DGS code on your scenes in this milestone. Running baselines first tells you what "good" looks like, how long it takes on your GPU, and catches data problems before they look like renderer bugs.

### Check your understanding

1. Where does a camera-space point (1, 0, 2) land with the intrinsics in the worked example?
2. Why does J contain 1/Z, and what happens to a Gaussian's footprint as it moves away?
3. Describe the overlay test for checking camera conventions. What would a 180-degree flip of the Y axis look like?
4. Why must you use the same test split and resolution as the baselines?
5. Why is the slow renderer worth keeping after the fast one works?

---

## Chapter 4. The CUDA tile rasteriser

**The question:** each pixel needs its Gaussians in depth order, and there are millions of Gaussians and two million pixels. How do you sort that on a GPU without sorting per pixel?

### The idea: sort once, per tile

Sorting the Gaussians separately for every pixel would be far too slow. Sorting all Gaussians once by depth is cheap, but then every pixel would walk the whole list. The 3DGS answer sits in between:

1. Cut the screen into **tiles** of 16x16 pixels. A 1920x1080 image has 120 x 68 = 8,160 tiles (1080 / 16 = 67.5, rounded up).
2. For each Gaussian, find which tiles its footprint touches.
3. Make one list entry per (Gaussian, tile) pair.
4. Sort all entries by tile, and within a tile by depth, in **one global sort**.
5. Each tile now has a contiguous, depth-ordered run of Gaussians. One thread block renders one tile, one thread per pixel.

```
 Gaussians       duplicate per tile      one radix sort        per-tile ranges
  g0 -> tiles 3,4   (3,z0) (4,z0)        (3,z2)(3,z0)(4,z2)     tile 3: [0,2)
  g1 -> tile 9      (9,z1)       ----->  (4,z0)(9,z1)    ---->  tile 4: [2,4)
  g2 -> tiles 3,4   (3,z2) (4,z2)                               tile 9: [4,5)
```

Here g2 is nearer the camera than g0 (z2 < z0), so it comes first in every tile they share.

### Stage 1: preprocess, one thread per Gaussian

For each Gaussian:

- transform the mean to camera space and cull it if it is behind a small near plane or far outside the view;
- build the 3D covariance from scale and rotation, project it to Sigma_2D, add the 0.3 blur, invert it to get the conic;
- compute a screen radius as 3 times the square root of the larger eigenvalue of Sigma_2D, rounded up;
- compute the rectangle of tiles that the square of that radius overlaps, and count them;
- evaluate SH at the view direction to get an RGB colour.

All of this is independent per Gaussian, so it is an easy, embarrassingly parallel kernel.

### Stage 2: duplicate with keys

An exclusive prefix sum (scan) over the per-Gaussian tile counts tells each Gaussian where to write its entries in a big array. Each entry is a 64-bit key and a 32-bit value:

```
key   = (tile_id << 32) | float_bits(depth)
value = gaussian_id
```

Why does this work? For positive floats, the IEEE 754 bit pattern read as an unsigned integer sorts in the same order as the float value. So sorting the 64-bit keys as integers sorts by tile first, then by depth. The original code does exactly this.

Count the cost. If 3 million visible Gaussians touch 4 tiles on average, that is 12 million entries, 12 bytes each, about 144 MB, and twice that for the sort's double buffers. The average number of tiles per Gaussian is one of the numbers you must measure: big Gaussians touch many tiles and drive both memory and time.

### Stage 3: sort

Use a GPU radix sort; CUB's `DeviceRadixSort::SortPairs` is what the original code uses, and you can tell it to sort only the bits that are actually used (the tile id needs far fewer than 32 bits), which saves passes. In March you wrote kernels; writing your own radix sort is a fine stretch, but take CUB first and measure how much of the frame it costs.

### Stage 4: find tile ranges

After sorting, launch one thread per entry. If an entry's tile differs from the previous entry's tile, it marks the start of a range for its tile and the end of the previous one. Now every tile knows the slice [start, end) of the sorted array it owns.

### Stage 5: blend, one block per tile

This is the hot loop. A 16x16 block has 256 threads, one per pixel. The Gaussians for the tile are processed in batches of 256: each thread loads one Gaussian's 2D mean, conic, opacity and colour into **shared memory**, the block synchronises, and then every thread walks the batch for its own pixel.

```cuda
float T = 1.0f; float3 C = {0, 0, 0};
for (int batch = 0; batch < num_batches; ++batch) {
    // cooperative load of up to 256 Gaussians into shared memory
    load_batch_to_shared(batch);
    __syncthreads();
    for (int j = 0; j < batch_size && !done; ++j) {
        float2 d = pixel - s_mean[j];
        float power = -0.5f * (s_conic[j].x*d.x*d.x + s_conic[j].z*d.y*d.y)
                      - s_conic[j].y*d.x*d.y;
        if (power > 0.0f) continue;
        float alpha = fminf(0.99f, s_opacity[j] * __expf(power));
        if (alpha < 1.0f / 255.0f) continue;
        float test_T = T * (1.0f - alpha);
        if (test_T < 0.0001f) { done = true; break; }
        C += s_colour[j] * (alpha * T);
        T = test_T;
        last_contributor = index_of(batch, j);
    }
    __syncthreads();
}
```

Four details worth understanding, all taken from the original implementation:

- **alpha < 1/255 is skipped.** Such a contribution cannot change an 8-bit pixel, so skipping it saves work and avoids tiny noisy gradients.
- **alpha is clamped to 0.99.** If alpha were exactly 1, then 1 - alpha = 0, and the backward pass, which divides by 1 - alpha, would divide by zero.
- **Early stop when T < 0.0001.** Once the pixel is essentially opaque, nothing behind it matters. The block keeps loading batches until every thread is done; the original code counts finished threads with a block-wide vote.
- **Save what backward needs**: the final T and the index of the last contributing Gaussian per pixel. Chapter 5 explains why.

### Where the time goes

Measure, do not guess. With Nsight Systems, split a frame into preprocess, scan, duplicate, sort and blend. Then ask Nsight Compute about the blend kernel. Typical things you may find (verify on your GPU):

- **Load imbalance:** a tile in the sky may have 10 Gaussians, a tile in a bush 10,000. The block for the bush tile sets the frame time.
- **Divergence:** threads in a warp stop at different times when their pixels saturate.
- **Large Gaussians** touch many tiles and inflate every later stage. A tighter footprint test, such as checking the actual ellipse against each tile rather than the bounding square, reduces entries. Some later work does this; it is a good optimisation milestone if you have time.

### Check your understanding

1. How many 16x16 tiles does a 1280x720 image have?
2. Why does reading a positive float's bits as an unsigned integer preserve order? What breaks for negative depths, and why does culling make that impossible here?
3. Why is alpha clamped to 0.99 rather than allowed to reach 1?
4. What does the shared-memory batch buy you compared with every thread reading Gaussians from global memory?
5. If a scene's average tiles per Gaussian doubles, which stages get slower?

---

## Chapter 5. Differentiable rendering and the backward pass

**The question:** the loss is a difference between two images. How does a pixel error turn into a nudge for one Gaussian's rotation?

### What "differentiable rendering" means

A renderer is a function: parameters in, image out. If you can compute the derivative of a loss on the image with respect to every parameter, you can fit the parameters to photos with gradient descent. That is all "differentiable rendering" means.

The hard part in classic graphics is visibility. A triangle edge is a step: a pixel is either inside or outside, and a step has zero derivative almost everywhere and an infinite one at the edge. Mesh differentiable renderers need special tricks for that (the survey "Differentiable Rendering: A Survey" covers them). Gaussians avoid the problem: every footprint fades smoothly, so opacity at a pixel changes smoothly as a Gaussian moves. That is a large part of why splatting trains so well.

### The chain, stage by stage

The forward pass is a chain, and the backward pass walks it in reverse:

```
 loss <- image <- per-pixel blending <- (alpha_i, colour_i)
                                           |          |
                               opacity, conic, mean2D   SH coefficients, view dir
                                           |
                        Sigma_2D <- J, W, Sigma_3D <- scale, rotation
                        mean2D   <- mean3D, camera
```

You need the derivative of each arrow. Most are a few lines of algebra. The one that needs real thought is blending.

### Gradients through compositing

Recall C = sum_i c_i alpha_i T_i with T_i = product over j < i of (1 - alpha_j).

The colour gradient is easy: dC/dc_i = alpha_i T_i. A Gaussian's colour matters exactly as much as its weight in the pixel.

The opacity gradient has two effects. Raising alpha_i adds more of colour c_i, and it also hides everything behind Gaussian i, because every later T_k contains the factor (1 - alpha_i). Define B_i as the colour that Gaussian i is hiding: what the pixel behind i looks like, as seen from just behind i. Then

```
dC/d alpha_i = T_i * (c_i - B_i)
B_{i-1}      = alpha_i * c_i + (1 - alpha_i) * B_i
```

Read the first line in words: making Gaussian i more opaque swaps some of the background behind it for its own colour, scaled by how visible it is. If it is the same colour as what is behind it, opacity does not matter. (If you composite over a background colour, it is part of the last B.)

### Worked example

Take Chapter 1's three samples: red alpha 0.2, green alpha 0.5, blue alpha 1.0. The pixel is (0.2, 0.4, 0.4).

- B_2 (behind green) = blue = (0, 0, 1).
- B_1 (behind red) = 0.5 * green + 0.5 * blue = (0, 0.5, 0.5).
- dC/d alpha_1 = T_1 * (red - B_1) = (1, -0.5, -0.5).

Check it numerically. Set alpha_1 = 0.21. The weights become 0.21, 0.79 * 0.5 = 0.395 and 0.395, and the pixel becomes (0.21, 0.395, 0.395). The change, (0.01, -0.005, -0.005), divided by 0.01 is (1, -0.5, -0.5). The formula is right. Do this kind of hand check for every formula you derive before you put it in a kernel.

### Walking back to front

The recursion for B runs from the back of the list to the front, so the backward kernel walks each tile's sorted list **in reverse**, starting at the last contributor saved in the forward pass. It also needs T_i for each Gaussian. Storing T for every (pixel, Gaussian) pair would cost too much memory, so the original code saves only the final T per pixel and recovers earlier values by division:

```
T_i = T_{i+1} / (1 - alpha_i)
```

This is why alpha was clamped to 0.99 in the forward pass: it bounds how much one division can amplify rounding error. It is a deliberate trade of a little precision for a lot of memory, the kind of trade you should be able to explain in your write-up.

### Then down to the parameters

From dL/d alpha_i at each pixel:

- alpha = o * exp(power), so dalpha/do = exp(power) and dalpha/dpower = alpha (only when alpha was not clamped and not skipped);
- power is a quadratic form in d = pixel - mean2D with the conic, so you get gradients for the three conic entries and for mean2D;
- the conic is the inverse of Sigma_2D, and the derivative of a matrix inverse is d(A^-1) = -A^-1 (dA) A^-1;
- Sigma_2D = J W Sigma W^T J^T gives gradients for Sigma_3D, and also for the mean through J, which depends on the camera-space position;
- Sigma_3D = R S S^T R^T gives gradients for scale and for the quaternion through the rotation matrix;
- colour came from SH, a linear function of the coefficients, so dcolour/dcoefficient is just the basis value. The original clamps negative colours to zero; where it clamps, the gradient is zero.

The 2D mean's gradient magnitude has a second use: training uses it to decide where to add Gaussians (Chapter 6). Store it.

### Many pixels, one Gaussian: atomics

Each Gaussian contributes to many pixels, and each pixel's thread computes a gradient for it. Those must be summed. The simple approach is `atomicAdd` into the Gaussian's gradient in global memory from every pixel, which is what the original code does. With thousands of pixels hitting the same Gaussian, those atomics contend. A standard improvement, which gsplat uses, is to sum within a warp first (all 32 threads hold contributions to the same Gaussian at the same step) and issue one atomic per warp. Measure both: this is a clear before-and-after for your write-up.

Note that float atomics make the sum order non-deterministic, so two runs can differ in the last bits. That is expected; do not chase it as a bug, but do not use bitwise equality in tests.

### Proving the gradients right

Build a gradient-check harness before you train anything:

1. Make tiny random scenes: 64x64 pixels, 50 to 500 Gaussians, random but sensible scales and opacities.
2. Run the PyTorch reference in float64 and confirm it with `torch.autograd.gradcheck` (finite differences).
3. Run your CUDA forward and backward in float32 on the same scene with a random upstream gradient dL/dimage.
4. Compare every parameter's gradient with the reference by relative error, and pick a tolerance you can defend for float32 (for example, around 1e-3 relative on the gradient vector, but measure the noise floor first by comparing float32 and float64 reference runs).

Watch for the non-smooth points: the 0.99 clamp, the 1/255 skip, the 3-sigma cutoff and the T < 0.0001 stop. Finite differences across those thresholds give nonsense. Either keep test scenes away from them or test them deliberately with values clearly on one side.

Make this harness part of CI. Every later optimisation of the kernels must keep it green.

### Check your understanding

1. Why do Gaussians give useful gradients where triangle edges do not?
2. Using the worked example, compute dC/d alpha_2.
3. When is dC/d alpha_i zero, and what does that mean visually?
4. Why does the backward pass need the forward pass's last-contributor index per pixel?
5. Why do float atomics make gradients slightly non-deterministic, and how should tests handle that?

---

## Chapter 6. Training a scene and measuring it

**The question:** you start with a sparse point cloud of maybe a hundred thousand points. How does it become millions of Gaussians that reproduce the photos?

### The loss and the optimiser

Each iteration picks one training photo, renders it from that camera and compares. The 3DGS loss mixes a pixel term and a structural term:

```
loss = (1 - 0.2) * L1(render, photo) + 0.2 * (1 - SSIM(render, photo))
```

L1 punishes per-pixel colour error; SSIM rewards matching local structure such as edges and texture. The optimiser is Adam, with a separate learning rate per parameter group. Positions, for example, start at 1.6e-4 times the scene's extent and decay exponentially to 1.6e-6 times it in the original code. Scale is stored as a log, opacity as a logit, rotation as an unnormalised quaternion, so every step stays valid (Chapter 2). Copy the original's settings exactly first; tune only after you match the baseline.

### Adaptive density control

Gradient descent can move, stretch and recolour Gaussians, but it cannot add or remove them. 3DGS does that with simple rules, run every 100 iterations between iterations 500 and 15,000 of a 30,000-iteration schedule:

- **Where?** Gaussians whose average view-space position gradient exceeds 0.0002. A large positional gradient means "the loss wants something here that one Gaussian cannot give".
- **Clone** small Gaussians there (under-reconstruction: add a copy that can move into the gap).
- **Split** large Gaussians there into two smaller ones, with scale divided by 1.6, positions sampled from the original Gaussian (over-reconstruction).
- **Prune** Gaussians whose opacity falls below 0.005, and ones that become very large.
- **Reset opacity** to a small value every 3,000 iterations, so that useless Gaussians must earn their opacity back or be pruned.

These rules are heuristics, and later work (for example 3DGS as Markov Chain Monte Carlo, and Taming 3DGS) replaces them with more principled or budget-controlled versions. Implement the original rules first, because your target is parity with the baselines.

### Measuring quality

Evaluate on the held-out test views, never on training views.

- **PSNR** = 10 * log10(1 / MSE) for images in [0, 1]. An MSE of 0.001 gives 30 dB; halving the MSE adds about 3 dB. So 0.5 dB, your parity target, is about a 12 percent difference in MSE.
- **SSIM** compares local means, variances and covariance; 1.0 is identical.
- **LPIPS** compares deep network features and tracks human judgement of blur better than PSNR. Lower is better.

Report all three per scene, plus Gaussian count, training time and peak memory. Run gsplat and the original code with identical images, resolution, split and iteration count, on the same GPU.

### Check your understanding

1. Why can gradient descent alone not change the number of Gaussians?
2. Why does a large positional gradient suggest under- or over-reconstruction?
3. What is the PSNR for an MSE of 0.0025?
4. Why is the periodic opacity reset useful?

---

## Chapter 7. Why you need a generative model at all

**The question:** you want to predict what the back of an object looks like from a photo of its front. Why not train a network to output that image directly with a squared-error loss?

### Regression predicts the average

Suppose the back of a mug might have a handle on the left or on the right, equally likely. A network trained with mean squared error learns to output the value that minimises expected error, which is the **mean** of the possibilities: half a handle on each side, a ghostly blur.

A one-number version makes it plain. If the target is +1 or -1 with equal chance, the prediction that minimises squared error is 0, a value that never happens. When the answer is uncertain, regression is blurry by construction.

A **generative model** instead learns the whole distribution and draws a sample from it: a mug with a handle on the left, or one on the right, each sharp. That is the point of the second half of this project, and it is also why you will train a pixel-regression baseline: it should score well on PSNR and look blurry.

### Diffusion: learn to undo noise

Generating a whole image in one shot is hard. Diffusion models (DDPM, Ho and colleagues, 2020) break it into many small steps.

- **Forward process:** take a real image x0 and add Gaussian noise gradually until it is pure noise. In closed form, x_t = sqrt(abar_t) x0 + sqrt(1 - abar_t) epsilon, where epsilon is standard Gaussian noise and abar_t falls from about 1 to about 0 over the schedule. DDPM used 1,000 steps.
- **Training:** pick a random image, a random t and random noise, form x_t, and train a network to predict the noise epsilon from x_t and t with a squared error.
- **Sampling:** start from pure noise and repeatedly use the network to remove a little noise.

But wait: the network is trained with squared error, so it predicts an average. Why is that fine here? Because at each step it predicts the average *noise direction* given a noisy image, and the sampler only takes a small step before asking again. Each step resolves a little uncertainty; the averaging happens in many tiny, safe pieces instead of one big blurry jump. The noise added during sampling lets different runs end in different, sharp answers.

### Check your understanding

1. In the mug example, what does a squared-error network output, and why?
2. Why is predicting the noise at many small steps less blurry than predicting the image in one step?
3. What is x_t when abar_t = 1, and when abar_t = 0?

---

## Chapter 8. Flow matching, latents and conditioning

**The question:** is there a simpler way to say "move from noise to data in small steps" than diffusion's noise schedules?

### A velocity field from noise to data

Flow matching (Lipman and colleagues; rectified flow, Liu and colleagues; both 2022) describes generation as motion. Imagine every noise sample as a particle. A learned **velocity field** v(x, t) tells each particle which way to move at time t. Integrate from t = 0 (noise) to t = 1 (data) and the particles end up as images.

How do you train such a field without knowing the paths in advance? Pick the simplest path for one pair: a straight line. Take a noise sample x0 and a data sample x1 and define

```
x_t = (1 - t) * x0 + t * x1         velocity along this line = x1 - x0
```

Then train the network to predict that velocity:

```
loss = || v_theta(x_t, t) - (x1 - x0) ||^2
```

One network sees many crossing lines through the same point and, being a squared-error regressor, learns their average direction there. The flow-matching papers show that this averaged field moves the whole noise distribution onto the data distribution. Same trick as Chapter 7: averaging is safe when each step is small.

Conventions differ between papers: some put data at t = 0, some predict noise or data rather than velocity. Pick one, write it at the top of your code, and convert carefully when you read others.

```python
def train_step(model, x1, cond):
    x0 = torch.randn_like(x1)
    t = torch.rand(x1.shape[0], 1, 1, 1, device=x1.device)
    xt = (1 - t) * x0 + t * x1
    loss = ((model(xt, t, cond) - (x1 - x0)) ** 2).mean()
    return loss

@torch.no_grad()
def sample(model, cond, shape, steps=50):
    x = torch.randn(shape, device=cond.device)
    for i in range(steps):                       # simple Euler integration
        t = torch.full((shape[0], 1, 1, 1), i / steps, device=x.device)
        x = x + model(x, t, cond) / steps
    return x
```

Fewer steps are faster but less accurate; plot quality against steps rather than picking a number.

### Work in a latent space

A 256x256 RGB image has 196,608 numbers. Latent diffusion (Rombach and colleagues, the paper behind Stable Diffusion) first compresses images with an autoencoder and runs the generative model on the small latent. The Stable Diffusion 1.x VAE turns an image into a latent 8 times smaller per side with 4 channels: 256x256x3 becomes 32x32x4, 48 times fewer numbers. Its latents are multiplied by a published scaling factor (0.18215) so they have roughly unit variance.

For this project, use a frozen pretrained VAE. Training a good one is a project of its own. Check its reconstruction PSNR on your path-traced images first: the generator can never be better than the VAE's reconstructions.

### Conditioning on a view and a pose

Your task is Zero-1-to-3-shaped: given one view of an object and a relative camera change, produce the other view. Two inputs:

- **The input view:** encode it with the same VAE and concatenate its latent with the noisy target latent along the channel axis.
- **The pose:** the relative rotation and translation, or, as Zero-1-to-3 does, the change in polar angle, azimuth and radius. Embed it with a small MLP and add it to the timestep embedding.

A small transformer over latent patches (as in DiT) works well and is easy to scale; DiT injects the time and condition embedding through adaptive layer norm.

### Data from May's path tracer

Render a few hundred to a few thousand simple objects from many known viewpoints with May's renderer. You get exact poses, clean backgrounds and full control. Hold out whole objects, not just views, for testing; otherwise the model can memorise.

### Check your understanding

1. What is x_t at t = 0.25 for a given x0 and x1, and what velocity does the loss ask for?
2. Why can a squared-error loss on crossing straight lines still produce a useful field?
3. How many numbers is a 512x512 RGB image in the SD 1.x latent space?
4. Why must test objects, and not just test views, be held out?

---

## Chapter 9. Guidance, and measuring generated images

**The question:** your model generates plausible objects, but they ignore the input view a little. How do you make it follow the condition more strongly, and how do you tell whether it got better?

### Classifier-free guidance

Classifier-free guidance (Ho and Salimans) trains one network to work both with and without the condition. During training, replace the condition with a "null" token some fraction of the time, for example 10 percent. At sampling time, run the model twice per step and extrapolate:

```
v = v_uncond + w * (v_cond - v_uncond)
```

With w = 1 you get the plain conditional model. With w > 1 you push further in the direction that the condition adds. Samples follow the condition more closely and look cleaner, but lose diversity, and at high w they become over-saturated. The original paper writes the same idea with (1 + w), so check which convention a source uses. Sander Dieleman's essay on guidance is a good intuition builder.

Guidance doubles the cost per step. You may guide only on the image, or separately on image and pose; try the simple version first.

### Two metrics that disagree

**PSNR and LPIPS against the ground-truth view.** Useful, but they reward the average. The regression baseline from Chapter 7 will often win on PSNR because a blur is never far from any answer.

**FID** (Fréchet Inception Distance) compares distributions instead. Pass real and generated images through an Inception network, fit a Gaussian (mean and covariance) to each set of features, and measure the distance between the two Gaussians:

```
FID = ||mu_r - mu_g||^2 + Tr(S_r + S_g - 2 (S_r S_g)^(1/2))
```

Lower is better. FID is biased by sample size: fewer images give a higher, noisier value. Use the same number of images for every model you compare, as many as your held-out set allows, and report it. Do not compare your FID with numbers in papers that used a different dataset or sample count.

The expected story, which your results should confirm or refute: regression wins or ties on PSNR, flow matching wins clearly on FID and LPIPS, and a guidance sweep typically shows FID falling and then rising as w grows. Plot it.

### Check your understanding

1. What does the model output at w = 0?
2. Why does guidance double the sampling cost?
3. Why can a blurry image score a better PSNR than a sharp, plausible one?
4. Why is comparing FIDs computed on different numbers of images misleading?

---

## Chapter 10. The real-time viewer: where graphics and learning meet

**The question:** your CUDA renderer writes an image into GPU memory. How does it get onto the screen of May's wgpu viewer at 30 frames per second or more?

### The frame budget

At 30 frames per second you have 33.3 ms per frame; at 60, 16.7 ms. The viewer only needs the forward pass, but it runs every frame: preprocess, sort, blend, copy, then draw. Time each stage and print a breakdown: CUDA events for the kernels and the copy, wgpu timestamp queries for the draw. The sort and the blend usually dominate; measure which on your scene.

### The real path: a host copy into a wgpu texture

May's viewer is Rust and wgpu, and wgpu has no stable, portable way to hand its memory to CUDA. So the main path copies each frame through the CPU. It sounds wasteful; do the arithmetic before deciding. A 1920x1080 RGBA8 frame is 1920 × 1080 × 4 = 8,294,400 bytes, about 8.3 MB, so a frame crosses the PCIe bus twice: about 16.6 MB. A PCIe 4.0 x16 link is specified at roughly 32 GB/s each way, so even at half that rate the copies cost around a millisecond, against a 33 ms budget. Measure your own number with CUDA events before you believe it.

The pieces, in order:

1. **A C interface to the rasteriser.** Build the CUDA forward pass as a shared library with a few `extern "C"` functions (the same trick as April's ctypes bridge), and declare them in an `extern "C"` block on the Rust side. For example, with names of your choice:

```c
extern "C" int splat_load(const char* ply_path, SplatScene** out);
extern "C" int splat_render(SplatScene* s, const CameraParams* cam,
                            uint8_t* host_rgba, int width, int height);
```

2. **Render, convert, copy.** `splat_render` runs preprocess, sort and blend into a device buffer, then a tiny kernel packs the float colours into RGBA8, and `cudaMemcpyAsync` copies them into **pinned** host memory (allocated once with `cudaMallocHost`). Pinned memory matters: from ordinary pageable memory the driver must stage the copy through its own buffer, which is slower. Synchronise the stream before returning, so Rust never reads a half-written frame.

3. **Upload.** On the Rust side, `queue.write_texture` copies the bytes into a texture with `bytes_per_row = 4 × width`. At 1920 wide that is 7,680 bytes, a multiple of 256, which is the alignment wgpu requires if you later switch to a staging buffer and `copy_buffer_to_texture`.

4. **Draw with WGSL.** One full-screen triangle and a fragment shader that samples the texture:

```wgsl
@group(0) @binding(0) var frame: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

struct VsOut { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32> };

@vertex
fn vs(@builtin(vertex_index) i: u32) -> VsOut {
    // vertices (-1,-1), (3,-1), (-1,3): one triangle that covers the screen
    let x = f32((i << 1u) & 2u);
    let y = f32(i & 2u);
    var o: VsOut;
    o.pos = vec4<f32>(x * 2.0 - 1.0, y * 2.0 - 1.0, 0.0, 1.0);
    o.uv = vec2<f32>(x, 1.0 - y);   // NDC +Y is up, texture rows go down
    return o;
}

@fragment
fn fs(v: VsOut) -> @location(0) vec4<f32> {
    return textureSample(frame, samp, v.uv);
}
```

One trap here: 3DGS colours are trained directly on photo pixel values, which are already sRGB-encoded. If you upload them as plain `Rgba8Unorm` and draw to an sRGB surface, wgpu encodes them a second time and the image looks washed out. Upload as `Rgba8UnormSrgb` (sampling decodes to linear, the surface re-encodes), or draw to a non-sRGB surface.

5. **Overlap.** With two pinned buffers, CUDA can render frame k + 1 while wgpu uploads frame k. That hides the copy behind the render at the cost of one frame of latency. Build the simple serial version first, measure, and add this only if the copy shows up in the breakdown.

On a laptop with both an integrated and an NVIDIA GPU, ask wgpu for the high-performance adapter, and write down which GPU drew the frames next to every timing.

### Generated views

The flow model is not a per-frame renderer: one sample takes many network evaluations, twice as many with guidance. So generated views are produced on request. Keep the model in a small Python process; the viewer's panel sends it an object, a viewpoint change and a guidance scale over a local socket, receives an RGBA image, and uploads it with the same `write_texture` path. Precomputing a grid of views offline is an acceptable fallback.

### Stretch: removing the copy

Two ways, both beyond the month's core:

- **Port the forward rasteriser to WGSL compute**, so the image never leaves wgpu. Preprocessing maps directly (one invocation per Gaussian), and the blend maps to one workgroup per 16x16 tile, with `var<workgroup>` arrays for shared memory and `workgroupBarrier()` for `__syncthreads()`. What does not map: there is no CUB, so you write the prefix sum and the radix sort yourself, using WGSL's atomics, which exist only for 32-bit integers (enough for counting). Core WGSL has no 64-bit integers, so the (tile, depth) key becomes two 32-bit words, or two stable sorts (by depth, then by tile). The block-wide vote for early stopping becomes a workgroup atomic counter. Check the port against the CUDA image with the same tolerance test as Chapter 4.
- **Zero-copy interop.** On raw Vulkan you can allocate an image with `VK_KHR_external_memory`, import it into CUDA with `cudaImportExternalMemory`, and synchronise with `cudaImportExternalSemaphore`. Through wgpu this means creating the Vulkan image yourself and wrapping it with wgpu's unsafe, backend-specific hal API, which ties you to one backend and one wgpu version. Measure first: if the copy is 3% of the frame, this is not where the time goes.

### One viewer, two kinds of picture

The viewer shows a trained splat scene with a free camera, and a panel where you pick an object, a viewpoint change and a guidance scale and see the flow model's generated view next to the path-traced ground truth. That panel is the clearest demo of the whole month: May's renderer made the data, the generator learned from it, and September's renderer draws a real scene learned from photos. Graphics produces training data for learning, and learning produces scenes for graphics.

### Check your understanding

1. What is the frame budget at 45 frames per second?
2. At 60 frames per second and 1920x1080 RGBA8, how many bytes per second cross the PCIe bus on the host-copy path?
3. Why must the CUDA stream be synchronised before Rust uploads the frame, and what would you see if it were not?
4. Your splats look pale and low-contrast in the viewer but correct in saved PNGs. What is the likely cause?
5. Why is the forward kernel easier to port to WGSL than the backward kernel? (Hint: what kind of atomics does the backward pass need?)

---

## Chapter 11. How a senior engineer approaches this project

**The question:** two research codebases already do this. What makes your version engineering rather than a copy?

**Start with a one-page design doc.** State the goal, the three done-when numbers, the camera convention, the data split, the memory budget per million Gaussians, and the kernel interfaces. Decide in advance what "parity with gsplat" means: same images, resolution, iterations, densification settings and test split.

**Baselines before code.** Train gsplat and the original 3DGS on your scenes in week one. You learn the target numbers, the time per run on your GPU, and whether your data is good, before any of your own bugs can confuse the picture.

**Correctness before speed.** The PyTorch reference and the gradient checks come first and stay in CI. Optimise only with Nsight evidence, one change at a time, and keep a table of each change and its effect.

**Expect these failure modes.** A wrong gradient term that densification hides. Camera conventions flipped. Shared memory overflow on huge Gaussians. Test leakage in the generator. FID on too few images. Each has a cheap test; write it before it bites.

**Name the trade-offs.** Recomputing T by division saves memory and costs precision. Per-tile sorting is fast and causes popping. A frozen VAE saves weeks and caps quality. Guidance buys fidelity with diversity and doubles cost. Write each in the write-up with what you measured.

### Check your understanding

1. What exact settings must match for a fair comparison with gsplat?
2. Pick one trade-off above and describe the experiment that would measure it.

---

## Chapter 12. Milestones and the chapters they need

| Milestone | Hours | Read first |
|---|---|---|
| Cameras, data and a slow reference | 22 | 1, 2, 3, 11 |
| CUDA tile rasteriser, forward | 34 | 2, 4 |
| Backward pass and training | 34 | 5, 6 |
| Latent flow-matching novel views | 36 | 7, 8, 9 |
| Real-time viewer and evaluation | 24 | 6, 9, 10, 11 |

September is about 4.3 weeks, so 150 hours is about 35 hours a week. One way to lay it out: week 1, milestone 1 and the start of the forward rasteriser (start the baseline runs and the path-traced dataset render early, so they run in the background); week 2, finish the forward pass and start the backward pass; week 3, finish training and start the flow model; week 4, finish the flow model and start the viewer; the last few days, the viewer and the evaluation runs.

---

## Further reading

**From the Library:** 3D Gaussian Splatting for Real-Time Radiance Field Rendering; NeRF: Representing Scenes as Neural Radiance Fields for View Synthesis; gsplat (source repository) and its documentation; the official 3D Gaussian Splatting code; 3D Gaussian Splatting tutorial (3DV 2024); Differentiable Rendering: A Survey; Mip-Splatting; StopThePop; 3D Gaussian Splatting as Markov Chain Monte Carlo; COLMAP documentation; MIT 6.S184: Introduction to Flow Matching and Diffusion Models; Flow Matching for Generative Modeling; Flow Straight and Fast (rectified flow); Denoising Diffusion Probabilistic Models; High-Resolution Image Synthesis with Latent Diffusion Models; Scalable Diffusion Models with Transformers (DiT); Classifier-Free Diffusion Guidance; Guidance: a cheat code for diffusion models; Zero-1-to-3; the FID paper (GANs Trained by a Two Time-Scale Update Rule); Physically Based Rendering: From Theory to Implementation.

**Official sources:** the CUDA C++ Programming Guide (pinned host memory, asynchronous copies, and external resource interoperability for the stretch), the CUB documentation for DeviceRadixSort, the wgpu documentation and the WGSL specification for the viewer, and the Vulkan specification for external memory and semaphores.
