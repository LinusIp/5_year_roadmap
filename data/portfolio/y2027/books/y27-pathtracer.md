# Light by Numbers: Building a Physically Based GPU Path Tracer

**Project 5 of the 2027 capstone path: pathtracer (May 2027, about 130 hours)**

**Who this book is for.** You have spent four months on the machine. In January you learned caches, vectors and how to measure. In February you wrote Rust and learned to test invariants. In March you wrote GPU kernels and thought about warps, occupancy and memory bandwidth. In April you built a compiler. This month you use all of that to simulate light.

You do not need any graphics background. You need vectors (addition, dot product, cross product, normalising), the idea of an integral as "the area under a curve", and the idea of an average. The book reviews the rest.

---

## How to read this book

Each chapter starts from a concrete question, builds a mental model in small steps, and ends with questions to check yourself. Read the chapter before the milestone that needs it; Chapter 12 tells you which.

The book is about *why*. For *how* in full detail, keep *Physically Based Rendering* (the pbrt book) and the *Ray Tracing in One Weekend* series open. When this book and pbrt disagree on notation, trust pbrt.

Three conventions:

- Directions are unit vectors. `wo` points from the surface towards the viewer, `wi` points from the surface towards where light comes from. Both point *away* from the surface.
- `n` is the surface normal, and `cos θ` means `dot(n, w)` for whichever direction is being discussed.
- Numbers that depend on your GPU are never given as facts. Where one matters, the book shows how to measure it.

One promise about where this leads. In September you will build a differentiable Gaussian-splatting renderer and a small generative model. Both rest on ideas you learn here: rendering as an integral, estimating integrals with random samples, and removing noise. The links are pointed out as they come up.

---

## Chapter 1. What number does a pixel hold?

**The question.** A camera sensor pixel records "how much light arrived". How much light, from where, measured how? Until you can answer this precisely, you cannot check whether your renderer is right.

### Light as energy flowing along rays

For rendering we use geometric optics: light travels in straight lines, carries energy, and interacts with surfaces where it hits them. We ignore wave effects such as diffraction. This is the model pbrt and Mitsuba use, so it is the model your reference comparison assumes.

The amount of energy per second is *power* (watts). Power alone is not enough: a light bulb and a laser pointer can have similar power, but one spreads it everywhere and the other concentrates it into a thin beam. We need a quantity that says how concentrated the light is, both in space and in direction.

### Solid angle

An ordinary angle measures how much of a circle something covers: arc length divided by radius, in radians, with 2π for the full circle.

A *solid angle* does the same on a sphere: area on the unit sphere, in steradians (sr). The whole sphere is 4π sr. The hemisphere above a surface is 2π sr.

```
      small solid angle            large solid angle
           .                          .-----.
          / \                        /       \
         /   \                      /         \
        x                          x
   (a distant star)          (the sky through a window)
```

A tiny patch of directions around a direction `w` is written `dω` (a "differential solid angle"). Integrals over directions are integrals over `dω`.

### Radiance

*Radiance* `L` is power per unit area per unit solid angle, with the area measured perpendicular to the direction of travel. Units: W / (m² · sr).

Two facts make radiance the right quantity:

1. **Radiance is constant along a ray in empty space.** If you look at a white wall from 1 m or from 10 m, each pixel that sees the wall gets the same brightness; the wall just covers fewer pixels when it is further away. This is why a ray tracer can follow a ray to its first hit and ask "what radiance leaves that point towards me?" without any distance falloff.
2. **A camera pixel measures radiance, averaged.** A pixel's value is proportional to the radiance arriving through it, averaged over the pixel's area (and, in a real camera, over the lens and exposure time).

So the number in a pixel is an average of radiance over a small set of rays. Hold on to the word *average*: it is the seed of everything in Chapter 3.

### The cosine factor

Shine a torch straight down at a table, then tilt it. The same beam now spreads over a larger patch, so each square centimetre receives less. If the beam arrives at angle θ from the normal, the patch area grows by 1/cos θ, so the energy per area shrinks by cos θ.

```
  straight down          tilted by θ
      |||                   \\\
      |||                    \\\
   ---===---            ----=======----
    small patch          wider patch (1/cos θ)
```

The power arriving per unit area from a small cone of directions is `L(wi) · cos θi · dω`. Add up over all directions in the hemisphere and you get *irradiance* E, in W/m². That cosine will appear in every equation from now on. Forgetting it is the most common first bug in a path tracer, and it makes images look too bright at grazing angles.

### A worked example

Put a surface under a uniformly bright sky of radiance L = 1 in every direction. What is the irradiance?

E = ∫ over hemisphere of 1 · cos θ dω.

Write dω in spherical coordinates: dω = sin θ dθ dφ, with θ from 0 to π/2 and φ from 0 to 2π. Then

E = ∫₀^{2π} ∫₀^{π/2} cos θ sin θ dθ dφ = 2π · ½ = π.

So a uniform sky of radiance 1 delivers irradiance π. This little π is why the Lambertian BRDF in Chapter 6 is `albedo / π`. Remember it.

### Check your understanding

1. Why does radiance not fall off with distance along a ray, even though a light bulb looks dimmer when you walk away from it? (Hint: what changes is how much of your view it covers.)
2. What is the solid angle of the full sphere, and of a hemisphere?
3. Redo the uniform-sky calculation without the cosine. What do you get, and why is it physically wrong?
4. A pixel's value is an average of what? Over what?

---

## Chapter 2. The rendering equation

**The question.** If I know every light source and every surface, what radiance leaves a point `x` towards my eye?

### Emitted plus reflected

The radiance leaving a point is what the point emits itself plus what it reflects of the light arriving from every direction. James Kajiya wrote this down for graphics in 1986 as the *rendering equation*. In the form pbrt uses:

```
L_o(x, wo) = L_e(x, wo) + ∫_Ω f(x, wi, wo) · L_i(x, wi) · cos θi  dωi
```

Read it term by term:

- `L_o(x, wo)`: outgoing radiance from point x in direction wo. This is what the camera ray wants.
- `L_e(x, wo)`: emitted radiance. Zero unless x is on a light.
- `∫_Ω ... dωi`: add up over every incoming direction in the hemisphere Ω above the surface.
- `L_i(x, wi)`: radiance arriving at x from direction wi.
- `cos θi`: the cosine factor from Chapter 1.
- `f(x, wi, wo)`: the BRDF, the material. It says what fraction of light arriving from wi is sent towards wo. Chapter 6 is about it.

### Why it is hard: the equation is recursive

Where does `L_i(x, wi)` come from? Follow the ray from x in direction wi until it hits another surface at a point y. Because radiance is constant along rays, `L_i(x, wi) = L_o(y, -wi)`. And `L_o(y, ...)` is given by the rendering equation again, at y.

```
 eye ---> x ---> y ---> z ---> light
          |      |      |
       L_o(x) needs L_o(y) needs L_o(z) needs L_e
```

So the light at one point depends on the light at every other point. You cannot solve it in closed form except for toy scenes. The integral is also over many dimensions: one bounce is a 2D integral over directions, two bounces nest another 2D integral inside it, and so on. A path with five bounces is a 10-dimensional integral, plus the pixel area, plus lens and time.

### Paths

