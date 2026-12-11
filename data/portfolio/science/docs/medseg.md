# medseg: 3D medical image segmentation, checked properly

**Goal.** Segment organs in public CT scans with nnU-Net and TotalSegmentator as baselines and your own MONAI pipeline, evaluate per organ with confidence intervals, add uncertainty maps, review failures by eye in 3D Slicer, and serve a clearly labelled research demo.

**Why.** Medical imaging is among the most valuable and most regulated uses of AI, and NVIDIA's Clara and MONAI teams work on it. Careful evaluation against strong baselines, with failures examined, is more credible than any claim to beat doctors.

**Scope.** MVP: CT basics; a public organ-segmentation dataset; nnU-Net and TotalSegmentator baselines; a MONAI 3D U-Net pipeline; Dice and surface distance per organ with confidence intervals; uncertainty maps; a failure review; a research-only demo. Stretch: test on a second dataset from another hospital to measure the shift. Out of scope: diagnosis, clinical use and any private patient data.

**Architecture.** Scans are resampled to a common spacing, intensities are clipped to a Hounsfield window and normalised, and patches are sampled for training. A 3D U-Net is trained with Dice and cross-entropy loss. Inference slides a window over the whole volume and stitches predictions. An evaluator computes metrics per organ and per scan and bootstraps intervals. Uncertainty comes from the spread of predictions under flips or across an ensemble.

**Stack.** Python, PyTorch, MONAI, nnU-Net, TotalSegmentator, 3D Slicer, NiBabel and SimpleITK, and a public CT segmentation dataset.

**Milestones.** Anatomy and data (16 h) · Baselines (22 h) · Your pipeline (30 h) · Uncertainty and failures (20 h) · Demo (12 h) · Total 100 h.

**Done when.** Per-organ Dice and surface distance with bootstrap confidence intervals are reported for nnU-Net, TotalSegmentator and your pipeline. The 20 worst cases are reviewed in 3D Slicer, with screenshots and a cause for each. The demo states it is for research only and runs only on public or synthetic scans.

**Measure and report.** Dice and 95th-percentile surface distance per organ with 95% intervals for three methods; inference time per scan; correlation between uncertainty and error; the cause of each of the 20 worst failures.

**Pitfalls.** Wrong orientation or spacing when loading scans. Patients split across train and test. Mean Dice that hides a failing small organ. Treating a research model as clinically usable. Using data without checking its licence.

**References.** paper-unet, paper-nnunet, repo-nnunet, docs-monai, repo-totalsegmentator, repo-3d-slicer, ocw-mit-6-s897-ml-healthcare-2019.

**Write-up.** The per-organ table first, then the pipeline, the uncertainty maps, three failures with pictures, and the limits of the work.
