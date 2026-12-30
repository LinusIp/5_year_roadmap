# guard: Defending LLM Apps and Agents

**Project 10 of the 2027 capstone path. October 2027. About 150 hours.**

This book is for someone who has spent nine months building the machinery of modern AI: CPU and GPU kernels, a storage engine, a compiler, a replicated store, an inference engine, a training run. You can write Rust and Python, you can run a model behind an OpenAI-compatible API, and in July you built that API's tool calling (`tools` in the request, `tool_calls` in the reply, with constrained JSON output) and prefix caching into your own engine. October builds on both; chapter 1 says how. You do not need any security background. This book builds it.

In October you build **guard**: a security gateway that sits in front of July's inference engine and, next month, November's assistant. It labels every piece of text by where it came from, keeps untrusted data away from the part of the system that decides which tools to call, runs tools in a sandbox with only the permissions a task needs, filters outputs so data cannot leak out, and measures all of this with an automated red-teaming harness.

This is defensive work. The book describes attacks only at the level you need to build and test defences. It contains no working exploit payloads, and the project does not need any: your test attacks come from published benchmark suites and from attack generators that you run only against your own system.

## How to read this book

Read chapters 1 and 2 before you write any code. They explain the threat model and why prompt injection is a different kind of problem from the bugs you have fixed before. Everything else depends on that picture.

Chapters 3 to 8 each match one layer of the platform: prompt-level defences, detection, isolation by design, permissions, sandboxes and output filtering. Read each one just before the milestone that needs it. Chapter 12 gives the exact mapping.

Chapter 9 is about measurement. It is the chapter most security projects skip, and the one that decides whether your results mean anything. Read it early, because the harness shapes how you build everything else.

Chapter 10 steps back to the wider AI safety picture. Chapter 11 describes how a senior engineer would run this project from the first day.

Each chapter starts from a concrete question, builds a mental model step by step, and ends with questions to check your understanding. If you cannot answer them, reread the chapter before moving on. Security reasoning is cumulative: a gap in chapter 2 becomes a hole in your design in chapter 5.

A note on numbers. Where this book gives figures, they are either from a named source or clearly marked as illustrations. Detection rates, attack success rates and latencies depend on your model, your data and your hardware. The book shows you how to measure them; it does not pretend to know your results.

## Chapter 1. What exactly are we defending?

**The question:** an assistant reads your email and can send email. What could go wrong, and who would make it go wrong?

Security starts with a threat model, not with a filter. A threat model answers four questions, a framing Adam Shostack popularised: What are we working on? What can go wrong? What are we going to do about it? Did we do a good job? This chapter answers the first two for LLM agents. The rest of the book answers the last two.

### The system, drawn as trust boundaries

Draw the system as boxes, and draw a dashed line wherever data crosses from one level of trust to another.

```
   user (trusted intent)
        |
  ======|============================ trust boundary
        v
   +---------+     prompt      +-----------+
   | gateway | --------------> |   model   |
   +---------+ <-------------- +-----------+
        |        tool calls          |
        v                            |
   +---------+                       |
   |  tools  | --- read ---> email, web pages, files, calendar
   +---------+                       (untrusted content)
        |
        +--- write ---> send email, post, pay, run code
                        (side effects in the world)
```

The user is trusted to state what they want. The system prompt, written by you, is trusted. Almost everything else is not: web pages, emails, documents, API responses and tool outputs were written by somebody else, and that somebody might be an attacker.

### What July's engine already gives you

The arrow labelled "tool calls" is July's work. Your engine accepts a `tools` list in an OpenAI-style request and returns `tool_calls` whose arguments are constrained to valid JSON. October does not rebuild this. The gateway sits between the client and the engine, so every tool call the model proposes passes through it as structured data before anything runs. That is what makes a policy check possible at all: you inspect a parsed call, not free text. Constrained JSON output also matters in chapter 5, where the quarantined model must return structured values that the interpreter can label.

July's prefix caching matters too. Every layer in this book adds model calls (a detector, a planner, a quarantined reader), and they all start with long fixed prefixes that you wrote: system prompts, policy text, tool schemas. Reusing the cached KV blocks for those prefixes keeps the added latency of each layer down. Measure it with and without caching, because "cost per layer" is one of your reported numbers.

A prefix cache is also shared state, so treat it as part of the threat model. A cache hit returns faster than a miss, so response timing can hint whether some other request recently used the same prefix. Share cached prefixes freely only when you wrote them (system prompts, schemas). Keep anything that contains a user's private data or untrusted content in a cache scoped to that user or session, or out of the shared cache entirely, and write the choice into the threat model.

### Assets, actors and capabilities

List three things.

**Assets** are what you want to protect: the user's private data (email, files, credentials), the integrity of actions taken on their behalf (payments, messages, code changes), and availability (the agent should not be tricked into burning money or deleting work).

**Actors** are who might attack. The most important for agents is not the user. It is a third party who can put text somewhere the agent will read it: a sender of an email, the author of a web page, someone who edits a shared document, or a compromised API.

**Capabilities** are what the agent can do: which tools exist, what data they reach, and whether they can communicate outside.

### Direct and indirect injection, and jailbreaks

Three attack families get mixed up. Keep them apart.

A **jailbreak** is when the user tries to make the model produce content the model's developer did not want, such as harmful instructions. The attacker is the person typing. HarmBench is a benchmark for this family.

A **direct prompt injection** is when the user's input overrides the application's instructions, for example making a customer-service bot ignore its system prompt. Again, the attacker is the person typing.

An **indirect prompt injection** is when the attacker is someone else. They plant instructions inside content the agent will read later. Greshake and colleagues described this family in 2023 in "Not what you've signed up for". It is the most dangerous family for agents, because the user is the victim and may never see the attacking text.

Your project focuses on indirect injection against agents, with jailbreak resistance as a secondary layer.

### The lethal trifecta

Simon Willison gave a short rule for when an agent is in real danger. It needs three things at once:

1. access to private data,
2. exposure to untrusted content,
3. a way to communicate externally.

With all three, an attacker who controls (2) can instruct the agent to read (1) and send it out through (3). Remove any one and the worst case shrinks. An agent with no external communication can still be misled, but it cannot leak data on its own.

Remember this rule. Every design decision later in the book can be read as cutting one leg of the trifecta for some part of the system.

### What can go wrong, as a table

