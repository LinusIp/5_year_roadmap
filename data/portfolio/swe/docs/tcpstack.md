# tcpstack: a user-space TCP/IP stack

**Goal.** Implement IPv4, ICMP and TCP in Rust in user space on a TUN device, with the full state machine, retransmission, flow control and two congestion-control algorithms, and prove it by transferring data with Linux's TCP over emulated lossy links.

**Why.** Networking teams and performance-critical systems such as load balancers, storage and trading need engineers who know what TCP actually does. Interoperating with the kernel's stack over delay, loss and reordering is a hard test you cannot pass by testing against yourself.

**Scope.** MVP: IPv4 and ICMP on TUN with pcap output; the RFC 9293 state machine; handshake and teardown; reassembly; RTT estimation and retransmission; fast retransmit; windows and window scaling; NewReno and CUBIC; interop and throughput tests under netem. Stretch: SACK or an IPv6 path. Out of scope: Ethernet and ARP, IP fragmentation and TCP options beyond MSS, window scale and timestamps.

**Architecture.** One thread reads packets from the TUN device, checks the IP header and hands TCP segments to the connection table, keyed by the four addresses and ports. Each connection holds the state machine, a send buffer with unacknowledged bytes, a receive buffer that reorders segments, and timers. A congestion-control trait decides how much may be in flight, so NewReno and CUBIC are swappable. Applications use a small blocking API like the socket calls, and a pcap writer records every packet.

**Stack.** Rust, a Linux TUN device, tcpdump and Wireshark, tc netem for delay, loss and reordering, iperf3, and Linux TCP as the peer and baseline.

**Milestones.** IP and ICMP on TUN (20 h) · TCP state machine (40 h) · Reliability and flow control (34 h) · Congestion control (30 h) · Interop and measurement (26 h) · Total 150 h.

**Done when.** A 1 GB transfer between your stack and Linux TCP completes intact in both directions over a link with 50 ms delay and 1% loss. Throughput of NewReno and CUBIC on three emulated links is reported next to Linux TCP, with cwnd plots. Every state transition in RFC 9293 is covered by a test, and the pcap of each test opens cleanly in Wireshark.

**Measure and report.** Throughput of a 1 GB transfer against Linux TCP on three links (clean, 50 ms with 1% loss, and reordering); cwnd and RTT over time for each algorithm; retransmissions and spurious retransmissions; state-machine test coverage.

**Pitfalls.** Sequence-number comparisons that break when numbers wrap. Retransmission timers that never back off. Acknowledging data before it is in order. Silly window syndrome. Testing only your stack against itself, which agrees with its own bugs.

**References.** docs-rfc9293-tcp, article-saminiir-tcpip-stack-1, repo-level-ip, repo-smoltcp, rfc-5681-tcp-congestion-control, rfc-9438-cubic, book-tcpip-illustrated-vol1, book-tcp-congestion-control-systems-approach.

**Write-up.** The interop transfer first, then the state machine, how retransmission and RTT estimation work, the cwnd plots for NewReno and CUBIC against Linux, and one bug Wireshark revealed.
