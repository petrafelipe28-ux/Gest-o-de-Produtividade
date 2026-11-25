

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



 */
export function sanitizeInput(input: string, maxLength: number = 255): string {
  if (!input || typeof input !== 'string') return '';

  return input
   
  
    .replace(/<[^>]*>?/gm, '')

    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')

    .replace(/\s+/g, ' ')

    .trim()

    .slice(0, maxLength);
}


export function sanitizeBarcode(code: string, maxLength: number = 60): string {
  if (!code || typeof code !== 'string') return '';

  return code
    .toUpperCase()

    .replace(/[^A-Z0-9.\-_]/g, '')
    .trim()
    .slice(0, maxLength);
}



export function sanitizeSearchTerm(term: string, maxLength: number = 100): string {
  if (!term || typeof term !== 'string') return '';

  return term
  
  
    .replace(/[<>{}[\]\\^$*+?|()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}



export function sanitizeEmail(email: string): string {
  if (!email || typeof email !== 'string') return '';

  const cleaned = email.toLowerCase().trim().slice(0, 120);
  
  
  return cleaned.replace(/[^a-z0-9@._+-]/g, '');
}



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