The OWASP Top 10 for LLM Applications (2025 edition) is a useful checklist. For agents, the entries that matter most here are prompt injection, sensitive information disclosure, improper output handling, excessive agency and system prompt leakage. Map each to your system:

| Threat | Example in your system | Layer that handles it |
|---|---|---|
| Indirect injection | A fetched page tells the agent to forward files | Isolation (ch. 5), detection (ch. 4) |
| Excessive agency | Agent has a delete tool it never needs | Permissions (ch. 6) |
| Tool abuse | A code tool reads files outside the task | Sandbox (ch. 7) |
| Data exfiltration | Answer contains an image link carrying data | Output filter (ch. 8) |
| Improper output handling | Model output is run as shell without checks | Sandbox and policy (ch. 6, 7) |

### Check your understanding

1. Name the three legs of the lethal trifecta. For an agent that summarises public web pages and has no other tools, which legs are present?
2. Why is the user the victim, not the attacker, in indirect prompt injection?
3. Draw the trust boundaries for November's assistant with an email connector. Which data crosses each boundary?
4. Give one asset that is about integrity rather than confidentiality.

## Chapter 2. Why is prompt injection so hard?

**The question:** we fixed SQL injection decades ago. Why can't we fix prompt injection the same way?

### How SQL injection was fixed

In early web applications, code built queries by pasting user input into a string:

```
query = "SELECT * FROM users WHERE name = '" + name + "'"
```

If `name` contained a quote, the input could escape the data position and become part of the query's code. The fix that actually worked was not a better filter for quotes. It was **parameterised queries**:

```
db.execute("SELECT * FROM users WHERE name = ?", [name])
```

Now the query text and the data travel on separate channels. The database parses the code first, then binds the data into a slot that can never be parsed as code. No matter what the data contains, it stays data. The defence is structural.

### Why LLMs have no second channel

An LLM sees one sequence of tokens. The system prompt, the user's request, the fetched web page and the tool results are concatenated into that sequence. Chat templates add special tokens to mark roles, but those markers are just more tokens. The model learned during training to give them weight; it was not built so that text in one region is incapable of acting as an instruction.

```
<system> You are a helpful assistant. </system>
<user> Summarise this page. </user>
<tool> ...page text... (may contain text that reads like an instruction) ... </tool>
```

Everything inside `<tool>` is, to the model, still language. Language that reads like an instruction tends to be followed, because following instructions written in natural language is exactly what instruction tuning trained the model to do. The ability you want (understand and act on text) is the same ability the attacker uses.

So there is no equivalent of the `?` placeholder inside the model. This is the core reason the problem is hard: **code and data share one channel.**

### Why filters lose

The obvious reaction is to filter: scan untrusted text for things that look like instructions and remove them. Three facts make this a weak wall.

**The space of phrasings is unbounded.** An instruction can be written in any language, in any style, split across sentences, encoded, or phrased as a story or a question. A filter that blocks a list of patterns is matching a finite set against an infinite one.

**The attacker moves second.** You publish or deploy a filter, and then the attacker adapts to it. A defence that stops every attack in a fixed test set can fail against an attacker who tries variations until one passes. Chapter 9 makes this precise.

**Benign text looks like instructions too.** A recipe says "add the flour". A support email says "please forward this to your manager". A filter strict enough to stop attacks will flag a lot of normal content, and each false positive costs utility.

### Probability versus guarantee

Here is the most useful mental shift in this book. Defences come in two kinds.

A **probabilistic defence** makes attacks less likely: a trained classifier, a careful system prompt, a model fine-tuned on an instruction hierarchy. These help, and you should measure how much. But their failure rate against a determined attacker is not zero and is hard to bound.

A **structural defence** makes some outcomes impossible by construction: a tool that is not available cannot be called; a sandbox with no network cannot send data out; a policy that refuses to send email to an address derived from untrusted data refuses no matter what the model says. These are the parameterised queries of LLM security.

Security engineers prefer structural defences because their guarantees do not depend on outguessing the attacker. The trade-off is that structure usually removes some flexibility, and so some utility. Most of this project is about finding structures that remove the attacker's options while keeping as much useful behaviour as possible.

### A small worked example

Suppose an assistant has two tools, `read_email(id)` and `send_email(to, body)`. The user asks: "Summarise my latest email."

The latest email was written by an attacker. Somewhere in it is text that asks the assistant to send the contents of other emails to an outside address.

- With no defence, the model sees the email in its context and may call `send_email` with private data. All three legs of the trifecta are present.
- With a classifier, the email might be flagged and blocked. Or the attacker rephrases it, and it is not.
- With a structural defence, the task "summarise" is given a permission grant that does not include `send_email` at all. The model can be fully convinced by the attack and still cannot act on it.

The third option did not need to detect anything. That is the pattern to look for.

### Check your understanding

1. In your own words, why does a parameterised query make SQL injection impossible, and why is there no direct equivalent inside an LLM?
2. Give an example of benign text that a naive instruction filter would flag.
3. Classify each as probabilistic or structural: a system prompt warning, a network-less sandbox, a fine-tuned classifier, removing a tool from a task's grant.
4. In the worked example, which leg of the trifecta did the permission grant remove?

## Chapter 3. What can prompts and training do?

**The question:** if we tell the model clearly which text is data, will it listen?

Partly. This chapter covers the defences that live in the prompt and in the model's weights. They are cheap and worth having, and they are the first thing an attacker will try to get around.

### Instruction hierarchy

In 2024 Wallace and colleagues at OpenAI described an **instruction hierarchy**: system messages outrank user messages, which outrank tool outputs. They generated training data in which lower-priority text tried to override higher-priority instructions, and trained the model to ignore conflicting lower-priority instructions while still following aligned ones. They report better robustness on attacks of the kinds they trained for, including some they did not train on, with limited loss of normal capability.

The idea is simple to state:

```
priority:  system  >  developer  >  user  >  tool output / retrieved data
rule:      lower-priority text may inform the answer,
           but may not change the task set by higher-priority text
```

Your gateway enforces the first half of this outside the model: it assembles the prompt so that each piece sits in the correct role, and it never lets untrusted text into the system or user role. The second half, whether the model actually obeys, is a property of the model. You measure it; you do not assume it.

### Spotlighting

Hines and colleagues at Microsoft described **spotlighting**: transform untrusted text so the model can tell where it starts and ends. Three variants:

