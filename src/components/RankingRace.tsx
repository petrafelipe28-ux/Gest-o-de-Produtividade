/*
From Uiverse.io by vinodjangid07 - https://uiverse.io/vinodjangid07/popular-owl-27
MIT License, Copyright (c) vinodjangid07 (Vinod Jangid)
*/
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CarFront, Flag, Maximize, Minimize, Package, ShoppingCart } from 'lucide-react';
import type { RankingItem, RankingSummary } from '../types';
import './RankingRace.css';

const colors: Record<string,string> = {
  'LEONARDO ROCHA':'#327cdb', 'CONDE':'#a65fc4', 'LUCAS CONDE':'#a65fc4',
  'CAIO MEIRELES':'#e9a82b', 'RODRIGO':'#ee6246', 'GABRIEL SOUZA':'#14a7b2',
  'LUCAS OLIVEIRA':'#1595b6', 'DAIANE TEREZA':'#d94d9f', 'CLAUDIA VALERIA':'#ae2351',
  'GABRIEL BORGES':'#219c63', 'GUSTAVO':'#2374d9', 'CATIA BISPO':'#cc6d56',
  'BRUNO HENRIQUE':'#e8a02a', 'ITALLO':'#526ac7', 'ITALO':'#526ac7',
  'DEISE':'#ae638a', 'VINICIUS':'#84b62f', 'LIRIAN':'#0ca68f',
  'HENRIQUE':'#dab51a', 'EDUARDO':'#8550c3', 'HUMBERTO':'#708da4'
};
const palette = ['#327cdb','#a65fc4','#e9a82b','#14a7b2','#ee6246','#219c63','#d94d9f','#708da4'];
const format = new Intl.NumberFormat('pt-BR');
function carColor(row: RankingItem) {
  const name = row.separador_nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
  return colors[name] || palette[Array.from(row.separador_id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0) % palette.length];
}

function RaceCar({ color }: { color: string }) {
  const id = useId();
  return (
    <svg className="petra-race__car-art" viewBox="0 0 240 94" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id+'paint'} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#fff" stopOpacity=".44"/><stop offset=".38" stopColor="#fff" stopOpacity=".06"/>
          <stop offset="1" stopColor="#000" stopOpacity=".48"/>
        </linearGradient>
        <linearGradient id={id+'glass'} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#567488"/><stop offset="1" stopColor="#172e3d"/>
        </linearGradient>
      </defs>
      <ellipse cx="120" cy="85" rx="104" ry="7" fill="#151b25" opacity=".55"/>
      {[48,174].map(x=><g key={x} fill="#161c25" stroke="#0c1118" strokeWidth="2">
        <rect x={x} y="4" width="32" height="15" rx="5"/><rect x={x} y="75" width="32" height="15" rx="5"/>
        <path d={`M${x+6} 6v9m8-9v9m8-9v9 M${x+6} 79v9m8-9v9m8-9v9`} stroke="#43505a" strokeWidth="1.5"/>
      </g>)}
      <path d="M24 24 Q35 10 57 11 H177 Q211 10 227 30 Q235 43 230 62 Q220 83 188 83 H53 Q20 83 13 62 Q8 43 24 24Z" fill={color} stroke="#182634" strokeWidth="2.5"/>
      <path d="M24 24 Q35 10 57 11 H177 Q211 10 227 30 Q235 43 230 62 Q220 83 188 83 H53 Q20 83 13 62 Q8 43 24 24Z" fill={`url(#${id}paint)`}/>
      <path d="M24 22 Q56 17 80 19 M26 72 Q58 77 85 75 M172 18 Q200 17 218 30 M172 76 Q200 76 218 63" stroke="#fff" strokeOpacity=".42" strokeWidth="3" fill="none" strokeLinecap="round"/>
      <path d="M62 22 L79 17 H156 L183 26 L194 47 L183 68 L156 77 H79 L62 71 L48 47Z" fill={`url(#${id}glass)`} stroke="#1a2b38" strokeWidth="3"/>
      <path d="M81 23 H150 L164 33 V61 L150 71 H81 L68 60 V34Z" fill={color} stroke="#263c4a" strokeWidth="2.5"/>
      <path d="M84 27 H145 M84 66 H145" stroke="#fff" strokeOpacity=".4" strokeWidth="2"/>
      <path d="M19 31l6-5 2 13-8 6z M19 63l6 6 2-13-8-6z" fill="#ff6574"/>
      <path d="M211 24l14 9 2 7-10-4z M211 70l14-9 2-7-10 4z" fill="#e7f3ff"/>
      <path d="M227 43v8 M14 43v8" stroke="#172632" strokeWidth="3" strokeLinecap="round"/>
    </svg>
  );
}

