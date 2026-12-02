# searchengine: full-text and hybrid search from scratch

**Goal.** Build a search engine in Rust with a compressed inverted index, BM25 ranking, block-max WAND pruning, an HNSW vector index and hybrid fusion, evaluate it on MS MARCO and BEIR, and benchmark it against Lucene and Tantivy.

**Why.** Search powers products, RAG systems and recommendation, and few engineers know how an index works inside. Matching Lucene's quality and coming close on speed with your own index, on public benchmarks, is rare and easy for anyone to check.

**Scope.** MVP: tokenisation; segment-based indexing and merging; compressed postings and positions; BM25; boolean and phrase queries; WAND and block-max WAND; HNSW over passage embeddings; reciprocal rank fusion; evaluation with significance tests; benchmarks. Stretch: a learned sparse model such as SPLADE indexed in the same engine. Out of scope: distributed search, crawling and a query-suggestion service.

**Architecture.** Documents are tokenised and buffered into in-memory segments, which are flushed as immutable files and merged in the background. Each term's posting list is stored in compressed blocks with each block's maximum score, so block-max WAND can skip blocks that cannot reach the current top 10. A separate HNSW graph holds passage embeddings for dense retrieval. A query runs both retrievers, fuses their ranked lists with reciprocal rank fusion and returns the top results with their scores.

**Stack.** Rust; variable-byte or PFOR posting compression; BM25; WAND and block-max WAND; HNSW; a sentence-embedding model; MS MARCO and BEIR; Lucene and Tantivy as baselines.

**Milestones.** Indexing (32 h) · Ranking and query processing (36 h) · Dense retrieval (30 h) · Evaluation (30 h) · Performance (32 h) · Total 160 h.

**Done when.** BM25 effectiveness on MS MARCO and BEIR is within 1 point of Lucene's BM25, and the numbers for dense and hybrid retrieval are reported. Block-max WAND returns the same top 10 as exhaustive scoring on every evaluation query, with the speed-up reported. Index size and p50 and p99 query latency are reported against Lucene and Tantivy on the same machine.

**Measure and report.** MRR@10 on MS MARCO and nDCG@10 on five BEIR datasets for BM25, dense and hybrid, with paired significance tests; HNSW recall against latency; index size, indexing throughput and p50 and p99 query latency against Lucene and Tantivy; the speed-up from each pruning method.

**Pitfalls.** Tokenisation that differs from the baseline, which makes comparisons meaningless. Pruning that silently changes results. Measuring latency on a warm cache only. Reporting dense retrieval without its embedding cost. Claiming wins without significance tests.

**References.** book-manning-intro-to-ir, paper-bm25-and-beyond, practice-tantivy, practice-apache-lucene, paper-hnsw, paper-ms-marco, paper-beir.

**Write-up.** The effectiveness and latency tables first, then the index layout, how block-max WAND skips work with an example, the hybrid results by dataset, and where Lucene is still faster.
