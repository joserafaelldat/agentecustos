const Anthropic = require('@anthropic-ai/sdk');

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const SYSTEM_PROMPT = `Você é um especialista em análise de custos de transporte de resíduos.
Sua tarefa é extrair dados estruturados de mensagens do Slack sobre fechamentos e custos de transportadores.

Regras:
- Extraia UMA entrada por combinação de (transportador + gerador + tipo de resíduo)
- Tipo de Cobrança deve ser EXATAMENTE um desses valores: "Equipamentos", "Peso", "Fixo", "Coleta", "Não mapeado"
- Se não encontrar um campo, use null
- Responda SOMENTE com um array JSON válido, sem texto adicional, sem markdown

Estrutura de cada item do array:
{
  "transportador": "nome do transportador/parceiro",
  "gerador": "nome do gerador/cliente",
  "tipo_residuo": "tipo do resíduo (ex: Não Reciclável, Reciclável, Efluente)",
  "tipo_embalagem": "tipo da embalagem (ex: Contêiner, Saco, Caçamba, VUC)",
  "tipo_cobranca": "Equipamentos | Peso | Fixo | Coleta | Não mapeado",
  "valor_cobrado": "valor base cobrado (ex: R$ 4.000,00)",
  "minimo": "quantidade ou valor mínimo (ex: 50 contêineres, R$ 200,00)",
  "maximo": "limite máximo antes de cobrar valor extra (ex: 50 contêineres)",
  "valor_extra": "valor cobrado quando ultrapassa o máximo (ex: R$ 92,00/contêiner)"
}`;

async function mapFreightCosts(threadText) {
  const response = await client.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 2000,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: `Extraia os dados de custo de transporte das mensagens abaixo:\n\n${threadText}`,
      },
    ],
  });

  const content = response.content[0].text.trim();

  try {
    return JSON.parse(content);
  } catch {
    // Tenta extrair JSON mesmo com texto ao redor
    const match = content.match(/\[[\s\S]*\]/);
    if (match) return JSON.parse(match[0]);
    return null;
  }
}

module.exports = { mapFreightCosts };
