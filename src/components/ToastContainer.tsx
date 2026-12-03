import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { Bell, CheckCircle2, AlertTriangle, AlertCircle, X, Sparkles } from 'lucide-react';
import { formatTimeSP } from '../utils/dateUtils';

interface ToastItemProps {
  notification: {
    id: string;
    message: string;
    sender: string;
    type: 'info' | 'success' | 'warning' | 'error';
    timestamp: string;
  };
  onDismiss: (id: string) => void;
}

const ToastItem: React.FC<ToastItemProps> = ({ notification, onDismiss }) => {
  const [progress, setProgress] = useState(100);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (isPaused) return;

    const interval = 50; // update every 50ms
    const totalTime = 5500; // 5.5s
    const decrement = (interval / totalTime) * 100;

    const timer = setInterval(() => {
      setProgress(prev => {
        if (prev <= decrement) {
          clearInterval(timer);
          onDismiss(notification.id);
          return 0;
        }
        return prev - decrement;
      });
    }, interval);

    return () => clearInterval(timer);
  }, [isPaused, notification.id, onDismiss]);

  const typeConfig = {
    success: {
      icon: <CheckCircle2 className="w-4 h-4 text-[#2D8A66]" />,
      badgeBg: 'bg-[#2D8A66]/15',
      badgeBorder: 'border-[#2D8A66]/30',
      progressBg: 'bg-[#2D8A66]',
      glow: 'shadow-[#2D8A66]/10'
    },
    warning: {
      icon: <AlertTriangle className="w-4 h-4 text-[#E08B2B]" />,
      badgeBg: 'bg-[#E08B2B]/15',
      badgeBorder: 'border-[#E08B2B]/30',
      progressBg: 'bg-[#E08B2B]',
      glow: 'shadow-[#E08B2B]/10'
    },
    error: {
      icon: <AlertCircle className="w-4 h-4 text-[#9E3B4D]" />,
      badgeBg: 'bg-[#9E3B4D]/15',
      badgeBorder: 'border-[#9E3B4D]/30',
      progressBg: 'bg-[#9E3B4D]',
      glow: 'shadow-[#9E3B4D]/10'
    },
    info: {
      icon: <Bell className="w-4 h-4 text-[#E08B2B]" />,
      badgeBg: 'bg-[#E08B2B]/15',
      badgeBorder: 'border-[#E08B2B]/30',
      progressBg: 'bg-[#E08B2B]',
      glow: 'shadow-[#E08B2B]/10'
    }
  };

  const config = typeConfig[notification.type] || typeConfig.info;

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className={`pointer-events-auto relative overflow-hidden flex items-start gap-3 p-3.5 rounded-xl bg-[#231523] border border-[rgba(230,215,195,0.2)] text-[#F7EFE5] shadow-2xl ${config.glow} backdrop-blur-lg transition-all duration-200 hover:scale-[1.01] animate-in slide-in-from-bottom-3 duration-300`}
    >
      {/* Icon Badge */}
      <div className={`p-2 rounded-lg ${config.badgeBg} border ${config.badgeBorder} shrink-0 mt-0.5`}>
        {config.icon}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0 pr-1">
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-[#E08B2B] truncate tracking-wide">
              {notification.sender || 'Sistema CD Logística'}
            </span>
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#1A0E1A] text-[#D4C3B3] border border-[rgba(230,215,195,0.12)]">
              {notification.type.toUpperCase()}
            </span>
          </div>
          <span className="text-[10px] font-mono text-[#D4C3B3]">
            {formatTimeSP(notification.timestamp)}
          </span>
        </div>

        <p className="text-xs text-[#F7EFE5] leading-relaxed break-words font-medium">
          {notification.message}
        </p>
      </div>

      {/* Close button */}
      <button
        onClick={() => onDismiss(notification.id)}
        className="text-[#D4C3B3] hover:text-[#F7EFE5] p-1 -mr-1 -mt-1 rounded-[4px] hover:bg-black/20 transition-colors cursor-pointer"
        title="Fechar notificação"
      >
        <X className="w-4 h-4" />
      </button>

      {/* Animated countdown progress bar */}
      <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/20">
        <div
          className={`h-full ${config.progressBg} transition-all ease-linear`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
};

export const ToastContainer: React.FC = () => {
  const { notifications, dismissNotification } = useApp();

  if (notifications.length === 0) return null;

  return (
    <aside aria-label="Notificações do sistema" className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-md w-full pointer-events-none px-4 sm:px-0">
      {notifications.map(n => (
        <ToastItem
          key={n.id}
          notification={n}
          onDismiss={dismissNotification}
        />
      ))}
    </aside>
  );
};
