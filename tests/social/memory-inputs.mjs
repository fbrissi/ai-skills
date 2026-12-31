// Inputs of the "a profile without social_memory behaves as before" test. The fixture without-memory.json is what the
// scripts returned for them before the social memory existed.
const metrics = (likes) => ({ likes, comments: Math.round(likes / 10) });
const post = (id, likes, at, extra = {}) => ({ id: `instagram:${id}`, source: "instagram", network: "instagram", competitor: "Acme", query: null, url: `https://www.instagram.com/p/${id}/`, published_at: at, format: "reel", content_type: "reels_shorts", title: null, excerpt: `Trecho curto da peça ${id}`, metrics: likes === null ? {} : metrics(likes), meta: {}, ...extra });

export const collection = () => ({
  schema_version: 1,
  generated_at: "2026-11-27T15:00:00.000Z",
  window: { since: "2026-11-20T15:00:00.000Z", until: "2026-11-27T15:00:00.000Z", lookback_days: 7 },
  sources: { instagram: { status: "ok", count: 7 } },
  accounts: { Acme: { instagram: { followers: 5400 } } },
  warnings: [],
  items: [
    post("a", 100, "2026-11-21T15:00:00Z"),
    post("b", 100, "2026-11-21T15:00:00Z"),
    post("c", 100, "2026-11-21T15:00:00Z"),
    post("d", 300, "2026-11-21T15:00:00Z", { excerpt: "Seu contador pediu as notas de novembro? Veja como exportar tudo" }),
    post("e", 60, "2026-11-21T15:00:00Z"),
    post("f", null, "2026-11-22T15:00:00Z"),
    { ...post("g", 900, "2026-11-22T15:00:00Z"), competitor: null, query: "termo" },
  ],
});

export const analysis = () => ({
  items: {
    "instagram:d": { hook: "pergunta do contador", offer: null, theme: "fechamento", pain: "month-end", structure: "problem-first", anatomy: { hook_type: "pergunta", pain: "fechamento do mês", turn: "mostra a exportação", demonstration: "tela do sistema", offer: null, call_to_action: "salvar o post", length: "30 s" } },
    "instagram:a": { hook: "lista de erros", pain: null, structure: null },
  },
  themes: [{ theme: "fechamento", competitors: ["Acme"], evidence: ["instagram:d"] }],
  gaps: [],
  counter_angles: [{ id: "ca-1", angle: "Mostrar o arquivo único", claim: "Exporta o lote em um arquivo", answers: ["instagram:d"] }],
  patterns: [{ id: "p-1", pattern: "abre com a cobrança de outra pessoa", evidence: ["instagram:d"], adapt: "abrir com o cliente cobrando a nota", claim: "Exporta o lote em um arquivo" }],
  pain_suggestions: [{ statement: "O cliente cobra a nota no fim de semana", evidence: ["instagram:d"], claim: "Exporta o lote em um arquivo" }],
});

export const claims = ["Exporta o lote em um arquivo"];

export const params = (extra = {}) => ({
  language: "pt-BR",
  timezone: "America/Sao_Paulo",
  competitor_watch: { competitors: [{ name: "Acme", site: "https://acme.example", handles: { instagram: "acme" } }], keywords: ["termo"] },
  platforms: { facebook: { days: ["mon", "tue", "wed", "thu", "fri"], times: ["12:00"], formats: ["photo"] } },
  story: { structures: { "problem-first": { beats: ["hook", "pain", "solution"], weight: 2 }, "question-answer": { beats: ["hook", "solution", "cta"] } }, selection: { order: "performance" } },
  pains: ["month-end", "wrong-tax", "lost-files", "slow-support"].map((id, index) => ({ id, statement: `Pain ${id}`, strengths: ["export"], priority: index + 1, source: "docs/interviews.md" })),
  ...extra,
});

export const profileText = (config) => `# Social content: Example\n\n## Allowed claims\n${claims.map((claim) => `- ${claim} (source: docs/product.md)`).join("\n")}\n\n## Strengths to feature\n| Rank | Id | Strength | Mechanism | Source | Min share per batch |\n|---|---|---|---|---|---|\n| 1 | export | Export | The batch leaves in one file | docs/product.md | 1 item |\n\n## Parameters\n\n\`\`\`json\n${JSON.stringify(config, null, 2)}\n\`\`\`\n`;