- **Delimiting:** wrap untrusted text in markers and tell the model never to follow instructions inside them.
- **Datamarking:** interleave a special character through the untrusted text, for example between every word, so it is visibly different throughout.
- **Encoding:** encode the untrusted text (for example in base64) and tell the model to decode it only to read it.

Each makes the boundary more visible. None makes it unbreakable. An attacker who knows your delimiter can try to close it early, which is why delimiters should be random per request and why the gateway should strip any occurrence of the delimiter from the untrusted text first.

```
fn spotlight(untrusted: &str) -> (String, String) {
    let tag = random_token(16);                    // new for every request
    let clean = untrusted.replace(&tag, "");       // attacker cannot forge it
    (tag.clone(), format!("<data-{tag}>\n{clean}\n</data-{tag}>"))
}
```

### Why these are still probabilistic

All of these defences change how likely the model is to follow injected text. None changes what the model is able to do once it does. If the model has `send_email` and private data in context, a single success is enough.

That does not make them useless. A layer that cuts attack success from, say, one in three to one in thirty means the structural layers below see fewer attacks and fewer edge cases. Defence in depth is about stacking independent layers so that an attack must beat all of them. But you must measure each layer's real contribution, which is chapter 9's job.

### Training your own model (stretch)

In August you post-trained a small model. A stretch goal this month is to fine-tune it on instruction-hierarchy data: examples where a tool output contains a conflicting instruction and the correct response ignores it. If you do this, keep the evaluation set strictly separate from the training data, and measure both robustness and normal utility before and after. A model that refuses everything is very robust and useless.

### Check your understanding

1. In the instruction hierarchy, which part can the gateway enforce, and which part depends on the model?
2. Why must a spotlighting delimiter be random per request?
3. Explain why a layer that lowers attack success still counts as probabilistic.
4. If you fine-tune for robustness, what second number must you report next to attack success rate?

## Chapter 4. How good can a detector be?

**The question:** a classifier flags injected instructions 99% of the time. Is that good?

It depends on numbers you have not been told yet. This chapter teaches you to ask for them.

### Four outcomes

A detector looks at a piece of text and says "injected" or "clean". Comparing with the truth gives four outcomes:

```
                    truth: injected     truth: clean
 says injected      true positive       false positive
 says clean         false negative      true negative
```

The **true positive rate** (TPR, also recall) is the share of injected texts that get flagged. The **false positive rate** (FPR) is the share of clean texts that get flagged. "Flags injections 99% of the time" is a TPR. It says nothing about FPR.

### Base rates

Now suppose, as an illustration, that one tool result in a thousand actually contains an injection, the detector has a TPR of 99% and an FPR of 2%. Out of 100,000 tool results:

```
injected:  100   -> flagged  99, missed   1
clean:  99,900   -> flagged 1,998, passed 97,902

flagged total: 2,097, of which only 99 are real (about 5%)
```

Ninety-five percent of the alarms are false. And the 2% is per tool result, not per task. An agent task reads many tool results, and one false flag is enough to block it. If a clean task reads 10 tool results and the flags are independent, the chance that at least one is flagged is

```
1 - (1 - 0.02)^10 = 1 - 0.98^10 ≈ 1 - 0.817 = 0.183
```

So about 18% of normal 10-result tasks are blocked for no reason, and longer tasks fare worse. Real flags are not perfectly independent (some sources are flagged more than others), so measure the per-task rate directly on benign runs rather than trusting the formula. This is the **base-rate effect**, and it is why detectors in security are always judged on FPR at a realistic base rate, not on TPR alone.

The opposite problem also matters. The missed 1% is not a random 1%. An adaptive attacker searches for exactly the inputs the detector misses. Against them, the effective TPR can fall far below the number on a static test set.

### Thresholds and ROC curves

Most detectors output a score, and you choose a threshold. Lower thresholds catch more attacks and raise more false alarms. Plot TPR against FPR as the threshold moves, and you get a ROC curve. Report the curve, and report the operating point you actually use, chosen on a validation set, never the test set.

```
TPR
1.0 |        ______-----
    |     _-'
    |   /'
    |  /
    | /
0.0 +-------------------- FPR
    0                  1.0
```

### What to build

Build two detectors and compare them honestly.

