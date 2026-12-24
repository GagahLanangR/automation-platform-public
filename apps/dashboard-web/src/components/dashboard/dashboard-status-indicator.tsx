'use client';

import { useEffect, useState } from 'react';

import { RefreshIcon, DotIcon } from '@/components/common/icons';

interface RealTimeStatusIndicatorProps {
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

type ConnectionStatus = 'connected' | 'disconnected' | 'reconnecting';

export function RealTimeStatusIndicator({
  onRefresh,
  isRefreshing = false,
}: RealTimeStatusIndicatorProps) {
  const [status, setStatus] = useState<ConnectionStatus>('connected');
  const [lastSync, setLastSync] = useState<Date>(new Date());
  const [autoRefresh, setAutoRefresh] = useState<boolean>(false);
  const [refreshInterval, setRefreshInterval] = useState<number>(30);

  useEffect(() => {
    // Simulate connection status monitoring
    const checkConnection = () => {
      if (navigator.onLine) {
        setStatus('connected');
      } else {
        setStatus('disconnected');
      }
    };

    checkConnection();

    window.addEventListener('online', checkConnection);
    window.addEventListener('offline', checkConnection);

    return () => {
      window.removeEventListener('online', checkConnection);
      window.removeEventListener('offline', checkConnection);
    };
  }, []);

  useEffect(() => {
    if (!autoRefresh || !onRefresh) return;

    const interval = setInterval(() => {
      onRefresh();
      setLastSync(new Date());
    }, refreshInterval * 1000);

    return () => clearInterval(interval);
  }, [autoRefresh, refreshInterval, onRefresh]);

  const handleManualRefresh = () => {
    if (onRefresh) {
      onRefresh();
      setLastSync(new Date());
    }
  };

  const statusConfig = {
    connected: {
      icon: <DotIcon className="h-4 w-4" />,
      color: 'text-[var(--qa-sage-600)]',
      bg: 'bg-[var(--qa-sage-50)]',
      label: 'Online',
    },
    disconnected: {
      icon: <DotIcon className="h-4 w-4" />,
      color: 'text-[var(--qa-rose-600)]',
      bg: 'bg-[var(--qa-rose-50)]',
      label: 'Offline',
    },
    reconnecting: {
      icon: <DotIcon className="h-4 w-4 animate-pulse" />,
      color: 'text-[var(--qa-amber-600)]',
      bg: 'bg-[var(--qa-amber-50)]',
      label: 'Reconnect',
    },
  };

  const config = statusConfig[status];

  return (
    <div className="qa-realtime-status qa-panel mb-6 flex flex-wrap items-center gap-3 px-4 py-3">
      {/* Connection Status */}
      <div className={`flex items-center gap-2 rounded-lg px-3 py-1.5 ${config.bg}`}>
        <span className={config.color}>{config.icon}</span>
        <span className={`text-xs font-semibold ${config.color}`}>{config.label}</span>
      </div>

      {/* Last Sync */}
      <div className="text-xs text-[var(--qa-text-sub)]">
        Sync: {lastSync.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
      </div>

      {/* Auto Refresh Toggle */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setAutoRefresh(!autoRefresh)}
          className={`text-xs px-2 py-1 rounded-lg font-semibold ${
            autoRefresh
              ? 'bg-[var(--qa-sage-100)] text-[var(--qa-sage-700)]'
              : 'bg-[var(--qa-sage-50)] text-[var(--qa-text-sub)]'
          }`}
        >
          Auto
        </button>

        {autoRefresh && (
          <select
            value={refreshInterval}
            onChange={(e) => setRefreshInterval(Number(e.target.value))}
            className="text-xs border border-[var(--qa-border)] rounded-lg px-2 py-1 bg-[var(--qa-surface)]"
          >
            <option value={30}>30s</option>
            <option value={60}>1m</option>
            <option value={300}>5m</option>
          </select>
        )}
      </div>

      {/* Manual Refresh */}
      <button
        type="button"
        onClick={handleManualRefresh}
        disabled={isRefreshing}
        className="p-1.5 rounded-lg hover:bg-[var(--qa-sage-100)] transition-colors disabled:opacity-50"
        aria-label="Refresh data"
      >
        <RefreshIcon className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
      </button>
    </div>
  );
}
