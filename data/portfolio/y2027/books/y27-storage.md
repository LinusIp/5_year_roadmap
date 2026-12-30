# The Storage Engine Book

**Project:** storage, a crash-safe B+tree engine with a write-ahead log, MVCC and a tiny SQL front end, in Rust.
**Month:** February 2027, the second of twelve capstones (about 110 hours).
**For:** someone who finished January's SIMD project, can write programs in at least one language and is new to Rust and to database internals. You do not need to have taken a database course. You do need to be willing to break your own code on purpose, many times.

---

## How to read this book

This book explains why a storage engine is built the way it is. It does not replace the Rust book, the CMU 15-445 lectures or *Database Internals*; it sits beside them and gives you the mental models that make those sources easier to read.

Each chapter starts with a question. Try to answer it yourself before reading on, even badly. Then read the chapter, run the small sketches if you like, and answer the "Check your understanding" questions at the end. If you cannot answer one, reread that section before you write the code it supports.

The chapters follow the engine from the bottom up: the disk, then Rust, then pages, the buffer pool, the B+tree, the log, recovery, transactions, SQL and testing. Chapter 11 steps back and shows how a senior engineer would run the whole project, and Chapter 12 maps every milestone to the chapters it needs. If you are short on time, read Chapters 1, 6, 7 and 10 first: they hold the ideas that make the engine trustworthy.

Where a figure depends on hardware, this book shows how to measure it instead of quoting one. That is the January habit: measure, do not assume.

Code sketches are in Rust. They are shortened to show the idea; they are not complete programs, and they leave out error cases that your real code must handle.

---

## Chapter 1. What does "saved" actually mean?

**The question:** your program calls `write()`, the call returns success, and a second later the power goes out. Is the data on disk?

Usually, no. To see why, follow one write down the stack.

```
your program      write(fd, buf)            returns in microseconds
     |
OS page cache     data copied into RAM      "dirty" in the kernel
     |            (flushed later, maybe seconds later)
file system       decides where blocks go, updates its own metadata
     |
device            has its own volatile write cache on many drives
     |
flash or platter  the only place that survives power loss
```

`write()` only promises that the data reached the kernel. The kernel will write it to the device eventually, on its own schedule. If the machine loses power before then, the write is gone, even though your program saw success. If only your *process* crashes (a panic, a `kill -9`), the data is safe, because the kernel still holds it. These are two different failure models, and a storage engine has to say which one it survives.

- **Process crash:** the program dies, the OS keeps running. Data in the page cache survives.
- **Power loss or kernel crash:** everything in RAM is lost, including the page cache and, on some drives, the device's own cache.

To survive the second, you call `fsync()` (in Rust, `File::sync_all()`) or `fdatasync()` (`File::sync_data()`). These ask the kernel to push the file's dirty data to the device and to tell the device to make it durable. Only when `fsync` returns can you tell a user "your commit is saved".

### Three surprises about fsync

**1. It is slow, and how slow depends on your hardware.** An `fsync` waits for the device. On a laptop NVMe drive it may take tens of microseconds to several milliseconds; on drives with power-loss protection it can be much faster, and on a network disk much slower. Do not trust any figure, including one in a blog post. Measure it: write a tiny Rust program that appends 4 KiB and calls `sync_data()` in a loop 10,000 times, and record p50 and p99 with the percentile code you wrote in January. That one number will shape your whole design, because it caps how many separate commits per second you can make.

**2. Creating a file is not durable until you sync the directory.** A file's name lives in its directory. If you create `wal.log`, write to it and fsync it, then crash, the file's data may be on disk but its directory entry may not be, so the file is missing on restart. The fix is to open the directory and fsync it too after creating, renaming or deleting files. The OSDI 2014 paper *All File Systems Are Not Created Equal* studied real applications and found many crash bugs of exactly this kind, in software written by careful people.

**3. A failed fsync may not be retryable.** In 2018 PostgreSQL developers found that on Linux, if `fsync` reports an I/O error, the kernel may drop the dirty pages, and a second `fsync` can then return success even though the data never reached disk. PostgreSQL's response was to treat an fsync failure as fatal and recover from its log. Your engine should do the same: if `sync_data()` returns an error, stop and recover, do not retry and carry on.

### Torn writes

Even a single write is not necessarily atomic. If you write a 4 KiB page and the power fails mid-way, you may get the first half new and the second half old. Many devices only promise atomicity at the sector level, and a sector can be as small as 512 bytes. This is called a **torn write**.

You cannot prevent torn writes, but you can *detect* them. Put a checksum (for example CRC32) in every page and every log record. On read, recompute it. If it does not match, you know the page is torn and you must repair it from the log. This is why checksums appear in milestone 1, long before recovery: they are how recovery knows what to fix.

### The engine's promise

Write the promise down before you write code. For this project it is:

> When `commit()` returns `Ok`, the transaction's writes survive any later process crash or power loss. When it returns `Err` or never returns, either all of the transaction's writes survive or none do.

Every design choice in the next nine chapters exists to keep that sentence true.

### Check your understanding

1. Your program writes a record, calls `write()`, then is killed with `kill -9`. Is the record on disk after a reboot? What if the machine lost power instead?
2. Why must you fsync a directory after creating a file in it?
3. How would you measure the cost of one `fsync` on your laptop, and why report p99 and not only the mean?
4. A page fails its checksum on read. What are the two possible causes, and which one should your engine expect after a crash?

---

## Chapter 2. The Rust you need, and why Rust fits

**The question:** in C++ (January), you managed memory yourself and the compiler trusted you. Rust refuses to compile some code that looks fine. Why is that a good trade for a storage engine?

A storage engine is full of things that must be released exactly once: pins, locks, file handles. In C++ a forgotten release is a leak and a double release is corruption. Rust turns most of these mistakes into compile errors.

You need four ideas. The Rust book covers each in depth (chapters 4, 9, 10 and 15 especially); here is the intuition.

### Ownership: every value has one owner

```rust
let page = vec![0u8; 4096];   // `page` owns the buffer
let p2 = page;                // ownership moves to `p2`
// println!("{}", page.len()); // compile error: `page` was moved
```

When the owner goes out of scope, the value is dropped. A move transfers ownership and the old name becomes unusable, so exactly one place is responsible for cleaning up.

### Borrowing: many readers or one writer

You can lend a value without giving it away. `&T` is a shared borrow (read-only, as many as you like). `&mut T` is an exclusive borrow (read-write, only one at a time, and no shared borrows alive while it exists).

