/**
 * The Library's Filters sheet: topics, time and presets, all in the URL (`topics=react,testing`, `time=short`), so a
 * filtered list can be linked to and the assistant can open one. A topic matches a resource by its tags, or by words
 * in its title: most of the Library was written before tags were, and a title that says "Kubernetes" is enough.
 */
export interface Topic {
  key: string;
  label: string;
  /** Tags that mean it; the key itself always does. */
  tags?: readonly string[];
  /** Whole words or phrases in the title, lower case. A trailing * matches any ending. */
  words?: readonly string[];
}
export interface TopicGroup {
  label: string;
  topics: readonly Topic[];
}

const t = (key: string, label: string, words: readonly string[] = [], tags: readonly string[] = []): Topic => ({ key, label, words, tags });

export const TOPIC_GROUPS: readonly TopicGroup[] = [
  {
    label: 'Software foundations',
    topics: [
      t('data-structures', 'Data structures', ['data structure*', 'hash table*', 'linked list*']),
      t('algorithms', 'Algorithms', ['algorithm*', 'dynamic programming', 'leetcode']),
      t('oop', 'Object-oriented', ['object oriented', 'oop']),
      t('design-patterns', 'Design patterns', ['design pattern*']),
      t('functional', 'Functional', ['functional programming', 'haskell', 'ocaml', 'elixir', 'clojure']),
      t('git', 'Git', ['git', 'github']),
      t('testing', 'Testing', ['testing', 'unit test*', 'test driven', 'tdd', 'playwright', 'pytest', 'fuzzing']),
      t('debugging', 'Debugging', ['debug*', 'gdb', 'lldb', 'devtools']),
      t('code-review', 'Code review', ['code review*']),
      t('refactoring', 'Refactoring', ['refactor*', 'legacy code', 'clean code']),
    ],
  },
  {
    label: 'Languages',
    topics: [
      t('python', 'Python', ['python', 'pytorch', 'django', 'fastapi']),
      t('javascript', 'JavaScript', ['javascript', 'js', 'node']),
      t('typescript', 'TypeScript', ['typescript']),
      t('java', 'Java', ['java', 'jvm', 'spring boot']),
      t('kotlin', 'Kotlin', ['kotlin']),
      t('swift', 'Swift', ['swift', 'swiftui']),
      t('csharp', 'C#', ['c#', 'dotnet', '.net', 'asp.net']),
      t('go', 'Go', ['golang', 'effective go', 'go programming']),
      t('rust', 'Rust', ['rust', 'rustlings']),
      t('c-cpp', 'C and C++', ['c++', 'c programming', 'cpp'], ['cpp']),
    ],
  },
  {
    label: 'Web, apps and games',
    topics: [
      t('web-basics', 'HTML and the web', ['html', 'web development', 'how the web works']),
      t('frontend', 'Frontend', ['frontend', 'front end', 'vue', 'svelte', 'angular']),
      t('react', 'React', ['react', 'next.js', 'nextjs']),
      t('css-design', 'CSS and design', ['css', 'tailwind*', 'ui design', 'design system*']),
      t('backend', 'Backend', ['backend', 'back end']),
      t('full-stack', 'Full stack', ['full stack', 'fullstack']),
      t('api-design', 'APIs', ['api', 'apis', 'graphql', 'grpc', 'openapi', 'rest']),
      t('auth', 'Sign-in and auth', ['oauth*', 'authentication', 'webauthn', 'passkey*']),
      t('accessibility', 'Accessibility', ['accessib*', 'wcag', 'aria']),
      t('web-performance', 'Web performance', ['web performance', 'core web vitals', 'lighthouse']),
      t('android', 'Android', ['android', 'jetpack']),
      t('ios', 'iPhone apps', ['ios', 'swiftui', 'xcode'], ['swiftui']),
      t('mobile', 'Mobile', ['mobile', 'flutter', 'react native', 'android', 'ios'], ['android', 'ios']),
      t('phone-automation', 'Controlling phones', ['appium', 'adb', 'androidworld']),
      t('desktop', 'Desktop apps', ['electron', 'tauri']),
      t('game-dev', 'Game development', ['game', 'games', 'gamedev', 'unity', 'unreal', 'godot'], ['games', 'game-engines', 'godot', 'unity', 'unreal']),
      t('graphics', '3D graphics', ['graphics', 'ray tracing', 'vulkan', 'opengl', 'webgpu', 'shader*', 'render*'], ['rendering', 'ray-tracing', 'webgpu', 'shaders', 'real-time-rendering']),
    ],
  },
  {
    label: 'Systems and cloud',
    topics: [
      t('architecture', 'Software architecture', ['software architecture', 'microservice*', 'domain driven']),
      t('system-design', 'System design', ['system design', 'data intensive']),
      t('distributed-systems', 'Distributed systems', ['distributed system*', 'consensus', 'raft', 'paxos', 'kafka']),
      t('databases', 'Databases', ['database*', 'sql', 'postgres*', 'sqlite', 'redis', 'mongodb']),
      t('containers', 'Containers', ['docker', 'container*', 'podman'], ['docker']),
      t('kubernetes', 'Kubernetes', ['kubernetes', 'k8s', 'helm']),
      t('cloud', 'Cloud', ['aws', 'azure', 'google cloud', 'cloud', 'cloudflare', 'serverless'], ['aws']),
      t('ci-cd', 'CI/CD', ['ci', 'github actions', 'continuous integration', 'continuous delivery']),
      t('infrastructure-as-code', 'Infrastructure as code', ['terraform', 'opentofu', 'pulumi', 'ansible']),
      t('observability', 'Observability', ['observability', 'opentelemetry', 'prometheus', 'grafana', 'monitoring']),
      t('operating-systems', 'Operating systems', ['operating system*', 'linux', 'kernel']),
      t('networking', 'Networking', ['network programming', 'tcp', 'tcp/ip', 'quic', 'computer network*', 'networking']),
      t('compilers', 'Compilers', ['compiler*', 'interpreter*', 'llvm', 'mlir']),
      t('performance', 'Performance', ['performance', 'profiling', 'optimization', 'optimizing']),
      t('security', 'Security', ['security', 'hacking', 'cryptograph*', 'owasp', 'pentest*', 'malware']),
    ],
  },
  {
    label: 'AI',
    topics: [
      t('machine-learning', 'Machine learning', ['machine learning', 'scikit learn', 'xgboost']),
      t('deep-learning', 'Deep learning', ['deep learning', 'neural network*']),
      t('transformers', 'Transformers', ['transformer', 'transformers', 'attention']),
      t('llm-training', 'Training LLMs', ['pretraining', 'large language models', 'llm training'], ['distributed-training']),
      t('post-training', 'Fine-tuning and RLHF', ['fine tun*', 'finetun*', 'rlhf', 'dpo', 'lora', 'grpo']),
      t('reinforcement-learning', 'Reinforcement learning', ['reinforcement learning', 'deep rl']),
      t('diffusion', 'Diffusion models', ['diffusion model*', 'stable diffusion', 'flow matching']),
      t('video-generation', 'Video generation', ['video generation', 'text to video']),
      t('world-models', 'World models', ['world model*', 'dreamer*', 'genie']),
      t('continual-learning', 'Continual learning', ['continual learning', 'lifelong learning']),
      t('self-improvement', 'Self-improving AI', ['self improv*', 'recursive*', 'self play']),
      t('interpretability', 'Interpretability', ['interpretab*', 'sparse autoencoder*']),
      t('inference', 'Inference', ['vllm', 'sglang', 'tensorrt', 'quantiz*', 'llm inference'], ['quantization']),
      t('on-device-ai', 'AI on phones', ['on device', 'llama.cpp', 'core ml', 'litert'], ['on-device-ml']),
      t('voice-assistant', 'Voice assistants', ['voice assistant*', 'speech recognition', 'wake word', 'text to speech', 'whisper']),
      t('agents', 'AI agents', ['agent', 'agents', 'agentic'], ['multi-agent', 'agent-evals', 'agent-safety']),
      t('agentic-coding', 'Coding with agents', ['claude code', 'codex', 'cursor', 'copilot', 'vibe coding'], ['spec-driven']),
      t('agent-harness', 'Agent harnesses', ['harness*']),
      t('agent-skills', 'Skills and plugins', ['agent skills', 'claude skills'], ['agent-plugins']),
      t('context-engineering', 'Context engineering', ['context engineering', 'prompt engineering', 'prompting']),
      t('mcp', 'MCP', ['mcp', 'model context protocol']),
      t('evals', 'Evaluating AI', ['evals', 'benchmark*'], ['agent-evals', 'evaluation']),
      t('robotics', 'Robotics', ['robot*', 'ros', 'ros 2', 'slam'], ['ros2', 'slam']),
    ],
  },
  {
    label: 'Engineering',
    topics: [
      t('mechanical', 'Mechanical', ['machine design', 'mechanics of materials', 'mechanical*', 'cad', 'machining', 'statics'], ['machine-design', 'cad', 'statics', 'mechanics-of-materials', 'machining', 'hvac', 'welding', 'manufacturing']),
      t('fluids-heat', 'Fluids and heat', ['fluid*', 'heat transfer', 'thermodynamics', 'turbulence', 'cfd', 'openfoam'], ['fluid-mechanics', 'heat-transfer', 'thermodynamics', 'turbulence', 'cfd']),
      t('electrical', 'Electrical and electronics', ['circuit*', 'electronics', 'power electronics', 'electrical*', 'op amp*'], ['circuits', 'power-electronics', 'high-voltage', 'pcb']),
      t('embedded', 'Embedded', ['embedded', 'arduino', 'microcontroller*', 'rtos', 'stm32', 'esp32'], ['rtos']),
      t('chips', 'Chips and FPGAs', ['fpga*', 'verilog', 'vlsi', 'rtl', 'chip design', 'computer architecture', 'risc v'], ['digital-logic', 'computer-architecture', 'vlsi', 'fpga']),
      t('chemical-engineering', 'Chemical', ['chemical engineering', 'process control', 'reactor design', 'distillation'], ['reactor-design']),
      t('aerospace', 'Aerospace', ['aerospace', 'rocket*', 'spacecraft', 'orbital*', 'aerodynamic*', 'aircraft', 'astrodynamics'], ['aerodynamics']),
      t('nuclear-fusion', 'Nuclear and fusion', ['fusion', 'tokamak*', 'plasma*', 'nuclear', 'neutron*'], ['fusion', 'tokamak', 'stellarator', 'tritium', 'plasma-physics', 'neutronics']),
      t('solar-energy', 'Solar and energy', ['solar', 'photovoltaic*', 'wind energy', 'battery', 'batteries', 'renewable*'], ['photovoltaics', 'wind', 'batteries']),
      t('civil', 'Civil and structural', ['structural*', 'civil engineering', 'concrete', 'geotechnical', 'soil mechanics'], ['structural-design', 'water', 'geotechnical']),
      t('bioengineering', 'Bioengineering', ['biomedical*', 'bioengineering', 'biomechanics', 'medical device*', 'tissue engineering', 'synthetic biology'], ['medical-devices', 'biomechanics', 'synthetic-biology']),
      t('simulation', 'Simulation', ['simulation*', 'finite element*', 'numerical methods'], ['finite-element', 'numerical-methods', 'simulation-tools']),
    ],
  },
  {
    label: 'Science and mathematics',
    topics: [
      t('calculus', 'Calculus', ['calculus', 'differential equations']),
      t('linear-algebra', 'Linear algebra', ['linear algebra', 'matrix', 'matrices']),
      t('statistics', 'Statistics', ['statistic*', 'probability', 'bayesian'], ['probability', 'bayesian', 'biostatistics']),
      t('physics', 'Physics', ['physics', 'quantum mechanics', 'relativity', 'electromagnetism'], ['classical-mechanics', 'quantum-mechanics', 'electromagnetism', 'waves']),
      t('chemistry', 'Chemistry', ['chemistry', 'spectroscopy'], ['general-chemistry', 'organic-chemistry', 'inorganic-chemistry', 'analytical-chemistry', 'physical-chemistry', 'spectroscopy', 'biochemistry']),
      t('biology', 'Biology', ['biology', 'evolution*', 'ecology'], ['cell-biology', 'molecular-biology', 'general-biology', 'evolution', 'ecology', 'microbiology']),
      t('genetics', 'Genetics', ['genetic*', 'genom*', 'bioinformatic*', 'crispr'], ['genomics', 'bioinformatics', 'clinical-genetics']),
      t('space-earth', 'Space and Earth', ['astronomy', 'astrophysics', 'cosmology', 'geology', 'climate'], ['astrophysics', 'cosmology', 'geology', 'climate']),
    ],
  },
  {
    label: 'Medicine and health',
    topics: [
      t('anatomy', 'Anatomy', ['anatomy', 'histology'], ['neuroanatomy', 'histology']),
      t('physiology', 'Physiology', ['physiology', 'pathophysiology'], ['endocrinology']),
      t('pharmacology', 'Pharmacology', ['pharmac*', 'drug*'], ['clinical-trials']),
      t('disease', 'Diseases and immunity', ['patholog*', 'immunolog*', 'infectious*', 'cancer', 'oncology'], ['immunology', 'infectious-disease', 'pathology']),
      t('neuroscience', 'Neuroscience', ['neuroscience', 'brain'], ['neuroanatomy']),
      t('clinical', 'Clinical skills', ['clinical*', 'usmle', 'ecg', 'first aid', 'nursing', 'patient*'], ['clinical-skills', 'ecg', 'medical-imaging', 'nursing']),
      t('public-health', 'Public health', ['public health', 'epidemiology', 'global health'], ['epidemiology']),
    ],
  },
  {
    label: 'Business, society and arts',
    topics: [
      t('business', 'Business', ['business', 'startup*', 'management', 'entrepreneur*'], ['management', 'business-analytics', 'strategy']),
      t('finance', 'Finance and accounting', ['finance', 'financial', 'accounting', 'investing'], ['accounting', 'investing']),
      t('economics', 'Economics', ['economics', 'econom*'], ['macroeconomics', 'microeconomics']),
      t('marketing', 'Marketing', ['marketing', 'seo']),
      t('law', 'Law and policy', ['law', 'legal', 'constitution*'], ['regulation', 'policy']),
      t('teaching', 'Teaching', ['teaching', 'pedagog*', 'education']),
      t('world-languages', 'Learning languages', ['english', 'spanish', 'chinese', 'mandarin', 'ielts', 'toefl', 'arabic', 'russian', 'german', 'french', 'japanese', 'korean'], ['english', 'mandarin']),
      t('arts', 'Art, music and film', ['drawing', 'painting', 'music', 'film', 'photography', 'art history'], ['art-history', 'film', 'music', 'photography', 'drawing']),
    ],
  },
];

