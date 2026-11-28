import React, { useMemo } from 'react';
import { CloudDownload, CheckCircle2, Download, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';

function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return '';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} МБ/с`;
  return `${Math.max(1, Math.round(bps / 1024))} КБ/с`;
}

function formatSizeMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  return mb < 1 ? `${Math.round(bytes / 1024)} КБ` : `${mb.toFixed(1)} МБ`;
}

export const DesktopUpdateModal: React.FC = () => {
  const {
    appTheme,
    updateState,
    updateModalOpen,
    dismissUpdateModal,
    downloadUpdate,
    installUpdate,
  } = useApp();

  const isVisible =
    updateModalOpen &&
    (updateState.status === 'available' ||
      updateState.status === 'downloading' ||
      updateState.status === 'downloaded' ||
      (updateState.status === 'error' && !!updateState.availableVersion));

  const pkgLabel = useMemo(() => {
    if (updateState.kind === 'asar') return 'Быстрое обновление (.asar)';
    if (updateState.kind === 'zip') return 'Портативный архив (.zip)';
    if (updateState.kind === 'exe') return 'Полный установщик (.exe)';
    return 'Пакет обновления';
  }, [updateState.kind]);

  if (!isVisible) return null;

  const isDownloading = updateState.status === 'downloading';
  const isReady = updateState.status === 'downloaded';
  const isError = updateState.status === 'error';
  const totalBytes = updateState.totalBytes || updateState.fileSize || 0;
  const dlBytes = updateState.downloadedBytes || 0;
  const speedStr = formatSpeed(updateState.speedBps);

  return (
    <div
      onClick={() => dismissUpdateModal(false)}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(6, 11, 18, 0.56)',
        backdropFilter: 'blur(6px)',
        zIndex: 1850,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 420,
          maxWidth: '94vw',
          background: appTheme.glassStrong,
          borderRadius: 20,
          border: `1px solid ${appTheme.border}`,
          boxShadow: '0 22px 54px rgba(0, 0, 0, 0.55)',
          padding: '22px 22px 18px',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
          animation: 'popScale 0.14s ease-out',
        }}
      >
        <button
          type="button"
          onClick={() => dismissUpdateModal(false)}
          title="Закрыть"
          style={{
            position: 'absolute',
            top: 14,
            right: 14,
            width: 30,
            height: 30,
            borderRadius: '50%',
            border: 'none',
            background: 'rgba(255,255,255,0.06)',
            color: appTheme.textSub,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <X size={16} />
        </button>

        {/* Animated Header Icon (matching Android #modal-apk-update) */}
        <div
          style={{
            width: 64,
            height: 64,
            borderRadius: '50%',
            background: isReady ? 'rgba(34, 197, 94, 0.15)' : appTheme.accentSoft,
            border: `1.5px solid ${isReady ? 'rgba(34,197,94,0.45)' : `${appTheme.accent}55`}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: isReady ? '#4ade80' : appTheme.accent,
            boxShadow: isReady ? '0 0 24px rgba(34,197,94,0.22)' : `0 0 24px ${appTheme.accent}25`,
          }}
        >
          {isReady ? <CheckCircle2 size={30} /> : <CloudDownload size={30} />}
        </div>

        <div style={{ textAlign: 'center' }}>
          <h3 style={{ color: appTheme.text, fontSize: 18, fontWeight: 800, margin: 0 }}>
            {isReady ? 'Обновление готово к установке!' : isDownloading ? 'Загрузка обновления...' : 'Доступно обновление!'}
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background: appTheme.accentSoft,
                color: appTheme.accent,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              Версия v{updateState.availableVersion}
            </span>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.07)',
                color: appTheme.textSub,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {formatSizeMb(totalBytes)}
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: appTheme.textSub, marginTop: 5 }}>{pkgLabel} · VK Cloud S3</div>
        </div>

        {updateState.notes && (
          <div
            style={{
              width: '100%',
              background: 'rgba(0, 0, 0, 0.24)',
              border: `1px solid ${appTheme.border}`,
              borderRadius: 12,
              padding: '10px 12px',
              color: appTheme.text,
              fontSize: 12.5,
              lineHeight: 1.5,
              maxHeight: 130,
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {updateState.notes}
          </div>
        )}

        {/* Live Progress & Steps (matching Android downloading view) */}
        {(isDownloading || isReady) && (
          <div
            style={{
              width: '100%',
              background: 'rgba(255,255,255,0.04)',
              borderRadius: 12,
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
              <span style={{ color: appTheme.text, fontWeight: 600 }}>
                {isReady ? 'Пакет проверен и готов' : 'Загрузка из VK Cloud...'}
              </span>
              <span style={{ color: isReady ? '#4ade80' : appTheme.accent, fontWeight: 800 }}>
                {isReady ? '100%' : `${updateState.progress}%`}
              </span>
            </div>

            <div style={{ width: '100%', height: 7, borderRadius: 999, background: 'rgba(255,255,255,0.09)', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${isReady ? 100 : Math.max(4, updateState.progress)}%`,
                  height: '100%',
                  background: isReady ? '#4ade80' : appTheme.accent,
                  borderRadius: 999,
                  transition: 'width 0.16s ease',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: appTheme.textSub }}>
              <span>
                {formatSizeMb(isReady ? totalBytes : dlBytes)} / {formatSizeMb(totalBytes)}
              </span>
              <span>{speedStr || (isReady ? 'SHA-256 OK ✓' : 'Подключение...')}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2, fontSize: 11.5, color: appTheme.textSub }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <ShieldCheck size={13} color="#4ade80" />
                <span>Контрольная сумма SHA-256 проверяется автоматически</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <RefreshCw size={13} color={appTheme.accent} />
                <span>Нажмите «Установить» — клиент сам обновится и перезапустится</span>
              </div>
            </div>
          </div>
        )}

        {isError && (
          <div style={{ width: '100%', padding: '8px 10px', borderRadius: 10, background: 'rgba(239,68,68,0.14)', color: '#fca5a5', fontSize: 12 }}>
            {updateState.error || 'Ошибка загрузки обновления'}
          </div>
        )}

        {/* Action Buttons */}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
          {isReady ? (
            <button
              type="button"
              onClick={() => installUpdate()}
              style={{
                width: '100%',
                padding: '11px 16px',
                borderRadius: 12,
                border: 'none',
                background: '#22c55e',
                color: '#07140d',
                fontWeight: 800,
                fontSize: 13.5,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <RefreshCw size={16} /> Перезапустить и обновить
            </button>
          ) : (
            <button
              type="button"
              disabled={isDownloading}
              onClick={() => downloadUpdate()}
              style={{
                width: '100%',
                padding: '11px 16px',
                borderRadius: 12,
                border: 'none',
                background: appTheme.accent,
                color: '#0e1621',
                fontWeight: 800,
                fontSize: 13.5,
                cursor: isDownloading ? 'default' : 'pointer',
                opacity: isDownloading ? 0.65 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <Download size={16} /> {isDownloading ? `Загрузка ${updateState.progress}%...` : isError ? 'Повторить загрузку' : 'Скачать и обновить'}
            </button>
          )}

          <button
            type="button"
            onClick={() => dismissUpdateModal(true)}
            style={{
              width: '100%',
              padding: '9px 14px',
              borderRadius: 11,
              border: `1px solid ${appTheme.border}`,
              background: 'rgba(255,255,255,0.05)',
              color: appTheme.textSub,
              fontWeight: 600,
              fontSize: 12.5,
              cursor: 'pointer',
            }}
          >
            Напомнить позже
          </button>
        </div>
      </div>
    </div>
  );
};