```rust
fn checksum(page: &[u8]) -> u32 { crc32fast::hash(page) }
fn zero(page: &mut [u8]) { page.fill(0); }

let mut buf = vec![0u8; 4096];
let c = checksum(&buf);   // shared borrow ends here
zero(&mut buf);           // fine: no other borrow is alive
```

"Many readers or one writer" is exactly the rule a buffer pool enforces with a read-write latch on each page. Rust checks it for ordinary references at compile time; for data shared across threads you use `RwLock<T>` or `Mutex<T>`, which enforce the same rule at run time.

### Lifetimes: a borrow cannot outlive what it borrows

A lifetime is the compiler's name for "how long this borrow is valid". Most of the time it is inferred. You meet lifetimes explicitly when a struct holds a borrow:

```rust
struct PageGuard<'a> {
    pool: &'a BufferPool,   // the guard cannot outlive the pool
    frame: usize,
}

impl Drop for PageGuard<'_> {
    fn drop(&mut self) { self.pool.unpin(self.frame); }
}
```

This tiny pattern solves a classic buffer-pool bug. Whoever fetches a page gets a `PageGuard`. When the guard goes out of scope, for any reason, including an early `return` or an error, `drop` unpins the page. Forgetting to unpin becomes very hard, though not impossible: safe Rust can still skip `drop` with `std::mem::forget(guard)`, or by storing guards in an `Rc` cycle, so the pool's tests should still check that every pin count returns to zero. The `'a` does make it impossible to keep a guard after the pool is gone. This is called RAII (resource acquisition is initialisation), and you saw a version of it in C++ in January; Rust makes it the default.

### Errors are values

Rust has no exceptions for ordinary failures. A function that can fail returns `Result<T, E>`. The `?` operator returns early with the error if there is one.

```rust
#[derive(Debug)]
enum Error {
    Io(std::io::Error),
    Corrupt { page: u64 },
    Conflict,          // a write-write conflict; the caller should retry
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self { Error::Io(e) }
}

fn read_page(f: &File, id: u64, buf: &mut [u8]) -> Result<(), Error> {
    f.read_exact_at(buf, id * 4096)?;          // io::Error becomes Error::Io
    if !checksum_ok(buf) { return Err(Error::Corrupt { page: id }); }
    Ok(())
}
```

In a storage engine, error handling *is* the product: every `?` leaves the disk in some state, and because errors appear in every signature you can audit them. Reserve `panic!` and `unwrap()` for broken invariants (bugs in your code), never for "the disk said no". The `thiserror` crate can generate the `From` impls later.

### The one Rust habit that saves you weeks

Beginners often try to build a B+tree with nodes that point to each other through references or `Rc<RefCell<Node>>`, and the borrow checker fights them at every step. Do not do that. On disk, nodes refer to each other by **page id**, a plain `u64`. Do the same in memory: a node stores child page ids, and you ask the buffer pool for a page when you need it. This removes almost every lifetime problem and matches how real engines work. It is a good example of a general rule: when the borrow checker fights you, it is often pointing at a design that would also be fragile in C++.

In week one, do Rustlings and Rust book chapters 1 to 10, then 13, 15 and 16, and learn the rest as the compiler asks.

### Check your understanding

1. Why does moving a `Vec` into a function make the original variable unusable, and what problem does that prevent?
2. Explain in one sentence why `PageGuard` with a `Drop` impl makes leaking a pin very hard, and name one way safe Rust can still leak it.
3. When should a storage engine return `Err` and when should it `panic!`?
4. Why is a page id better than a reference for linking B+tree nodes?

---

## Chapter 3. Why everything is a page

**The question:** why not just store each record as a line in a text file and rewrite the file when something changes?

Because rewriting is proportional to the size of the file, and finding a record means reading from the start. With a million records, both are hopeless. Instead, engines cut the file into fixed-size **pages** and do all I/O in whole pages.

```
data.db
+--------+--------+--------+--------+--------+----
| page 0 | page 1 | page 2 | page 3 | page 4 | ...
+--------+--------+--------+--------+--------+----
  4 KiB    offset = page_id * 4096
```

Fixed-size pages give three things at once:

- **Addressing.** Page *n* starts at byte `n * 4096`. A page id is all you need to find it.
- **A unit of caching.** The buffer pool (Chapter 4) holds pages, not records.
- **A unit of logging and checksumming.** Each page carries its own checksum and its own log sequence number (Chapter 6).

Why 4 KiB? It matches the usual memory page size and a common file-system block size. SQLite's default page size is 4096 bytes, and many engines use 4 to 16 KiB. Bigger pages mean fewer levels in a tree but more bytes written per small change. Make the size a constant so you can measure the trade-off later.

### Inside a page: the slotted layout

Records have different lengths. How do you pack them into a page and still find record *k* quickly? The standard answer is the **slotted page**:

```
+-----------------------------------------------------------+
| header: checksum | page_lsn | type | n_slots | free_end   |
+-----------------------------------------------------------+
| slot 0 | slot 1 | slot 2 | ...   -> grows right            |
|                                                           |
|                 free space                                |
|                                                           |
|             <- grows left   | rec 2 | rec 1 | rec 0       |
+-----------------------------------------------------------+
```

The slot array grows from the front; each slot is a small (offset, length) pair. The records grow from the back. The page is full when the two meet. To find record *k*, read slot *k* and jump to its offset. To keep records sorted (which a B+tree needs), you keep the **slots** sorted and leave the record bytes wherever they are; inserting in the middle shifts a few 4-byte slots, not whole records.

A worked example. Suppose a header of 24 bytes and slots of 4 bytes, storing records of 16-byte keys and 16-byte values with a 4-byte length prefix (36 bytes). Each record costs 36 + 4 = 40 bytes, so a page holds (4096 - 24) / 40 = 101 records, rounded down. That number, the **fan-out** of a leaf, comes back in Chapter 5.

### Encoding: be explicit about bytes

Never write a Rust struct straight to disk by casting it to bytes. The layout, padding and endianness of Rust structs are not guaranteed unless you ask, and you would need `unsafe`. Instead, write small functions that put each field at a known offset in little-endian order:

```rust
fn put_u64(buf: &mut [u8], off: usize, v: u64) {
    buf[off..off + 8].copy_from_slice(&v.to_le_bytes());
}
fn get_u64(buf: &[u8], off: usize) -> u64 {
    u64::from_le_bytes(buf[off..off + 8].try_into().unwrap())
}
```

This is boring, safe and easy to fuzz (Chapter 10); after a crash the decoder *will* see garbage.

### Checksums

Compute the checksum over the whole page with the checksum field itself set to zero, and store it in the header. On every read, verify it. A mismatch means a torn or corrupted page. In milestone 1 a mismatch is simply an error; from milestone 3 on, recovery repairs it from the log.

### The free list

Reuse freed pages through a list of free page ids that starts in page 0 (the **header page**, which also stores the root page id and the page size). SQLite's file-format document describes a real one.

### Check your understanding

1. With 8 KiB pages and the same record format, how many records fit in a leaf?
2. Why do slotted pages keep slots sorted rather than records?
3. Why is casting a Rust struct to bytes a bad on-disk format?
4. What should page 0 contain, and why must it be updated carefully?

---

## Chapter 4. The buffer pool: a cache you control

**The question:** the operating system already caches file pages in RAM. Why do databases build their own cache?

Because the database knows things the OS does not: which pages it will need, which are being modified, and which must *not* reach disk yet because their log records are not durable (Chapter 6). The OS may write any dirty page whenever it likes, which would break the write-ahead rule. So engines keep a **buffer pool**: a fixed array of page-sized frames in memory that the engine manages itself. (Some engines, such as LMDB, use `mmap` and lean on the OS instead; that is a real design choice with real trade-offs, and worth reading about once yours works.)

```
           page table (page_id -> frame)
                 |
   +-------+-------+-------+-------+
   | frame | frame | frame | frame |    N frames, each 4 KiB
   |  p7   |  p2   |  --   |  p19  |
   | pin=1 | pin=0 |       | pin=0 |
   | dirty | clean |       | dirty |
   +-------+-------+-------+-------+
