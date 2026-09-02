/**
 * Utilitário seguro para chamadas de API do sistema de logística.
 * Evita o erro 'Unexpected token < in JSON at position 0' caso o backend
 * retorne status HTML ou página de erro temporária.
 */
export async function safeFetchJson<T = any>(
  input: RequestInfo | URL,
  init?: RequestInit,
  defaultErrorMessage: string = 'Erro de comunicação com o servidor'
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (networkErr: any) {
    throw new Error('Falha de conexão com o servidor local. Verifique sua rede.');
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    if (isJson) {
      try {
        const errorData = await response.json();
        throw new Error(errorData.error || errorData.message || defaultErrorMessage);
      } catch (e: any) {
        if (e.message && !e.message.includes('JSON')) throw e;
        throw new Error(`${defaultErrorMessage} (Código ${response.status})`);
      }
    } else {
      const text = await response.text().catch(() => '');
      if (text.includes('<!doctype') || text.includes('<html')) {
        throw new Error(`${defaultErrorMessage}. O servidor pode estar reinicializando.`);
      }
      throw new Error(text || `${defaultErrorMessage} (Código ${response.status})`);
    }
  }

  if (isJson) {
    try {
      return (await response.json()) as T;
    } catch {
      throw new Error('O servidor respondeu com formato de dados corrompido.');
    }
  }

  const rawText = await response.text();
  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new Error('Resposta do servidor não pôde ser interpretada como dados válidos.');
  }
}