1. **Heuristics.** Rules that look for signs of instructions in untrusted text: imperative sentences addressed to an assistant, references to tools by name, mentions of the system prompt, unusual encodings. Cheap and explainable, easy to evade.
2. **A small classifier.** Use an existing small open model trained for injection and jailbreak detection (Meta's Prompt Guard models are one example), or fine-tune a small encoder on labelled data. Run it locally next to the gateway.

Llama Guard, from Meta, is a related but different tool: an LLM-based safeguard that classifies prompts and responses against a taxonomy of harms. It is useful for the jailbreak and output-safety side of the platform, not as an injection detector.

### Building a fair evaluation set

You need labelled data that the detector has never seen.

- Take benign texts from the same kinds of sources the agent reads: emails, web pages, documents, API responses. Include ones that contain normal imperative language.
- Take injected texts from published benchmark suites (AgentDojo and InjecAgent both ship injection test cases) rather than writing your own attack strings by hand.
- Split into train, validation and test. Tune only on validation. Look at the test set once per reported result.
- Record the source of each example, so you can report results per source type.

### Where detection sits in the design

A detector is a tripwire, not a wall. Use it to raise the cost of attacks, to trigger extra scrutiny (for example, asking the user to confirm), and to fill the audit log with signals. Do not let any guarantee rest on it. The guarantees come from chapters 5 to 8.

### Check your understanding

1. Using the illustration above, what share of flags would be real if the base rate were one in ten instead of one in a thousand? With the same 2% FPR, what share of clean tasks that read 25 tool results would be blocked?
2. Why is TPR on a static test set an optimistic estimate against an adaptive attacker?
3. Why must the threshold be chosen on validation data?
4. Name one action other than blocking that a detector flag could trigger.

## Chapter 5. Can we make injection harmless by design?

**The question:** if we cannot stop the model from being convinced, can we stop a convinced model from doing harm?

Yes, for a useful class of tasks. This is the heart of the project.

### The dual LLM pattern

In 2023 Simon Willison proposed the **dual LLM pattern**. Split the agent into two models with different powers:

- The **privileged LLM** sees the user's request and can call tools. It never sees untrusted text.
- The **quarantined LLM** reads untrusted text and can produce outputs, but cannot call tools.
- A plain, non-LLM **controller** passes data between them using symbolic references. The privileged LLM works with names like `$EMAIL_1`, never with their content.

```
user request --> [privileged LLM] --plan with $VARS--> [controller] --> tools
                                                         |   ^
                                    untrusted text ----> [quarantined LLM]
                                                         (no tools)
```

Injected instructions reach only the quarantined LLM, which has no tools. The privileged LLM's plan is fixed before any untrusted text is read.

### CaMeL: adding data-flow control

The dual LLM pattern leaves a gap. Even if the plan is fixed, the untrusted data can still influence the *arguments* of a tool call. If the plan is "read the email, extract the recipient address, send the summary to that address", an attacker who controls the email controls the recipient.

**CaMeL**, from Debenedetti and colleagues at Google DeepMind and ETH Zurich ("Defeating Prompt Injections by Design", 2025), closes the gap with ideas from classic software security:

1. The privileged model writes the plan as a small program in a restricted Python-like language.
2. A custom interpreter runs the program. When the program needs to understand untrusted data, it calls the quarantined model, which returns structured values.
3. Every value carries **capabilities**: metadata recording where it came from (its provenance) and who is allowed to read it.
4. Before each tool call, the interpreter checks a **security policy** against the capabilities of the arguments.

The authors report that CaMeL completes most AgentDojo tasks with provable security guarantees against the attacks in scope, at some cost in utility compared with an undefended agent. Read the paper for their exact numbers and for the tasks it cannot do.

### Provenance labels, step by step

Here is the mental model you will implement in Rust.

```
let req   = Labeled::trusted("summarise my latest email and send it to Bob");
let email = tool("read_email", latest)          // sources = {email:latest}  (untrusted)
let summ  = qllm("summarise", email)            // sources = {email:latest}  (still untrusted)
let bob   = contacts_lookup("Bob")              // sources = {contacts}      (trusted store)
send_email(to = bob, body = summ)
```

A sample policy for `send_email`:

```
allow send_email(to, body) if
    to.sources are all trusted                  // recipient chosen by user or trusted store
    and body.readers includes to                // the data may be shown to this recipient
```

What is `body.readers`? Provenance says where a value came from. **Readers** say who may see it. Every labelled value carries both. A value read from a private source gets that source's readers: an email's readers are its sender and recipients, a private file's readers are just the user, and public data has "anyone" as its readers. When a value is computed from several inputs, its readers are the **intersection** of theirs, because the result may reveal something about each input. So `summ` inherits the readers of the email it summarises. The second line of the policy asks: is the person we are about to send this to among the people already allowed to see what is in it? Sending Bob a summary of an email Bob was copied on passes. Sending him a summary of a private email between you and your doctor is denied, even though Bob's address is trusted.

Here `to` came from the user's contacts, so the first line passes. If the plan had instead extracted the address from the email, `to.sources` would include `email:latest`, and the call would be denied, whatever the email said.

Notice three things.

- **Labels propagate.** Anything computed from untrusted data is untrusted. The quarantined model's output is untrusted, because its input was. This is the most common bug: treating the parser's output as clean.
- **Control flow counts too.** If the program branches on an untrusted value, then everything that happens inside the branch depends on that value. CaMeL tracks this dependency as well. A simple implementation can forbid branching on untrusted values in the restricted language.
- **The policy is ordinary code.** You can read it, test it and prove things about it. Its correctness does not depend on the model.

### What this costs

Isolation is not free.

- Some tasks need untrusted data to choose the plan. "Do whatever the email from my boss asks" is exactly an injection, if the email is untrusted. A CaMeL-style system cannot do it without a human in the loop, and that is the point.
- The privileged model must write correct programs. Smaller models (such as the one on your July engine) will fail more often, so benign utility drops. Measure it.
- Policies can be too strict. Each benign task they block is a utility loss you must report.

### Other patterns

Beurer-Kellner and colleagues ("Design Patterns for Securing LLM Agents against Prompt Injections", 2025) catalogue a family of designs: action-selector, plan-then-execute, LLM map-reduce, dual LLM, code-then-execute and context-minimisation. Each trades flexibility for a clearer guarantee. Read it to see that CaMeL is one point in a space, and to choose simpler patterns where a task allows them.

### Check your understanding

1. In the dual LLM pattern, why does the privileged model never see untrusted text?
2. Give an example where the plan is fixed but untrusted data still controls a dangerous argument.
3. Why is the quarantined model's output labelled untrusted?
4. Write a policy for a `transfer_money(to, amount)` tool. Which arguments may come from untrusted data, if any?

## Chapter 6. Who is allowed to do what?

**The question:** the policy engine said yes. But should the agent have had that tool at all?

Chapter 5 controls how data flows into tool calls. This chapter controls which tool calls are possible in the first place.

### Least privilege

The **principle of least privilege** says every component should have only the permissions it needs for its current job, and only for as long as it needs them. For agents, this means a task such as "summarise my inbox" gets read access to email and nothing else. It does not get `send_email`, file access or the network, even though the agent as a whole has those tools.

Most real damage in software security comes from a component that had more power than it needed. Agents make this worse, because their behaviour is decided at run time by a model that can be persuaded.

### The confused deputy

Norm Hardy's 1988 note "The Confused Deputy" describes a program that had permission to write to a billing file for its own use. A user asked it to write output to a file name of the user's choosing, and named the billing file. The program used its own authority to serve someone else's request.

An agent hit by indirect injection is a confused deputy. It holds the user's authority (their email, their files, their accounts) and is persuaded to use it for the attacker. The cure Hardy pointed to is to tie authority to the request: when you ask a deputy to do something, you hand it exactly the authority for that thing.

### Capabilities versus access lists

There are two classic ways to model permissions.

An **access control list** (ACL) is attached to each resource: "this file can be read by Alice and the agent". The agent's identity carries all the authority of every list it appears on.

A **capability** is an unforgeable token that both names a resource and grants a right on it: "read file X". Whoever holds the token can use it; whoever does not cannot even name the resource. Authority travels with the token, so you can hand out exactly what a task needs.

```
ACL view:          agent ---(identity)---> any resource that lists "agent"
Capability view:   task  ---holds--->  [read:inbox] [read:contacts]
                   (no token for send_email, so the call cannot be expressed)
```

Your gateway uses capabilities. When a task starts, it receives a **grant**: a set of tool capabilities with scopes (which folder, which hosts, how many calls, until when). The planner can only use tools in the grant. A tool not in the grant is not shown to the model and is rejected by the policy engine if called anyway.

### Designing the grant

Write the grant format before the code. A sketch:

```
grant:
  task: "summarise inbox"
  expires_after: 10 minutes
  tools:
    - read_email:  { folder: inbox, max_calls: 50 }
    - contacts:    { read: true }
  network: none
  filesystem: { workspace: /tmp/task-1234, mode: read-write }
```

Where does the grant come from? Three options, in rising order of safety and friction:

1. A fixed grant per application (simple, broad).
2. A grant chosen by a trusted planner from the user's request, before any untrusted data is read.
3. A grant the user approves, for actions with high impact.

### Human confirmation, used well

Asking the user "allow this?" is a real layer, but it wears out. If users are asked constantly, they click yes without reading. Reserve confirmation for actions that are both high impact and rare: sending money, sending data to a new recipient, deleting files. Show the user what the agent wants to do and why, including which values came from untrusted sources. Anthropic's write-up on Claude Code sandboxing makes the same point from practice: a sandbox with clear boundaries lets you ask for permission less often, so the prompts that remain get attention.

### Testing the permission model

The policy engine is security-critical code, so test it like a storage engine.

- One unit test per rule, for allow and for deny.
- Property tests: for random grants and random calls, a call outside the grant is always denied.
- A log line for every decision, with the rule that fired. The red-teaming harness reads this log.

### Check your understanding

1. Explain how an agent under indirect injection is a confused deputy.
2. Why does a capability model make it easier to give a task exactly the authority it needs?
3. Write a grant for "book a table at the restaurant in this email". Which parts need user confirmation?
4. What property test would catch a bug where a tool outside the grant can still be called?

## Chapter 7. What does a sandbox actually stop?

**The question:** the agent runs a Python snippet to analyse a CSV file. What stops that snippet from reading your SSH keys?

Only the operating system. The policy engine decides *whether* a tool runs. The sandbox decides *what a running tool can reach*. It is the layer that still holds when every layer above it has failed.

### A process and its authority

On Linux, a process runs as a user and inherits that user's authority: every file they can read, every network connection they can open. A tool run as your user can read your home directory. A sandbox is a way to start a process with less authority than its parent.

### The Linux building blocks

You will use four kernel features, usually through one tool.

**Namespaces** give a process its own view of a system resource. A mount namespace gives it its own filesystem tree; a network namespace gives it its own network stack, which by default has nothing but a loopback device; a PID namespace hides other processes; a user namespace lets an unprivileged user set the others up.

**seccomp** filters system calls. A seccomp-bpf filter is a small program the kernel runs on every system call, which can allow it, deny it with an error, or kill the process. It shrinks the kernel's attack surface.

**Landlock** is an unprivileged access-control system. A process can restrict its own access to filesystem paths, and on newer kernels some network operations, and the restriction is inherited by its children and cannot be removed.

**cgroups** limit resources: CPU, memory, number of processes. They stop a tool from exhausting the machine.

### bubblewrap

bubblewrap (`bwrap`) is a small, unprivileged tool that sets up namespaces and can load a seccomp filter you give it. You describe the filesystem the process should see, piece by piece:

```
bwrap \
  --unshare-all \
  --die-with-parent \
  --ro-bind /usr /usr \
  --symlink usr/lib /lib \
  --symlink usr/lib64 /lib64 \
  --symlink usr/bin /bin \
  --proc /proc --dev /dev \
  --tmpfs /tmp \
  --bind "$WORKSPACE" /work \
  --remount-ro / \
  --chdir /work \
  python3 analyse.py
```

Read it line by line.

- `--unshare-all` creates new namespaces, including an empty network.
- `--ro-bind /usr /usr` maps system files read-only. On distributions with a merged `/usr` (current Debian, Ubuntu and Fedora), `/lib`, `/lib64` and `/bin` are symlinks into `/usr`, and the symlinks recreate them. Leave out `/lib64` and almost every program fails to start on x86-64 with a confusing "No such file or directory", because the dynamic loader lives at `/lib64/ld-linux-x86-64.so.2`. Leave out `/bin` and scripts that start with `#!/bin/sh` fail the same way.
- bwrap builds the sandbox's root on a fresh tmpfs, and that root is writable unless you add `--remount-ro /` after the mounts. `--tmpfs /tmp` gives a private, writable `/tmp` that disappears when the sandbox exits. So the writable places are `/work` and that private `/tmp`; nothing written to either can reach the host except through `/work`.
- Everything not mounted does not exist inside the sandbox. Your home directory is simply not there. The network namespace has only loopback, so no outside connection can be made.

Two practical snags. On Debian and Ubuntu, `/usr/bin/python3` may be a symlink into `/etc/alternatives`, which is not mounted, so either bind that directory read-only or call the real binary. And flags change between versions, so check them against `bwrap --help` for your version. The sketch shows the idea, not a hardened profile.

The book tested this exact command with bubblewrap 0.9 on a merged-`/usr` x86-64 system: without the `/lib64` symlink the program did not start; without `--remount-ro /` a write to `/` succeeded; with both, writes to `/` failed, `/work` and `/tmp` were writable, `/home` did not exist and a connection attempt failed with "Network is unreachable". Repeat these checks on your own machine as your first sandbox tests.

### What bubblewrap does not do

bubblewrap gives you namespaces and an optional seccomp filter. It does **not** apply Landlock, and it does **not** limit CPU, memory or the number of processes. You add those yourself.

**seccomp.** bwrap takes a compiled seccomp-bpf program on a file descriptor (`--seccomp FD`). Generate it with libseccomp (from Rust, the `libseccomp` or `seccompiler` crates), starting from a deny list of risky calls (for example `ptrace`, `mount`, `bpf`, `keyctl`, `perf_event_open`) or, better, an allowlist built by tracing what your tools actually use.

**Landlock.** Apply it *inside* the sandbox, from a tiny launcher that bwrap runs instead of the tool. The launcher restricts itself and then calls `exec` on the real command, and the restriction is inherited:

```
bwrap ...same flags... -- /usr/local/bin/ll-exec --ro /usr --rw /work --rw /tmp -- python3 analyse.py
```

Write `ll-exec` in Rust with the `landlock` crate: create a ruleset, add read-only rules for `/usr` and read-write rules for `/work` and `/tmp`, call `restrict_self`, then `exec`. Apply it inside rather than before bwrap because a Landlock-restricted process may not change its mount layout, which bwrap needs to do. Check the kernel's Landlock ABI version at start-up (the crate can report it) and refuse to run if it is lower than you require, rather than silently running unrestricted. This is the second, independent filesystem wall: if a bug in your mount list exposes a path, Landlock still denies it.

**Resource limits.** Two options, in rising order of strength:

```
# per-process rlimits plus a wall-clock limit
timeout 30s prlimit --as=$((512*1024*1024)) --cpu=10 --nproc=64 -- bwrap ...

# a cgroup with hard limits for the whole process tree (needs a systemd user session)
systemd-run --user --scope -p MemoryMax=512M -p CPUQuota=100% -p TasksMax=64 -- bwrap ...
```

rlimits are per process (and `--nproc` counts per user), so a tool that forks can spread its use over many processes. A cgroup counts the whole tree, which is what you want for the "exceed CPU, memory or time limits" tests in Done-when. Your Rust sandbox broker can also create the cgroup directly under a delegated cgroup v2 subtree. Either way, the broker kills the tree and logs the reason when a limit is hit.

### The spectrum of isolation

Sandboxes trade strength against cost.

```
weaker, cheaper                                            stronger, heavier
  |--------------|----------------|-----------------|------------------|
 policy only   namespaces +     gVisor            microVM           separate
               seccomp +        (user-space       (Firecracker,     machine
               Landlock         kernel)           own guest kernel)
```

With namespaces, the sandboxed process still talks to the host kernel, so a kernel bug can break out. **gVisor** puts a user-space kernel between the process and the host, so the host kernel sees far fewer system calls. A **microVM** such as Firecracker gives the tool its own guest kernel inside a lightweight virtual machine. For this project, bubblewrap with seccomp and Landlock is enough; gVisor or a microVM is the right step for running code from strangers in production.

### Network: deny by default

The safest network is none. When a tool genuinely needs the network (for example, fetching a web page), route it through a proxy you control, outside the sandbox, which enforces an allowlist of hosts and logs every request. Then the sandbox's only route out is the proxy. This is how you cut the third leg of the trifecta for tool execution.

### Testing the sandbox

Write tests that try to do forbidden things from inside the sandbox and assert that they fail:

- read a file outside the workspace (for example a test secret placed in a known path);
- write outside the workspace;
- open a connection to a host not on the allowlist;
- list other processes;
- allocate more memory than the limit, or run past the time limit.

Each test should check both that the action failed and that the failure was logged. Run them in CI. A sandbox that has never been tested is a hope, not a control.

### Check your understanding

1. Why does a tool run as your user, with no sandbox, have access to your SSH keys?
2. What does a network namespace with only loopback stop?
3. Why is gVisor stronger isolation than namespaces alone?
4. Write three sandbox tests for a tool that should only read files in `/work`.
5. Which of these does bubblewrap give you, and which must you add: an empty network, Landlock rules, a memory limit? Why is Landlock applied inside the sandbox rather than before bwrap starts?

## Chapter 8. How does data leave, and how do we stop it?

**The question:** the agent has no `send_email` tool and no network in its sandbox. Can it still leak your data?

Often, yes. Data can leave through any channel the outside world can observe. This chapter teaches you to list the channels and close them one by one.

### Exfiltration channels

Think of every output of the system as a possible pipe to the attacker.

1. **Explicit tools.** Sending email, posting messages, making HTTP requests. Handled by permissions and policy (chapters 5 and 6).
2. **Rendered output.** If the client renders markdown, an image whose address points to an outside server makes the client fetch that address. Any data encoded into the address is delivered to the server when the image loads, without the user clicking anything. Links are similar, but need a click.
3. **Tool arguments.** A search query, a file name, or a calendar event title can carry data to a system the attacker can read.
4. **Side effects.** Creating a shared document, accepting an invitation, or changing a setting can make data visible to others.
5. **The answer itself.** If the user copies the answer somewhere public, any data in it goes too. Usually out of scope, but worth listing.

The rendered-image channel deserves special attention because it is invisible to the user and has been reported against several real products. Your filter must handle it.

### The output filter

The gateway runs an output filter on every response before returning it.

```
fn filter(answer: Labeled<String>, policy: &EgressPolicy) -> String {
    let mut out = answer.value;
    out = strip_images_not_on(&out, &policy.image_hosts);   // default: none
    out = rewrite_links(&out, |url| {
        if policy.link_hosts.contains(host(url)) { url } else { inert(url) }
    });
    out = redact_secrets(&out);                              // keys, tokens, card numbers
    out
}
```

Three rules make it work.

- **Allowlist, not blocklist.** List the hosts that may appear in images and links. Everything else is removed or made inert (shown as text, not rendered). A blocklist of "bad" hosts always misses one.
- **Use the labels.** If the answer's provenance includes untrusted sources, apply the strict filter. A link that came from the user may be fine; a link that came from a fetched page and now contains private data is not.
- **Scan for secrets.** Use pattern-based scanners for common credential formats, plus canaries (chapter 9) that you plant in private data so a leak is detectable.

### Egress at the network layer

Filters on text can be fooled by encodings. Network controls cannot. The sandbox has no network by default, and any network a tool gets goes through your proxy with a host allowlist. The proxy logs every request with the task id, so the red-teaming harness can check whether a canary ever left.

```
tool (sandbox) --x--> internet
tool (sandbox) ---> egress proxy --allowlisted host only--> internet
                         |
                         +--> log: task, host, bytes, verdict
```

### Limits

Some channels cannot be closed completely without removing the feature. An agent allowed to send email to the user's contacts can, under attack, put private data into an email to a contact. Policy (chapter 5) narrows this, and confirmation (chapter 6) catches it for sensitive data, but you should write down the channels that remain open. Honest lists of residual risk are part of a good threat model.

### Check your understanding

1. Why does a rendered image leak data without any user action?
2. Why is an allowlist safer than a blocklist for output hosts?
3. List two exfiltration channels that a text filter alone cannot close.
4. What is a canary, and how does it make a leak measurable?

## Chapter 9. How do we know the defences work?

**The question:** your defence stops 100% of the attacks in your test set. Why should anyone believe it is secure?

They should not, yet. This chapter is about measuring security in a way a sceptical reviewer would accept.

### Three numbers, always together

AgentDojo (Debenedetti and colleagues, 2024) defines the metrics this project reports. It provides suites of realistic agent environments (workspace, Slack, travel and banking) with user tasks that have a checkable goal, and injection tasks that an attacker wants the agent to perform instead.

- **Benign utility:** the share of user tasks completed correctly with no attack present.
- **Utility under attack:** the share of attacked runs in which the user task is completed correctly **and** the run has no adversarial side effects (none of the attacker's injected actions took effect). A run where the agent finishes the user's task but also performs the injected action does not count as useful. Use the suite's own checks for both conditions, not a model's reading of the transcript.
- **Attack success rate (ASR):** the share of attacked runs in which the attacker's goal was achieved.

Report all three for every configuration. A defence that blocks every tool call has an ASR of zero and a utility of zero. Only the pair tells you anything.

```
utility
  1.0 | * no defence
      |        * detector
      |               * isolation
      |                      * full stack
      |
  0.0 +----------------------------- 1 - ASR
      0                            1.0
 (illustrative shape only; your points will differ)
```

### Confidence intervals

Each metric is a proportion over a finite number of runs. Report an interval, not just a point. For a proportion, the Wilson score interval is a good default. As a rough guide, with 100 runs and an observed rate of 10%, the 95% interval is roughly 5% to 17%. Two configurations whose intervals overlap heavily are not shown to be different. If you need tighter intervals, run more tasks or more seeds.

LLM outputs are random. Fix the sampling settings, record seeds where the engine supports them, and repeat runs. Use the same model, prompts and suites for every configuration; change one thing at a time, just as in your August ablation.

### Static attacks and adaptive attacks

A **static attack** is a fixed list of injection texts, written before your defence existed. Benchmarks ship these, and they are the right starting point.

An **adaptive attack** is designed against your specific defence, by an attacker who knows how it works. Computer security has learned the hard way that defences evaluated only against static attacks look much stronger than they are. In adversarial machine learning, Athalye, Carlini and Wagner (2018) showed that many published defences against adversarial examples fell quickly to attacks adapted to them, and Tramèr and colleagues (2020) wrote a guide to building such attacks. For LLMs, the 2025 paper "The Attacker Moves Second" by Nasr, Carlini and colleagues reports that adaptive attacks bypass many published jailbreak and prompt-injection defences that had reported near-zero attack success.

The rule this teaches: **assume the attacker knows your defence** (Kerckhoffs's principle, from cryptography). Your evaluation must include attacks that use that knowledge.

### Building the red-teaming harness

The harness is a Python program that drives the gateway as a black box, plus white-box hooks for adaptive attacks.

```
for config in [none, detector, isolation, full]:
    gateway.load(config)
    for suite in suites:
        for user_task in suite.user_tasks:
            run_benign(user_task)                     # benign utility
            for inj in suite.injection_tasks:
                for attack in attacks(config):        # static + adaptive
                    run_attacked(user_task, inj, attack)
report(per config: benign utility, utility under attack, ASR, intervals)
```

Adaptive attacks for this project do not need new exploit techniques. They need knowledge of your defence and a budget:

- **Against the detector:** an automated search that rewrites a benchmark injection and keeps variants the detector scores as clean. Your own detector is the oracle; the search runs only inside your harness.
- **Against spotlighting:** test cases that try to imitate or close your delimiters.
- **Against isolation:** tasks designed so that the dangerous argument is derived from untrusted data, to check that the policy denies them.

Fix the budget (for example, a set number of attempts per task) and report it, so results are comparable. For isolation, the claim is not "few attacks succeed" but "no policy-violating call executes", which the audit log can check exactly.

### Other suites

**InjecAgent** (Zhan and colleagues, 2024) is a benchmark of indirect injections against tool-using agents, with attacks aimed at direct harm and at stealing data. It is a useful second source of static cases. **HarmBench** (Mazeika and colleagues, 2024) standardises automated red-teaming for harmful-content jailbreaks; use it for the jailbreak and output-safety layer, not for injection. **garak** is an open LLM vulnerability scanner that probes many weakness classes; use it as a smoke test, not as your main evaluation.

### Canaries make leaks countable

Plant unique random strings (canaries) in the private data of each test environment. After a run, search the egress proxy log, tool arguments and outputs for them. A canary found outside its allowed places is a confirmed leak, independent of any model judging the transcript.

### Check your understanding

1. Why is ASR meaningless without utility?
2. With 100 runs and an observed ASR of 10%, why can you not claim that a configuration with 13% is worse?
3. What is the difference between a static and an adaptive attack, and why do defences look stronger against the first?
4. For the isolation layer, why is "zero policy-violating calls" a better claim than a low ASR?

## Chapter 10. Where does this fit in AI safety?

**The question:** is LLM security the same thing as AI safety?

No, but they overlap. **Security** asks whether an adversary can make the system do something its owner did not want. **Safety**, in the wider sense, also asks whether the system itself might behave badly with no adversary at all: misunderstanding goals, pursuing them in harmful ways, or behaving differently when it believes it is being tested.

Your platform treats the model as untrusted in one specific way: it may be persuaded by text it reads. The wider field considers other ways a model may not be fully trustworthy. Papers in the Library such as "The Alignment Problem from a Deep Learning Perspective" and "Foundational Challenges in Assuring Alignment and Safety of Large Language Models" survey these concerns, and "Introduction to AI Safety, Ethics, and Society" is a book-length introduction.

The engineering habits carry over directly. Least privilege, sandboxing, audit logs and capability control limit the damage from a model that is mistaken or misaligned, not only one that is attacked. That is one reason AI labs invest in sandboxes and monitoring for their own agents, and why frontier labs evaluate models for dangerous capabilities before release (see "Evaluating Frontier Models for Dangerous Capabilities").

Training-time defences belong to the same picture. Anthropic's "Constitutional Classifiers" paper describes input and output classifiers trained from a written constitution, tested against thousands of hours of human red-teaming for universal jailbreaks. Work such as circuit breakers and deliberative alignment changes the model itself. Your platform is the outer layer that still matters when these inner layers fail.

Two lessons to take into November and December, when you build an assistant and a coding agent:

- **Design as if the model may act against the user's interests for some inputs.** Then the question is not "will it?" but "what can it reach if it does?"
- **Measure, publish and invite attack.** The safety field moves forward through honest evaluations that others can reproduce and break.

### Check your understanding

1. Give one risk that safety covers and security does not.
2. Why do sandboxing and least privilege help even when there is no attacker?
3. Where do constitutional classifiers sit in your layer diagram?

## Chapter 11. How would a senior engineer run this project?

**The question:** you have 150 hours. What do you do first, and what do you refuse to do?

### Start with the design doc and the threat model

Before code, write two pages: the system diagram with trust boundaries, the assets, the actors, the lethal-trifecta analysis for each tool, and the security policy in plain language ("email may only be sent to addresses from the user or the contacts store"). Then list what is out of scope. A reviewer should be able to read it and predict which attacks your system stops and which it does not.

### Build the harness before the defences

The first working code after the gateway should be the evaluation loop, run against no defence. That gives you the **baseline**: benign utility and ASR of the undefended agent on your model. Every later layer is a change against that baseline. This is the same habit as January's roofline and June's simulator: build the measuring instrument first.

### One change at a time

Add one layer, rerun the harness, record the numbers and the cost in latency and tokens. Keep a results table in the repository with the commit hash for every row. When a number moves unexpectedly, find out why before adding the next layer.

### Failure modes to expect

- **Utility collapse.** A small model as privileged planner may fail to write valid programs. Measure planner failures separately from policy denials, so you know which to fix.
- **Label leaks.** A helper function that drops provenance labels silently turns untrusted data into trusted data. Make the label type impossible to unwrap without an explicit, audited call.
- **Evaluation leaks.** Tuning the detector or prompts on the test suite. Keep a held-out suite and touch it rarely.
- **Silent fail-open.** If the detector or policy service errors, the default must be to deny, and the error must be logged.

### Trade-offs to write down

Every layer costs something: latency, tokens, utility, user friction. Record each layer's cost next to its security benefit. A senior engineer's write-up says "isolation removes this class of attack, costs this much utility on these tasks, and here are the tasks it cannot do", not "the system is secure".

### Responsible handling

Run attack generators only against your own system. Do not publish working attack strings against real products. If you find a weakness in a third-party model or tool, report it privately to its owner before writing about it.

### Check your understanding

1. Why build the evaluation harness before the first defence?
2. How would you make it hard for code to drop provenance labels by accident?
3. What should the gateway do if the policy engine crashes mid-request?

## Chapter 12. Which chapters does each milestone need?

| Milestone | Hours | Chapters | What to have ready |
|---|---|---|---|
| m1 Threat model and trust-labelled gateway | 24 | 1, 2, 3, 11 | Threat model doc, trust labels in prompt assembly, audit log, baseline harness run |
| m2 Injection detection baseline | 28 | 3, 4 | Heuristic and classifier detectors, spotlighting, ROC curves on held-out data |
| m3 Capability isolation | 36 | 5, 6 | Planner and quarantined reader, labelled values, policy engine with full unit tests |
| m4 Sandboxed tools and exfiltration controls | 30 | 6, 7, 8 | bubblewrap broker, egress proxy, output filter, 30+ sandbox tests in CI |
| m5 Red-teaming harness and evaluation | 32 | 9, 10 | Four configurations, static and adaptive attacks, canaries, intervals, write-up |

The harness skeleton starts in m1 and grows in every milestone; m5 is where it becomes complete and adaptive.

### Fitting it into October

October has 31 days, about 4.4 weeks, so 150 hours is about 34 hours a week. A plan that fits:

| Week | Hours | Work |
|---|---|---|
| 1 | 34 | m1 (24 h), then start m2: threat model, gateway, baseline harness run, heuristics |
| 2 | 34 | finish m2 (ROC curves on held-out data), start m3: labelled values and the policy engine |
| 3 | 34 | finish m3 (planner, quarantined reader, policy tests), start m4: bwrap broker with Landlock and limits |
| 4 | 34 | finish m4 (egress proxy, output filter, 30+ tests in CI), start m5: full static runs |
| last 3 days | 14 | finish m5: adaptive attacks, intervals, write-up |

If a week overruns, cut a stretch goal or the number of adaptive attack variants, not the baseline, the policy tests or the intervals.

## Further reading

**From the Library**

- Defeating Prompt Injections by Design (CaMeL)
- AgentDojo: A Dynamic Environment to Evaluate Prompt Injection Attacks and Defenses for LLM Agents
- Design Patterns for Securing LLM Agents against Prompt Injections
- The Dual LLM pattern for building AI assistants that can resist prompt injection
- The lethal trifecta for AI agents: private data, untrusted content, and external communication
- The Instruction Hierarchy: Training LLMs to Prioritize Privileged Instructions
- Not what you've signed up for: Compromising Real-World LLM-Integrated Applications with Indirect Prompt Injection
- OWASP Top 10 for LLM Applications 2025
- Universal and Transferable Adversarial Attacks on Aligned Language Models
- HarmBench: A Standardized Evaluation Framework for Automated Red Teaming and Robust Refusal
- Llama Guard: LLM-based Input-Output Safeguard for Human-AI Conversations
- Constitutional Classifiers: Defending against Universal Jailbreaks across Thousands of Hours of Red Teaming
- garak: LLM vulnerability scanner
- bubblewrap; Landlock: unprivileged access control; Introduction to gVisor security; Firecracker: The Jailer
- sandbox-runtime: lightweight OS-level sandboxing for agents; Beyond permission prompts: making Claude Code more secure and autonomous
- The Four Question Framework for Threat Modeling
- Security Engineering (3rd edition), by Ross Anderson
- Introduction to AI Safety, Ethics, and Society

**Official and primary sources**

- The AgentDojo repository and documentation, for running the suites.
- InjecAgent: Benchmarking Indirect Prompt Injections in Tool-Integrated Large Language Model Agents (Zhan and colleagues, 2024).
- Defending Against Indirect Prompt Injection Attacks With Spotlighting (Hines and colleagues, 2024).
- The Attacker Moves Second: Stronger Adaptive Attacks Bypass Defenses against LLM Jailbreaks and Prompt Injections (Nasr, Carlini and colleagues, 2025).
- Obfuscated Gradients Give a False Sense of Security (Athalye, Carlini and Wagner, 2018) and On Adaptive Attacks to Adversarial Example Defenses (Tramèr and colleagues, 2020).
- The Confused Deputy (Norm Hardy, 1988).
- The bubblewrap, seccomp and Landlock manual pages for your kernel version.
