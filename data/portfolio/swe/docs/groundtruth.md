# groundtruth: answers with citations and an eval suite

**Goal.** A service that answers questions over a real document set with citations, refuses when the documents don't say, and is graded by a 150-question eval suite that runs in CI, so every change to chunking, retrieval or prompts shows up as a number.

**Why.** Every AI-engineer role now asks how you know your LLM feature works. A RAG system with a measured eval suite, ablations and a CI gate answers that better than a demo, and its evaluation habits carry into webpilot, tune and studio.

**Scope.** MVP: ingestion and chunking; BM25 and dense retrieval with reciprocal rank fusion; a cross-encoder reranker; answers that cite passage ids; refusal; a local model through llama.cpp and one hosted model; the eval set, retrieval metrics, a calibrated judge and a CI gate. Stretch: ablations of chunk size, contextual retrieval and reranking. Out of scope: agents, multi-hop browsing and fine-tuning.

**Architecture.** Ingestion splits documents into chunks and indexes each one in BM25 and in a vector index. A question goes to both retrievers; reciprocal rank fusion merges their lists and a cross-encoder reorders the top 50. The generator gets the best passages with their ids and must cite them or refuse. The eval runner replays the question set through the same pipeline and scores retrieval, correctness and citation support.

**Stack.** Python, FastAPI, a BM25 index, Sentence Transformers for the embeddings and the cross-encoder, Faiss, llama.cpp for the local model, one hosted LLM API, pytest and GitHub Actions.

**Milestones.** Corpus and eval set (18 h) · Retrieval (20 h) · Answers with citations (20 h) · Judge and CI gate (18 h) · Stretch: ablations (14 h) · Total 90 h.

**Done when.** Recall@10 and answer correctness are reported for BM25, dense and hybrid retrieval on the 150-question set. The judge agrees with your hand grades on at least 85% of the 60 calibration answers, and its disagreements are listed. At least 80% of unanswerable questions are refused, and the CI gate blocks a change that lowers correctness.

**Measure and report.** Recall@10 and MRR for each retriever; correctness, citation support and refusal rate for each model; the judge's agreement with your grades; p50 and p95 latency and cost per 1,000 questions; the ablation table.

**Pitfalls.** Writing questions after seeing what retrieval finds, which makes them easy. Trusting a judge you haven't calibrated. Letting eval questions leak into prompts as examples. Reporting one run of a non-deterministic pipeline: fix the seed and temperature or average three runs. Chunks that cut tables in half.

**References.** paper-rag, paper-bm25-and-beyond, paper-reciprocal-rank-fusion, practice-sentence-transformers, practice-faiss, paper-mt-bench-llm-judge, article-hamel-evals-faq, article-anthropic-contextual-retrieval.

**Write-up.** The eval table first, then how the questions were written, what hybrid retrieval and reranking each added, where the judge disagreed with you, and the ablation that surprised you.