```

Each frame has:

- the **page id** it currently holds,
- a **pin count**: how many callers are using it right now. A pinned page must never be evicted.
- a **dirty bit**: whether it has changed since it was read. A dirty page must be written back before its frame is reused.
- a **reference bit** for the eviction policy.

### Fetching a page

1. Look up the page id in the page table. If found (a **hit**), increment the pin count and return a guard.
2. On a **miss**, choose a victim frame with pin count zero. If none exists, return an error: every frame is in use.
3. If the victim is dirty, write it back first (after making sure the log is durable up to its page LSN; Chapter 6).
4. Read the new page into the frame, verify its checksum, update the page table, pin it and return a guard.

### Choosing a victim: clock

LRU (least recently used) is the obvious policy, but keeping a perfectly ordered list costs a lock and pointer updates on every access. **Clock** approximates it cheaply. Imagine the frames in a circle with a hand pointing at one:

```
     hand
       v
  [p7 r=1] -> [p2 r=0] -> [-- ] -> [p19 r=1] -> back to p7
```

On each access, set the frame's reference bit to 1. To find a victim, move the hand: if the frame is pinned, skip it; if its bit is 1, clear it to 0 and move on (a "second chance"); if its bit is 0 and it is unpinned, evict it. A frame that was used recently survives one sweep. CMU 15-445's BusTub project also has you build a buffer pool, but its replacement policy changes between semesters (recent ones have used LRU-K rather than clock); its lectures compare clock, LRU and LRU-K and are worth reading alongside.

### Worked example: is the pool big enough?

Suppose 1 million keys in a B+tree with about 100 entries per leaf (Chapter 3). That is about 10,000 leaves, plus about 100 internal pages above them, roughly 40 MB of pages. A pool of 16,384 frames (64 MB) holds everything, so after warm-up every read is a hit. A pool of 1,024 frames (4 MB) holds the internal nodes and a tenth of the leaves, so random point reads will mostly miss once per lookup. Benchmark both sizes: the gap between them is the cost of I/O on your machine, and the hit rate is a number you must report.

### Concurrency, kept simple

The page table and the clock hand are shared, so guard them with a `Mutex`. Each frame's bytes get their own `RwLock`, so many readers or one writer can use a page. For this project, put one read-write latch on the whole B+tree: many threads may hold it for reading, but only **one thread at a time holds the tree's write latch**, and only for the duration of a single insert or delete, never for a whole transaction. Many transactions are still open at once and interleave their writes, which is why write-write conflicts (Chapter 8) and group commit (Chapter 6) both matter. Full concurrent B+tree latching (latch crabbing, or the Lehman-Yao B-link tree that PostgreSQL uses) is a fine stretch goal, but it is a month of work on its own.

### Check your understanding

1. Give two reasons why a database cannot simply rely on the OS page cache.
2. What goes wrong if the buffer pool evicts a page whose pin count is 2?
3. Trace the clock algorithm for three accesses and one eviction on four frames.
4. Your benchmark shows a 99 percent hit rate and still slow reads. What would you check next?

---

## Chapter 5. B+trees, and when an LSM tree wins

**The question:** a binary search tree finds a key in about log2(n) steps. With a million keys that is 20 steps. Why do databases use trees with hundreds of children per node instead?

Because each step in a tree on disk may cost one page read, and page reads are thousands of times slower than comparisons in memory. Twenty page reads per lookup is far too many. The fix is to make each node a whole page and pack as many keys into it as possible. If each node has about 100 to 150 children, a million keys fit in a tree only three levels deep.

### The shape

```
                    [ 40 | 80 ]                 internal (root)
                   /     |     \
       [10|20|30]    [50|60|70]   [90|...]      internal
        /  |  |  \
   [1..9][10..19][20..29][30..39] -> ... ->     leaves, linked left to right
```

- **Internal nodes** hold separator keys and child page ids. They route the search.
- **Leaf nodes** hold the actual key-value pairs, sorted, and a pointer to the next leaf.
- All leaves are at the same depth. That is the **balance invariant**.

The "+" means values live only in leaves and leaves are chained, so a range scan finds the first key and walks right.

### Worked example: height

Take the leaf from Chapter 3: about 100 entries per 4 KiB page. An internal entry is a 16-byte key plus an 8-byte page id plus a 4-byte slot, 28 bytes, so about 145 children per internal node.

- 1 million keys / 100 per leaf = 10,000 leaves.
- 10,000 leaves / 145 = 69 internal nodes on the next level.
- 69 < 145, so one root above them.

Height 3. A point lookup touches three pages. The root and the 69 internal nodes are about 280 KB and are always in the buffer pool, so a lookup costs at most one disk read, for the leaf. That is why B+trees have dominated for fifty years; Comer's 1979 survey *The Ubiquitous B-Tree* is already titled that way.

### Insert and split

To insert, search down to the correct leaf and add the key in sorted position. If the leaf is full, **split** it:

```
before:  leaf A [10 20 30 40 50]  (full)      insert 35
after:   leaf A [10 20 30]   leaf B [35 40 50]
         push separator 35 up into the parent
