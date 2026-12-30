/*
From Uiverse.io by FazlahmadHotaki - https://uiverse.io/FazlahmadHotaki/foolish-cheetah-12
MIT License, Copyright (c) FazlahmadHotaki (Fazlahmad)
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
  const ref = (name: string) => `url(#${id}-${name})`;
  const wheel = (x: number) => (
    <g key={x} transform={`translate(${x} 91)`}>
      <circle r="23.5" fill="#07090c"/>
      <circle r="22" fill={ref('rubber')} stroke="#15171c" strokeWidth="1.2"/>
      <circle r="17.8" fill="#343941" stroke="#959ca4" strokeWidth=".8"/>
      <circle r="15.4" fill="#13171e" stroke="#5a616b" strokeWidth="1.1"/>
      <circle r="11.5" fill="#454952"/>
      <path d="M10 -10Q17 -5 14 6L9 7Z" fill="#e6ad39"/>
      <g className="petra-race__wheel-spokes">
        {Array.from({length:7}, (_, j) => <path key={j} d="M-2 -3L-5 -15L-1 -17L1 -8L5 -15L8 -13L2 -3Z" fill={ref('rim')} stroke="#171c24" strokeWidth=".4" transform={`rotate(${j*360/7})`}/>)}
        <circle r="4.5" fill="#a9b0b6" stroke="#15191f"/><circle r="2" fill="#14181e"/>
      </g>
      <path d="M-17 -13A22 22 0 0 1 11 -19" stroke="#d8e0e7" strokeOpacity=".23" fill="none"/>
    </g>
  );
  return (
    <svg className="petra-race__car-art" viewBox="0 0 300 122" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id+'-paint'} x1="0%" y1="0%" x2="12%" y2="100%">
          <stop stopColor="#fff"/><stop offset=".16" stopColor={color}/><stop offset=".36" stopColor={color}/><stop offset=".55" stopColor="#141b28" stopOpacity=".6"/><stop offset=".72" stopColor={color}/><stop offset="1" stopColor="#05080d"/>
        </linearGradient>
        <linearGradient id={id+'-side'} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop stopColor="#fff" stopOpacity=".8"/><stop offset=".17" stopColor={color}/><stop offset=".42" stopColor={color}/><stop offset=".73" stopColor="#0c121c" stopOpacity=".8"/><stop offset="1" stopColor="#090c12"/>
        </linearGradient>
        <linearGradient id={id+'-glass'} x1="0%" y1="0%" x2="60%" y2="100%">
          <stop stopColor="#b3c1d0"/><stop offset=".16" stopColor="#40566d"/><stop offset=".45" stopColor="#121e2b"/><stop offset=".8" stopColor="#03070e"/><stop offset="1" stopColor="#1e2c3d"/>
        </linearGradient>
        <linearGradient id={id+'-rim'} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop stopColor="#e8ecf1"/><stop offset=".42" stopColor="#646c76"/><stop offset=".64" stopColor="#2d333b"/><stop offset="1" stopColor="#b5bcc5"/>
        </linearGradient>
        <radialGradient id={id+'-rubber'}><stop offset=".58" stopColor="#0a0c10"/><stop offset=".84" stopColor="#34383e"/><stop offset="1" stopColor="#07080a"/></radialGradient>
        <radialGradient id={id+'-shadow'}><stop stopColor="#000" stopOpacity=".88"/><stop offset="1" stopColor="#000" stopOpacity="0"/></radialGradient>
        <linearGradient id={id+'-carbon'} x1="0%" y1="0%" x2="0%" y2="100%"><stop stopColor="#6c727b"/><stop offset=".25" stopColor="#272d36"/><stop offset=".65" stopColor="#080b11"/><stop offset="1" stopColor="#323740"/></linearGradient>
        <linearGradient id={id+'-led'}><stop stopColor="#98e7ff"/><stop offset=".52" stopColor="white"/><stop offset="1" stopColor="#a3dfff"/></linearGradient>
        <radialGradient id={id+'-beam'}><stop stopColor="#b2dfff" stopOpacity=".26"/><stop offset="1" stopColor="#b2dfff" stopOpacity="0"/></radialGradient>
      </defs>
      {/* Same SVG coordinate space as the GT artwork, including on short TV rows.
          All trails terminate at the rear bumper (x=8–16), not the CSS wrapper. */}
      <g className="petra-race__speed-trail" fill="none">
        <g className="petra-race__trail-high">
          <path d="M-68 48H8M-100 58H13M-84 68H10M-112 78H9M-58 88H8"/>
        </g>
        <g className="petra-race__trail-medium">
          <path d="M-46 58H13M-66 70H10M-40 82H8"/>
        </g>
        <g className="petra-race__trail-low">
          <path d="M-34 70H10"/>
        </g>
      </g>
      <ellipse cx="150" cy="108" rx="145" ry="12" fill={ref('shadow')}/>
      <ellipse className="petra-race__headlight" cx="282" cy="81" rx="18" ry="14" fill={ref('beam')}/>
      <path d="M13 67L24 47 49 39 86 32 109 23Q143 9 170 21L205 44 249 56 282 68 291 82 284 97 260 102 29 102 8 91Z" fill={color} stroke="#090e15" strokeWidth="2"/>
      <path d="M13 67L24 47 49 39 86 32 109 23Q143 9 170 21L205 44 249 56 282 68 291 82 284 97 260 102 29 102 8 91Z" fill={ref('paint')}/>
      <path d="M28 47L51 41 85 36 113 22Q143 13 167 23L201 45 183 48 103 46 58 52Z" fill={color} stroke="#ebf9ff" strokeOpacity=".3" strokeWidth="1.2"/>
      <path d="M83 37L111 25Q139 15 164 23L187 38 158 38 112 34 99 42Z" fill={ref('glass')} stroke="#121c28" strokeWidth="1.3"/>
      <path d="M130 20Q150 17 165 25L176 31 144 30 120 31Z" fill="#141c26"/>
      <path d="M115 23Q145 13 167 24" fill="none" stroke="#fff" strokeOpacity=".8" strokeWidth="1.6"/>
      <path d="M91 43L113 35 155 37 185 46 161 52 112 51 84 47Z" fill="#05090f" stroke="#17212e" strokeWidth="2.1"/>
      <path d="M98 43L115 37 154 39 178 46 160 49 113 49 92 46Z" fill={ref('glass')}/>
      <path d="M135 38L139 50" stroke="#090e16" strokeWidth="3.2"/>
      <path d="M166 26L182 34 202 45 185 46 174 38Z" fill={ref('glass')} stroke="#0c131d"/>
      <path d="M170 27L198 44" stroke="#e6f6ff" strokeOpacity=".6" strokeWidth="1.1"/>
      <path d="M33 47L60 41 87 43 72 49 43 54Z" fill="#0a111a"/>
      <path d="M40 47L61 44M44 50L67 46M52 52L71 49" stroke="#727e89" strokeWidth="1.1"/>
      <path d="M203 46L246 56 278 69 256 70 220 58 185 52Z" fill={color}/>
      <path d="M201 48L244 58 263 66 248 64 222 56Z" fill="#fff" opacity=".5"/>
      <path d="M219 51L240 55 249 60 232 58Z" fill="#16222d" opacity=".9"/>
      <path d="M17 65Q39 56 62 58L99 66 176 59 203 57Q240 53 278 70L290 81 284 96 260 102H29L8 91Z" fill={ref('side')} stroke="#151923" strokeWidth="1"/>
      <path d="M20 64Q43 53 63 59L99 66 174 59 203 58Q247 55 276 70" stroke="#fff" strokeOpacity=".78" strokeWidth="1.5" fill="none"/>
      <path d="M92 66L112 59 166 56 188 60 174 87 113 92 91 83Z" fill={color} stroke="#101b28" strokeWidth="1.15"/>
      <path d="M101 68L124 71 183 61 168 80 118 88 98 82Z" fill="#0b111a" opacity=".34"/>
      <path d="M93 67L105 70 123 82 102 86 90 77Z" fill="#070c14"/>
      <path d="M99 69L108 73 119 81" fill="none" stroke="#6f889c" strokeOpacity=".65"/>
      <path d="M119 86L168 79 181 62 190 60 177 88 109 96Z" fill={ref('carbon')}/>
      <path d="M115 62L164 58" stroke="#fff" strokeOpacity=".48" strokeWidth="1"/>
      <path d="M143 60l13 -1" stroke="#111721" strokeWidth="2.1" strokeLinecap="round"/>
      <path d="M178 49L188 44 198 46 196 51 184 54Z" fill={color} stroke="#111b26"/>
      <path d="M183 47L194 46" stroke="#fff" strokeOpacity=".8" strokeWidth="1.2"/>
      <path d="M7 86L26 91 35 103 16 101 6 94Z" fill={ref('carbon')}/>
      <path d="M90 94L193 91 195 101 91 105Z" fill={ref('carbon')}/>
      <path d="M254 93L285 84 295 91 291 100 261 106 246 103Z" fill={ref('carbon')} stroke="#080b10" strokeWidth="1.2"/>
      <path d="M267 81L288 77 290 85 271 91Z" fill="#080d16"/>
      <path d="M273 83L286 80M274 86L287 83" stroke="#424c58" strokeWidth=".9"/>
      <path d="M255 64L277 70 287 77 268 77 253 70Z" fill="#07141f" stroke="#9cb8c9" strokeWidth=".6"/>
      <path className="petra-race__headlight" d="M256 66L275 71 282 75 269 74Z" fill={ref('led')}/>
      <path className="petra-race__headlight" d="M256 66L273 70 269 72 282 75" fill="none" stroke="#e5f8ff" strokeWidth="2.1" style={{filter:'drop-shadow(0 0 3px #6cceff)'}}/>
      <path d="M16 58L31 54 41 58 28 64 15 65Z" fill="#591020" stroke="#191821"/>
      <path d="M16 60L29 57 36 59 26 62" stroke="#ff4d64" strokeWidth="2.5" fill="none" style={{filter:'drop-shadow(0 0 3px #ff2144)'}}/>
      <path d="M21 47L18 26 25 25 31 44M52 39L47 22 54 22 61 36" fill={ref('carbon')} stroke="#0e141c" strokeWidth="1"/>
      <path d="M4 24L27 17 62 18 72 22 68 27 31 28 8 32Z" fill={ref('carbon')} stroke="#090d13" strokeWidth="1.3"/>
      <path d="M8 24L29 19 63 20" stroke="#c2cbd4" strokeOpacity=".7" fill="none"/>
      <path d="M4 20L9 21 10 33 4 32ZM67 16L73 17 73 28 67 28Z" fill="#1a212b" stroke="#070a10" strokeWidth=".7"/>
      <path d="M36 94A26 26 0 0 1 88 94V102H36ZM195 94A26 26 0 0 1 247 94V102H195Z" fill="#080b10"/>
      {[62,221].map(wheel)}
      <path d="M36 89A26 26 0 0 1 88 89M195 89A26 26 0 0 1 247 89" stroke={color} strokeWidth="2.8" fill="none"/>
      <path d="M42 72Q62 58 81 73M201 72Q221 58 240 73" stroke="#fff" strokeOpacity=".48" strokeWidth="1" fill="none"/>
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
  const goal = 225;
  const scale = Math.max(goal + 10, ...rows.map(row => row.total_pedidos + 10));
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
            const trailTier = Math.floor(index * 3 / rows.length) === 0 ? 'high' : Math.floor(index * 3 / rows.length) === 1 ? 'medium' : 'low';
            return <li className="petra-race__row" key={row.separador_id} style={{'--race-index':index} as React.CSSProperties}>
              <button type="button" className="petra-race__name" style={{ "--race-car-color": color } as React.CSSProperties} onClick={()=>void selectRow(row)} aria-label={`${row.posicao}º lugar — Ver lançamentos de ${row.separador_nome}`}>
                {row.posicao >= 1 && row.posicao <= 3 ? <PodiumMedal position={row.posicao}/> : <span className="petra-race__position">{row.posicao}º</span>}
                <span className="petra-race__name-text"><strong>{row.separador_nome}</strong><small>{(row.score*100).toFixed(1)}% desempenho</small></span>
              </button>
              <div className="petra-race__lane" aria-label={`${row.total_pedidos} de ${goal} pedidos`}>
                <div className="petra-race__finish" style={{'--race-goal':goalProgress} as React.CSSProperties} aria-hidden="true"/>
                <div className="petra-race__car" data-trail-tier={trailTier} style={{'--race-progress':progress,'--race-car-color':color} as React.CSSProperties}>
                  <div className="petra-race__motion">
                    <RaceCar color={color}/>
                  </div>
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