Unroll the recursion and the pixel value becomes a sum over *paths*: sequences of points from the camera, bouncing off surfaces, ending at a light.

```
L = (light reaching the eye directly)
  + (light that bounced once)
  + (light that bounced twice)
  + ...
```

Each term is an integral over all paths of that length. A *path tracer* estimates the sum by averaging random paths. That is the whole algorithm; the rest of this book is about less noise, less time, and proving you did it right.

### The reference comparison depends on the same equation

Mitsuba 3's `path` integrator solves this equation too, with the same model of light. That is why you can compare images numerically: two correct solvers of the same equation for the same scene must agree, up to noise. If they do not, one of them has a bug, and it is almost always yours.

Some details must match. Mitsuba's `max_depth` parameter counts path vertices: its documentation says `max_depth = 1` renders only directly visible emitters and 2 gives direct lighting only, with -1 meaning no limit. Decide what "depth" means in your code, write it down, and set Mitsuba to the same thing.

### Check your understanding

1. Which term of the rendering equation is zero for a wall that is not a lamp?
2. Why does knowing L_i at x require knowing L_o at some other point y?
3. How many dimensions does the integral for a three-bounce path have, ignoring the pixel area?
4. If your renderer stops after one bounce and Mitsuba uses `max_depth = -1`, which image is brighter, and where in the scene would you see the difference most?

---

## Chapter 3. Monte Carlo: estimating integrals with random numbers

**The question.** The integral has too many dimensions for a grid. How can random numbers compute it, and why is the result noisy?

### Why not a grid?

To integrate a 1D function you could evaluate it at 100 evenly spaced points. In 2D that becomes 100 × 100 = 10,000 points. In 10D, 100¹⁰ points. A grid's cost grows exponentially with dimension. Random sampling does not have this problem: its error depends on the number of samples and the variance of the function, not on the dimension.

### The estimator

Suppose you want I = ∫ g(x) dx. Pick random points X₁, ..., X_N from a probability density p(x), and compute

```
I_N = (1/N) · Σ g(X_k) / p(X_k)
```

Why does this work? The expected value of one term is ∫ (g(x)/p(x)) · p(x) dx = ∫ g(x) dx = I. The p cancels. So each term is right *on average*, and the average of N terms is right on average too. An estimator whose expected value equals the true answer is called *unbiased*.

The one rule: p(x) must be greater than zero wherever g(x) is not zero. If you never sample a region that contributes, you can never count it.

### A worked example

Estimate I = ∫₀¹ x² dx = 1/3 with p(x) = 1 (uniform). Each sample is just X².

Its variance is E[X⁴] − (E[X²])² = 1/5 − 1/9 = 4/45 ≈ 0.089. The standard deviation of one sample is about 0.30, nearly as big as the answer itself. With N samples, the variance of the average is 0.089 / N.

That last fact is the most important formula in this project:

```
variance of the average = (variance of one sample) / N
standard error           = σ / √N
```

To halve the noise you need four times as many samples. To cut it by ten, a hundred times as many. This is why path tracing is expensive and why the rest of the book is about reducing σ rather than increasing N.

### Noise is variance you can see

Each pixel is a Monte Carlo estimate. Neighbouring pixels use different random paths, so they get different random errors. That pixel-to-pixel randomness is the grainy noise in a low-sample render. It is not a bug; it is σ/√N made visible.

A useful consequence for testing: if you plot the error of your image against samples per pixel on a log-log plot, an unbiased renderer gives a straight line with slope −1 for mean squared error (because MSE equals variance, which is proportional to 1/N). If the line flattens out, either you have *bias* (some error that more samples will never remove) or your reference is not converged enough. Your milestone 5 report should contain exactly this plot.

The second cause is easy to forget: the reference r is itself a Monte Carlo render. If x and r are rendered independently,

```
E[(x − r)²] = Var(x) + Var(r) + bias²
```

Var(x) falls as 1/N, but Var(r) is fixed, so even a perfect renderer's curve flattens at the reference's noise level. Render the reference with many more samples than the largest count on your plot (ten to twenty times more is a reasonable target), and measure the floor: render it twice with different seeds; since E[(r1 − r2)²] = 2 Var(r), half their mean squared difference estimates Var(r). A curve that flattens at that level is limited by the reference; above it, look for bias.

### Bias versus variance

- *Variance*: random error that shrinks with more samples. Looks like noise.
- *Bias*: systematic error that does not shrink. Looks like an image that is slightly too dark, or missing a highlight, and stays that way at 10,000 samples.

Variance is annoying. Bias is dangerous, because it can look fine. A denoiser (Chapter 10) deliberately trades a little bias for a lot less variance, which is why you compare against Mitsuba *before* denoising.

### Measuring error

Use relative mean squared error against a reference image r:

```
relMSE = mean over pixels of (x - r)² / (r² + ε)
```

The small ε (for example 0.01) stops dark pixels from dividing by almost zero. Relative error is used because a scene has very bright and very dark regions, and plain MSE is dominated by the bright ones. Compute it on linear floating-point images (EXR), never on 8-bit tone-mapped PNGs, which clip and curve the values.

### Check your understanding

1. Show that the estimator stays unbiased for any valid p(x). Where did you use p(x) > 0?
2. You render at 16 samples per pixel and the noise is too high. Roughly how many samples do you need to halve it?
3. Your error-versus-samples plot is a straight line until 1,000 samples and then flat. Name the two possible causes, and the measurement that tells them apart.
4. Why is relMSE better than plain MSE for a scene with a bright window and a dark corner?

---

## Chapter 4. Importance sampling: put samples where the answer is

**The question.** The estimator works for any p(x). Which p(x) gives the least noise?

### The x² example again

Keep I = ∫₀¹ x² dx, but now sample from p(x) = 2x, which puts more points near 1, where x² is large. Each sample is g/p = x² / (2x) = x/2.

Its variance: E[(X/2)²] under p is ∫₀¹ (x²/4) · 2x dx = 1/8, minus (1/3)² = 1/9, giving 1/72 ≈ 0.014. Compared with 0.089 for uniform sampling, that is about 6.4 times less variance, for the same number of samples. Equivalently, the uniform sampler needs 6.4 times more samples to reach the same noise.

Now try p(x) = 3x². Then g/p = 1/3 for every sample. Zero variance: one sample gives the exact answer. Of course, to build that p you had to know ∫x² dx already, so this is not a free lunch. But it shows the direction: **the closer p is to the shape of g, the lower the variance.**

### Drawing samples from a chosen p

To sample from p you need its cumulative distribution P(x) = ∫₀^x p(t) dt, and then invert it: draw u uniform in [0,1) and solve P(x) = u. For p(x) = 2x, P(x) = x², so x = √u. This *inversion method* is how every sampler in this project is built.

### Cosine-weighted hemisphere sampling

In the rendering equation the integrand contains cos θ. So sample directions with p(w) = cos θ / π. (Check it integrates to 1: from Chapter 1, ∫ cos θ dω = π.)

A neat way to generate such directions: pick a uniform random point on the unit disk, then project it up onto the hemisphere. This is called Malley's method, and pbrt derives it.

For a Lambertian surface, f = ρ/π, the sample weight becomes

```
f · L · cos θ / p = (ρ/π) · L · cos θ / (cos θ / π) = ρ · L
```

