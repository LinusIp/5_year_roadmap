# consensus: a replicated, sharded key-value store proven under simulation and chaos

**The book for Project 6, June 2027.**

**Who it is for.** You finished February's storage engine, so you can write Rust with traits and ownership, and you know what a write-ahead log and an fsync are for. You have never built a distributed system, or async Rust; Chapter 9 teaches async Rust and Tokio from the start. By the end of this book you should be able to explain, on a whiteboard and without notes, why Raft is safe, what linearisable means, why a simulator finds bugs that a unit test never will, and what you give up when you pick consistency over availability.

**What you build.** A key-value store on several machines that keeps every acknowledged write through crashes and network splits, moves shards between groups, and answers as if there were one copy of the data, proven with a deterministic simulator and chaos tests.

## How to read this book

Read Chapters 1 to 3 before you write any code. They give you the vocabulary: failures, time, and what "agreement" means. Chapters 4 to 6 are Raft itself, in the order you will build it. Chapter 7 is about what clients are promised, and the trade-offs behind that promise. Chapter 8 is sharding. Chapters 9 and 10 are about testing, and they come late in the book only because they need the earlier ideas. In the project they come first: you build the simulator in week one. Chapter 9 also teaches async Rust and Tokio for Milestone 5's production runtime.

Chapter 11 is about how a senior engineer would run this month. Chapter 12 maps each milestone to the chapters it needs, so if you are about to start a milestone, look there first.

Each chapter opens with a question, builds the answer step by step, and ends with questions to check yourself. If you cannot answer them, reread the chapter before moving on. Distributed systems punish half-understood ideas, because the bug you do not understand is the one that appears once a month in production.

A note on numbers. Where a figure depends on your hardware (how long an fsync takes, how many messages per second a node handles), this book tells you how to measure it rather than quoting one. Where a figure comes from a paper, the paper is named.

## Chapter 1. What can go wrong when there is more than one machine?

**The question.** Your February engine survives a crash. Why is that not enough, and what is so different about two machines?

### Why distribute at all

There are three honest reasons: **availability** (one machine will die), **durability** (one disk will fail for good) and **scale** (the data or load outgrows one machine). Replication serves the first two; sharding serves the third. This project does both.

### Partial failure

On one machine, failure is mostly all or nothing. If the process crashes, everything in it stops together. In February you tested exactly that: kill the process, restart, check that the log replays.

With several machines, some parts fail while others keep running. This is called **partial failure**, and it is the root of almost every difficulty in this book. Consider a client that sends a write to a server and waits:

```
client ---- put(x, 1) ---->  server
client <--- ok -----------   server
```

If no reply arrives, which of these happened?

```
(a) the request was lost         -> write did not happen
(b) the server crashed before it -> write did not happen
(c) the server crashed after it  -> write happened
(d) the reply was lost           -> write happened
(e) the server is just slow      -> write will happen later
```

From the client's side all five look the same: silence. There is no way to tell them apart by waiting longer. This one picture explains why retries need deduplication (Chapter 6), why a history checker must treat a timed-out call as "maybe happened" (Chapter 10), and why consensus is hard at all.

### Failure models

To reason about a system you must say exactly what can go wrong. This is the **failure model**. The common ones, from mild to severe:

- **Crash-stop.** A node stops and never returns.
- **Crash-recovery.** A node stops, then restarts with whatever it had saved to disk. Anything only in memory is gone. This is the model for this project, and it is why Raft says which fields must be persisted before answering.
- **Omission.** Messages can be lost. Often combined with the others.
- **Byzantine.** A node can do anything, including lie. Blockchains and some aerospace systems handle this. Raft does not, and neither does this project.

And for the network:

- **Asynchronous.** Messages can be delayed by any amount, reordered, duplicated or dropped. No upper bound on delay.
- **Synchronous.** There is a known upper bound on delay and on clock drift.
- **Partially synchronous.** The network behaves asynchronously for a while, then eventually behaves synchronously long enough for progress. This is the model most practical systems, Raft included, are designed for.

Raft assumes crash-recovery nodes and an asynchronous network that sometimes behaves. It promises that nothing bad ever happens even if the network is terrible, and that good things happen once the network calms down. Keep that split in mind. It becomes the safety and liveness distinction in Chapter 3.

### Timeouts are guesses

Because silence is ambiguous, every distributed system ends up using timeouts to suspect failure. A timeout never proves a node is dead. It is a guess, and two kinds of mistakes follow:

- Timeout too short: you suspect healthy nodes, start needless elections, and the system thrashes.
- Timeout too long: a real failure takes a long time to notice, and the system is unavailable for that long.

Raft's election timeout is exactly this guess. The Raft paper suggests a randomised range such as 150 to 300 ms and states the rule of thumb: the broadcast time (one round trip plus a disk write) should be much smaller than the election timeout, which should be much smaller than the mean time between failures. You will measure your own broadcast time in Milestone 5 and check that the rule holds.

### Check your understanding

1. A client's request times out. List the possible states of the server and explain why waiting longer cannot distinguish them.
2. Why does crash-recovery need stricter rules than crash-stop? Name one thing that must be on disk before a node replies.
3. Your cluster has a 10 ms round trip and a 5 ms fsync. Is a 20 ms election timeout safe? Is it wise?
4. Which of the failure models above can Raft not tolerate, and why does that matter for a system exposed to the internet?

## Chapter 2. What time is it, and why can we not just ask?

**The question.** If every machine has a clock, why not stamp each write with the time and let the latest one win?

### Physical clocks drift

A computer's clock is a quartz oscillator counting ticks. Quartz drifts with temperature and age, so two machines left alone slowly disagree. Protocols such as NTP correct this by asking time servers and adjusting, but the correction is only as good as the network delay to the time server, which is itself uncertain. How far apart your machines are at any moment depends on the hardware, the network and the configuration. Measure it rather than assume: on Linux with chrony, `chronyc tracking` reports the estimated offset, and you can log it over a day.

Worse, the wall clock can jump. NTP can step it backwards, an administrator can change it, a virtual machine can pause for seconds during migration. Rust separates the two kinds of clock for this reason:

- `std::time::SystemTime` is wall-clock time. It can go backwards.
- `std::time::Instant` is monotonic. It only goes forward, but it means nothing across machines.

So "last write wins by timestamp" fails in a simple way. Node A's clock is 50 ms fast. A client writes `x = 1` on A, then a moment later writes `x = 2` on B. B's timestamp is smaller, so `x = 1` wins, and a write the client saw succeed is silently lost.

### Order without clocks: happened-before

Leslie Lamport's 1978 paper, *Time, Clocks, and the Ordering of Events in a Distributed System*, changed the question. We rarely need to know *when* something happened. We need to know *whether one event could have influenced another*. He defined **happened-before** (written `a -> b`):

