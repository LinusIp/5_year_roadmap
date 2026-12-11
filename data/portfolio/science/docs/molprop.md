# molprop: graph networks for quantum-chemistry properties

**Goal.** Predict quantum-chemistry properties of small molecules with three models (fingerprints with gradient boosting, a message-passing network you write, and a 3D equivariant model), evaluate them on scaffold splits, and compare their speed and accuracy with PySCF calculations.

**Why.** Machine-learned chemistry replaces hours of quantum calculation with milliseconds of GPU inference. Writing the network yourself, respecting physical symmetry and checking results against real calculations shows you understand both the chemistry and the learning.

**Scope.** MVP: chemistry basics; a public quantum-chemistry dataset; fingerprint baseline; a message-passing network in plain PyTorch and in PyTorch Geometric; a distance-based 3D model; a pretrained MACE comparison; a rotation test; PySCF checks on 50 molecules. Stretch: uncertainty estimates from an ensemble. Out of scope: biological activity, toxicity and molecule generation.

**Architecture.** RDKit turns each molecule into a graph of atoms and bonds plus 3D coordinates. The message-passing network updates each atom's vector from its neighbours for several rounds, then sums atom vectors into one molecule vector for the prediction head. The 3D model uses only interatomic distances and angles, so rotating a molecule cannot change its output. Splits group molecules by scaffold, so test molecules have ring systems the model never saw.

**Stack.** Python, RDKit, PyTorch and PyTorch Geometric, DeepChem's dataset loaders, LightGBM, PySCF and a pretrained MACE model.

**Milestones.** Chemistry basics (14 h) · Data and baseline (18 h) · Message passing from scratch (30 h) · Geometry and equivariance (24 h) · Check with PySCF (14 h) · Total 100 h.

**Done when.** Mean absolute error per property is reported for fingerprints, your message-passing network and the 3D model on scaffold splits, next to random splits. A rotation test passes for the 3D model and fails, as expected, for a model given raw coordinates. Predictions for 50 molecules are compared with PySCF calculations, with time per molecule for each.

**Measure and report.** Mean absolute error per property and model, for scaffold and random splits; training time and inference speed; the rotation test; model error against PySCF's own error, and time per molecule.

**Pitfalls.** Random splits that leak near-identical molecules. Mixing units across properties. Feeding raw coordinates to a model that is not rotation-invariant. Comparing a model's error with a calculation done at a different level of theory.

**References.** ocw-mit-5-111sc-chemistry-2014, book-dmol-deep-learning-molecules, paper-neural-message-passing, repo-rdkit, repo-deepchem, docs-pyscf, paper-mace.

**Write-up.** The error table by split first, then how message passing works on one molecule, the rotation test, and what the model gets wrong compared with PySCF.
