import React from 'react';
import { useApp } from '../context/AppContext';
import { Bell, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { formatTimeSP } from '../utils/dateUtils';

export const ToastContainer: React.FC = () => {
  const { notifications, dismissNotification } = useApp();

  if (notifications.length === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-md w-full pointer-events-none">
      {notifications.map(n => (
        <div
          key={n.id}
          className="pointer-events-auto flex items-start gap-3 p-3.5 rounded-lg bg-[#18181b] border border-amber-500/30 text-zinc-100 shadow-xl shadow-black/60 animate-in slide-in-from-right duration-300"
        >
          <div className="p-1.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-400 mt-0.5 shrink-0">
            {n.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : n.type === 'warning' ? (
              <AlertTriangle className="w-4 h-4" />
            ) : (
              <Bell className="w-4 h-4" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-amber-400 truncate">
                {n.sender}
              </span>
              <span className="text-[10px] text-zinc-400">
                {formatTimeSP(n.timestamp)}
              </span>
            </div>
            <p className="text-xs text-zinc-200 mt-0.5 leading-relaxed break-words">
              {n.message}
            </p>
          </div>
          <button
            onClick={() => dismissNotification(n.id)}
            className="text-zinc-400 hover:text-zinc-200 p-1 -mr-1 -mt-1 rounded transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