```

If the parent is now full, split it too and push a separator up again. If the root splits, make a new root with two children: the tree grows taller only at the top, which is how it stays balanced.

Write the invariants down as a function, `check_tree()`, that you can call in tests:

1. Keys in every node are sorted.
2. Every key in a child subtree lies between the separators around it in the parent.
3. All leaves are at the same depth.
4. Following the leaf chain visits every key exactly once, in order.
5. Every page id in the tree is allocated, and no page appears twice.

Call `check_tree()` after every operation in your property tests (Chapter 10). Splits are where off-by-one bugs live, and this catches them on the first bad step instead of a thousand steps later.

### Delete

Removing a key from a leaf is easy; the hard part is underfull leaves, which textbooks merge with a sibling. For the MVP, delete without merging and free empty leaves; do merges as a stretch goal, and record the space cost in your design doc.

### The other family: LSM trees

A B+tree updates pages **in place**: a random insert dirties a random leaf. An **LSM tree** (log-structured merge tree), the design behind LevelDB and RocksDB, never updates in place:

```
writes -> memtable (sorted, in memory) -- full --> flush to an immutable sorted file (SSTable)
                                                   L0: [sst][sst][sst]
                                                   L1: [sst ........ sst]   compaction merges
                                                   L2: [sst ..................... sst]
```

Writes go to the log and an in-memory sorted table. When it fills, it is written out as a sorted file. Background **compaction** merges files into larger, non-overlapping levels. Reads check the memtable and then each level, using Bloom filters to skip files that cannot hold the key.

The trade-off is usually described with three kinds of **amplification**:

- **Write amplification:** bytes written to disk per byte the user wrote. LSMs rewrite data during compaction; B+trees rewrite a whole page for a small change.
- **Read amplification:** how many places a read must look. A B+tree looks in one leaf; an LSM may check several levels.
- **Space amplification:** disk used per byte of live data. Both waste some, in different ways.

You cannot minimise all three at once. LSMs tend to win on write-heavy workloads and on compression; B+trees tend to win on read latency and predictable performance. The RocksDB wiki and the *LSM-based Storage Techniques* survey explain the details, and Mini-LSM is a good guided Rust build if you take the LSM stretch goal.

This project builds a B+tree first because it makes the buffer pool, page LSNs and ARIES-style recovery concrete. RocksDB is still one of your two baselines, so you will see the trade-off in your own numbers.

### Check your understanding

1. With 16 KiB pages and the same entry sizes, what is the height of a tree with 100 million keys?
2. Why does a B+tree only grow taller at the root?
3. Which invariant would a split that forgets to update the leaf chain break, and how would `check_tree()` notice?
4. For a workload of 95 percent random inserts, which kind of tree would you expect to write fewer bytes, and why?

---

## Chapter 6. The write-ahead log

**The question:** a single insert can split a leaf, update its parent and change the root id in page 0. That is four page writes. If the power fails after two of them, the tree is broken. How can a multi-page change be all-or-nothing when the disk can only write one sector atomically?

The answer is to write down what you are *about* to do, in an append-only file, make that durable, and only then touch the pages. If you crash midway, the log tells you how to finish the job or undo it. This is the **write-ahead log** (WAL).

### Log records

Each change becomes a log record:

```
+-----+--------+------+---------+-----------+----------------+-----+
| LSN | txn id | prev | type    | page id   | before / after | crc |
+-----+--------+------+---------+-----------+----------------+-----+
```

- **LSN** (log sequence number): a number that only grows. Using the byte offset in the log file as the LSN is simple and lets you seek straight to a record.
- **prev LSN**: the previous record of the same transaction, so you can walk a transaction's history backwards for undo.
- **type**: begin, update, commit, abort, checkpoint, and so on.
- **before and after images**: enough to redo the change and enough to undo it. They can be whole pages (simple, large) or a description of the change to one page, such as "insert key K into slot 3 of page 17" (smaller; ARIES calls this *physiological* logging: physical to a page, logical within it).
- **crc**: so recovery can find the end of a torn log tail.

### The two rules

**Rule 1, write-ahead:** a dirty page may be written to the data file only after every log record that changed it is durable. To enforce it, every page stores the LSN of the last record that changed it, the **pageLSN**. The log tracks **flushedLSN**, the highest LSN known to be on disk. Before the buffer pool writes a page back, it checks `pageLSN <= flushedLSN` and, if not, flushes the log first.

**Rule 2, commit:** a transaction is committed only when its commit record is durable. `commit()` appends the commit record, fsyncs the log up to it, and only then returns `Ok`.

Notice what is *not* required: the data pages do not have to reach disk at commit. They can stay dirty in the buffer pool for a long time. That is the point. Commit costs one sequential log append and one fsync, no matter how many pages the transaction touched.

### Steal and no-force

These two rules give the buffer pool freedom with names you will see in every database text:

- **Steal:** the pool *may* write a page dirtied by an uncommitted transaction (to free a frame). Recovery must therefore be able to **undo**.
- **No-force:** the pool does *not* have to write a transaction's pages at commit. Recovery must therefore be able to **redo**.

Steal and no-force give the best run-time performance and the most complex recovery. ARIES (Chapter 7) is the classic algorithm for exactly this combination.

### Group commit

If one fsync costs, say, 1 ms on your drive (measure it, Chapter 1), then one-at-a-time commits cap you at roughly 1,000 commits per second. But an fsync makes *everything* written before it durable. So if ten transactions are waiting to commit, one fsync can serve all ten. This is **group commit**:

```
t0: txn A appends commit record, waits
t1: txn B appends commit record, waits
t2: txn C appends commit record, waits
t3: log flusher: one fsync covering A, B and C, then wakes all three
```

Implement it with a flusher thread and a condition variable: committers append, then wait until `flushedLSN` passes their commit LSN. Plot commits per second against the number of committing threads; where the curve flattens tells you about your log code and your drive.

### What SQLite and RocksDB do

SQLite in WAL mode appends changed pages to a `-wal` file and copies them into the database at checkpoints. With `PRAGMA synchronous=FULL` the WAL is synced at every commit; with `NORMAL` it is synced only at checkpoints, which survives application crashes but can lose recent commits on power loss. RocksDB writes every batch to its WAL, but by default does not fsync per write; you must set `sync = true` in the write options to get per-commit durability. These defaults are why your benchmarks must state the durability setting of every engine. Comparing your fsync-per-commit engine to an unsynced RocksDB is not a fair fight, in either direction.

### Check your understanding

1. Why is it safe for data pages to stay dirty after commit?
2. A page has pageLSN 900 and flushedLSN is 850. What must happen before the page is written?
3. With a 2 ms fsync and no group commit, what is the maximum number of commits per second? How does group commit change it?
4. Why must a log record carry a checksum, even though the log is append-only?

---

## Chapter 7. Recovery: replaying history (the ARIES ideas)

**The question:** the machine restarts. The data file has some pages from before the crash, some from after, maybe one torn page. The log holds records for committed transactions, some uncommitted ones and maybe a torn last record. How do you get back to a state that contains exactly the committed transactions?

ARIES, published by Mohan and colleagues at IBM in 1992, answers this with three passes and one principle: **repeat history, then roll back the losers**. You do not need the whole paper to build a correct engine for this project, but its ideas are the vocabulary of every database recovery discussion.

### Pass 0: find the end of the log

Read records forward from the start (or from the last checkpoint) and verify each checksum. The first bad or incomplete record marks the end of the log; everything after it is a torn tail from the crash. Truncate it. Nothing after it was ever acknowledged, because a commit returns only after its fsync completes.

### Pass 1: analysis

Scan forward from the last checkpoint and rebuild two tables:

- the **transaction table**: which transactions were active, and the last LSN of each;
- the **dirty page table**: which pages might have changes not on disk, and for each the **recLSN**, the first log record that might have dirtied it.

A transaction with a commit record is a **winner**. One without is a **loser**.

### Pass 2: redo, for everything

Start at the smallest recLSN in the dirty page table and scan forward. For every update record, read the page and compare:

```
if page.pageLSN < record.LSN:
    apply the change; page.pageLSN = record.LSN
