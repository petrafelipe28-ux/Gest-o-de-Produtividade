/**
 * Utilitários de Sanitização e Proteção Contra Injeção de Scripts (XSS)
 * Pronto para produção no Front-End (React / TypeScript).
 */

/**
 * Escapa caracteres especiais de HTML para impedir interpretação de tags <script>, <img>, <iframe>, etc.
 */
export function escapeHtml(str: string): string {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
}

/**
 * Sanitiza campos de texto comuns (nome, cargo, observações)
 * - Remove tags HTML e caracteres de controle
 * - Normaliza espaços duplicados
 * - Trunca ao limite de tamanho máximo definido
 */
export function sanitizeInput(input: string, maxLength: number = 255): string {
  if (!input || typeof input !== 'string') return '';

  return input
    // Remove tags HTML completas (<...>)
    .replace(/<[^>]*>?/gm, '')
    // Remove caracteres de controle ASCII perigosos (ex: null bytes)
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    // Substitui múltiplos espaços consecutivos por um único espaço
    .replace(/\s+/g, ' ')
    // Remove espaços no início e no fim
    .trim()
    // Limita o comprimento para evitar estouro de buffer/payloads maliciosos
    .slice(0, maxLength);
}

/**
 * Sanitiza códigos de barras, bipagens e identificadores logísticos (ex: caixas, pedidos, SKUs)
 * - Permite estritamente letras, números, hífens, sublinhados e pontos
 * - Converte para caixa alta (Uppercase)
 * - Remove injeções como aspas, barras invertidas e caracteres especiais
 */
export function sanitizeBarcode(code: string, maxLength: number = 60): string {
  if (!code || typeof code !== 'string') return '';

  return code
    .toUpperCase()
    // Mantém estritamente A-Z, 0-9, hífen, underline e ponto
    .replace(/[^A-Z0-9.\-_]/g, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Sanitiza termos digitados em barras de busca rápida
 * - Remove caracteres usados em injeção de Regex ou comandos de banco
 * - Evita travamento de navegadores por expressões de busca malformadas
 */
export function sanitizeSearchTerm(term: string, maxLength: number = 100): string {
  if (!term || typeof term !== 'string') return '';

  return term
    // Remove caracteres especiais de regex e scripts
    .replace(/[<>{}[\]\\^$*+?|()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Sanitiza e valida formato básico de e-mail
 */
export function sanitizeEmail(email: string): string {
  if (!email || typeof email !== 'string') return '';

  const cleaned = email.toLowerCase().trim().slice(0, 120);
  // Garante que não contenha espaços nem caracteres de tag
  return cleaned.replace(/[^a-z0-9@._+-]/g, '');
}

/**
 * Validador e normalizador numérico para quantidades e itens
 */
export function sanitizeNumber(
  val: any,
  fallback: number = 1,
  min: number = 0,
  max: number = 999999
): number {
  const parsed = typeof val === 'number' ? val : parseFloat(String(val).replace(/[^0-9.-]/g, ''));
  if (isNaN(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}