The cosine and the π cancel. Each path's weight is just the albedo times the incoming light. Compare with uniform hemisphere sampling, p = 1/(2π), where the weight is 2ρ · L · cos θ: samples near the horizon contribute almost nothing, wasting work.

### The problem with small lights

BSDF sampling follows the material. But if the only light is a small lamp, a randomly bounced ray will almost never hit it. Most paths return zero; a few hit the lamp and return a huge value. That is enormous variance: the "fireflies" of an unconverged render.

The fix is to sample the light directly. This is *next-event estimation* (NEE), also called direct light sampling:

1. At each hit point, pick a random point y on a light source.
2. Trace a *shadow ray* from x to y. If it is blocked, the contribution is zero.
3. Otherwise add f · L_e · cos θx / p, where p is the probability of choosing that direction.

### Changing variables: area to solid angle

The light sampler picks a point y on the light's surface, with density p_A per unit *area* (for a uniform choice, 1/area). The rendering equation integrates over *solid angle*. Converting between the two:

```
p_ω = p_A · d² / cos θ_y
```

where d is the distance from x to y and θ_y is the angle between the light's normal and the direction back to x. A far-away light, or one seen edge-on, covers a small solid angle, so a given area corresponds to a higher density per steradian.

Getting this wrong is a classic bug: lights look plausible but a bit too bright or dim with distance. Only a reference comparison catches it.

### When light sampling fails

NEE is excellent for small lights and rough surfaces. It is poor for a mirror-like surface: the material reflects light only in a very narrow set of directions, so a random point on a large light almost never lies in that set, and f is nearly zero for most light samples. For shiny surfaces, BSDF sampling is better. Neither strategy wins everywhere. The next chapter combines them.

### Check your understanding

1. Derive the sampler for p(x) = 3x² on [0, 1] using inversion.
2. Why does cosine-weighted sampling of a Lambertian surface give every sample the same weight when L is constant?
3. A light of area 0.01 m² is 2 m away and faces the point directly. Sampling it uniformly by area, what is p_ω?
4. Why does NEE produce noise on a polished metal sphere?

---

## Chapter 5. Multiple importance sampling

**The question.** I have two sampling strategies, each good in different places. Can I use both, without double-counting, and get the best of each?

### Veach's scene

In 1995 Eric Veach and Leonidas Guibas showed a now-famous image: four glossy plates of increasing roughness, lit by four spherical lights of different sizes. BSDF sampling alone is noisy for small lights in rough plates; light sampling alone is noisy for large lights in smooth plates. Each fails where the other succeeds. You will build a version of this scene; it is your "multi-light scene" for the done-when criteria.

### Weighting each sample

Instead, give each sample a weight that depends on how good its strategy is *for that particular direction*. Let p_light(w) and p_bsdf(w) be the two densities for direction w. The *balance heuristic* weight for a sample drawn by the light strategy is

```
w_light(w) = p_light(w) / (p_light(w) + p_bsdf(w))
```

and symmetrically for the BSDF strategy. The combined estimate adds `w_light · f·L·cos / p_light` for the light sample and `w_bsdf · f·L·cos / p_bsdf` for the BSDF sample.

Why is this unbiased? For any direction w, the two weights add up to 1. So every direction is counted exactly once in expectation, split between the two strategies.

Why does it reduce variance? Where one strategy has a tiny pdf (it rarely picks this direction, so its sample would be huge), its weight is tiny too, which cancels the huge value. The strategy with the large pdf takes over.

Veach also proposed the *power heuristic*, which squares the pdfs:

```
w_light = p_light² / (p_light² + p_bsdf²)
```

It is usually a little better in practice and is the common default; pbrt uses it.

### What MIS needs from your code

MIS needs every sampler to answer two questions: "give me a sample" *and* "what is the pdf of this direction, if *I* had been asked to sample it?" That is why the `Bsdf` interface in the design has a separate `pdf(wo, wi)` function, and why the light sampler needs one too.

When a BSDF-sampled ray happens to hit a light, you must evaluate `p_light` for that direction to compute the weight. If you forget, you count that light twice: once by NEE and once by the BSDF hit. The image is too bright near lights. This double-counting bug is common enough that your test plan should include a scene where it would show.

### Delta distributions

A perfect mirror reflects in exactly one direction. Its "pdf" is a spike (a Dirac delta), and light sampling can never hit that one direction. Treat such BSDFs as a special case: skip NEE and give the BSDF sample full weight. Rough materials with very small roughness behave almost like this and can cause numerical trouble; clamping the minimum roughness is a reasonable engineering choice, as long as Mitsuba is given the same value.

### Check your understanding

1. Show that w_light + w_bsdf = 1 for the balance heuristic and for the power heuristic.
2. For a direction where p_light = 100 and p_bsdf = 0.1, what are the two balance weights? Which strategy dominates?
3. Describe the visible symptom of forgetting the MIS weight when a BSDF ray hits a light.
4. Why must a mirror skip next-event estimation?

---

## Chapter 6. BRDFs: what a material is, in numbers

**The question.** Why does chalk look different from brushed steel and from glass? What function describes that, and what rules must it obey?

### The BRDF

A BRDF f(wi, wo) is the ratio of radiance reflected towards wo to the irradiance arriving from wi. Its units are 1/sr. For light to behave physically, a BRDF must satisfy three rules:

1. **Non-negative.** f ≥ 0.
2. **Reciprocal.** f(wi, wo) = f(wo, wi). Swapping light and eye gives the same value.
3. **Energy-conserving.** For any wo, ∫ f(wi, wo) cos θi dωi ≤ 1. A surface cannot reflect more energy than it receives.

The integral in rule 3 is the *albedo* for direction wo: the fraction of light reflected. Keep it in mind for the furnace test.

When transmission is included (glass, water), the function is called a BSDF. The rest of this chapter uses BRDF when only reflection matters and BSDF otherwise.

### Lambert: the simplest material

A perfectly matte surface reflects equally in all directions: f = ρ/π, where ρ (between 0 and 1) is the albedo. Why divide by π? Plug it into rule 3: ∫ (ρ/π) cos θ dω = (ρ/π) · π = ρ. With ρ = 1, exactly all the energy comes back. That is the π from Chapter 1.

### Microfacets: roughness as geometry

Real glossy surfaces are not smooth. Under a microscope they are a landscape of tiny mirror facets, each pointing a slightly different way. A *microfacet model* does not model each facet. It describes them statistically and derives the BRDF.

```
   smooth mirror            rough surface (microfacets)
   ____________            /\/\_/\/\/\_/\__/\/\
   one normal               many normals around n
```

Light from wi reaches the eye at wo only via facets that mirror wi into wo. Those facets have their normal equal to the *half vector* h = normalise(wi + wo). The BRDF is built from three pieces:

```
f(wi, wo) = D(h) · F(wo·h) · G(wi, wo) / (4 · cos θi · cos θo)
```

- **D, the normal distribution.** How many facets point along h. Rough surfaces spread D wide; smooth ones concentrate it near n.
- **F, Fresnel.** What fraction of light a single facet reflects. It rises towards 1 at grazing angles, which is why a lake mirrors the sky near the horizon.
- **G, masking and shadowing.** Some facets are hidden from the eye or from the light by their neighbours. G is the fraction visible from both.
- **4 · cos θi · cos θo.** A change of variables from facet normals to light directions; pbrt and Walter et al. derive it.