export const TOPICS: readonly Topic[] = TOPIC_GROUPS.flatMap((g) => g.topics);
const BY_KEY = new Map(TOPICS.map((x) => [x.key, x]));
export const topicLabel = (key: string): string => BY_KEY.get(key)?.label ?? key;

/** `topics=` from the URL: known topics only, each once. */
export function topicsFrom(value: string | null | undefined): string[] {
  return [...new Set((value ?? '').split(',').filter((k) => BY_KEY.has(k)))];
}

/** A title as words between single spaces, keeping what names carry: C++, C#, .NET, llama.cpp, TCP/IP. */
const plain = (title: string): string => ' ' + title.toLowerCase().replace(/[^\p{L}\p{N}+#./]+/gu, ' ').replace(/[./]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim() + ' ';

const TAGS = new Map<string, string[]>();
for (const topic of TOPICS) for (const tag of [topic.key, ...(topic.tags ?? [])]) TAGS.set(tag, [...(TAGS.get(tag) ?? []), topic.key]);
const WORDS = TOPICS.flatMap((topic) => (topic.words ?? []).map((w) => ({ key: topic.key, find: w.endsWith('*') ? ' ' + w.slice(0, -1) : ' ' + w + ' ' })));

const found = new WeakMap<object, ReadonlySet<string>>();
/** The topics a resource is about. Worked out once per row (the rows are constant while the page is open). */
export function topicsOf(item: { title: string; tags?: readonly string[] | undefined }): ReadonlySet<string> {
  const known = found.get(item);
  if (known) return known;
  const keys = new Set<string>();
  for (const tag of item.tags ?? []) for (const key of TAGS.get(tag) ?? []) keys.add(key);
  const title = plain(item.title);
  for (const w of WORDS) if (!keys.has(w.key) && title.includes(w.find)) keys.add(w.key);
  found.set(item, keys);
  return keys;
}

/** How long it takes, in the words a person with an evening or a month would use. Rows with no hours are reference. */
export const TIMES = [
  { key: 'short', label: 'Up to 2 hours', min: 0.01, max: 2 },
  { key: 'day', label: '2 to 10 hours', min: 2, max: 10 },
  { key: 'weeks', label: '10 to 40 hours', min: 10, max: 40 },
  { key: 'months', label: 'Over 40 hours', min: 40, max: Infinity },
  { key: 'reference', label: 'To look things up', min: -1, max: 0 },
] as const;
export type TimeKey = (typeof TIMES)[number]['key'];
export const timeFrom = (value: string | null | undefined): TimeKey | null => TIMES.find((x) => x.key === value)?.key ?? null;
export function inTime(hours: number, key: TimeKey): boolean {
  const time = TIMES.find((x) => x.key === key)!;
  return hours > time.min && hours <= time.max;
}

/** Ready-made combinations: each replaces every filter with its own. */
export const PRESETS: readonly { key: string; label: string; set: Readonly<Record<string, string>> }[] = [
  { key: 'zero', label: 'Start from zero', set: { lvl: 'intro', cost: 'free', rating: '4' } },
  { key: 'evening', label: 'One free evening', set: { time: 'short', cost: 'free', rating: '4' } },
  { key: 'practice', label: 'Practise', set: { type: 'practice', rating: '4' } },
  { key: 'certificate', label: 'Get a certificate', set: { pick: 'certificates' } },
  { key: 'best', label: 'The best there is', set: { rating: '5' } },
  { key: 'deep', label: 'Go deep', set: { lvl: 'advanced', time: 'weeks', rating: '4' } },
];
