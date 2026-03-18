const { google } = require('googleapis');

const SHEET_ID = process.env.GOOGLE_SHEET_ID;
const SHEET_NAME = 'Página1'; // Ajuste se o nome da aba for diferente

const HEADERS = [
  'Data de Inserção',
  'Transportador',
  'Gerador',
  'Tipo de Resíduo',
  'Tipo de Embalagem',
  'Tipo de Cobrança',
  'Valor Cobrado',
  'Mínimo',
  'Máximo',
  'Valor Extra',
];

async function getSheetClient() {
  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: process.env.GOOGLE_CLIENT_EMAIL,
      private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    },
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  const authClient = await auth.getClient();
  return google.sheets({ version: 'v4', auth: authClient });
}

async function ensureHeaders(sheets) {
  // Verifica se a linha 1 já tem cabeçalho
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: `${SHEET_NAME}!A1:J1`,
  });

  const firstRow = (res.data.values || [])[0] || [];
  if (firstRow.length === 0) {
    // Insere cabeçalho
    await sheets.spreadsheets.values.update({
      spreadsheetId: SHEET_ID,
      range: `${SHEET_NAME}!A1`,
      valueInputOption: 'USER_ENTERED',
      resource: { values: [HEADERS] },
    });
  }
}

async function appendToSheet(dados) {
  const sheets = await getSheetClient();

  await ensureHeaders(sheets);

  const agora = new Date().toLocaleString('pt-BR', {
    timeZone: 'America/Fortaleza',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const rows = dados.map(d => [
    agora,
    d.transportador || '',
    d.gerador || '',
    d.tipo_residuo || '',
    d.tipo_embalagem || '',
    d.tipo_cobranca || '',
    d.valor_cobrado || '',
    d.minimo || '',
    d.maximo || '',
    d.valor_extra || '',
  ]);

  // Append sempre adiciona ABAIXO da última linha preenchida — nunca sobrescreve
  await sheets.spreadsheets.values.append({
    spreadsheetId: SHEET_ID,
    range: `${SHEET_NAME}!A:J`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS', // Garante que não sobrescreve
    resource: { values: rows },
  });
}

module.exports = { appendToSheet };