- If `a` and `b` are on the same process and `a` comes first, then `a -> b`.
- If `a` is sending a message and `b` is receiving it, then `a -> b`.
- If `a -> b` and `b -> c`, then `a -> c`.

If neither `a -> b` nor `b -> a`, the events are **concurrent**. Neither could have known about the other.

```
P1:  a ------ send(m) -------------------- d
                  \
P2:  b ------------ recv(m) ---- c
```

Here `a -> c` (through the message), but `b` and `a` are concurrent, and so are `d` and `c`.

### Lamport clocks

A **Lamport clock** is a counter on each process that respects happened-before:

```rust
// on every local event:   clock += 1
// on send:                clock += 1; attach clock to message
// on receive(m):          clock = max(clock, m.clock) + 1
```

If `a -> b` then `clock(a) < clock(b)`. The converse does not hold: a smaller number does not mean "happened before". Raft avoids needing anything stronger by having one leader decide the order.

### Raft's logical clock: the term

Raft divides time into **terms**, numbered 1, 2, 3 and so on. Each term starts with an election and has at most one leader. Every message carries the sender's term, and the rule is a Lamport-clock rule in disguise:

- If you see a higher term than yours, adopt it and become a follower.
- If you get a message with a lower term, reject it.

So a leader that was cut off by a partition, and still believes it leads term 4, is immediately demoted the first time it hears from anyone in term 5. No wall clock is involved. This is a pattern worth remembering: when correctness matters, use logical time; use physical time only for performance guesses such as timeouts.

### When physical time does come back

Two places in this project tempt you to rely on physical time again.

- **Leader leases.** A leader could answer reads locally for a while after a heartbeat round, on the grounds that no new leader can be elected before the followers' election timeouts expire. That is only safe if clocks run at roughly the same rate, so the Raft dissertation treats it as an optimisation that depends on a bound on clock drift. Chapter 7 covers the safer ReadIndex alternative.
- **Spanner.** Google's TrueTime returns an interval with an explicit uncertainty bound, and Spanner waits it out before committing: clocks are fine if you know and pay for their error.

In your simulator (Chapter 9) the simulator owns time. Node code never reads a clock at all; it is told the current time. That one rule is what makes replay possible, and it also lets you test clock jumps and drift on purpose.

### Check your understanding

1. Give a concrete schedule where last-write-wins by wall-clock timestamp loses an acknowledged write.
2. Two events have Lamport timestamps 7 and 9. Can you conclude the first happened before the second? Why not?
3. A partitioned old leader in term 3 rejoins and sends AppendEntries to a follower in term 5. Walk through what each side does.
4. Why is a lease-based read only safe under a bound on clock drift, while a ReadIndex read is not?

## Chapter 3. What does it mean for machines to agree?

**The question.** Three machines each hold a copy of the data. How can they stay identical when messages are lost and machines crash?

### The replicated state machine

The key idea is old and simple. If several machines start in the same state and apply the same commands in the same order, they end in the same state, provided each command is **deterministic**. Your February engine is a state machine: commands go in, state changes, results come out. So the problem reduces to one thing: **agree on a single ordered log of commands**.

```
        client commands
              |
              v
   +--------------------+
   |  consensus module  |  agrees on log order
   +--------------------+
        |     |     |
      log   log   log      x=1, y=2, del x, ...
        |     |     |
       KV    KV    KV      same commands, same order -> same state
```

"Deterministic" is a real constraint. A command that reads the local clock or a random number would produce different results on different replicas. Commands must carry such values in them, chosen once by the leader.

### Majorities

How many machines must agree before a command is safe? The answer used by Raft, Paxos and most of their relatives is a **majority**, also called a quorum. With `n = 2f + 1` machines, a majority is `f + 1`, and the system tolerates `f` failures:

| Nodes | Majority | Failures tolerated |
|---|---|---|
| 1 | 1 | 0 |
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |
| 7 | 4 | 3 |

Notice that 4 nodes tolerate no more failures than 3, and need one more acknowledgement per write. That is why clusters have odd sizes.

The reason majorities work is a counting argument: **any two majorities of the same set overlap in at least one node**. With 5 nodes, two groups of 3 must share at least 1. So if a value was accepted by one majority, any later majority will contain at least one node that knows about it. Every safety argument in Raft is this overlap, applied carefully.

### Safety and liveness

Two kinds of property describe any concurrent system:

- **Safety:** nothing bad ever happens. "Two nodes never apply different commands at the same log index." If a safety property is broken, there is a finite moment where you can point to the violation.
- **Liveness:** something good eventually happens. "A submitted command is eventually committed." You can never point to a moment where liveness has definitely failed, because it might still happen later.

Raft guarantees safety always, under any message delays, losses and crashes allowed by the failure model. It guarantees liveness only when a majority of nodes are up and can talk to each other with delays well below the election timeout. This is not a weakness of Raft. It is forced.

### FLP: why liveness cannot be guaranteed

In 1985 Fischer, Lynch and Paterson proved that in a fully asynchronous system, no deterministic protocol can guarantee that consensus is always reached if even one process may crash. The intuition: since a slow node looks exactly like a dead one, there is always some message schedule that keeps the protocol undecided, waiting for one more message that the adversary keeps delaying.

Practical systems escape by weakening one assumption. Raft uses timeouts and randomisation: it assumes the network is eventually timely, and it randomises election timeouts so that repeated split votes become unlikely. In return it can be stuck for a while, but it never becomes wrong.

This is the most important design habit in the whole project: **make safety independent of timing, and use timing only for liveness**. When you review your own code, any line where a timer or a clock affects which value is chosen, rather than when, is a bug waiting to happen.

### Why Raft, and not Paxos

Paxos (Lamport) came first, but implementers have long found it hard to turn into a complete system, as Google's *Paxos Made Live* describes. Raft (Ongaro and Ousterhout, 2014) was designed for understandability: one strong leader, a log that flows only from leader to followers, and a few explicit rules. Each rule becomes an invariant your simulator can check.

### Check your understanding

1. Why must commands be deterministic? Give a command that is not, and say how to fix it.
2. Prove that two majorities of 7 nodes overlap. What goes wrong if you used "any 3 of 7" instead?
3. Classify each as safety or liveness: "a leader is eventually elected", "at most one leader per term", "a read never returns a value older than an acknowledged write".
4. In your own words, what does FLP forbid, and what does Raft give up to get around it?

## Chapter 4. Raft, part 1: how does a cluster choose a leader?

**The question.** Five nodes start up, none is in charge. How do they pick exactly one leader, and what happens when it dies?

### Three roles

Every Raft node is in one of three states:

```
              times out,                 receives votes
  start  -->  starts election            from a majority
 Follower ---------------------> Candidate -------------> Leader
    ^  ^                           |  |                     |
    |  |   discovers leader or     |  | times out,          |
    |  +---- higher term ----------+  | new election        |
    |                                 +---------+           |
    +------------- discovers higher term -------------------+
```