const podium = {
  1: { light:'#ffe481', metal:'#efb522', edge:'#b77c13', ink:'#654008', ribbon:'#bf233d', label:'Ouro' },
  2: { light:'#f8fafc', metal:'#c4cbd3', edge:'#858e9b', ink:'#374151', ribbon:'#3063c9', label:'Prata' },
  3: { light:'#ffc99d', metal:'#d58a4e', edge:'#a45a2b', ink:'#612b11', ribbon:'#b24734', label:'Bronze' }
} as const;

function PodiumMedal({position}:{position:number}) {
  const id=useId();
  const p=podium[position as keyof typeof podium];
  if(!p)return null;
  return <svg className="petra-race__medal" viewBox="0 0 44 50" role="img" aria-label={p.label+' — '+position+'º lugar'} focusable="false">
    <defs><linearGradient id={id+'metal'} x1="0" y1="0" x2="1" y2="1"><stop stopColor={p.light}/><stop offset=".5" stopColor={p.metal}/><stop offset="1" stopColor={p.edge}/></linearGradient></defs>
    <path d="M10 29 4 46 12 43 17 49 23 33M34 29 40 46 32 43 27 49 21 33" fill={p.ribbon} stroke={p.ink} strokeWidth=".55" strokeLinejoin="round"/>
    <circle cx="22" cy="20" r="18" fill={'url(#'+id+'metal)'} stroke={p.edge} strokeWidth="1.3"/>
    <circle cx="22" cy="20" r="13.8" fill={p.light} stroke={p.edge} strokeWidth="1.2"/>
    <circle cx="22" cy="20" r="11.6" fill={p.metal} fillOpacity=".28"/>
    <path d="M10 15 Q15 5 26 7" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="1.6" strokeLinecap="round"/>
    <text x="22" y="26" textAnchor="middle" fontSize="19" fontWeight="800" fill={p.ink} fontFamily="system-ui,sans-serif">{position}</text>
  </svg>;
}

