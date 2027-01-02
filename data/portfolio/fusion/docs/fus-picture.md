# Step 1: the big picture of fusion

**Goal.** Two talks, one set of slides and one short paper that show what a fusion machine has to do, then a small notebook that works out how hot, dense and well insulated a plasma must be.

**Why.** Everything later answers one question: how do you keep a plasma hot enough for long enough? If you can draw that balance yourself, the textbooks stop feeling like a list of unrelated topics. Prerequisites: school physics and a little Python.

**Scope.** MVP: both talks, the slides, the notebook and a one-page summary. Stretch: none. Out of scope: reactor design, costs and the history of each machine.

**Architecture.** One notebook with three parts. The first holds constants and a published fit for fusion reactivity against temperature. The second turns them into three power densities: heating by alpha particles, loss by bremsstrahlung and loss by conduction. The third solves for the density times confinement time at which heating covers the losses, then plots it, and the triple product, against temperature.

**Stack.** Python, NumPy, Matplotlib.

**Milestones.** Two talks (3 h) · The Lawson criterion (3 h) · Power-balance notebook (5 h) · What is still open (3 h) · Total 14 h.

**Done when.** You can explain the Lawson criterion to a friend in two minutes without notes. Your notebook's minimum triple product for deuterium-tritium ignition is near 3×10²¹ keV s per cubic metre at roughly 14 keV, and you can say why it has a minimum.

**Measure and report.** The temperature and value of the minimum triple product, next to the value in Wurzel's slides; the temperature below which bremsstrahlung alone beats alpha heating.

**Pitfalls.** Mixing keV and joules. Counting all the fusion energy as heating, when the neutrons carry four fifths of it out of the plasma. Forgetting that electrons and ions both hold heat.

**References.** chapman-sun-in-a-magnetic-bottle, whyte-breakthrough-in-nuclear-fusion, article-wurzel-suli-lawson-talk, hawryluk-zohm-burning-plasmas.

**Write-up.** One plot and one page: what a fusion plasma must achieve, in words a friend outside physics would follow.