- **Follower:** passive. Answers requests from leaders and candidates.
- **Candidate:** trying to become leader.
- **Leader:** handles all client requests and sends heartbeats.

### The election, step by step

Each follower has an election timer, reset whenever it hears from a valid leader or grants a vote. If the timer fires:

1. Increment `current_term`.
2. Become a candidate and vote for itself (`voted_for = self`).
3. **Persist** `current_term` and `voted_for` to disk.
4. Send `RequestVote(term, candidate_id, last_log_index, last_log_term)` to every other node.

A node receiving `RequestVote` grants its vote only if all of these hold:

- the request's term is at least its own (if higher, it first adopts the term and becomes a follower);
- it has not already voted for someone else in this term;
- the candidate's log is **at least as up to date** as its own: compare the term of the last entry first, and only if equal compare the last index.

It persists its vote before replying. The candidate becomes leader when it has votes from a majority, including its own. It then immediately sends heartbeats (empty `AppendEntries`) so that others reset their timers.

### Why at most one leader per term

This is **Election Safety**, and it follows from two facts. Each node votes at most once per term (and remembers that vote across crashes, because it was persisted). Two different candidates would each need a majority, and two majorities overlap. The overlapping node would have voted twice. Contradiction.

Now you can see why the persist step matters. If a node votes for A, crashes before saving, restarts with no memory of the vote, and then votes for B in the same term, two leaders can exist in one term. This is one of the planted bugs in Milestone 5, and your simulator should catch it within a few thousand seeds if crashes are frequent enough.

### Why the log check matters

The up-to-date rule makes sure a new leader already has every committed entry. A committed entry is on a majority. A winning candidate got votes from a majority. Those majorities overlap in at least one voter, and that voter would refuse a candidate whose log is behind its own. So the winner's log is at least as up to date as some node that holds the entry. Chapter 5 completes this argument; the property it produces is called **Leader Completeness**.

### Split votes and randomness

If two followers time out at the same moment, both become candidates, each votes for itself, and the others split their votes. Nobody wins; both time out again. If timeouts were fixed, this could repeat forever. Raft draws each timeout at random from a range, so one candidate usually starts first and collects the votes before the other wakes up. This is the FLP escape from Chapter 3 in action: randomness and timing give liveness, and never touch safety.

### A practical extension: PreVote

A node cut off by a partition keeps timing out and raising its term; when it reconnects, its high term forces a healthy leader to step down. The dissertation's **PreVote** fixes this: a candidate first asks whether a majority would vote for it, and only then raises its term. It is a stretch goal and a good simulator experiment.

### Code sketch

```rust
fn on_election_timeout(&mut self, now: Instant) -> Vec<Output> {
    self.current_term += 1;
    self.role = Role::Candidate;
    self.voted_for = Some(self.id);
    self.votes = HashSet::from([self.id]); // iteration order unused, so HashSet is fine here
    let mut out = vec![Output::PersistMeta { term: self.current_term, voted_for: self.voted_for }];
    for peer in self.peers() {
        out.push(Output::Send(peer, Message::RequestVote {
            term: self.current_term,
            last_log_index: self.log.last_index(),
            last_log_term: self.log.last_term(),
        }));
    }
    out.push(Output::SetTimer(self.random_election_timeout()));
    out
}
```

Note that the node does not write to disk or the network itself. It returns what it wants done. The runtime (real or simulated) must complete the persist before any message that depends on it is sent. Chapter 9 explains why this shape matters.

### Check your understanding

1. Prove Election Safety in three sentences.
2. Node C has log terms `[1, 1, 2]`. Node D has `[1, 1, 1, 1]`. Who is more up to date, and why is the term compared before the length?
3. What exact sequence of events breaks safety if `voted_for` is not persisted?
4. Why does randomising the timeout help liveness but have no effect on safety?

## Chapter 5. Raft, part 2: how does a write become permanent?

**The question.** The leader has a command. When is it safe to tell the client "done", and how do followers that missed messages catch up?

### The log

The log is a sequence of entries, each with an index (starting at 1), the term in which a leader created it, and a command:

```
index:   1     2     3     4     5
term:    1     1     2     3     3
cmd:   x=1   y=2   del x  x=7  y=9
```

The leader only appends to its own log; it never overwrites or deletes its own entries (**Leader Append-Only**).

### AppendEntries and the consistency check

The leader sends `AppendEntries(term, prev_log_index, prev_log_term, entries[], leader_commit)`. The two `prev` fields name the entry just before the new ones. A follower accepts only if its own log has an entry at `prev_log_index` with term `prev_log_term`. If so, it deletes any conflicting entries after that point, appends the new ones, persists them, and replies success. If not, it replies failure, and the leader steps back (decrements `next_index` for that follower, or jumps using a conflict hint) and tries again.

This check gives the **Log Matching** property by induction: if two logs have an entry with the same index and term, the logs are identical up to that index. The base case is the empty log. Each successful append extends a matching prefix by entries that came from the same leader in the same term.

The leader tracks two numbers per follower:

- `next_index`: the next entry to send. Starts just past the leader's last entry, optimistic.
- `match_index`: the highest entry known to be replicated there. Starts at 0, pessimistic.

### Commit

An entry is **committed** once the leader knows it is stored on a majority, and the leader advances `commit_index`. Followers learn the commit index from `leader_commit` in later messages. Each node then applies committed entries to its state machine, in order, and only then may the leader answer the client.

Here is the rule that most first implementations get wrong: **a leader only counts replicas to commit entries from its own current term.** Older entries become committed indirectly, because committing a newer entry commits everything before it (by Log Matching).

### Why: the Figure 8 scenario

The Raft paper's Figure 8 shows why. Five servers, S1 to S5:

```
(a) term 2: S1 leads, writes entry E at index 2, copies it to S2 only.
(b) S1 crashes. S5 wins term 3 (votes from S3, S4, S5) and writes F at index 2.
(c) S5 crashes. S1 restarts, wins term 4, copies E to S3.
    E (term 2) is now on S1, S2, S3: a majority.
(d) If S1 counted that majority and committed E, then crashed,
    S5 could still win term 5 with votes from S2, S3, S4,
    because its last entry has term 3 > 2. It would overwrite E with F.
    A "committed" entry would be lost.
```

The fix is the rule above. In (c), S1 must first get an entry from term 4 onto a majority. Once that is done, S5's log (last term 3) is behind any node holding the term-4 entry, so S5 cannot win, and E is safe. In practice a new leader appends a **no-op entry** at the start of its term to commit everything before it quickly. You will need that no-op again for linearisable reads in Chapter 7.

### The complete safety argument

Now the pieces from Chapters 3 to 5 fit together into **State Machine Safety**: if a node has applied an entry at some index, no node ever applies a different entry at that index.