### GGX

The distribution most used today is GGX, introduced to graphics by Walter, Marschner, Li and Torrance in 2007 ("Microfacet Models for Refraction through Rough Surfaces"). With roughness parameter α and θh the angle between h and n:

```
D(h) = α² / (π · (cos²θh · (α² − 1) + 1)²)
```

GGX has a longer tail than older models, which gives the soft glow around highlights that real metals show. Its matching Smith masking function for one direction v is

```
G1(v) = 2 cos θv / (cos θv + sqrt(α² + (1 − α²) cos²θv))
```

and a simple G is G1(wi) · G1(wo). (A more accurate "height-correlated" form exists; pbrt-v4 uses it. Mitsuba 3 uses the simple separable product G1(wi) · G1(wo), so that is the one to implement if Mitsuba is your reference; otherwise expect small differences at high roughness.)

**A trap with Mitsuba's defaults.** Mitsuba 3's `roughconductor` and `roughdielectric` use the *Beckmann* distribution unless you say otherwise. Set `distribution="ggx"` in every Mitsuba scene, or every glossy comparison will differ in the shape of the highlight's tail. Mitsuba also samples visible normals by default (`sample_visible`); that changes its noise, not its converged image, so it does not need to match your sampler.

**A trap with roughness.** Many engines expose a "roughness" slider r and set α = r², because it feels more linear to artists. Mitsuba's rough materials take `alpha` directly. If your scene file says 0.5 and you square it but Mitsuba does not, every glossy comparison fails. Write down which convention you use.

### Fresnel

For dielectrics (glass, plastic coatings) the exact Fresnel equations depend on the ratio of refractive indices; for glass of index 1.5 about 4% is reflected head-on. Schlick's approximation F ≈ F0 + (1 − F0)(1 − cos θ)⁵ is cheap and common. Conductors (metals) need complex indices to be exact. For validation, start with whatever Fresnel model you can match exactly in Mitsuba, and only then move to the realistic one.

### Sampling GGX

Importance sample the BRDF by sampling a facet normal h from D(h) cos θh, then reflecting wo about h. By inversion, the polar angle is

```
θh = atan(α · sqrt(u1 / (1 − u1))),   φh = 2π · u2
```

The pdf of the reflected direction is p(wi) = D(h) · cos θh / (4 · |wo · h|). The factor 4|wo·h| is the same change of variables as in the BRDF.

A better sampler, which samples only facets *visible* from wo, was published by Eric Heitz ("Sampling the GGX Distribution of Visible Normals", 2018) and is what pbrt-v4 uses. Start with the simple one, prove it with a chi-square test, then upgrade and watch the variance drop.

### Rough glass

A rough dielectric reflects some light and refracts the rest through facets. It is the hardest material in the project; here are the formulas from Walter et al. (2007) with the reasoning behind each. Test it alone before mixing it into scenes.

**Setting.** The normal n points out of the glass. wo is on the camera side and wi on the light side, both pointing away from the surface, as always. Let η_o and η_i be the refractive indices on the sides of wo and wi (1.0 for air, 1.5 for the glass). If wo and wi are on the same side, it is reflection; if on opposite sides, transmission.

**Exact dielectric Fresnel.** Glass needs the real Fresnel equations, not Schlick. For a facet normal h, with c = |wo·h| on the incident side and η = η_i / η_o the ratio of the far index to the near one:

```
sin²θt = (1 − c²) / η²          if sin²θt ≥ 1: F = 1 (total internal reflection)
ct     = sqrt(1 − sin²θt)
r_par  = (η·c − ct) / (η·c + ct)
r_perp = (c − η·ct) / (c + η·ct)
F      = (r_par² + r_perp²) / 2
```

At normal incidence into glass, both ratios are ±0.2 and F = 0.04, the 4% quoted above.

**The half vector for refraction.** For reflection, the facet that connects wo and wi is h = normalise(wo + wi), as before. For refraction, Snell's law says the tangential parts of η_o·wo and η_i·wi cancel across the facet, so the sum η_o·wo + η_i·wi points along the facet normal:

```
h_t = ± normalise(η_o·wo + η_i·wi)      (flip the sign so that h_t·n > 0)
```

A facet is only valid if wo and wi lie on the correct sides of it: (wo·h)(wo·n) > 0 and (wi·h)(wi·n) > 0. Return zero otherwise.

