require('dotenv').config();
const { App } = require('@slack/bolt');
const { mapFreightCosts } = require('./claude');
const { appendToSheet } = require('./sheets');

const app = new App({
  token: process.env.SLACK_BOT_TOKEN,
  signingSecret: process.env.SLACK_SIGNING_SECRET,
  socketMode: true,
  appToken: process.env.SLACK_APP_TOKEN,
});

// Pendências aguardando confirmação: { userId: { dados, channel, thread_ts, messageTs } }
const pending = {};

// ─────────────────────────────────────────
// Quando o bot é mencionado
// ─────────────────────────────────────────
app.event('app_mention', async ({ event, client, say }) => {
  const text = event.text || '';
  const userId = event.user;
  const channel = event.channel;
  const thread_ts = event.thread_ts || event.ts;

  // Ignorar mensagens que são respostas de botões (tratadas pelo action handler)
  if (text.toLowerCase().includes('confirmar') || text.toLowerCase().includes('cancelar')) return;

  try {
    // 1. Avisar que está lendo
    await say({
      thread_ts,
      text: '🔍 Lendo a thread e mapeando os custos...',
    });

    // 2. Buscar as mensagens da thread via API do Slack
    const result = await client.conversations.replies({
      channel,
      ts: thread_ts,
      limit: 200,
    });

    const mensagens = (result.messages || [])
      .map(m => m.text)
      .filter(Boolean)
      .join('\n\n');

    // 3. Enviar para o Claude extrair os dados
    const dados = await mapFreightCosts(mensagens);

    if (!dados || dados.length === 0) {
      await say({
        thread_ts,
        text: '❌ Não consegui identificar dados de custo de frete nessa thread. Verifique se ela contém informações de transportador, tipo de resíduo e valores.',
      });
      return;
    }

    // 4. Montar resumo formatado
    const resumo = formatarResumo(dados);

    // 5. Salvar pendente e postar com botões de confirmação
    pending[userId] = { dados, channel, thread_ts };

    await say({
      thread_ts,
      blocks: [
        {
          type: 'section',
          text: { type: 'mrkdwn', text: resumo },
        },
        {
          type: 'section',
          text: { type: 'mrkdwn', text: '*Posso inserir esses dados na planilha de custos?*' },
        },
        {
          type: 'actions',
          elements: [
            {
              type: 'button',
              text: { type: 'plain_text', text: '✅ Confirmar e salvar' },
              style: 'primary',
              action_id: 'confirmar_custos',
              value: userId,
            },
            {
              type: 'button',
              text: { type: 'plain_text', text: '❌ Cancelar' },
              style: 'danger',
              action_id: 'cancelar_custos',
              value: userId,
            },
          ],
        },
      ],
    });
  } catch (err) {
    console.error('Erro ao processar menção:', err);
    await say({
      thread_ts,
      text: '⚠️ Ocorreu um erro ao processar essa thread. Tente novamente.',
    });
  }
});

// ─────────────────────────────────────────
// Botão: Confirmar
// ─────────────────────────────────────────
app.action('confirmar_custos', async ({ body, ack, client }) => {
  await ack();

  const userId = body.actions[0].value;
  const p = pending[userId];
  const channel = body.channel?.id;
  const thread_ts = body.message?.thread_ts || body.message?.ts;

  if (!p) {
    await client.chat.postMessage({
      channel,
      thread_ts,
      text: '⚠️ Nenhum dado pendente encontrado. Mencione o bot novamente para reiniciar.',
    });
    return;
  }

  try {
    await appendToSheet(p.dados);
    delete pending[userId];

    const linhas = p.dados.length;
    await client.chat.postMessage({
      channel,
      thread_ts,
      text: `✅ *${linhas} linha${linhas > 1 ? 's' : ''} inserida${linhas > 1 ? 's' : ''} com sucesso na planilha de custos!*\n<https://docs.google.com/spreadsheets/d/${process.env.GOOGLE_SHEET_ID}|Abrir planilha>`,
    });
  } catch (err) {
    console.error('Erro ao salvar na planilha:', err);
    await client.chat.postMessage({
      channel,
      thread_ts,
      text: '❌ Erro ao gravar na planilha. Verifique as permissões da Service Account e tente novamente.',
    });
  }
});

// ─────────────────────────────────────────
// Botão: Cancelar
// ─────────────────────────────────────────
app.action('cancelar_custos', async ({ body, ack, client }) => {
  await ack();

  const userId = body.actions[0].value;
  delete pending[userId];

  await client.chat.postMessage({
    channel: body.channel?.id,
    thread_ts: body.message?.thread_ts || body.message?.ts,
    text: '🚫 Operação cancelada. Nenhum dado foi salvo.',
  });
});

// ─────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────
function formatarResumo(dados) {
  const linhas = dados.map((d, i) => {
    return [
      `*Linha ${i + 1}*`,
      `• 🚛 Transportador: ${d.transportador || '_Não mapeado_'}`,
      `• 🏭 Gerador: ${d.gerador || '_Não mapeado_'}`,
      `• ♻️ Tipo de Resíduo: ${d.tipo_residuo || '_Não mapeado_'}`,
      `• 📦 Tipo de Embalagem: ${d.tipo_embalagem || '_Não mapeado_'}`,
      `• 💲 Tipo de Cobrança: ${d.tipo_cobranca || '_Não mapeado_'}`,
      `• 💰 Valor Cobrado: ${d.valor_cobrado || '_Não mapeado_'}`,
      `• ⬇️ Mínimo: ${d.minimo || '_Não mapeado_'}`,
      `• ⬆️ Máximo: ${d.maximo || '_Não mapeado_'}`,
      `• ➕ Valor Extra: ${d.valor_extra || '_Não mapeado_'}`,
    ].join('\n');
  });

  return `📋 *Custos mapeados na thread:*\n\n${linhas.join('\n\n')}`;
}

// ─────────────────────────────────────────
// Start
// ─────────────────────────────────────────
(async () => {
  await app.start();
  console.log('⚡ Bot de custos rodando!');
})();