1. An entry is committed only when stored on a majority in the leader's current term.
2. Any future leader got votes from a majority, which overlaps that one.
3. The overlapping voter only votes for a candidate at least as up to date as itself, so the new leader has the entry (**Leader Completeness**).
4. Leaders never overwrite their own entries, and followers only take entries from the leader, so the entry is never replaced.

The Raft paper gives the full proof, and there is a TLA+ specification of Raft in the Library if you want to see it checked mechanically.

### Persistence, and where February comes in

Three things must be on disk before a node replies to any message that depends on them: `current_term`, `voted_for`, and the log entries. Your February write-ahead log is exactly the right tool. Two design choices to measure:

- **Group commit.** Batching many entries into one fsync raises throughput a lot. Measure fsyncs per second on your machine with a tight loop first; it is the ceiling for an unbatched design.
- **Leader writes in parallel with replication.** The Raft dissertation (section 10.2.1) points out that the leader may send `AppendEntries` to followers while it is still writing the same entries to its own disk. It counts itself towards the majority only once its own fsync has finished. Measure write latency with and without this; on a slow disk it can remove most of one fsync from the critical path.

The state machine's data can also live in the February engine, but it does not need its own fsync on every apply: after a crash, the node can rebuild it by replaying the committed log from the last snapshot.

### Check your understanding

1. State Log Matching and explain the induction that proves it.
2. Replay Figure 8 on paper, then show exactly where the "current term only" rule stops the bad outcome.
3. Why does a new leader append a no-op entry?
4. A follower acknowledges an entry before fsyncing it, then crashes. Build a schedule in which a committed entry is lost.

## Chapter 6. Raft, part 3: how does it run for months?

**The question.** The algorithm from Chapters 4 and 5 works in a demo. What else is needed for a cluster that runs for months, grows, shrinks, and serves clients who retry?

### Snapshots and log compaction

The log grows forever unless you cut it. Each node periodically writes a **snapshot** of its state machine, records the index and term of the last entry the snapshot includes, and deletes the log before that point. A follower that has fallen so far behind that the leader no longer has the entries it needs receives the snapshot instead, through an `InstallSnapshot` message, and continues from there.

Three rules keep this safe:

- A snapshot only ever contains **applied, committed** state.
- Keep the last included index and term, because the consistency check for the next entry needs them.
- Install a received snapshot atomically: write it to a temporary file, fsync, then rename, exactly the pattern you used in February.

The client-session table (below) must be part of the snapshot. If it is not, a restarted node forgets which requests it has already applied and can apply a retry twice.

### Membership change

Sooner or later you replace a machine. You cannot just tell every node "the cluster is now {A, B, C, D}" at once, because the message arrives at different times. During the switch, some nodes count majorities of the old set and some of the new. If the two majorities need not overlap, two leaders can be elected in the same term.

```
old = {A, B, C}         new = {A, B, C, D, E}
majority of old: 2      majority of new: 3
A, B still on old config elect A   (votes: A, B)
C, D, E already on new config elect E (votes: C, D, E)
-> two leaders in one term
```

The Raft dissertation gives two answers.

**Single-server changes.** Add or remove only one server at a time. When sizes differ by one, any majority of the old set and any majority of the new set overlap, so the danger above cannot arise. The configuration is itself a log entry, and a node uses the newest configuration in its log as soon as it is appended, without waiting for commit. One more condition matters: after Raft was published, Ongaro reported a bug in single-server changes that appears when changes overlap with leader changes, and the fix is that a leader must not append a new configuration entry until it has committed an entry from its own term. The no-op from Chapter 5 provides that. Put this rule in your invariants list.

**Joint consensus.** For arbitrary changes, the cluster passes through an intermediate configuration in which decisions need a majority of *both* old and new sets. It is more general and more complex. It is a stretch goal here.

A new server should first catch up as a non-voting **learner** before it joins as a voter; otherwise adding an empty node to a 3-node cluster makes the 4-node cluster depend on that empty node for majorities while it slowly catches up.

### Clients, retries and exactly-once

Recall the five cases from Chapter 1. The client times out and retries. If the first attempt actually committed, a naive store applies `append(x, "a")` twice. For an idempotent `put` that may look harmless, but it can still break linearisability: the retry can overwrite a later write by another client.

The standard fix is **client sessions**:

- Each client has a unique `client_id` and numbers its requests `seq = 1, 2, 3, ...`.
- Each request carries `(client_id, seq)` into the log.
- The state machine keeps, per client, the highest applied `seq` and its reply.
- When applying an entry whose `seq` is not higher than the stored one, it skips the command and returns the saved reply.

Because the table is updated as part of applying the log, every replica makes the same decision. This scheme assumes each client has at most one request outstanding at a time towards a given table, so "highest `seq`" is enough to recognise a duplicate.

Once the store is sharded (Chapter 8), keep sessions **per shard**: key the table by `(shard, client_id)` and let the client number requests separately per shard. A single per-client counter breaks. A client talking to shards in parallel has `seq = 5` outstanding to shard X in group G1 (being retried) and `seq = 6` to shard Y in group G3, which applies it. Then X moves to G3. G3 already holds "highest `seq` = 6", so the retried `seq = 5` looks like a duplicate: it gets another request's saved reply and the write is never applied. A per-client entry also cannot be split when one shard leaves a group. Per-shard tables travel with their shard and always answer for the right counter. Sessions also need expiry, or the table grows forever; expiry must itself be decided through the log, for example by a timestamp the leader writes into entries, never by each replica's local clock.

### Finding the leader

A follower that knows the leader answers "not leader, try node 3". The client library treats "not leader", timeouts and "wrong group" (Chapter 8) alike: retry with the same `(client_id, seq)`.

### Check your understanding

1. Why must the session table be inside the snapshot?
2. Show that any majority of a 3-node set and any majority of a 4-node superset overlap. Then show that a 3-node set and a 5-node superset do not have to.
3. Why does a new node join as a learner first?
4. A client sends `seq = 5`, times out, and sends `seq = 5` again to a new leader. Trace what happens if the first attempt was committed, and if it was not.

## Chapter 7. What exactly do we promise the client, and what does it cost?

**The question.** The store is replicated. What should a client see, and why can we not have perfect consistency, perfect availability and low latency all at once?

### Linearisability

**Linearisability** (Herlihy and Wing, 1990) is the strongest single-object consistency promise and the one this project makes. Informally: the system behaves as if there were a single copy of the data, and every operation takes effect at one instant somewhere between when it was called and when it returned.

Draw each operation as a bar from call to return:

```
client A:  |--- put(x,1) ---|
client B:                        |-- get(x) -> 1 --|      ok
client C:          |------ get(x) -> 0 ------|            ok (overlaps the put)
```

