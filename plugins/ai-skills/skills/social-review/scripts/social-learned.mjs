// What a batch learned from the social memory: the learnings each item really follows, and the review issue's section
// about them. Built only from the ids and numbers the plan recorded in the manifest.

const UNUSED_MAX = 5;

const TEXT = {
  pt: {
    heading: "O que aprendemos e o que mudou neste plano",
    type: { pain: "Dor", structure: "Estrutura" },
    source: { "own-results": "posts nossos", competitors: "posts de concorrentes" },
    status: { confirmed: "confirmado", candidate: "ainda candidato" },
    learning: (what, { lift, sample, source, status, week }) => `${what}: ${lift}x a mediana em ${sample} ${source} (${status}, última confirmação em ${week}).`,
    followed: (ids) => `Seguido por ${ids}.`,
    unused: "Não usado neste lote.",
    explore: (ids) => `Ideias novas em teste: ${ids}.`,
    priority: (ids) => `Pela prioridade do perfil, sem aprendizado confirmado: ${ids}.`,
  },
  en: {
    heading: "What we learned and what changed in this plan",
    type: { pain: "Pain", structure: "Structure" },
    source: { "own-results": "posts of ours", competitors: "competitor posts" },
    status: { confirmed: "confirmed", candidate: "still a candidate" },
    learning: (what, { lift, sample, source, status, week }) => `${what}: ${lift}x the median in ${sample} ${source} (${status}, last confirmed in ${week}).`,
    followed: (ids) => `Followed by ${ids}.`,
    unused: "Not used in this batch.",
    explore: (ids) => `New ideas being tried: ${ids}.`,
    priority: (ids) => `By the profile's priority, without a confirmed learning: ${ids}.`,
  },
};

/** Ids of the learnings an item follows: those the plan recorded whose pain or structure the item still has. */
export function itemLearnings(item) {
  return (item.learnings ?? []).filter((id) => {
    const [, type, key] = String(id).split(":");
    return ["pain", "structure"].includes(type) && item[type] === key;
  });
}

/** The section of the review issue, or [] for a batch planned without learnings. */
export function learnedLines(manifest) {
  const items = manifest.items ?? [];
  const learnings = manifest.learnings ?? [];
  if (!learnings.length) return [];
  const language = String(manifest.language).toLowerCase().startsWith("pt") ? "pt" : "en";
  const text = TEXT[language];
  const list = (entries) => entries.map(({ id }) => `\`${id}\``).join(", ");
  const number = new Intl.NumberFormat(manifest.language, { maximumFractionDigits: 2 });
  const line = ({ id, status, lift, sample, last_confirmed: week }, use) => {
    const [source, type, key] = id.split(":");
    return `- ${text.learning(`${text.type[type]} \`${key}\``, { lift: number.format(lift), sample, source: text.source[source], status: text.status[status], week })} ${use}`;
  };
  const followers = (id) => items.filter((item) => itemLearnings(item).includes(id));
  const followed = learnings.filter(({ id }) => followers(id).length);
  const unused = learnings.filter((entry) => !followed.includes(entry) && entry.status === "confirmed").slice(0, UNUSED_MAX);
  const explore = items.filter((item) => item.selection === "explore");
  const priority = items.filter((item) => item.selection !== "explore" && !itemLearnings(item).length);
  return [
    `### ${text.heading}`,
    "",
    ...followed.map((entry) => line(entry, text.followed(list(followers(entry.id))))),
    ...unused.map((entry) => line(entry, text.unused)),
    ...(explore.length ? [`- ${text.explore(list(explore))}`] : []),
    ...(priority.length ? [`- ${text.priority(list(priority))}`] : []),
    "",
  ];
}
