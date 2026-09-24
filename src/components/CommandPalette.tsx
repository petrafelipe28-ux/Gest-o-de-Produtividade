import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import {
  Search,
  Boxes,
  Trophy,
  Database,
  Users,
  Clock,
  Sun,
  Moon,
  PlusCircle,
  UserPlus,
  Cloud,
  FileSpreadsheet,
  ArrowRight,
  Sparkles,
  Command,
  X
} from 'lucide-react';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTab: (tab: 'lancamentos' | 'ranking' | 'base' | 'separadores' | 'tempo_ocioso') => void;
  onOpenAuth?: () => void;
  onOpenFirebase?: () => void;
  onOpenFiscalTiming?: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onSelectTab,
  onOpenAuth,
  onOpenFirebase,
  onOpenFiscalTiming
}) => {
  const { separadores, theme, toggleTheme } = useApp();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Global shortcut listener: Ctrl+K or Cmd+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) {
          onClose();
        } else {
          // Open handled by parent or state
        }
      } else if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Focus input on open
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const normalizedQuery = query.toLowerCase().trim();

  // Navigation Items
  const navItems = [
    {
      id: 'tab-lancamentos',
      category: 'Navegação',
      title: 'Lançamentos de Caixas',
      subtitle: 'Registrar e auditar caixas e pedidos em tempo real',
      icon: <Boxes className="w-4 h-4 text-[#E08B2B]" />,
      action: () => {
        onSelectTab('lancamentos');
        onClose();
      }
    },
    {
      id: 'tab-ranking',
      category: 'Navegação',
      title: 'Ranking de Produtividade',
      subtitle: 'Placar ao vivo de separadores e metas de caixas/itens',
      icon: <Trophy className="w-4 h-4 text-[#2D8A66]" />,
      action: () => {
        onSelectTab('ranking');
        onClose();
      }
    },
    {
      id: 'tab-base',
      category: 'Navegação',
      title: 'Base Geral de Caixas & Pedidos',
      subtitle: 'Gerenciamento de planilha mestre, busca e rotas',
      icon: <Database className="w-4 h-4 text-[#E08B2B]" />,
      action: () => {
        onSelectTab('base');
        onClose();
      }
    },
    {
      id: 'tab-separadores',
      category: 'Navegação',
      title: 'Colaboradores / Separadores',
      subtitle: 'Cadastro, ativação e importação de equipe',
      icon: <Users className="w-4 h-4 text-[#E08B2B]" />,
      action: () => {
        onSelectTab('separadores');
        onClose();
      }
    },
    {
      id: 'tab-tempo_ocioso',
      category: 'Navegação',
      title: 'Tempo Ocioso & Pausas',
      subtitle: 'Controle de pausas, almoço, banheiro e reuniões',
      icon: <Clock className="w-4 h-4 text-[#9E3B4D]" />,
      action: () => {
        onSelectTab('tempo_ocioso');
        onClose();
      }
    }
  ];

  // Action Items
  const actionItems = [
    {
      id: 'action-theme',
      category: 'Ações Rápidas',
      title: theme === 'dark' ? 'Ativar Modo Claro (Cores Grupo Petra)' : 'Ativar Modo Escuro (Vinho & Ouro)',
      subtitle: `Alternar tema visual para ${theme === 'dark' ? 'Claro' : 'Escuro'}`,
      icon: theme === 'dark' ? <Sun className="w-4 h-4 text-[#E08B2B]" /> : <Moon className="w-4 h-4 text-[#D4C3B3]" />,
      action: () => {
        toggleTheme();
        onClose();
      }
    },
    {
      id: 'action-firebase',
      category: 'Ações Rápidas',
      title: 'Sincronização Nuvem (Firebase Firestore)',
      subtitle: 'Status de conexão e persistência de dados em nuvem',
      icon: <Cloud className="w-4 h-4 text-[#2D8A66]" />,
      action: () => {
        if (onOpenFirebase) onOpenFirebase();
        onClose();
      }
    },
    {
      id: 'action-fiscal',
      category: 'Ações Rápidas',
      title: 'Timing Fiscal (CFOP 5102/6102)',
      subtitle: 'Definir regras de atraso ou adiantamento no faturamento',
      icon: <Clock className="w-4 h-4 text-[#E08B2B]" />,
      action: () => {
        if (onOpenFiscalTiming) onOpenFiscalTiming();
        onClose();
      }
    }
  ];

  // Collaborator items matching query
  const collaboratorItems = separadores
    .filter(s => {
      if (!normalizedQuery) return false;
      const matchNome = (s.nome || '').toLowerCase().includes(normalizedQuery);
      const matchId = s.id ? String(s.id).toLowerCase().includes(normalizedQuery) : false;
      return matchNome || matchId;
    })
    .slice(0, 5)
    .map(s => ({
      id: `colab-${s.id}`,
      category: 'Colaboradores',
      title: s.nome,
      subtitle: `Status: ${s.ativo ? 'Ativo' : 'Inativo'} • ID: ${s.id}`,
      icon: <Users className="w-4 h-4 text-[#E08B2B]" />,
      action: () => {
        onSelectTab('separadores');
        onClose();
      }
    }));

  const allFiltered = [
    ...navItems.filter(item =>
      !normalizedQuery ||
      item.title.toLowerCase().includes(normalizedQuery) ||
      item.subtitle.toLowerCase().includes(normalizedQuery)
    ),
    ...actionItems.filter(item =>
      !normalizedQuery ||
      item.title.toLowerCase().includes(normalizedQuery) ||
      item.subtitle.toLowerCase().includes(normalizedQuery)
    ),
    ...collaboratorItems
  ];

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev < allFiltered.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev > 0 ? prev - 1 : allFiltered.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (allFiltered[selectedIndex]) {
        allFiltered[selectedIndex].action();
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Busca global e atalhos rápidos do sistema"
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-150"
    >
      <div
        className="bg-[#231523] border border-[rgba(230,215,195,0.25)] rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh] text-[#F7EFE5]"
        onClick={e => e.stopPropagation()}
      >
        {/* Search input bar */}
        <div className="p-4 border-b border-[rgba(230,215,195,0.15)] flex items-center gap-3 bg-[#1D101D]">
          <Search className="w-5 h-5 text-[#E08B2B] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder="Buscar telas, colaboradores por nome/ID ou ações rápidas..."
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            className="w-full bg-transparent text-sm text-[#F7EFE5] placeholder-[#D4C3B3]/60 focus:outline-none"
          />
          <div className="flex items-center gap-1.5 shrink-0">
            <kbd className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#2C1A2C] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">
              ESC
            </kbd>
            <button
              onClick={onClose}
              className="p-1 rounded-[4px] text-[#D4C3B3] hover:text-[#F7EFE5] hover:bg-[#2C1A2C] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Results List */}
        <div className="overflow-y-auto p-2 space-y-1 flex-1">
          {allFiltered.length === 0 ? (
            <div className="py-12 text-center text-[#D4C3B3]">
              <Search className="w-8 h-8 mx-auto text-[#D4C3B3]/30 mb-2" />
              <p className="font-semibold text-sm text-[#F7EFE5]">Nenhum resultado encontrado</p>
              <p className="text-xs text-[#D4C3B3] mt-1">Tente pesquisar por 'lançamentos', 'ranking' ou o nome de um colaborador.</p>
            </div>
          ) : (
            allFiltered.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={item.id}
                  onClick={() => item.action()}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex items-center justify-between p-3 rounded-xl cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-[#E08B2B]/20 border border-[#E08B2B]/40 text-[#F7EFE5]'
                      : 'hover:bg-[#2C1A2C] border border-transparent text-[#D4C3B3]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`p-2 rounded-lg ${isSelected ? 'bg-[#E08B2B]/20 text-[#E08B2B]' : 'bg-[#1D101D] text-[#D4C3B3]'} border border-[rgba(230,215,195,0.12)] shrink-0`}>
                      {item.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-bold truncate ${isSelected ? 'text-[#F7EFE5]' : 'text-[#F7EFE5]'}`}>
                          {item.title}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#1A0E1A] text-[#D4C3B3] border border-[rgba(230,215,195,0.1)]">
                          {item.category}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#D4C3B3] truncate mt-0.5">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>

                  <ArrowRight className={`w-4 h-4 shrink-0 transition-transform ${isSelected ? 'text-[#E08B2B] translate-x-0.5' : 'text-[#D4C3B3]/40'}`} />
                </div>
              );
            })
          )}
        </div>

        {/* Footer shortcuts hint */}
        <div className="p-3 border-t border-[rgba(230,215,195,0.12)] bg-[#1D101D] flex items-center justify-between text-[11px] text-[#D4C3B3]">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#2C1A2C] font-mono text-[10px]">↑</kbd>
              <kbd className="px-1.5 py-0.5 rounded bg-[#2C1A2C] font-mono text-[10px]">↓</kbd>
              <span>Navegar</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#2C1A2C] font-mono text-[10px]">ENTER</kbd>
              <span>Selecionar</span>
            </span>
          </div>
          <span className="text-[#E08B2B] font-medium hidden sm:inline">
            Atalho global: Ctrl+K
          </span>
        </div>
      </div>
    </div>
  );
};