C's read overlaps A's write, so it may see either value. B's read starts after A's write returned, so it must see 1. Now a violation:

```
client A:  |--- put(x,1) ---|
client B:                       |-- get(x) -> 1 --|
client C:                                             |-- get(x) -> 0 --|   VIOLATION
```

Once any client has seen 1, a later read cannot go back to 0. This is exactly what happens if C's read is served by a follower that has not caught up, or by an old leader that does not yet know it has been replaced.

Weaker models (sequential, causal, eventual) drop parts of this real-time promise; the Jepsen consistency-models page draws the full map.

It is not serialisability, which is about multi-object transactions. February's MVCC gave you snapshot isolation on one machine; this month gives linearisable single-key operations across machines. The two together are not strict serialisability, which means every multi-key transaction appears to take effect at one instant between its call and return. Snapshot isolation is not even serialisable (it allows write skew), and linearisability says nothing about operations spanning several keys. Spanner and FoundationDB get strict serialisability from distributed transactions on top of replication; that is out of scope here.

### Making reads linearisable

Writes go through the log, so they are ordered. Reads are the subtle part. Options, from simplest to fastest:

1. **Reads through the log.** Append every read as an entry. Correct and slow: each read costs a disk write and a round of replication.
2. **ReadIndex.** From the Raft dissertation. The leader:
   - makes sure it has committed an entry in its current term (the no-op);
   - records its current `commit_index` as the `read_index`;
   - sends a heartbeat round and waits for a majority to answer, proving it was still leader after the read arrived;
   - waits until it has applied up to `read_index`, then answers from its state machine.
   No disk write, one round trip.
3. **Lease reads.** Skip the heartbeat round while a lease is valid. Fastest, but safe only under a bound on clock drift, as Chapter 2 explained. A stretch goal, and if you build it, add a clock-drift fault to the simulator.
4. **Follower reads.** A follower asks the leader for a read index, waits to apply up to it, then answers. Spreads read load; still one round trip to the leader.

Plain "read from any replica" is not on the list. It is the first planted bug in Milestone 5.

### CAP

The CAP theorem, conjectured by Eric Brewer in 2000 and proved by Gilbert and Lynch in 2002, says: if the network partitions, a system that keeps answering on both sides cannot also be linearisable. You must choose, during the partition, between **consistency** (refuse some requests) and **availability** (answer everything, possibly with stale or conflicting data).

```
     [A  B  C] ||| [D  E]       partition
      majority       minority
   Raft: A,B,C keep serving.  D,E refuse (cannot commit, cannot confirm leadership).
```

Raft is a CP system: the minority side stops. That is the right choice for metadata, configuration, locks and money. Dynamo-style stores choose AP: both sides accept writes and reconcile later. Brewer's own retrospective, *CAP Twelve Years Later*, warns against reading CAP as "pick two of three": partitions are rare, the choice only applies while one is happening, and there are many points in between.

### PACELC: the trade-off that applies every day

Daniel Abadi's PACELC framing (2012) completes the picture: **if** there is a Partition, choose Availability or Consistency; **else**, choose Latency or Consistency. The second half matters more in practice, because partitions are rare and latency is every request.

Your store pays for consistency on every write: a majority round trip plus an fsync. Put three replicas in one rack and that is cheap. Put them in three regions and each write waits for a cross-region round trip. Measure this in Milestone 5 by adding artificial delay with `tc netem` and plotting write latency against injected delay. That plot is PACELC made concrete.

### Check your understanding

1. Draw a three-client history that is linearisable but would not be if one read were moved slightly later.
2. Why does ReadIndex need the heartbeat round? Describe the stale read that happens without it.
3. During a partition with 2 nodes on one side and 3 on the other, which side serves writes? Reads?
4. Using PACELC, classify your store and a Dynamo-style store, in both the partition and normal cases.

## Chapter 8. How do you split the data, and move it while it is in use?

**The question.** One Raft group sends every write through one leader. How do we scale past that, and how do we move data between groups without losing a write?

### Why one group is not enough

A Raft group's write throughput is bounded by its leader: every write passes through the leader's network card and its fsyncs. Adding replicas does not help; it makes each write wait for more acknowledgements. To scale writes you need several independent groups, each owning part of the keys. That is **sharding**.

### Range or hash

Two common ways to assign keys to shards:

- **Hash partitioning.** `shard = hash(key) mod N`. Even spread, but changing `N` moves almost every key. **Consistent hashing** (Karger and colleagues, 1997, later used by Dynamo) places shards and keys on a ring so that adding a shard moves only about `1/N` of the keys.
- **Range partitioning.** Each shard owns a contiguous key range, such as `[a, m)` and `[m, z)`. Range scans stay on one shard, and a hot range can be split in two. This is what Bigtable-style systems and many modern stores use.

This project uses ranges, because your February engine is an ordered store and because splitting a hot range is a good rebalancing story. Start with a fixed number of ranges (say 16) mapped to groups; splitting ranges dynamically is a stretch.

### The configuration group

Something must decide which group owns which range, and everyone must agree on it. That is itself a consensus problem, so the answer is another small Raft group: the **configuration group**. It stores a sequence of numbered configurations:

```
config 7:  [a,g) -> G1   [g,p) -> G2   [p,z) -> G1
config 8:  [a,g) -> G1   [g,p) -> G2   [p,z) -> G3     (move [p,z) to G3)
```

Clients cache the latest configuration they know and send it with requests. A group that does not own the key, by its own current configuration, answers "wrong group", and the client refreshes its cache and retries.

### Moving a shard safely

The difficulty is the handoff. For a moment, G1 is giving up `[p,z)` and G3 is taking it. If both accept writes, or if a write is accepted by G1 after its data was copied to G3, an acknowledged write is lost. The rule that prevents this: **every ownership change happens through each group's own log.**

```
1. Config group commits config 8.
2. G1's leader sees config 8 and appends "enter config 8" to G1's log.
   When G1 applies it, G1 stops serving [p,z). Any later write to [p,z) gets "wrong group".
3. G3 appends "enter config 8"; it knows it will own [p,z) but has no data yet,
   so it answers requests for [p,z) with "retry later".
4. G3 pulls the shard data from G1, plus the shard's own session table
   (sessions are kept per shard, Chapter 6).
5. G3 appends "install shard [p,z) at config 8" to its log. When applied, it serves [p,z).
6. G3 tells G1, which appends "delete shard [p,z)" and frees the space.
```

Because steps 2 and 5 are log entries, every replica of each group switches at the same point in the order of operations, so no replica can serve a stale shard. Copying the session table in step 4 keeps exactly-once semantics across the move: a client that retries a write after it moved must not have it applied a second time by G3. Groups must process configurations strictly one at a time and in order, or ranges can be lost between configurations.

