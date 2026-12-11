# chipflow: from transistor physics to a taped-out accelerator

**Goal.** Learn how transistors work, design a small systolic-array matrix multiplier in Verilog, verify it against a Python reference, and take it through the open-source flow to a layout that passes checks, with timing, area and power measured.

**Why.** Physics and chemistry set the limits of computing through fabrication, and GPU companies value software engineers who understand the hardware stack. A small accelerator carried from idea to layout is concrete proof, and it explains why GPUs look the way they do.

**Scope.** MVP: transistor and CMOS basics; a 4×4 integer systolic array; Verilator and cocotb tests with coverage; formal interface checks; synthesis and place-and-route with OpenLane 2 on the open 130 nm process; design-rule and layout checks; timing, area and power. Stretch: a Tiny Tapeout submission. Out of scope: analog design and advanced process nodes.

**Architecture.** The array is a grid of processing elements, each holding a multiply-accumulate unit and registers; inputs flow in from two edges each cycle, and results accumulate in place, as in the TPU. A small controller loads inputs and reads results. Tests drive random matrices through cocotb and compare with NumPy. The physical flow synthesises the design to standard cells, places and routes them, and reports timing paths, area and power.

**Stack.** Verilog or SystemVerilog, Verilator, cocotb, Yosys, OpenLane 2 with OpenROAD, the SkyWater 130 nm open PDK, and optionally Tiny Tapeout.

**Milestones.** Transistors (24 h) · Accelerator design (34 h) · Verification (30 h) · Physical design (40 h) · Stretch: tape-out (22 h) · Total 150 h.

**Done when.** The array passes random tests against the Python reference with coverage reported. The layout passes design-rule and layout-versus-schematic checks, with maximum clock frequency, area and estimated power reported. The README explains the path from a transistor to the layout with pictures at each level.

**Measure and report.** Test count and coverage; maximum clock frequency and the critical path; area by block; estimated power; operations per second and per watt; how these change with array size.

**Pitfalls.** Simulation that passes because the test bench checks nothing. Timing problems found only after layout. Integer overflow in the accumulators. Treating the open process's numbers as if they were a modern node's.

**References.** tutorial-tinytapeout-siliwiz, nanohub-fundamentals-nanotransistors, hmc-e158-cmos-vlsi, nptel-vlsi-design-flow-rtl-to-gds, docs-openlane2, docs-verilator-guide, paper-tpu-v1-datacenter.

**Write-up.** Layout pictures and the timing, area and power table first, then the transistor-to-gate explanation, the systolic dataflow, and what scaling the array does.