else:
    skip: the page already has it
```

Note that redo replays **losers too**. That sounds wrong, but it is what makes the algorithm simple: after redo, every page is exactly as it was at the moment of the crash, including half-done work. Now the database is in a known state.

The pageLSN check is what makes redo **idempotent**: if you crash during recovery and run it again, already-applied changes are skipped.

Torn pages fail their checksum, and a small change record cannot be applied to garbage. Redo for a page starts at its recLSN, so the record found there must be a **full page image** that rebuilds the page from scratch. When to log images depends on your checkpoint. PostgreSQL logs the whole page on its first change after each checkpoint ("full page writes"), which is safe there because a PostgreSQL checkpoint writes every dirty page before it completes. With the fuzzy checkpoint described below, which flushes nothing, that rule is unsafe:

```
LSN 20   first change to page 7 since the last checkpoint: full image logged
(later)  page 7 written back; it is clean again
LSN 90   page 7 changed (not the first change since that checkpoint): small record
LSN 100  fuzzy checkpoint records page 7 with recLSN 90
(later)  page 7 written back, torn by a crash
```

Redo for page 7 starts at LSN 90, a small record, applied to a torn page. Pick one fix and write it in your design doc: log a full image every time a page goes from **clean to dirty** (then the record at every recLSN is an image), or make each checkpoint flush all dirty pages before it completes and log an image on the first change after it. (MySQL's InnoDB solves the same problem differently, with a doublewrite buffer.)

### Pass 3: undo, for losers

Walk each loser backwards through its prev-LSN chain and reverse each change. For every change you undo, write a **compensation log record** (CLR) to the log, pointing to the next record still to undo. If you crash during undo, the next recovery redoes the CLRs and continues where it stopped, never undoing the same change twice.

### Checkpoints

Without checkpoints, recovery would start from the beginning of time. A checkpoint writes the current transaction table and dirty page table to the log, so analysis can start there. A *fuzzy* checkpoint does this without stopping the world: it does not need to flush dirty pages at that moment, which is why recLSN matters. After a checkpoint, log before the smallest recLSN and the oldest active transaction's first LSN can be deleted.

### A worked example

```
LSN 10  T1 begin
LSN 20  T1 update page 5   (insert k=7)
LSN 30  T2 begin
LSN 40  T2 update page 9   (insert k=42)
LSN 50  T1 commit          <- fsync; T1 acknowledged
LSN 60  T2 update page 5   (insert k=8)
        --- crash ---
disk: page 5 has pageLSN 20 (written by eviction), page 9 has pageLSN 0
```

Analysis: T1 is a winner, T2 is a loser. Dirty pages: 5 (recLSN 20), 9 (recLSN 40).
Redo from LSN 20: page 5 has pageLSN 20, skip LSN 20. Page 9 has 0 < 40, apply k=42. Page 5 has 20 < 60, apply k=8.
Undo T2: reverse LSN 60 (remove k=8 from page 5, write CLR), reverse LSN 40 (remove k=42 from page 9, write CLR), write T2 abort.
Result: k=7 present, k=8 and k=42 absent. Exactly the committed state.

### Simplifications that are allowed here

Logical undo of B+tree changes after a split is hard (the key may have moved to another page). Two honest simplifications for this project:

- Make structure changes (splits) **redo-only** system actions: once a split is logged and applied, it is never undone, even if the transaction aborts. ARIES calls these nested top actions; the tree stays valid, it just keeps the split.
- Because MVCC (Chapter 8) never overwrites a committed version, undoing a loser can mean deleting the versions it wrote, or recording its version number in an aborted set that `is_visible` consults, which is much simpler than reversing byte edits.

### Check your understanding

1. Why does redo replay loser transactions as well as winners?
2. What makes redo idempotent, and why does that matter?
3. Why are CLRs needed? What happens without them if the system crashes during undo?
4. In the example, what changes if page 5 had been written to disk after LSN 60 instead?

---

## Chapter 8. Isolation and MVCC

**The question:** two transactions run at the same time. One moves 100 from account A to account B; the other sums all balances. If the reader sees A after the debit but B before the credit, it reports 100 too little. How do you stop that without making every reader wait for every writer?

### What can go wrong

Isolation is about which interleavings a transaction may observe. The classic anomalies:

- **Dirty read:** reading another transaction's uncommitted write, which may later be rolled back.
- **Non-repeatable read:** reading the same key twice and getting different committed values.
- **Lost update:** two transactions read x = 10, both write x + 1, and the result is 11 instead of 12.
- **Write skew:** two transactions each read a set of keys, make disjoint writes based on what they read, and together break a rule that each alone respected.

The SQL standard defines isolation levels by which anomalies they forbid. Berenson and colleagues showed in 1995, in *A Critique of ANSI SQL Isolation Levels*, that those definitions are ambiguous, and in the same paper they defined **snapshot isolation**, which is what you will build.

### Snapshot isolation in one picture

Every transaction reads from a **snapshot**: the database as of the moment it began. It sees all transactions that committed before it started and none that committed after. Writers do not overwrite data; they add new **versions**.

Readers never block writers and writers never block readers. That is why PostgreSQL, CockroachDB, TiKV and many others use MVCC (multi-version concurrency control).

### Which number tags a version?

A tempting design tags each version with its writer's **commit** timestamp. It does not work in this engine. A transaction writes its versions into B+tree pages as it runs; those changes are logged, and the pages may even be evicted (steal, Chapter 6), long before the transaction commits. At write time the commit timestamp does not exist yet, so it cannot be part of the key.

So do what toyDB does. Keep a global counter. At `begin`, a transaction takes the next number as its **version** `v`, and records the **active set** `A`: the versions of all transactions still running at that moment. (Log the begin with its active set, so recovery can rebuild it, and restart the counter above any version in the log.) Every version the transaction writes is tagged with `v`. Committing does not touch the data at all: it logs a commit record and removes `v` from the active set.

A version written by transaction `w` is visible to transaction `T` (version `v`, active set `A`) if:

```
w == v                                  T's own write
or  w < v  and  w not in A  and  w not aborted
```

Write this rule as one function, `is_visible(version, txn)`, and test it exhaustively on small cases: most MVCC bugs are wrong visibility checks.

```
key "A":  v5 = 300 (committed)   v9 = 200 (committed)   v12 = 150 (T12, still running)