The window between steps 2 and 5 is when that range is unavailable for writes. Measure it under load: record, from the client histories, the longest gap between the last write G1 acknowledged for the range and the first write G3 acknowledged. It is one of the numbers in your Done-when list. Shortening it, by copying most of the data in advance and only the tail during the switch, is a sensible stretch goal once the simple version is proven.

### Balancing

A simple balancer is enough: keep the number of ranges per group within one of each other and move as few as possible. Its output is just a new configuration, so the safety of a move never depends on the policy being clever.

### Check your understanding

1. Why does adding replicas to one Raft group not raise its write throughput?
2. With `hash mod N`, what fraction of keys move when N goes from 4 to 5? With a consistent-hashing ring?
3. What breaks if G1 stops serving a range by checking the configuration group directly instead of through its own log?
4. Why must the client-session table move with the shard? Write the double-apply schedule that happens if it does not.
5. Why are sessions kept per shard rather than per client? Write the schedule in which a single per-client counter loses a write.

## Chapter 9. Why does a deterministic simulator find bugs that tests miss?

**The question.** Raft bugs appear when a crash, a delay and an election line up just so. How do you find such a bug, and then reproduce it on demand?

### The problem with ordinary tests

A unit test checks one schedule you thought of. A real-process test checks whatever schedule the OS produces, and when it fails you usually cannot repeat it. The interesting bugs live in rare schedules nobody thinks of.

### The idea

FoundationDB's team took a radical approach, described in Will Wilson's 2014 Strange Loop talk and in the FoundationDB paper: run the whole cluster inside **one single-threaded process**, with the network, disks and clocks all simulated, and every source of randomness drawn from **one seeded generator**. Then:

- The same seed always produces exactly the same run, so every failure is reproducible.
- Simulated time is free. A simulated minute of heartbeats and timeouts takes milliseconds, so you can run thousands of clusters per hour on a laptop.
- The simulator can inject faults far more often than reality: crashes every few seconds, partitions, reordered and duplicated messages, disk writes lost before fsync.

TigerBeetle's VOPR applies the same idea to their replicated database, and the Rust crate turmoil offers a version for Tokio code. You will write your own, because building it teaches you the discipline.

### The rule that makes it work

Determinism is fragile. Any of these in node code breaks replay:

- reading `Instant::now()` or `SystemTime::now()`;
- spawning threads or relying on the async runtime's scheduling order;
- iterating a `HashMap` with the standard random hasher and letting the order affect behaviour;
- calling a random generator that is not derived from the seed.

The cleanest design is the one sketched in Chapter 4: **each node is a pure state machine**. It receives `(now, input)` and returns a list of outputs. It never touches the outside world.

```rust
loop {
    let (time, event) = queue.pop_earliest();       // ties broken by a sequence number
    if !alive[event.target] {
        continue;                                    // a crashed node receives nothing:
    }                                                // its messages and timers are dropped
    let outputs = nodes[event.target].step(time, event.input);
    // 1. Make this step's writes durable first. Raft's rule is "persist, then reply",
    //    so no message from this step may leave before its Persist has completed.
    for o in &outputs {
        match o {
            PersistMeta { term, voted_for } => disk.save_meta_and_fsync(event.target, *term, *voted_for),
            Persist(entries)                => disk.append_and_fsync(event.target, entries),
            _ => {}
        }
    }
    // 2. Only now release messages, timers and client replies.
    for o in outputs {
        match o {
            Send(to, msg) => if !net.drop(&mut rng) {
                queue.push(time + net.delay(&mut rng), to, Input::Message(msg))
            },
            SetTimer(d)   => queue.push(time + d, event.target, Input::Tick),
            Reply(c, r)   => history.record_return(c, r, time),
            Persist(_) | PersistMeta { .. } => {}       // already handled above
        }
    }
    faults.maybe_inject(&mut rng, &mut alive, &mut nodes, &mut net, &mut disk);
    invariants.check(&nodes)?;                       // after every single step
}
```

Two details hide real bugs if you get them wrong:

- **Persist before send.** If a `Send` were queued before its `Persist` was durable, a crash between them would let a vote escape that the node forgets on restart: the very "skipped vote persist" bug the simulator must catch, not commit. If you later model disk latency, hold the step's sends until the simulated fsync completes.
- **Dead nodes receive nothing.** A crash marks the node dead and discards its memory and un-fsynced writes. Messages and timers for a dead node are dropped when due; on restart it is rebuilt from its disk with fresh timers.

The production runtime is a thin loop that feeds the same `step` from Tokio sockets and timers. Keep it small enough to review by eye, because the simulator never runs it. You have not written async Rust before, so the next section teaches exactly as much as this runtime needs.

### The production runtime: async Rust and Tokio from the start

**The question.** A real node waits on many things at once: four peers, many clients and a timer. How do you write that without one thread per connection and a pile of locks?

**Futures.** An `async fn` does not run when you call it. It returns a **future**, a value describing work that will finish later, and nothing happens until something polls it. Inside an async function, `.await` means "if this is not ready, pause me here and let other work run; resume me when it is". The pause points are explicit, so many futures can share one thread.

**The runtime.** Something must poll the futures and notice when a socket has data or a timer expires. Tokio does this: a scheduler that runs **tasks** (futures handed to it with `tokio::spawn`) on a small thread pool, an I/O driver built on epoll on Linux, and timers. Tasks are cheap, so one per connection is fine.

```rust
#[tokio::main]
async fn main() -> std::io::Result<()> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:7001").await?;
    loop {
        let (socket, addr) = listener.accept().await?;   // waits without blocking a thread
        tokio::spawn(async move {                        // `move`: the task owns socket and addr
            if let Err(e) = handle_connection(socket, addr).await {
                eprintln!("{addr}: {e}");
            }
        });
    }
}
```

Three rules prevent most beginner mistakes:

- **A spawned task must own what it uses.** `tokio::spawn` needs a `'static + Send` future, because the task may outlive its spawner and move between threads. Move owned values in, clone `Arc`s, or use channels.
- **Never block inside a task.** `std::thread::sleep`, long computation or a blocking `fsync` stalls every task on that thread. Use `tokio::time::sleep`, and run fsync with `tokio::task::spawn_blocking` or on one dedicated disk thread.
- **TCP is a byte stream.** One read can return half a message or two. Prefix each serde-encoded message with a `u32` length and read with `AsyncReadExt::read_exact`; `tokio-util`'s `LengthDelimitedCodec` does this once you understand it.

**The shape of the runtime.** One task owns the `Node`, so there are no locks. Reader tasks decode messages from peers and clients into the node's inbox, a `tokio::sync::mpsc` channel; one writer task per peer drains an outgoing channel. The node task waits for a message or the timer with `tokio::select!`:

```rust
async fn run_node(mut node: RaftNode, mut inbox: mpsc::Receiver<Input>,
                  peers: PeerSenders, mut disk: DiskHandle, clients: ClientReplies) {
    let mut deadline = tokio::time::Instant::now() + node.initial_timeout();
    loop {
        let input = tokio::select! {
            Some(input) = inbox.recv() => input,
            _ = tokio::time::sleep_until(deadline) => Input::Tick,
        };
        let outputs = node.step(clock.now(), input);     // the same step the simulator calls
        // Persist first, exactly as in the simulator: wait for the fsync to finish.
        let (persists, rest): (Vec<_>, Vec<_>) = outputs.into_iter().partition(Output::is_persist);
        if !persists.is_empty() {
            disk.write_and_fsync(persists).await;          // runs on the disk thread
        }
        for o in rest {
            match o {
                Output::Send(to, msg) => peers.try_send(to, msg), // full queue: drop it; Raft retries
                Output::SetTimer(d)   => deadline = tokio::time::Instant::now() + d,
                Output::Reply(c, r)   => clients.reply(c, r),
                _ => unreachable!(),
            }
        }
    }
}
```

`clock.now()` is monotonic time; the simulator passes simulated time in the same parameter. A real node keeps two deadlines (election and heartbeat) in the same `select!`.

The runtime makes no Raft decisions; everything interesting is inside `step`, already tested by the simulator. `tokio::select!` picks randomly among ready branches and the scheduler's interleaving is not under your control, which is fine for code that is never replayed and is exactly why node logic must not live here.

**Learning it.** Milestone 5 includes about 8 hours for this. Work through the official Tokio tutorial (spawning, shared state, channels, I/O, framing, `select!`) with *Asynchronous Programming in Rust* for the ideas behind futures, then build a two-node echo cluster with length-prefixed framing before connecting the real node.

### Invariants: what the simulator checks

A simulator that never asserts anything only finds crashes. Check Raft's properties after every step:

- at most one leader per term (keep a global map from term to leader);
- Log Matching between every pair of nodes;
- a committed entry never changes or disappears from any node that has it;
- for any two nodes, one node's applied log is a prefix of the other's (they never apply different commands at the same index);
- `commit_index` never decreases; `current_term` never decreases, even across a crash.

And at the end of each run, a liveness check: once faults stop, a leader is elected and every submitted request completes within some simulated time.

### Make the faults nasty

**Buggify**, FoundationDB's name for it, means placing deliberate fault points inside code paths, enabled only in simulation: delay this message, fail this disk write, shrink this timeout. Rare paths then run often. A useful check of your simulator is to plant a known bug (skip the vote persist) and count how many seeds it takes to find it. If the answer is "never", your faults are too gentle.

### Check your understanding

1. Name four sources of nondeterminism that would break replay in a Rust node.
2. Why check invariants after every step rather than at the end of a run?
3. Why does the simulator need its own disk model, and what should happen to un-fsynced writes on a crash?
4. What does the simulator not test, and which chapter covers it?
5. In the simulator loop, why must a step's `Persist` outputs be completed before its `Send` outputs are queued? Describe the bug the simulator would hide if they were not.
6. Why must the node task never call a blocking `fsync` directly, and what do you use instead?

## Chapter 10. How do you know the real cluster is correct?

**The question.** The simulator tests your logic. What about the real runtime, real sockets, real fsync, and the client library? And how do you judge a run you cannot predict?

### Jepsen-style testing

Kyle Kingsbury's Jepsen project tests real databases by running them on real nodes, sending concurrent client operations, injecting faults (partitions, process kills, pauses, clock changes), recording every operation with its call and return times, and then checking the recorded **history** against a consistency model. It has found consistency bugs in many well-known databases. You will build a small version in Rust:

- **Cluster:** 5 local processes (or containers), each with its own data directory.
- **Faults:** `kill -9` and restart; partitions with `iptables` rules; delay and loss with `tc netem`; `SIGSTOP` and `SIGCONT` to simulate a long pause; clock jumps and lost un-fsynced writes, as described below.
- **Clients:** several concurrent clients doing random `get`, `put` and compare-and-set on a small set of keys, so operations collide.
- **History:** every call logged as `invoke` and then `ok`, `fail`, or `info` (timed out, outcome unknown).

That last outcome is Chapter 1 again. A timed-out write may or may not have happened, so the checker must allow either, by treating its return time as "never".

### What `kill -9` does not test

`kill -9` kills the process, but the operating system and its page cache survive, so every `write` reaches the disk eventually, fsync or not. It tests crash recovery, not your fsync discipline: a node that never fsyncs its vote passes every `kill -9` test. To lose un-fsynced writes you must take the page cache away too:

- **The simulator's disk model** (Chapter 9) drops un-fsynced writes on every simulated crash. That is your main defence.
- **LazyFS**, a FUSE file system built for this kind of test (Jepsen supports it), holds written data until `fsync` and can be told to discard what is unsynced. Put data directories on it and pair a `kill -9` with "drop unsynced data".
- **A virtual machine hard reset**, which loses the guest's page cache like pulling the plug.

Plant the skipped vote persist and confirm that your method catches it while plain `kill -9` does not.

### How to make clocks jump

