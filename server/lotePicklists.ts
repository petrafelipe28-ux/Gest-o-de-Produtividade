import type { Lancamento } from '../src/types';

export function resumirLotesConfirmados(registros: Lancamento[]) {
  const grupos = new Map<string, Lancamento[]>();
  for (const registro of registros) {
    if (!registro.loteConfirmacaoId || !registro.loteConfirmadoEm) continue;
    const chave = registro.separador_id + ':' + registro.loteConfirmacaoId;
    const grupo = grupos.get(chave) || [];
    grupo.push(registro);
    grupos.set(chave, grupo);
  }
  return [...grupos.values()].map(grupo => {
    const quantidades = grupo.map(r => r.itens).filter(n => Number.isFinite(n) && n > 0);
    return {
      id: grupo[0].loteConfirmacaoId!,
      confirmadoEm: grupo[0].loteConfirmadoEm!,
      quantidadePicklists: grupo.length,
      
totalItens: quantidades.length === grupo.length
  ? quantidades.reduce((soma, itens) => soma + itens, 0)
  : null,

      maiorItens: quantidades.length === grupo.length ? Math.max(...quantidades) : null,
      menorItens: quantidades.length === grupo.length ? Math.min(...quantidades) : null
    };
  }).sort((a, b) => Date.parse(b.confirmadoEm) - Date.parse(a.confirmadoEm) || b.id.localeCompare(a.id));
}