T10 began while T9 was running, A = {9}:   v9 not visible, v12 > 10   -> sees 300
T13 began after T9 committed,   A = {12}:  v12 not visible            -> sees 200
T12 sees its own write                                                 -> sees 150
```

### Encoding versions in a B+tree

Store each version under one B+tree key:

```
B+tree key = encode(user_key) || !version   (bitwise NOT, big-endian, so newer versions sort first)
```

The `encode` step matters. Plain concatenation is wrong when keys have different lengths: the bytes of the version get compared against the next key's bytes. In a test, `"ab"` followed by version 1 sorted **after** `"abc"` followed by version 1, so one key's versions end up mixed with another key's, and a seek for `"ab"` can land in `"abc"`. The encoding must be **order-preserving** (if `a < b` then `encode(a) < encode(b)`) and **self-terminating** (you can tell where the user key ends). A standard trick, close to the one toyDB uses, escapes zero bytes and adds a terminator:

```rust
fn encode_versioned(user_key: &[u8], version: u64) -> Vec<u8> {
    let mut out = Vec::with_capacity(user_key.len() + 10);
    for &b in user_key {
        if b == 0x00 { out.extend_from_slice(&[0x00, 0xFF]); } else { out.push(b); }
    }
    out.extend_from_slice(&[0x00, 0x00]);             // terminator sorts below any byte
    out.extend_from_slice(&(!version).to_be_bytes()); // newest first
    out
}
```

Property-test it against the order you want: user key ascending, then version descending.

To read `user_key` in transaction `T`, seek to `encode(user_key) || !v`, which is the newest version at or below `v`. **Do not stop there.** That version may belong to a transaction in `A`, or to one that aborted. Walk forward through older versions of the same key until `is_visible` returns true, or the key changes (not found). A deletion is written as a **tombstone** version; if the first visible version is a tombstone, the key does not exist for `T`.

### Write-write conflicts

Snapshot isolation forbids lost updates with one rule: two concurrent transactions may not both write the same key. Check it when `T` writes key `k`: look at the newest version of `k`. If it exists, is not `T`'s own, and is **not visible** to `T`, abort `T` with `Error::Conflict`; the caller retries.

"Not visible" covers both kinds of concurrent writer. One kind began after `T`, so its version is greater than `v`. The other was **already running when `T` began**, so its version is smaller than `v` but in `A`, whether it has committed since or not. A check that only looks for "versions newer than my snapshot" misses that second kind and lets lost updates through. Checking at write time aborts as early as possible (toyDB does this); the textbook variant, first-committer-wins, checks at commit instead. Either is fine if you document which.

### What SI still allows: write skew and a read-only anomaly

Two doctors are on call; the rule is that at least one must stay on call. Each transaction checks "is the other one on call?", sees yes in its snapshot, and takes itself off call. They write *different* keys, so no write-write conflict is detected, and both commit. Now nobody is on call. This is **write skew**.

A subtler case, described by Fekete, O'Neil and O'Neil in 2004, involves a transaction that only reads. A customer has checking `x = 0` and savings `y = 0`; a withdrawal that would leave `x + y` negative is charged an extra 1 as a penalty.

```
T2 begins, reads x = 0, y = 0
T1 begins, deposits 20: y = 20, commits
T3 begins, reads x = 0, y = 20, commits          (read-only: shows the customer a balance of 20)
T2 withdraws 10; its snapshot says x + y = 0, so x = 0 - 10 - 1 = -11, commits
```

Without T3 this is fine: it is the same as T2 then T1. But T3 saw T1's deposit and not T2's withdrawal, so T1 came before T3 and T3 before T2; and T2 did not see the deposit, so T2 came before T1. No serial order fits all three: the customer was shown a balance of 20 and then charged a penalty as if the deposit had not happened.

Snapshot isolation is therefore **not serializable**. Serializable snapshot isolation (Cahill and colleagues, 2008; in PostgreSQL since version 9.1) adds tracking of read-write dependencies to catch both cases. For this project: build SI, write tests that demonstrate write skew and the read-only anomaly on purpose, and document them. Showing that you know your engine's exact guarantee is worth more than claiming a stronger one.

### Garbage collection

Old versions pile up. A version can be removed when a newer committed version exists and no active transaction's snapshot is old enough to need it. Track a **low watermark**: the smallest version that is either a running transaction or in the active set of one. Every committed version below it is visible to every current and future transaction, so for each key only the newest committed version below the watermark is still needed; delete the older ones periodically. (The smallest running version alone is not enough: a transaction that began while T3 was running still cannot see T3's writes, even after T3 commits.) Measure the space before and after: that is part of your space amplification.

### Check your understanding

1. Which anomalies does snapshot isolation prevent, and which two does it allow?
2. Why can a reader not simply take the first version at or below its own version number? Give an example where it must keep walking.
3. Why must the user key be encoded so that it is self-terminating? Show what goes wrong with plain concatenation.
4. T5 began while T3 was running. T3 writes key k and commits; then T5 writes k. Which rule aborts T5, and what would happen with a check that only looks at versions newer than 5?
5. Write the two-doctors example as a test against your engine. What should it observe?
6. Why can a long-running read transaction make the database grow?

---

## Chapter 9. A tiny SQL front end

**The question:** what is the smallest SQL layer that turns a key-value engine into something that feels like a database, without building a query optimiser?

A table is just a key range. Store each row under the key `table_id || primary_key` and encode the other columns in the value. The catalog (table names and schemas) is itself a table, stored under a reserved prefix, so it is transactional and crash-safe for free.

The pipeline has three stages:

```
"SELECT name FROM users WHERE id = 7"
   | lexer        -> [SELECT] [IDENT name] [FROM] [IDENT users] [WHERE] [IDENT id] [=] [INT 7]
   | parser       -> Select { table: "users", cols: ["name"], filter: Eq("id", 7) }
   | executor     -> txn.get(users_id || 7) -> decode row -> project "name"
