import React, { useState } from 'react';
import { KeyRound, LogIn, UserPlus } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { FramedAvatar } from './AvatarView';

export const AuthScreen: React.FC = () => {
  const { appTheme, loginWithNickOrEmail, registerAccount, resetPassword, savedAccounts, switchSavedAccount, showToast } =
    useApp();

  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [loginInput, setLoginInput] = useState('');
  const [email, setEmail] = useState('');
  const [nick, setNick] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    try {
      if (mode === 'login') {
        await loginWithNickOrEmail(loginInput, password);
      } else if (mode === 'register') {
        await registerAccount(email, nick, password);
      } else {
        const sentTo = await resetPassword(loginInput);
        showToast('Письмо отправлено', `Ссылка сброса пароля отправлена на ${sentTo}`, 'success');
        setMode('login');
      }
    } catch (err: any) {
      showToast('Ошибка', err?.message || 'Не удалось выполнить вход', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: `radial-gradient(circle at 20% 20%, ${appTheme.orb1}, transparent 50%), radial-gradient(circle at 80% 75%, ${appTheme.orb2}, transparent 50%), ${appTheme.canvas}`,
        padding: 24,
      }}
    >
      <div
        style={{
          width: 410,
          background: appTheme.glassStrong,
          border: `1px solid ${appTheme.border}`,
          borderRadius: 24,
          padding: 28,
          backdropFilter: 'blur(24px)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.55)',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div
            style={{
              width: 56, height: 56, borderRadius: 18, margin: '0 auto 10px',
              background: `linear-gradient(135deg, ${appTheme.accent}, #8b5cf6)`,
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28,
            }}
          >
            🥟
          </div>
          <h2 style={{ color: appTheme.text, fontSize: 20, fontWeight: 800 }}>NonsenseChat Desktop 3.0</h2>
          <p style={{ color: appTheme.textSub, fontSize: 12.5, marginTop: 4 }}>
            Быстрый клиент в духе Telegram Desktop · C++17 / Python 3.14 / TypeScript
          </p>
        </div>

        {savedAccounts.length > 0 && mode === 'login' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ color: appTheme.textSub, fontSize: 11, fontWeight: 700, marginBottom: 8 }}>
              Быстрый вход в сохранённый аккаунт:
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {savedAccounts.map((acc) => (
                <button
                  type="button"
                  key={acc.uid}
                  onClick={async () => {
                    setLoading(true);
                    try {
                      await switchSavedAccount(acc);
                    } catch (err: any) {
                      setLoginInput(acc.email || acc.nick);
                      showToast('Введите пароль', err?.message || '', 'info');
                    } finally {
                      setLoading(false);
                    }
                  }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px',
                    borderRadius: 12, background: 'rgba(255,255,255,0.05)',
                    border: `1px solid ${appTheme.border}`, color: appTheme.text, cursor: 'pointer',
                  }}
                >
                  <FramedAvatar uri={acc.avatar} name={acc.nick} size={32} />
                  <div style={{ textAlign: 'left', flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>@{acc.nick}</div>
                    <div style={{ fontSize: 11, color: appTheme.textSub }}>{acc.email}</div>
                  </div>
                  <LogIn size={15} color={appTheme.accent} />
                </button>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 6, marginBottom: 16, background: 'rgba(0,0,0,0.22)', padding: 4, borderRadius: 12 }}>
          <button
            type="button"
            onClick={() => setMode('login')}
            style={{
              flex: 1, padding: '7px', borderRadius: 9, border: 'none', cursor: 'pointer', fontSize: 12.5, fontWeight: 700,
              background: mode === 'login' ? appTheme.accent : 'transparent',
              color: mode === 'login' ? '#000' : appTheme.textSub,
            }}
          >
            Вход
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            style={{
              flex: 1, padding: '7px', borderRadius: 9, border: 'none', cursor: 'pointer', fontSize: 12.5, fontWeight: 700,
              background: mode === 'register' ? appTheme.accent : 'transparent',
              color: mode === 'register' ? '#000' : appTheme.textSub,
            }}
          >
            Регистрация
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {mode === 'register' ? (
            <>
              <input
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                style={{
                  padding: '10px 13px', borderRadius: 12, background: appTheme.glassInput,
                  border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 13.5,
                }}
              />
              <input
                type="text"
                placeholder="@username (от 3 символов)"
                value={nick}
                onChange={(e) => setNick(e.target.value)}
                required
                style={{
                  padding: '10px 13px', borderRadius: 12, background: appTheme.glassInput,
                  border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 13.5,
                }}
              />
            </>
          ) : (
            <input
              type="text"
              placeholder="@username или Email"
              value={loginInput}
              onChange={(e) => setLoginInput(e.target.value)}
              required
              style={{
                padding: '10px 13px', borderRadius: 12, background: appTheme.glassInput,
                border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 13.5,
              }}
            />
          )}

          {mode !== 'reset' && (
            <input
              type="password"
              placeholder="Пароль"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={{
                padding: '10px 13px', borderRadius: 12, background: appTheme.glassInput,
                border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 13.5,
              }}
            />
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              marginTop: 4, padding: '11px', borderRadius: 12, border: 'none',
              background: appTheme.accent, color: '#000', fontSize: 14, fontWeight: 800,
              cursor: loading ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}
          >
            {mode === 'login' ? <LogIn size={16} /> : mode === 'register' ? <UserPlus size={16} /> : <KeyRound size={16} />}
            {loading ? 'Подключение...' : mode === 'login' ? 'Войти' : mode === 'register' ? 'Создать аккаунт' : 'Сбросить пароль'}
          </button>
        </form>

        <div style={{ marginTop: 12, textAlign: 'center' }}>
          <button
            type="button"
            onClick={() => setMode(mode === 'reset' ? 'login' : 'reset')}
            style={{ background: 'transparent', border: 'none', color: appTheme.accent, fontSize: 12, cursor: 'pointer' }}
          >
            {mode === 'reset' ? 'Вернуться ко входу' : 'Забыли пароль?'}
          </button>
        </div>
      </div>
    </div>
  );
};
