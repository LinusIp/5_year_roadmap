# firmware: a sensor node on an RTOS

**Goal.** Write firmware for a microcontroller sensor node on Zephyr or FreeRTOS with interrupt-driven drivers from the datasheets, orientation from an error-state Kalman filter, low-power modes, signed over-the-air updates with rollback and telemetry, with timing, power and accuracy measured.

**Why.** Embedded software runs cars, robots and every device robotics teams touch. A node whose timing jitter, power use and update safety are measured shows the engineering discipline that is hard to fake, and it connects to the robotics projects in the catalogue.

**Scope.** MVP: I2C or SPI drivers with interrupts and DMA; prioritised tasks with queues and a watchdog; 400 Hz sampling; an error-state Kalman filter and a complementary filter for comparison; sleep modes; MCUboot updates with rollback; MQTT telemetry; host unit tests. Stretch: hardware-in-the-loop tests in CI. Out of scope: a custom PCB, Bluetooth pairing flows and a mobile app.

**Architecture.** A timer interrupt starts a DMA transfer of the IMU's FIFO; when it completes, the driver posts the samples to a queue. The highest-priority task runs the filter's predict step on each gyroscope sample and an update with the accelerometer, keeping the orientation as a quaternion. A lower-priority task batches readings and publishes over MQTT, and the idle hook enters a low-power mode. Updates are downloaded into the second slot, verified by signature, and booted in test mode; if the new image does not confirm itself, MCUboot reverts.

**Stack.** C or embedded Rust, Zephyr or FreeRTOS, an STM32 or ESP32 board, an IMU, a logic analyser, a USB power meter, MCUboot and MQTT.

**Milestones.** Drivers (24 h) · Real-time tasks (18 h) · Orientation estimate (22 h) · Power and updates (22 h) · Telemetry and tests (14 h) · Total 100 h.

**Done when.** Sampling at 400 Hz runs with measured jitter and zero deadline misses over an hour, shown with logic-analyser traces. A deliberately broken update rolls back automatically and the node reports the failure. Average current in each mode and the estimated battery life are reported, with the filter's orientation error against a known rotation.

**Measure and report.** Sampling jitter and deadline misses over an hour; CPU load per task; orientation error against a known rotation for both filters; average current in each mode and estimated battery life; update and rollback times.

**Pitfalls.** Doing work inside interrupt handlers. Priority inversion on a shared bus. Floating-point context not saved between tasks. Updates without a rollback path, which can brick a device. Power measured with the debugger attached, which keeps the chip awake.

**References.** docs-zephyr, docs-freertos, embedded-rust-book, paper-sola-quaternion-kinematics-eskf, book-labbe-kalman-bayesian-filters-python, article-power-of-ten.

**Write-up.** The logic-analyser traces and power table first, then the task design, the filter and how it compares with the complementary filter, and the update and rollback sequence.
