import React,{useMemo} from 'react';
import {declaredPicking0712} from '../utils/declaredPicking0912';
import type {Lancamento} from '../types';
export function PickingDeclared0712({lancamentos}:{lancamentos:readonly Lancamento[]}){
 const report=useMemo(()=>declaredPicking0712(lancamentos),[lancamentos]);
 const fmt=(n:number)=>n.toLocaleString('pt-BR');
 return <details open className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl p-4 text-[#F7EFE5]">
 <summary className="cursor-pointer font-semibold">Controle informado · 07/12/2026 · {fmt(report.totalPedidos)} pedidos · {fmt(report.totalMaterials)} materiais</summary>
 <p className="text-xs text-[#D4C3B3] py-2">Relatório declarado de picking (separado do ranking integral; não somar). 439 caixas identificadas na lista; um pedido de Claudia sem identificação. Total inicial informado: 2.888 materiais. Materiais de Gabriel são acrescentados apenas após conferência individual.</p>
 <table className="w-full text-xs text-left"><thead><tr><th>Colaborador</th><th className="text-right">Pedidos</th><th className="text-right">Materiais</th></tr></thead>
 <tbody>{report.rows.map(row=><tr key={row.name}><td className="py-1">{row.name}</td><td className="text-right">{fmt(row.pedidos)}</td><td className="text-right">{fmt(row.itens)}</td></tr>)}</tbody>
 <tfoot><tr className="font-bold"><td>Total informado</td><td className="text-right">{fmt(report.totalPedidos)}</td><td className="text-right">{fmt(report.totalMaterials)}</td></tr></tfoot></table>
 <p className="text-xs mt-2">Gabriel Borges: {report.identified}/40 pedidos identificados, {report.confirmed}/40 com materiais conferidos. O total de pedidos permanece 440 neste controle.</p>
 </details>;
}