**Evaluation.** Reflection is the same microfacet BRDF as for metals, with the dielectric F. Transmission (Walter's equation 21) is

```
f_t = |wi·h| |wo·h| / (|wi·n| |wo·n|)
      · η_o² · (1 − F) · G(wi, wo) · D(h)
      / (η_i (wi·h) + η_o (wo·h))²
```

D·G counts the visible facets along h, (1 − F) is the share each transmits, and the rest is the Jacobian of the refraction mapping, playing the role 1/(4|wo·h|) played for reflection. Walter derives it from how a small cone of facet normals maps to refracted directions:

```
dω_h / dω_i = η_i² |wi·h| / (η_i (wi·h) + η_o (wo·h))²
```

The η_o² factor is there because radiance is squeezed into a narrower cone on entering a denser medium (L/η² is what stays constant), so f_t is not symmetric in wi and wo. pbrt-v4 and Mitsuba apply it as a separate "divide by η²" step when tracing from the camera. Beware that in Mitsuba's BSDF code `wi` is the camera-side direction, the reverse of this book.

**Sampling.** Use the same facet sampler as for metals, then choose between reflection and refraction with the Fresnel term itself:

```
h  = sample a facet normal (pdf p_h(h) = D(h) |h·n|, or visible normals)
F  = fresnel(wo·h, η)
if rand() < F:  wi = reflect(wo, h)
                pdf = p_h(h) · F / (4 |wo·h|)
else:           wi = refract(wo, h)          // Snell across the facet
                pdf = p_h(h) · (1 − F) · η_i² |wi·h| / (η_i (wi·h) + η_o (wo·h))²
```

Refraction about a facet (Walter's equation 40), with c = wo·h and η = η_o / η_i:

```
wi = (η·c − sign(wo·n) · sqrt(1 + η²(c² − 1))) · h − η·wo
```

If the value under the square root is negative there is no refracted direction; that is total internal reflection, and F = 1 has already chosen reflection. Check it at normal incidence: wo = h = n gives wi = −n, straight through.

Choosing by F is importance sampling in miniature: each branch is picked in proportion to its share of the energy. With p_h = D·|h·n|, the weight f·|cos θi| / pdf collapses to Walter's equation 41:

```
weight = |wo·h| · G(wi, wo) / (|wo·n| · |h·n|)       (times (η_o/η_i)² for transmission)
```

No D, F or Jacobian survive. Computing the weight both ways for random inputs is a cheap unit test.

**Matching Mitsuba.** Its `roughdielectric` takes `int_ior` and `ext_ior` and defaults them to named materials (BK7 glass and air) whose values are not exactly 1.5 and 1.0. Set both explicitly to the numbers your scene uses, together with `distribution="ggx"` and the same `alpha`.

### Energy loss at high roughness

The microfacet model above counts only light that bounces *once* among the facets. On very rough surfaces, real light bounces several times between facets before leaving, and that energy is simply missing from the model. So a white GGX conductor with α near 1 reflects noticeably less than 100% even with F = 1. This is a property of the model, not your bug. It is why the furnace test for GGX uses a modified "weak" form (Chapter 10), and why Mitsuba, using the same single-scattering model, will agree with you.

### Check your understanding

1. Verify that f = ρ/π satisfies all three BRDF rules.
2. What happens to D(h) as α goes towards 0? What material does that become?
3. Your glossy spheres are all slightly too sharp compared with Mitsuba. Name the first thing to check.
4. Why does the GGX pdf contain the factor 1 / (4|wo·h|)?
5. For glass of index 1.5, light hits a facet from inside at 60° from the facet normal. Is it reflected, refracted, or both?
6. Why does the rough-glass sampler choose reflection with probability F rather than one half?

---

## Chapter 7. From equation to loop: one path, step by step

**The question.** How do the pieces above turn into the actual code that runs for one pixel?

### Camera rays: from a pixel to a direction

Every path starts with a ray from the camera through the pixel. For a pinhole camera you need four things: the eye position e, a forward direction f, an up hint, and a field of view.

Build an orthonormal camera frame first:

```
f = normalise(target − e)
r = normalise(cross(f, up))      // right
u = cross(r, f)                  // true up, already unit length
```

Imagine an image plane at distance 1 in front of the eye. With a vertical field of view θ, it spans ±tan(θ/2) vertically and that times W/H horizontally: the tangent of half the angle is the half-height of the screen.

For pixel (px, py) in a W × H image, with py counting down from the top, and a random offset (ξx, ξy) in [0, 1) inside the pixel:

```
sx = 2 · (px + ξx) / W − 1                  // −1 at the left edge, +1 at the right
sy = 1 − 2 · (py + ξy) / H                  // +1 at the top,   −1 at the bottom
x  = sx · tan(θ/2) · (W / H)
y  = sy · tan(θ/2)
d  = normalise(f + x·r + y·u)
ray = (origin e, direction d)
```

Three details decide whether you match Mitsuba:

- **Which axis the angle measures.** Mitsuba's `perspective` sensor applies `fov` to the horizontal axis by default (`fov_axis="x"`). If yours is vertical, convert with tan(θ_v/2) = tan(θ_h/2) · H/W, or set `fov_axis` to match.
- **The pixel filter.** Averaging over a uniform random offset inside the pixel is a *box filter*. Mitsuba's film uses a Gaussian reconstruction filter by default, which blurs edges slightly; set `<rfilter type="box"/>` in the reference scene.
- **Handedness.** Render an asymmetric test (one red cube on the left) in both renderers before anything else. A mirrored image is a sign flip in r, and it is much cheaper to find on day one.

The random offset is also your anti-aliasing: it is the pixel average of Chapter 1.

### The loop

The recursion of Chapter 2 becomes a loop. You carry a *throughput* β: the product of all the f · cos / p factors so far, which says how much of whatever light is found next will reach the camera.

```
radiance = 0
beta     = 1                          // throughput, RGB
ray      = camera ray through a random point in the pixel
for depth in 0..MAX_DEPTH:
    hit = intersect(ray)              // Chapter 8
    if no hit: radiance += beta * environment(ray.dir); break
    if hit is emissive: radiance += beta * Le * mis_weight_for_bsdf_hit
    // one more segment would make the path too long: stop before NEE
    if depth + 1 >= MAX_DEPTH: break
    // next-event estimation (Chapter 4), weighted by MIS (Chapter 5)
    radiance += beta * sample_light_with_mis(hit)
    // continue the path by sampling the BSDF
    (wi, pdf) = bsdf.sample(wo, rand2())
    if pdf == 0: break
    beta *= bsdf.eval(wo, wi) * cos(wi) / pdf
    // Russian roulette after a few bounces
    if depth >= 3:
        q = min(max_component(beta), 0.95)
        if rand() > q: break
        beta /= q
    ray = Ray(hit.point + offset, wi)
```

Every line has a chapter behind it. On the first bounce, the emissive hit is the light seen directly by the camera, which gets weight 1 because no light sample competed for it.

About the `depth + 1 >= MAX_DEPTH` check: MAX_DEPTH is the maximum number of segments in a path, and at index `depth` the path already has depth + 1. NEE adds a segment, and so does the BSDF sample. On the last iteration both would make a path too long, and only half of it would be counted: the light sample with its MIS weight, but never the matching BSDF ray, because the loop ends. Breaking before NEE keeps the strategies paired. With this rule MAX_DEPTH = 1 shows only directly seen emitters and 2 gives direct lighting only, exactly Mitsuba's `max_depth`, so pass the same number to both.

### Russian roulette: stopping without bias

Paths could bounce forever. Cutting them at a fixed depth is biased: it throws away the light that needed more bounces. *Russian roulette* stops a path at random with probability 1 − q, and if it survives, divides β by q. In expectation, q · (β/q) = β, so nothing is lost on average. It is unbiased, and it spends work on paths that still carry a lot of light.

Mitsuba's `rr_depth` sets where its roulette starts. Roulette adds variance but not bias, so it changes only how fast you converge, not the converged comparison.

### Random numbers on a GPU

Every pixel, frame and bounce needs fresh, unpatterned random numbers. Two common mistakes:

- **The same seed in every pixel.** Every pixel makes the same "random" choices, and noise turns into visible structured artefacts.
- **The same seed every frame.** Accumulating frames then averages the same sample over and over; the image never converges.

A simple, robust approach: seed each pixel's generator with a hash of (pixel x, pixel y, frame index), then step a small generator such as PCG. Jarzynski and Olano's paper "Hash Functions for GPU Rendering" (2020) compares hash functions for exactly this purpose. Later you can swap in low-discrepancy or blue-noise sequences (stretch goal), which spread samples more evenly and reduce visible noise at the same sample count.

### Floating point and self-intersection

The hit point, computed in 32-bit floats, lands slightly off the true surface, and a new ray from it may hit the same triangle at distance 0.0001. The symptom is "shadow acne": speckled black dots on lit surfaces. Offset the origin along the normal, or use pbrt's careful offset based on error bounds. Mitsuba offsets carefully, so acne shows clearly in the difference map.

### Progressive rendering

Instead of rendering 1,024 samples per pixel and then showing the result, render 1 sample per pixel per frame and keep a running average:

```
avg_n = avg_{n-1} + (sample_n − avg_{n-1}) / n
```

The picture appears at once and sharpens while you watch. When the camera moves, reset n to 0. Accumulate in 32-bit float; an 8-bit buffer runs out of precision after a few hundred frames.

Since each pixel is owned by one GPU thread, no atomics are needed for accumulation. That matters on wgpu, where floating-point atomics are not generally available.

### Check your understanding

1. Show that Russian roulette is unbiased in one line.
2. Your image looks converged after 50 frames and stops improving, with a faint fixed pattern. What did you forget?
3. Why must the accumulation buffer be floating point?
4. What does throughput β represent physically?
5. Your camera uses a 40° vertical field of view on a 16:9 image. What `fov` do you give Mitsuba if you leave `fov_axis` at its default?
6. With MAX_DEPTH = 2, list the light paths your loop counts. What changes if you remove the `depth + 1 >= MAX_DEPTH` check?

---

## Chapter 8. BVHs: finding the first hit without testing every triangle

**The question.** A scene has a million triangles and you need hundreds of millions of rays. Testing every ray against every triangle would take hours per frame. How do you find the nearest hit in roughly logarithmic time?

### Bounding boxes

Wrap each group of triangles in an axis-aligned bounding box (AABB): the smallest box, with faces parallel to the axes, that contains them. Testing a ray against a box is cheap. If the ray misses the box, it misses everything inside.

The standard *slab test*: a box is the intersection of three slabs (between two x planes, two y planes, two z planes). For each axis, compute where the ray enters and leaves the slab:

```
t0x = (min.x − o.x) / d.x      t1x = (max.x − o.x) / d.x
tnear = max(min(t0x,t1x), min(t0y,t1y), min(t0z,t1z))
tfar  = min(max(t0x,t1x), max(t0y,t1y), max(t0z,t1z))
hit if tnear <= tfar and tfar > 0 and tnear < closest_hit_so_far
```

Precompute 1/d once per ray, so the test is branch-free multiplies, mins and maxes, which suits CPU SIMD (January) and GPU threads alike.

### Ray-triangle intersection

At a leaf you test the ray o + t·d against each triangle (v0, v1, v2). The standard method is Möller and Trumbore's (1997); derive it once, because every line has a meaning.

A point inside the triangle can be written with two *barycentric* coordinates u and v:

```
P(u, v) = v0 + u·e1 + v·e2,    e1 = v1 − v0,  e2 = v2 − v0
inside  ⇔  u ≥ 0, v ≥ 0, u + v ≤ 1
```

The ray hits that point when o + t·d = v0 + u·e1 + v·e2. Move the unknowns to one side, with s = o − v0:

```
−t·d + u·e1 + v·e2 = s
```

That is three equations in three unknowns (t, u, v). Cramer's rule solves it with determinants; a 3×3 determinant of columns a, b, c is the triple product a · (b × c), and rearranging the triple products so cross products are shared gives:

```
p   = cross(d, e2)
det = dot(e1, p)              // zero ⇔ ray parallel to the triangle's plane
if |det| < tiny: miss
inv = 1 / det
u   = dot(s, p) · inv;        if u < 0 or u > 1: miss
q   = cross(s, e1)
v   = dot(d, q) · inv;        if v < 0 or u + v > 1: miss
t   = dot(e2, q) · inv;       hit if t_min < t < t_closest
```

`det` measures how squarely the ray faces the triangle; near zero the ray grazes the plane. The early `u` test rejects many misses after one cross product, which matters because most leaf tests miss. And u and v interpolate vertex normals: (1 − u − v)·n0 + u·n1 + v·n2.

Two cautions. `det` is negative for back faces; a path tracer wants both sides, so test |det| and flip the geometric normal normalise(cross(e1, e2)) to face the ray. And Möller–Trumbore is not *watertight*: a ray through a shared edge can miss both triangles by rounding, giving rare stray pixels along edges. Woop, Benthin and Wald's "Watertight Ray/Triangle Intersection" (2013), used by pbrt-v4, fixes this.

### A hierarchy of boxes

A *bounding volume hierarchy* is a tree. The root box holds the whole scene. Each internal node splits its triangles into two groups with their own boxes. Leaves hold a few triangles.

```
              [scene]
             /       \
       [left half]  [right half]
        /     \        /     \
     [..]    [..]   [..]    [..]
      |        |      |       |
    tris     tris   tris    tris
```

Traversal: test the root box; if hit, test both children; descend into the ones the ray hits; at a leaf, test the triangles. Visit the nearer child first, and skip any box whose entry distance is further than the closest hit found so far. With a good tree a ray visits a few dozen nodes instead of a million triangles.

### Where to split: the surface area heuristic

Splitting at the midpoint of the box is simple and often bad: it can leave a tiny dense cluster and a huge empty region in the same box. A better rule asks: what is the expected cost of tracing a random ray through this split?

For a random ray that hits a parent box, the chance it also hits a child box is roughly the ratio of their surface areas. That gives the *surface area heuristic* (SAH):

```
cost(split) = C_trav + (A_left / A_parent) · N_left · C_tri
                     + (A_right / A_parent) · N_right · C_tri
```

C_trav and C_tri are the relative costs of a node visit and a triangle test. Try candidate splits, keep the cheapest, and make a leaf when no split beats simply testing all the triangles.

*Binning* avoids testing every split: divide the box along an axis into 8 to 16 bins, count triangle centroids per bin, and evaluate only bin boundaries. Jacco Bikker's "How to build a BVH" series walks through exactly this with code and timings.

### Worked comparison

You do not need to trust anyone's numbers here: you will measure. Build the same scene with midpoint splits and with binned SAH, and record for each: build time, node count, average nodes visited per ray, and rays per second. That table is one of your done-when criteria. Expect SAH to cost more to build and to trace faster; how much faster depends on the scene, which is why you measure on more than one.

### Flattening for the GPU

GPUs do not like pointers. Store nodes in one array in depth-first order: the left child of node i is at i + 1, and the node stores the index of its right child. A node is then a fixed-size record:

```
struct Node {            // 32 bytes
    min: vec3<f32>, right_or_first: u32,  // right child index, or first triangle
    max: vec3<f32>, count: u32,           // 0 for an internal node
}
```

For an internal node (count = 0), `right_or_first` holds the right child's index and the left child is implicitly the next node; for a leaf, it holds the index of the first triangle. Fixed-size, aligned records load with few memory transactions, the same coalescing lesson as March. Reorder the triangle array so each leaf's triangles are contiguous.

WGSL has alignment rules for structs in storage buffers (a `vec3<f32>` is aligned to 16 bytes). Lay out the Rust side to match exactly, for example with `#[repr(C)]` and explicit padding, and test that a node written on the CPU reads back identically on the GPU.

### Check your understanding

1. Why does precomputing 1/d help, and what happens when a component of d is zero?
2. Why is surface area a good proxy for the probability of a ray hitting a box?
3. When should a node become a leaf under SAH?
4. Why visit the nearer child first?
5. In Möller–Trumbore, what does det = 0 mean geometrically, and why does the code test u before computing v?

---

## Chapter 9. How GPUs trace rays

**The question.** In March, GEMM was fast on the GPU because every thread did the same work on neighbouring data. Rays bounce in random directions. Why is ray tracing still fast on GPUs, and what makes it slow?

### SIMT and divergence, again

A GPU runs threads in groups that execute in lockstep: 32-thread warps on NVIDIA, 32 or 64-wide wavefronts on AMD, 32-wide SIMD-groups on Apple. When threads in a group take different branches, the group runs both branches one after the other with some threads masked off. That is *divergence*.

Path tracing diverges in three ways:

- **Control flow.** One ray is in a leaf testing triangles while its neighbour is still descending inner nodes. One hits glass, its neighbour hits a matte wall.
- **Path length.** Russian roulette kills some paths at bounce 3 while others continue to bounce 10. Finished threads sit idle.
- **Memory.** Camera rays through neighbouring pixels are *coherent*: they visit similar nodes, so their loads hit the cache. After one diffuse bounce, rays fly in random directions and touch unrelated nodes. These *incoherent* rays are bound by memory latency, not arithmetic.

So measure primary and secondary rays separately; the secondary-ray number is the real performance problem.

### Stack-based traversal

Each thread keeps a small stack of node indices still to visit, in a private array (for example 32 or 64 entries, enough for the tree depth). WGSL has no recursion, so the loop is explicit:

```
stack[0] = 0; sp = 1
while sp > 0:
    node = nodes[stack[--sp]]
    if !hit_aabb(ray, node, closest): continue
    if node.count > 0: test triangles, update closest
    else: push far child, then near child
```

Aila and Laine's "Understanding the Efficiency of Ray Traversal on GPUs" (2009) is the classic study of how loop structure affects this on real hardware; read it once your version works.

### Megakernel or wavefront

The simplest design puts the whole path loop in one compute shader: a *megakernel*. It is easy to write and debug, and it is what you should build first. Its weakness is that a big shader with many material branches uses many registers, which lowers occupancy (March, again), and divergence across materials wastes lanes.

The alternative, from Laine, Karras and Aila's "Megakernels Considered Harmful: Wavefront Path Tracing on GPUs" (2013), splits the work into small, coherent stages (generate, intersect, shade each material, shadow rays) with ray queues in buffers between them, at the cost of queue traffic and more code. Build the megakernel, profile it, and split only if the profile shows register pressure or material divergence as the limit.

### Hardware ray tracing

Since NVIDIA's Turing generation (2018), and later on AMD, Intel and Apple GPUs, many GPUs have fixed-function units for BVH traversal and ray-triangle tests. Vulkan exposes them through `VK_KHR_acceleration_structure`, `VK_KHR_ray_tracing_pipeline` and `VK_KHR_ray_query`: you hand the driver triangles, it builds an opaque, vendor-specific acceleration structure, and the hardware traverses it.

That hides exactly the part that teaches you why tracing is expensive, so this project writes its own BVH first. The stretch milestone then adds a ray-query backend (through the `ash` crate, or wgpu's ray-query support, which is experimental and feature-gated at the time of writing) and compares rays per second on the same scenes. The NVIDIA Vulkan ray tracing tutorial and `vk_mini_path_tracer` guide that backend.

### Why wgpu for the main path

wgpu runs on Vulkan, Metal, DirectX 12 and (with limits) the browser from one Rust codebase, with WGSL compute shaders, storage buffers, workgroups and timestamp queries: all a compute path tracer needs, even on a laptop. The cost is fewer low-level controls than raw Vulkan or CUDA, and profiling tools that depend on the backend underneath.

### Measuring

Report rays per second, not frames per second. Frames per second mixes ray count, resolution and bounce count. Count primary and secondary rays separately and divide by GPU time measured with timestamp queries, not by wall-clock time on the CPU. Do several warm-up frames first and report a median of many frames. Write the GPU model, driver and backend next to every number.

### Check your understanding

1. Why are secondary rays slower than primary rays even though the BVH is the same?
2. What does a large shader with many material branches do to occupancy, and why does that matter for latency-bound traversal?
3. What does hardware ray tracing accelerate, and what does it still leave to your shaders?
4. Why is frames per second a poor metric for comparing two BVHs?

---

## Chapter 10. Denoising, and proving you are right

**The question.** Few samples give noise; many samples take time. Can a filter remove the noise? And how do I prove my renderer is correct, not just pretty?

### Why denoising works

In a noisy render, neighbouring pixels on the same flat wall should have nearly the same value; their difference is mostly random error. Averaging them reduces variance, exactly as averaging more samples does. The danger is averaging *across* an edge: the wall and the chair in front of it should not blend.

So the filter needs to know where edges are. A path tracer can write, for the first hit of each pixel, a *G-buffer*: surface normal, depth and albedo. These are nearly noise-free, because they do not depend on random bounces. Edges in the G-buffer mark where not to blur.

### The edge-avoiding a-trous filter

Dammertz and colleagues' "Edge-Avoiding À-Trous Wavelet Transform for Fast Global Illumination Filtering" (2010) gives a cheap, effective filter for compute shaders:

- Apply a small 5×5 blur several times. Each pass doubles the spacing between taps (1, 2, 4, 8, 16 pixels), "with holes", which is what *à trous* means. Five passes cover a wide area with only 25 taps each.
- Weight each tap by how similar its normal, depth and colour are to the centre pixel. Different normals or depths mean an edge, so the weight falls towards zero.

Two practical tricks:

1. **Demodulate albedo.** Divide the noisy colour by the albedo before filtering and multiply after. Texture detail lives in the albedo, which is clean, so it is not blurred away.
2. **Filter the running average, not the newest sample.** As more frames accumulate, noise falls and the filter should do less. SVGF (Schied et al., 2017) makes this precise by estimating variance per pixel and adding temporal reprojection for moving cameras; read it once the basic filter works.

Intel Open Image Denoise (OIDN), a neural denoiser with the same inputs (colour, albedo, normal), run on your saved images, is the quality baseline for your hand-written filter.

### A denoiser is biased on purpose

Blurring trades variance for bias: the result is smoother but systematically wrong near fine detail. That is fine for display. It is not fine for validation. Always compare the *undenoised* converged image with Mitsuba. Then report the denoiser separately: relMSE against the reference before and after denoising at, for example, 1, 4 and 16 samples per pixel, plus milliseconds per frame.

The idea returns in September: a diffusion model learns to remove noise from images, while your denoiser uses hand-designed weights; OIDN sits in between.

### Proving correctness: three layers of tests

**Layer 1: the white furnace test.** Put an object inside a uniform environment of radiance 1, with a material that absorbs nothing. Every pixel must be exactly 1, because whatever bounces happen, no energy is lost or gained. A Lambertian sphere with albedo 1 must render to 1.0 everywhere, within noise. A pixel at 1.08 is an energy bug.

For GGX, single-scattering microfacets lose energy at high roughness (Chapter 6), so the full furnace test is not expected to return 1. Use the *weak* white furnace test instead: set F = 1, replace G with G1(wo), and integrate over the **whole sphere** of directions wi, not just the upper hemisphere:

```
∫ over the sphere of  D(h) · G1(wo) / (4 · |cos θo|)  dωi  = 1,     h = normalise(wo + wi)
```

(This is f · |cos θi| with the weak G; the cos θi cancels against the BRDF's denominator.) Heitz showed in "Understanding the Masking-Shadowing Function in Microfacet-Based BRDFs" (2014) that this must equal exactly 1 for a correct D and G1, for every wo and every roughness. It tests the distribution and masking function together.

Why the whole sphere? The facets visible from wo, weighted by D and G1, exactly cover the surface's projected area, and on a rough surface some of them mirror wo *below* the horizon. A single-scattering renderer drops that light, but it is part of the identity. Integrate only the upper hemisphere and the result falls well below 1 at high roughness, even head-on, and you would chase a bug that is not there. Two practical points: D(h) must be zero when h points below the surface (the GGX formula above is symmetric and will not do it for you), and this test is a numerical integral in a unit test, not a rendered image. Estimate it with a few million uniform sphere directions (pdf 1/(4π)) at several values of α and θo.

**Layer 2: the chi-square test.** Does `sample()` produce directions distributed as `pdf()` says? Draw a million samples, bin them over the sphere in θ and φ, and compare the histogram with the integral of `pdf()` over each bin; a chi-square statistic says whether the difference exceeds chance. Mitsuba 3's Python package includes a chi-square helper worth reading. A pdf off by a factor of 2 passes inspection and fails this test at once.

**Layer 3: the reference renderer.** Write each test scene for both your renderer and Mitsuba 3. Render Mitsuba at high sample count (thousands of samples per pixel) and save linear EXR. Compute relMSE and a difference image (your image minus reference, false-coloured red for too bright and blue for too dark). Patterns in the difference image point at bugs: a bright ring around lights suggests MIS double-counting; a uniformly dark glossy object suggests a roughness convention mismatch.

Match everything: camera, `fov_axis`, pixel filter, image size, light radiance, material parameters and distribution, `max_depth`, and no tone mapping. Make the Cornell box match before you add anything else.

### Check your understanding

1. Why does the G-buffer contain almost no noise?
2. Why must validation use the undenoised image?
3. A furnace test returns 0.5 everywhere. Name two likely causes.
4. Which bug would a chi-square test catch that a whole-image comparison might hide?

---

## Chapter 11. How a senior engineer approaches this project

**The question.** Given 130 hours, what would an experienced engineer do differently from someone who starts by writing shaders?

**Write a one-page design doc first.** State the goal (relMSE below 0.01 against Mitsuba on three scenes), the non-goals, the architecture and the test plan. Name the risks: Rust/WGSL struct layout, the roughness and distribution conventions, MIS double-counting. An hour here saves days.

**Build the reference path before the fast path.** Milestone 1 is a slow CPU tracer and the comparison harness, not the GPU. The CPU tracer is easy to debug with prints and a debugger, and it becomes a second reference: when the GPU disagrees, you can compare one pixel's path step by step on both.

**Change one thing at a time, with a test that would catch it.** Add a material, then its chi-square and furnace tests, then a scene that uses it, then the Mitsuba comparison. Never add MIS and a new BSDF in the same step: when the error rises you will not know which broke it.

**Baselines for every claim.** SAH against midpoint. MIS against BSDF-only and light-only. Your denoiser against OIDN. Your hardware numbers against the same scene on the same GPU. A number without a baseline cannot be judged.

**Know the failure modes.** Most path tracer bugs are not crashes; they are images that are slightly wrong. The usual list: a missing cosine, a pdf off by a constant, area-to-solid-angle conversion, double-counted lights, shadow acne, correlated random numbers, mismatched cameras, tone-mapped comparisons. Keep this list next to your difference images.

**Make trade-offs explicit.** Megakernel or wavefront, own BVH or hardware, a-trous or SVGF: record each choice with the measurement that justified it.

**Finish.** A working Cornell box that matches Mitsuba, with plots, is worth more than a half-finished caustics renderer. Cut stretch goals before cutting tests.

### Check your understanding

1. Why build a CPU tracer when the goal is a GPU tracer?
2. Pick one pitfall from the list and design the smallest scene that would expose it.

---

## Chapter 12. Milestones and the chapters they need

| Milestone | Hours | Read first | What to have at the end |
|---|---|---|---|
| m1. CPU reference tracer and comparison harness | 24 | 1, 2, 3, 4 (cosine sampling), 7 | A Lambertian Cornell box from your CPU tracer and from Mitsuba 3, linear EXRs, relMSE and a difference image from one script. |
| m2. SAH BVH and GPU traversal | 30 | 8, 9 | Binned SAH builder, flattened nodes, a wgpu compute traversal that matches the CPU image, and a midpoint-versus-SAH table of rays per second. |
| m3. Microfacet materials and multiple importance sampling | 32 | 4, 5, 6, 10 (tests) | Lambert, GGX conductor and rough dielectric with sample, eval and pdf; NEE and MIS; Russian roulette; furnace and chi-square tests passing. |
| m4. Progressive rendering and denoiser | 26 | 7 (accumulation), 9, 10 | Running average with reset on camera move, G-buffer, a-trous denoiser in compute, and a before-and-after error table against OIDN. |
| m5. Validation against Mitsuba and report | 18 | 3, 10, 11 | Three scenes under relMSE 0.01, error-versus-samples plots for three strategies, a performance profile and the written report. |

The hours add up to 130. May is about 4.4 weeks, so that is about 30 hours a week: roughly m1 in the first week, m2 in the second, m3 in the third, m4 in the fourth, and m5 in the remaining days. If you fall behind, take time from the denoiser's polish, never from the tests.

**Looking ahead to September.** The Gaussian-splatting renderer and generative model reuse these ideas: an image as an integral along rays, estimating it efficiently, and removing noise. September's viewer is also built on this month's wgpu code. Mitsuba 3's inverse-rendering tutorials are a good bridge.

---

## Further reading

**From the Library**

- Physically Based Rendering: From Theory to Implementation (pbr-book.org). The reference for everything in this book.
- Ray Tracing in One Weekend: the book series (Peter Shirley and others). The third book, *The Rest of Your Life*, covers Monte Carlo and importance sampling gently.
- How to build a BVH - Part 1: Basics (Jacco Bikker), and the later parts of the series.
- The Rendering Equation (Kajiya, 1986).
- Optimally Combining Sampling Techniques for Monte Carlo Rendering (Veach and Guibas, 1995).
- Microfacet Models for Refraction through Rough Surfaces (Walter, Marschner, Li, Torrance, 2007).
- Spatiotemporal Variance-Guided Filtering: Real-time Reconstruction for Path Traced Global Illumination.
- Mitsuba 3: a retargetable forward and inverse renderer, and the Mitsuba 3 tutorials (notebooks).
- Intel Open Image Denoise.
- Learn Wgpu, and wgpu: safe, portable Rust graphics API.
- Vulkan Ray Tracing Tutorial (KHR) and vk_mini_path_tracer, for the hardware ray tracing stretch goal.
- Nori: an educational ray tracer, for a second, small, well-structured renderer to read.

**Other primary sources named in this book**

- Heitz, "Understanding the Masking-Shadowing Function in Microfacet-Based BRDFs" (Journal of Computer Graphics Techniques, 2014).
- Heitz, "Sampling the GGX Distribution of Visible Normals" (Journal of Computer Graphics Techniques, 2018).
- Möller and Trumbore, "Fast, Minimum Storage Ray-Triangle Intersection" (Journal of Graphics Tools, 1997), and Woop, Benthin and Wald, "Watertight Ray/Triangle Intersection" (Journal of Computer Graphics Techniques, 2013).
- Jarzynski and Olano, "Hash Functions for GPU Rendering" (Journal of Computer Graphics Techniques, 2020).
- Aila and Laine, "Understanding the Efficiency of Ray Traversal on GPUs" (High Performance Graphics, 2009).
- Laine, Karras and Aila, "Megakernels Considered Harmful: Wavefront Path Tracing on GPUs" (High Performance Graphics, 2013).
- Dammertz, Sewtz, Hanika and Lensch, "Edge-Avoiding À-Trous Wavelet Transform for Fast Global Illumination Filtering" (High Performance Graphics, 2010).
- The WGSL specification and the Vulkan specification (Khronos), for exact rules on struct layout and ray tracing extensions.
- The Mitsuba 3 documentation, for the exact meaning of every scene parameter you match.