type Props = { summary: RankingSummary | null; loading: boolean; error: string | null; onSelect: (row: RankingItem) => void };
export function RankingRace({ summary, loading, error, onSelect }: Props) {
  const rows = useMemo(() => (summary?.items || []).filter(row => row.total_pedidos > 0).sort((a,b)=>a.posicao-b.posicao), [summary]);
  const goal = 140;
  const scale = Math.max(150, ...rows.map(row => row.total_pedidos + 10));
  const goalProgress = goal / scale;
  const panelRef = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState('');
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === panelRef.current);
    document.addEventListener('fullscreenchange', sync);
    sync();
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggleFullscreen = async () => {
    setFullscreenError('');
    try {
      if (document.fullscreenElement === panelRef.current) {
        await document.exitFullscreen();
      } else {
        if (!panelRef.current?.requestFullscreen || !document.fullscreenEnabled) {
          throw new Error('Tela cheia indisponível');
        }
        await panelRef.current.requestFullscreen();
      }
    } catch {
      setFullscreenError('Não foi possível alternar a tela cheia. Verifique as permissões do navegador ou use F11.');
    }
  };
  const selectRow = async (row: RankingItem) => {
    // The existing details modal is outside this panel; exit native fullscreen first.
    if (document.fullscreenElement === panelRef.current) {
      try { await document.exitFullscreen(); }
      catch { setFullscreenError('Saia da tela cheia com Esc para visualizar os detalhes.'); return; }
    }
    onSelect(row);
  };
  return (
    <section ref={panelRef} aria-label="Corrida dos Separadores" className="petra-race">
      <header className="petra-race__header">
        <div><h3><CarFront size={17}/> Corrida dos Separadores</h3><p>Classificação pela fórmula do ranking · {summary?.periodo || 'Período selecionado'}</p></div>
        <div className="petra-race__header-actions">
          <span className="petra-race__count">{rows.length} com pedidos</span>
          <button type="button" className="petra-race__fullscreen-btn" aria-pressed={fullscreen}
            onClick={() => void toggleFullscreen()} title={fullscreen ? 'Sair da tela cheia (Esc)' : 'Exibir a corrida em tela cheia na TV'}>
            {fullscreen ? <Minimize size={16}/> : <Maximize size={16}/>}
            <span>{fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}</span>
          </button>
        </div>
      </header>
      {fullscreenError && <p className="petra-race__fullscreen-error" role="alert">{fullscreenError}</p>}
      {!summary ? <div className="petra-race__empty" role="status">{error ? 'Não foi possível carregar a corrida. Tente novamente.' : loading ? 'Carregando ranking…' : 'Nenhum dado disponível.'}</div> :
      rows.length === 0 ? <div className="petra-race__empty">Nenhum colaborador com pedidos neste período.</div> : <>
        <div className="petra-race__summary">
          <div><span><ShoppingCart size={14}/> Pedidos do período</span><strong>{format.format(summary.totalPedidos)}</strong></div>
          <div><span><Package size={14}/> Itens do período</span><strong>{format.format(summary.totalItens)}</strong></div>
          <div className="petra-race__goal-card" aria-label={`Meta individual: ${goal} pedidos`}><span><Flag size={16}/> Meta</span><strong>{goal} <small>pedidos</small></strong></div>
        </div>
        <div className="petra-race__columns" aria-hidden="true"><span>Posição / separador</span><span className="petra-race__track-label">Pista</span><span>Pedidos / Itens</span></div>
        <div className="petra-race__viewport">
        <ol className="petra-race__rows" style={{ '--race-count': rows.length } as React.CSSProperties}>
          {rows.map((row, index) => {
            const progress = Math.min(1, row.total_pedidos / scale);
            const color = carColor(row);
            return <li className="petra-race__row" key={row.separador_id} style={{'--race-index':index} as React.CSSProperties}>
              <button type="button" className="petra-race__name" style={{ "--race-car-color": color } as React.CSSProperties} onClick={()=>void selectRow(row)} aria-label={`${row.posicao}º lugar — Ver lançamentos de ${row.separador_nome}`}>
                {row.posicao >= 1 && row.posicao <= 3 ? <PodiumMedal position={row.posicao}/> : <span className="petra-race__position">{row.posicao}º</span>}
                <span className="petra-race__name-text"><strong>{row.separador_nome}</strong><small>{(row.score*100).toFixed(1)}% desempenho</small></span>
              </button>
              <div className="petra-race__lane" aria-label={`${row.total_pedidos} de ${goal} pedidos`}>
                <div className="petra-race__finish" style={{'--race-goal':goalProgress} as React.CSSProperties} aria-hidden="true"/>
                <div className="petra-race__car" style={{'--race-progress':progress} as React.CSSProperties}>
                  <RaceCar color={color}/>
                </div>
              </div>
              <div className="petra-race__metrics">
                <div className={row.total_pedidos >= goal ? 'petra-race__goal-reached' : ''}><span><ShoppingCart size={12}/> Pedidos{row.total_pedidos >= goal ? ' ✓' : ''}</span><strong>{format.format(row.total_pedidos)}</strong></div>
                <div><span><Package size={12}/> Itens</span><strong>{format.format(row.total_itens)}</strong></div>
              </div>
            </li>;
          })}
        </ol>
        </div>
        <p className="petra-race__foot">A pista representa os pedidos do período: a linha quadriculada marca {goal} pedidos. A classificação continua pela fórmula do ranking. Clique no separador para ver os lançamentos.</p>
      </>}
    </section>
  );
}
