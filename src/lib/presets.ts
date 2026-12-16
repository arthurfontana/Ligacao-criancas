/** Atalhos de missão (textos da referência). `{n}` vira o nome da criança. */

export type Preset = {
  rotulo: string;
  /** Texto para o Papai Noel. */
  texto: string;
  /** Texto alternativo para personagens com foto (quando o de cima fala de Natal). */
  textoFoto?: string;
};

export const PRESETS: Preset[] = [
  {
    rotulo: "Pedido de presente",
    texto:
      "Papai Noel, conversa com {n} e tenta descobrir o que quer ganhar de aniversário. Pergunte detalhes (cor, tamanho, personagem) e repita o pedido no final para confirmar.",
  },
  {
    rotulo: "Comer direitinho",
    texto:
      "Papai Noel, {n} não está comendo direito e combinamos que você só traria presente se comesse. Explique com carinho que comida dá força e energia para crescer e faça um combinado de comer o almoço e a janta, inclusive os legumes.",
  },
  {
    rotulo: "Respeitar papai e mamãe",
    texto:
      "Papai Noel, {n} não está respeitando o papai e a mamãe. Converse sobre ouvir os pais, falar com educação e ajudar em casa, e peça um combinado concreto.",
  },
  {
    rotulo: "Dormir na hora",
    texto:
      "Papai Noel, {n} não quer ir dormir. Explique que dormir cedo deixa forte e feliz e combine de ir para a cama na hora, sem birra.",
  },
  {
    rotulo: "Escovar os dentes",
    texto:
      "Papai Noel, {n} reclama para escovar os dentes. Incentive escovar de manhã e à noite, de um jeito divertido.",
  },
  {
    rotulo: "Arrumar os brinquedos",
    texto:
      "Papai Noel, combine com {n} de guardar os brinquedos depois de brincar, como os duendes fazem na oficina.",
  },
  {
    rotulo: "Só bater papo",
    texto:
      "Bate-papo livre e divertido de Natal: conte da oficina, das renas e da Mamãe Noel, pergunte como foi o ano e elogie.",
    textoFoto:
      "Bate-papo livre e divertido: pergunte como foi o dia, do que {n} gosta de brincar e elogie bastante.",
  },
];

/** Troca `{n}` pelo nome da criança ("a criança" se estiver vazio). */
export function trocarNome(texto: string, nome: string): string {
  return texto.replace(/\{n\}/g, nome.trim() || "a criança");
}

/**
 * Texto do atalho para esta ligação. Com personagem de foto, "Papai Noel" vira o nome dele
 * (ex.: "Vovó Lúcia, conversa com Lucas...").
 */
export function textoDoPreset(p: Preset, nomeCrianca: string, personagemFoto?: string): string {
  const base = personagemFoto && p.textoFoto ? p.textoFoto : p.texto;
  const comNome = trocarNome(base, nomeCrianca);
  const outro = personagemFoto?.trim();
  return outro ? comNome.replace(/Papai Noel/g, outro) : comNome;
}

/** Acrescenta o texto à missão que já existe (numa linha nova), sem repetir. */
export function juntarMissao(atual: string, novo: string): string {
  const a = atual.trim();
  if (!a) return novo;
  if (a.includes(novo)) return a;
  return `${a}\n${novo}`;
}