```

**Lexer.** Turn text into tokens. A hand-written loop over characters is under two hundred lines.

**Parser.** Recursive descent: one function per grammar rule, each returning a Rust `enum` node or an error. Rust's enums and `match` make this pleasant:

```rust
enum Stmt {
    CreateTable { name: String, cols: Vec<(String, Type)>, pk: String },
    Insert { table: String, values: Vec<Value> },
    Select { table: String, cols: Vec<String>, filter: Option<Filter> },
    Update { table: String, set: Vec<(String, Value)>, filter: Filter },
    Delete { table: String, filter: Filter },
}
```

**Executor.** For each statement, a direct translation to engine calls: an equality filter on the primary key becomes `get`, a range filter becomes `scan`, and anything else becomes a full table scan with a filter applied row by row. That is the whole "planner". Each statement runs in its own transaction unless the user wraps several in `BEGIN` and `COMMIT`.

Keep this layer small: it exists to give you a realistic workload and a REPL for your demo. Joins, secondary indexes and an optimiser are out of scope. Do two things well even at this size: **errors** (a syntax error says where, never panics) and **fuzzing the parser** (Chapter 10).

### Check your understanding

1. Why store the catalog in the engine itself rather than in a separate file?
2. What engine call does `SELECT * FROM t WHERE id BETWEEN 10 AND 20` become?
3. Why is a recursive-descent parser a good fit for a small grammar?

---

## Chapter 10. Testing invariants: models, crashes and fuzzing

**The question:** your engine passes fifty hand-written tests. How confident should you be that it never loses a committed write?

Not very. Hand-written tests check the cases you thought of; storage bugs live in the others. SQLite is tested with crash simulation, I/O error injection, fuzzing and full branch coverage (see *How SQLite Is Tested*). You will build four smaller layers.

### Layer 1: model-based property tests

Keep a trivially correct **model**: a `BTreeMap<Vec<u8>, Vec<u8>>` from the standard library. Generate a random sequence of operations, apply each to both your engine and the model, and compare every result. After each step, call `check_tree()`.

```rust
proptest! {
    #[test]
    fn engine_matches_model(ops in vec(any_op(), 1..500)) {
        let (mut db, mut model) = (TestDb::new(), BTreeMap::new());
        for op in ops {
            prop_assert_eq!(db.apply(&op), model.apply(&op));
            db.check_tree()?;
        }
    }
}
```

When a case fails, proptest **shrinks** it: it removes and simplifies operations until it finds a small sequence that still fails, often three or four steps. That is the idea from the QuickCheck paper, and it turns a mysterious failure into a readable bug report. Use small pages (for example 256 bytes) in tests so splits happen after a few inserts instead of a hundred.

### Layer 2: crash testing

Recovery is code that only runs after a crash, so you must cause crashes. Two complementary methods:

**Kill the process.** A harness starts the engine in a child process, runs random transactions, records which commits were acknowledged, and sends `SIGKILL` at a random moment. It restarts the engine, runs recovery and checks the invariants:

1. Every acknowledged commit is fully present.
2. No write from an aborted or unacknowledged transaction is visible, except that a transaction whose commit was in flight may appear either fully or not at all.
3. `check_tree()` passes.

This tests process crashes, but the page cache survives them, so it cannot test lost fsyncs.

**Simulate the disk.** Put all file access behind a trait (`trait Storage { fn read_at; fn write_at; fn sync; }`). In tests, use an in-memory implementation that remembers which writes have been synced. To "crash", throw away every unsynced write, or keep a random subset of them, or tear one page in half. This simulates power loss deterministically and runs thousands of times per minute. With a fixed random seed, every failure replays exactly. This is the same idea, deterministic simulation, that TigerBeetle and FoundationDB are known for, and you will use it at a bigger scale in June.

Your done-when criterion is 1,000 crash cycles with zero failures. Count both kinds of crash separately in your report.

### Layer 3: fuzzing

`cargo fuzz` (which needs nightly Rust) runs libFuzzer against a function that takes raw bytes. It mutates inputs and keeps those that reach new code paths. Good targets here:

- the page decoder: any 4 KiB of bytes must produce `Ok` or `Err(Corrupt)`, never a panic;
- the log record decoder, for the same reason;
- the SQL parser;
- a byte string interpreted as a sequence of operations against engine and model, the fuzzer's version of Layer 1.

Run each target for at least an hour. Keep the corpus and add every crash you find as a regression test.

### Layer 4: checking isolation from histories

Run concurrent transactions, log every read and write with the values seen, and check the history afterwards. A simple and strong check for snapshot isolation: give every write a unique value, so for each read you know exactly which write it saw, then verify that each transaction's reads match a single snapshot. Jepsen's Elle checker does this at scale; reading its README is enough for the idea. You will need this again in June.

### Check your understanding

1. Why does the model have to be much simpler than the engine?
2. Which bugs can the disk simulator find that `SIGKILL` cannot?
3. What does shrinking buy you, and why do small pages make it work better?
4. Why must a page decoder never panic on garbage input?

---

## Chapter 11. How a senior engineer approaches this project

**The question:** you could start typing a B+tree on day one. What would an experienced storage engineer do first, and why?

### Write a two-page design doc before code

It should state the promise from Chapter 1, the failure model (process crash and power loss; not disk failure, not malicious corruption), the page format, the log record format, the isolation level and its known anomalies, and every simplification (no merges, one tree-wide write latch, redo-only splits). Listing what you will *not* do is as important as what you will. When you change a decision, update the doc and say why.

### Decide the invariants and tests first

For each component, write the invariant and the test that checks it before the component exists: `check_tree()` for the B+tree, "pinned pages are never evicted" for the buffer pool, "acknowledged commits survive" for the log. Senior engineers trust a component when an adversarial test cannot break it, not when it looks right.

### Baselines from day one

Set up the SQLite and RocksDB benchmarks in week one, before your engine can do anything. It is cheap, it teaches you the workload, and it removes the temptation to pick favourable settings later. Pin the settings and write them in the report:

- SQLite: `journal_mode=WAL`, `synchronous=FULL`, the same page size, one table with an integer key.
- RocksDB: `sync = true` on every write, default options otherwise, then one tuned run.
- Same machine, same drive, same key and value sizes, same number of keys, same random seed.

Expect SQLite and RocksDB to beat you on most numbers. The goal is to explain every gap: "RocksDB is faster on random inserts because it turns them into sequential writes" is a strong result; an unexplained table is a weak one.

### Measure the January way

January taught you to warm up, repeat runs, report percentiles, and compare against a model of the hardware. The same applies here, with a different roofline: your ceiling for durable commits is set by fsync latency, and for random reads by I/O latency once the data no longer fits in the buffer pool. Measure both raw numbers first with tiny programs, then show how close your engine gets. Report p50 and p99, not only throughput: a checkpoint that stalls commits shows up only in the tail. Note the drive model, file system and kernel version, because they change the numbers.

### Expect these failure modes

Crashes during a checkpoint or during recovery itself; pin leaks on error paths that surface only under eviction pressure; visibility bugs that need three concurrent transactions; benchmarks that accidentally run on tmpfs, in a debug build or with sync off. Design tests to hit each on purpose.

### Know your trade-offs and say them out loud

Page size (fewer levels against more bytes per write), whole-page against physiological logging (simplicity against log volume), group-commit wait time (throughput against latency), SI against serializable (performance against write skew and the read-only anomaly), B+tree against LSM (read latency against write amplification). In an interview, being able to explain one of these with your own measured numbers is worth more than the whole engine.

### Keep June in mind

In June you will put this engine under Raft. The Raft log will decide the order of commands, and your engine will apply them as a state machine. Design for that now: keep the `Engine` trait small, make recovery deterministic, and make it possible to take a consistent snapshot of the whole database at a timestamp, which MVCC gives you almost for free.

### Check your understanding

1. Write the one-sentence durability promise and the failure model for your engine.
2. Why set up the baselines before your engine works?
3. Name three settings that can make a storage benchmark meaningless.

---

## Chapter 12. Milestones and the chapters they need

**M1. Rust ramp-up and page file (18 h).** Chapter 2 for Rust ownership, errors and RAII guards. Chapter 1 for fsync and torn writes. Chapter 3 for pages, slotted layout, encoding and checksums. Start the page-decoder fuzz target from Chapter 10 and measure raw fsync latency.

**M2. Buffer pool and B+tree (26 h).** Chapter 4 for frames, pins, dirty bits and clock. Chapter 5 for search, splits, range scans and `check_tree()`. Chapter 10, layer 1, for the BTreeMap model tests. Set up the SQLite and RocksDB baselines (Chapter 11).

**M3. Write-ahead log and recovery (24 h).** Chapter 6 for log records, the WAL rule, pageLSN and group commit. Chapter 7 for analysis, redo, undo, CLRs, checkpoints and full page images. Chapter 10, layer 2, for the disk simulator and kill tests, which should start the day recovery does.

**M4. MVCC transactions and tiny SQL (24 h).** Chapter 8 for begin versions and active sets, key encoding, visibility, write-write conflicts, write skew, the read-only anomaly and garbage collection. Chapter 9 for the lexer, parser and executor. Chapter 10, layers 3 and 4, for parser fuzzing and history checks.

**M5. Crash, fuzz and baseline benchmarks (18 h).** Chapter 10 to run all four layers at full length. Chapter 11 for the benchmark protocol, measurement and the write-up.

### Fitting the month

February 2027 has 28 days, exactly 4 weeks, and the project is 110 hours, so plan on about 27 to 28 hours a week. One plan that fits:

| Week | Hours | Work |
|---|---|---|
| 1 | 27 | Rust ramp-up and page file (18 h); start the buffer pool (9 h) |
| 2 | 27 | Finish the buffer pool and B+tree (17 h); start the log (10 h) |
| 3 | 28 | Finish the log and recovery (14 h); start MVCC (14 h) |
| 4 | 28 | Finish MVCC and tiny SQL (10 h); crash, fuzz and benchmarks (18 h) |

Long fuzz and crash runs need machine time, not your time: start them overnight from week 3 on, so the final hour-long runs are not squeezed into the last days. If Rust takes longer than week 1 allows, cut the SQL layer to INSERT and SELECT before you cut testing.

---

## Further reading

**From the Library**

- *The Rust Programming Language* ("the book") and *Rustlings*: the Rust for milestone 1.
- *CMU 15-445/645 Database Systems (BusTub projects)*: lectures on storage, buffer pools, B+trees, logging, recovery and concurrency control.
- *Database Internals: A Deep Dive into How Distributed Data Systems Work*: B-trees, LSM trees, buffer management and recovery in one book.
- *Architecture of a Database System*: how the parts of a real database fit together.
- *The Ubiquitous B-Tree*: the classic survey.
- *Write-Ahead Logging (SQLite)*, *Architecture of SQLite* and *Database File Format (SQLite)*: a real engine's choices, documented plainly.
- *How SQLite Is Tested*: the standard for testing a storage engine.
- *RocksDB Wiki* and *LSM-based Storage Techniques: A Survey*: the LSM side of the trade-off.
- *Mini-LSM: Build an LSM Tree Storage Engine in a Week*: a guided Rust build for the LSM stretch goal.
- *toyDB*: a readable Rust database with MVCC and Raft; read it after your own design, and again in June.
- *All File Systems Are Not Created Equal*: why crash consistency is hard in practice.
- *A Critique of ANSI SQL Isolation Levels*: the source of snapshot isolation and write skew.
- *cargo-fuzz* and *libFuzzer*: fuzzing tools and documentation.
- *QuickCheck: A Lightweight Tool for Random Testing of Haskell Programs*: the idea behind property tests and shrinking.

**Official sources and papers**

- C. Mohan, D. Haderle, B. Lindsay, H. Pirahesh and P. Schwarz, "ARIES: A Transaction Recovery Method Supporting Fine-Granularity Locking and Partial Rollbacks Using Write-Ahead Logging", ACM Transactions on Database Systems, 1992.
- M. Cahill, U. Röhm and A. Fekete, "Serializable Isolation for Snapshot Databases", SIGMOD 2008.
- The Rust standard library documentation for `std::fs::File` (`sync_all`, `sync_data`) and the Linux `fsync(2)` manual page.
- The PostgreSQL documentation chapters on concurrency control (MVCC) and on reliability and the write-ahead log.
