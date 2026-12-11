# weatherml: evaluate and speed up an ML weather model

**Goal.** Run an open ML weather model, evaluate its forecasts on WeatherBench 2 against a physics-based baseline globally and for Central Asia, and make its GPU inference faster without losing skill.

**Why.** ML weather models now rival physics-based forecasts at a fraction of the cost, and NVIDIA's Earth-2 platform is built on them. Evaluating one properly and speeding it up connects large scientific data, honest evaluation and GPU optimisation.

**Scope.** MVP: reanalysis data through xarray and Zarr; a month of forecasts from GraphCast or NeuralGCM; standard scores by lead time; a physics baseline; a Central Asia evaluation; extreme-day case studies; profiling and optimisation. Stretch: a second ML model for comparison. Out of scope: training a global model from scratch and issuing public forecasts.

**Architecture.** Initial conditions are read lazily from the cloud store and regridded to the model's input. The model rolls forward in fixed steps to ten days. Forecasts are saved as Zarr and scored with WeatherBench 2's metrics against reanalysis, with a regional mask for Central Asia. The optimisation pass profiles the forward step and tries precision and batching changes, rescoring after each.

**Stack.** Python, JAX, GraphCast or NeuralGCM, WeatherBench 2, xarray and Zarr, Nsight Systems, and Matplotlib with Cartopy.

**Milestones.** Data (18 h) · Run a model (24 h) · Evaluate (26 h) · Speed up (22 h) · Write-up (10 h) · Total 100 h.

**Done when.** Error and anomaly correlation by lead time are reported for the ML model and the physics baseline, globally and for Central Asia. Your global scores for one variable match the published WeatherBench 2 numbers within a stated tolerance. Inference time and memory before and after optimisation are reported, with any change in skill.

**Measure and report.** Root-mean-square error and anomaly correlation by lead time for key variables, globally and regionally, against the physics baseline; agreement with published scores; inference time and memory before and after each optimisation, with skill change.

**Pitfalls.** Comparing forecasts at different resolutions or against different truths. Averaging scores over the globe without area weighting. Reading a whole dataset into memory. Optimisations that quietly reduce skill.

**References.** paper-graphcast, practice-graphcast-repo, paper-neuralgcm, repo-neuralgcm, repo-weatherbench2, paper-fourcastnet.

**Write-up.** The regional score plot first, then the pipeline, an extreme-day case study, and the speed-up with its effect on skill.
