export const CD_LAST_ACTIVITY_KEY = 'cd_last_activity_timestamp';
export const CD_SESSION_EXPIRED_KEY = 'cd_session_expired';
export const INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutos

export function getLastActivityTimestamp(): number {
  try {
    const val = localStorage.getItem(CD_LAST_ACTIVITY_KEY) || sessionStorage.getItem(CD_LAST_ACTIVITY_KEY);
    return val ? Number(val) : Date.now();
  } catch {
    return Date.now();
  }
}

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
  const customHeaders: Record<string, string> = {};
  try {
    const lastActive = getLastActivityTimestamp();
    if (lastActive) {
      customHeaders['x-session-last-active'] = String(lastActive);
    }
  } catch {
    // ignore
  }

  const modifiedInit: RequestInit = {
    ...init,
    headers: {
      ...customHeaders,
      ...(init?.headers || {})
    }
  };

  let response: Response;
  try {
    response = await fetch(input, modifiedInit);
  } catch (networkErr: any) {
    throw new Error('Falha de conexão com o servidor local. Verifique sua rede.');
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    if (isJson) {
      try {
        const errorData = await response.json();
        if (response.status === 401 && errorData.sessionExpired) {
          if (typeof window !== 'undefined') {
            localStorage.setItem(CD_SESSION_EXPIRED_KEY, 'true');
            window.dispatchEvent(new CustomEvent('cd:session-expired'));
          }
        }
        throw Object.assign(new Error(errorData.error || errorData.message || defaultErrorMessage), { status: response.status });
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