Local processes share one kernel clock, so `date -s` moves every node at once, and it does not touch the monotonic clock (`CLOCK_MONOTONIC`, behind Rust's `Instant`) that timeouts use. You need a per-node clock:

- **A clock seam in your runtime.** The node already gets `now` from `clock.now()`. In test builds, add a control command that offsets that clock or changes its rate ("jump 5 s forward", "run 1.5 times fast"), and let the chaos harness send it at random times.
- **libfaketime**, loaded with `LD_PRELOAD`, intercepts the C library's time functions and shows one process a shifted or sped-up time. Rust's standard library reads time through them on Linux, so a stray `Instant::now()` outside the seam is exposed. Check its documentation for which clocks your version fakes.

With ReadIndex, safety must not depend on clocks: the checker should still accept every history, and a fast clock only causes needless elections, seen as latency spikes. With lease reads (a stretch), a jump beyond the drift bound is the fault that breaks them, and the checker should catch it.

### Checking linearisability

Given a history, is there an order of operations that (a) respects real time, meaning if A returned before B was called then A comes first, and (b) is a legal run of a single-copy key-value store? Checking this is NP-complete in general, so naive search explodes. Two ideas from the Wing and Gong algorithm and its improvements, as used by Porcupine and described in Anish Athalye's article, make it practical:

- **Search with backtracking and memoisation.** Try to linearise the earliest pending operation; if the model rejects it, try another; cache `(set of operations done, model state)` pairs already found to fail.
- **Partition by key.** For a key-value store, linearisability of the whole is equivalent to linearisability of each key separately. Ten keys with 100 operations each is far easier than one history of 1,000.

Measure the checker's running time against history length and keep histories small and contended rather than long.

### Test the tester

A checker that always says "ok" is worse than none. Plant the three bugs from the Done-when list behind feature flags (stale follower reads, a skipped vote persist, a double-applied retry) and confirm the checker rejects each one, and that the simulator invariants catch the ones they can. Report the result as a small table: bug, caught by simulator (yes or no, seeds needed), caught by chaos checker (yes or no, runs needed).

### Measure performance too

Record throughput and p50 and p99 latency for 3 and 5 replicas, and state the machine, disk and fsync policy next to every plot.

### Check your understanding

1. Why must a timed-out write be allowed to take effect at any time after its call?
2. Why is partitioning by key valid for a key-value store but not for a multi-key transaction?
3. Your checker accepts 50 runs. What else must be true before you believe the system is correct?
4. A node forgets to fsync its vote. Why does a `kill -9` test not find it, and what would?
5. Why does `date -s` on your laptop not test clock jumps for a five-process local cluster?

## Chapter 11. How would a senior engineer run this month?

**The question.** You understand the pieces. How do you sequence them so that June ends with a system you can defend?

**Write the design doc first, one page.** State the failure model (crash-recovery, asynchronous network, no Byzantine faults), the guarantee (linearisable single-key operations, exactly-once writes), and the non-goals (transactions, geo-replication). Then list the invariants from Chapter 9. If you cannot write an invariant down, you do not yet understand the feature.

**Plan the month to fit the month.** June has 30 days, about 4.3 weeks, and the project is 130 hours, so plan about 30 hours a week:

| Week | Hours | Work | Milestones |
|---|---|---|---|
| 1 | 30 | Simulator with an echo node, seed replay, fault injection (20 h); leader election (10 h) | M1 complete, M2 started |
| 2 | 30 | Replication, commit rules, persistence, invariants under faults (24 h); client sessions (6 h) | M2 complete, M3 started |
| 3 | 30 | ReadIndex, snapshots, membership change (18 h); configuration group and range map (12 h) | M3 complete, M4 started |
| 4 | 30 | Shard migration and its window (10 h); async Rust and Tokio, the production runtime, chaos faults (20 h) | M4 complete, M5 started |
| Last 2 days | 10 | Checker runs, planted bugs, latency curves, write-up | M5 complete |

That is 20, 34, 24, 22 and 30 hours for Milestones 1 to 5, 130 in all. If a week overruns, cut a stretch goal, never the checker or the planted bugs.

**Build the harness before the feature.** Week one is the simulator, with a trivial "echo" node, plus replay from a seed and a test that runs the same seed twice and compares traces byte for byte. Every later feature arrives already under test.

**Baselines.** Before measuring Raft, measure the floor: fsyncs per second on your disk, and round-trip time between your processes. Your write latency can never beat one round trip plus one fsync, and stating that bound makes your numbers meaningful.

**Small steps, each with a failing test.** Election only, then replication without failures, then crashes, then partitions, then snapshots. When the simulator finds a bug, save the seed as a regression test before fixing it.

**Trade-offs to decide and record.** ReadIndex or leases; single-server change or joint consensus; batching size against latency; range against hash sharding. For each, write what you chose, what you rejected, and the measurement that would change your mind.

**Failure modes to expect.** Liveness bugs (no leader for a long time) look like hangs, not errors; add a liveness check. Slow tests mean too few seeds; profile the simulator. Disagreement between simulator and real cluster means the thin runtime is doing something the simulator does not model.

**Where this leads.** July's inference engine is a single server with no router or replicas; spreading it over replicas later would turn its prefix cache into the placement and staleness problem of Chapter 8, but that is beyond July. In August your distributed trainer runs collective operations in lockstep across GPUs, where one slow or failed rank stalls everyone; checkpointing and restart are the crash-recovery model from Chapter 1 on a larger scale. The habits of this month, invariants, seeds and histories, carry straight over.

### Check your understanding

1. What is the lowest possible write latency for your cluster, and how do you measure it?
2. Name one liveness bug the invariant checks of Chapter 9 would not catch.

## Chapter 12. Which chapters does each milestone need?

| Milestone | Hours | Read first | Key outcome |
|---|---|---|---|
| Deterministic simulator | 20 | 1, 2, 9, 11 | Seeded runs replay exactly; faults injectable; persist completes before send |
| Raft core | 34 | 3, 4, 5 | Election and replication pass thousands of seeds with invariants on |
| Linearisable KV and membership change | 24 | 6, 7 | Per-shard sessions, ReadIndex, snapshots, one-at-a-time membership change |
| Sharding and rebalancing | 22 | 6, 8 | Ranges move between groups with no lost or doubled writes; unavailability window measured |
| Tokio runtime, chaos testing and checker | 30 | 7, 9 (the Tokio section), 10 | Production runtime on Tokio; checker passes clean runs, catches all planted bugs; latency curves published |

## Further reading

From the Library:

- *In Search of an Understandable Consensus Algorithm (Raft)*, Ongaro and Ousterhout. Read it twice: before Milestone 2 and after.
- *Consensus: Bridging Theory and Practice*, Ongaro's dissertation, for membership change, ReadIndex, leases and PreVote.
- *Students' Guide to Raft*, for the implementation traps.
- *The Raft Consensus Algorithm* site and *RaftScope*, to watch elections happen.
- *Time, Clocks, and the Ordering of Events in a Distributed System*, Lamport.
- *Impossibility of Distributed Consensus with One Faulty Process*, Fischer, Lynch and Paterson.
- *Linearizability: A Correctness Condition for Concurrent Objects*, Herlihy and Wing.
- *Jepsen: Consistency Models*, and the *Jepsen* repository.
- *Testing Distributed Systems for Linearizability*, Athalye, and *Porcupine*.
- *TigerBeetle: VOPR*, *Simulation and Testing (FoundationDB docs)* and *FoundationDB: A Distributed Unbundled Transactional Key Value Store*.
- *turmoil: deterministic simulation testing for Rust*.
- *Asynchronous Programming in Rust*, for futures, `async` and `.await`.
- *CAP Twelve Years Later: How the "Rules" Have Changed*, Brewer.
- *Dynamo: Amazon's Highly Available Key-value Store* and *Spanner: Google's Globally-Distributed Database*, for the AP and the clock-based alternatives.
- *Designing Data-Intensive Applications* (2nd edition), chapters on replication, partitioning and consistency.
- *6.5840 Lab 3: Raft*, MIT's Raft lab; the course's later sharded key-value lab has the same shape as Milestone 4.

Official sources outside the Library: the Tokio tutorial on the Tokio project site, for the production runtime; the LazyFS and libfaketime project documentation, for the crash and clock faults in Chapter 10; Abadi, *Consistency Tradeoffs in Modern Distributed Database System Design* (IEEE Computer, 2012), for PACELC; Gilbert and Lynch, *Brewer's Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services* (2002), for the CAP proof.
