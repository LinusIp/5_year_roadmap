# netgame: a networked multiplayer game

**Goal.** Build a fast-paced multiplayer arena game in C++ with an authoritative server, client-side prediction and reconciliation, entity interpolation, lag-compensated hits and delta-compressed snapshots over UDP, and show it stays playable at 150 ms and 5% loss.

**Why.** Game networking is some of the most demanding real-time engineering, and its techniques carry over to collaboration tools, robotics and simulation. A game that stays playable on a bad connection, with measured correction sizes and bandwidth, is a strong piece for games and real-time teams.

**Scope.** MVP: a small arena shooter on a fixed 60 Hz timestep; an authoritative server for eight clients; a reliable-ordered input channel on UDP; snapshots; prediction and reconciliation; interpolation; server-side rewind for hits; delta compression and quantisation; bandwidth budgets; bots; network emulation. Stretch: rollback netcode for a two-player mode, compared with the server model. Out of scope: matchmaking, anti-cheat and art beyond simple shapes.

**Architecture.** Clients sample input every tick and send it, numbered, to the server, while immediately simulating their own player with it. The server runs the authoritative simulation and sends each client a snapshot, delta-compressed against the last one that client acknowledged. When a snapshot arrives, the client rewinds its player to the server's state and replays the unacknowledged inputs. Other players are drawn a little in the past, interpolated between two snapshots. For hits, the server rewinds other players to where the shooter saw them.

**Stack.** C++20, raylib or SDL, UDP sockets, a fixed-timestep simulation, delta compression and quantisation, network emulation with clumsy or tc netem, and a replay recorder.

**Milestones.** Game and fixed timestep (18 h) · Authoritative server (24 h) · Prediction and interpolation (28 h) · Lag compensation and bandwidth (22 h) · Testing under bad networks (18 h) · Total 110 h.

**Done when.** Eight clients play at 150 ms latency and 5% loss with no visible teleporting of the local player, shown in a side-by-side video. Bandwidth per client is reported with and without delta compression, at three player counts. Prediction error and correction distance are measured across network conditions with bots.

**Measure and report.** Bandwidth per client against player count, with and without delta compression; prediction error and correction distance at 50, 150 and 250 ms with 0, 2 and 5% loss; server tick time; the hit-registration accuracy that lag compensation gives.

**Pitfalls.** A variable timestep that makes prediction disagree with the server. Floating-point results that differ between machines. Reliable TCP-style delivery for snapshots, which stalls on loss. Interpolation delay set too short for the jitter. Trusting client hit reports.

**References.** gambetta-fpm-client-server, gambetta-fpm-prediction, valve-latency-compensation, gaffer-on-games, article-gaffer-fix-your-timestep, video-overwatch-gameplay-architecture, ggpo-repo.

**Write-up.** The side-by-side video first, then the timeline of an input from key press to reconciliation, how delta compression works, the bandwidth and error tables, and what lag compensation trades away.
