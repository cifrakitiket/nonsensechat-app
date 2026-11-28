import { AppThemeKey, ChatWallpaperKey } from '@/types';

export interface LiquidTheme {
  key: AppThemeKey;
  label: string;
  canvas: string;
  rail: string;
  orb1: string;
  orb2: string;
  orb3: string;
  glass: string;
  glassStrong: string;
  glassInput: string;
  bubbleOut: string;
  bubbleIn: string;
  hoverBg: string;
  activeRow: string;
  border: string;
  specular: string;
  accent: string;
  accentSoft: string;
  text: string;
  textSub: string;
}

export const LIQUID_THEMES: Record<AppThemeKey, LiquidTheme> = {
  dark: {
    key: 'dark',
    label: 'Telegram Night',
    canvas: '#0e1621',
    rail: '#0e1621',
    orb1: 'transparent',
    orb2: 'transparent',
    orb3: 'transparent',
    glass: '#17212b',
    glassStrong: 'rgba(23, 33, 43, 0.96)',
    glassInput: '#242f3d',
    bubbleOut: '#2b5278',
    bubbleIn: '#182533',
    hoverBg: '#202b36',
    activeRow: '#2b5278',
    border: '#101921',
    specular: 'rgba(106, 179, 243, 0.16)',
    accent: '#6ab3f3',
    accentSoft: 'rgba(82, 136, 193, 0.22)',
    text: '#f5f5f5',
    textSub: '#7f91a4',
  },
  midnight: {
    key: 'midnight',
    label: 'Обсидиан',
    canvas: '#0f0f14',
    rail: '#0c0c10',
    orb1: 'transparent',
    orb2: 'transparent',
    orb3: 'transparent',
    glass: '#181820',
    glassStrong: 'rgba(24, 24, 32, 0.96)',
    glassInput: '#23232f',
    bubbleOut: '#564396',
    bubbleIn: '#1f1f2a',
    hoverBg: '#22222e',
    activeRow: '#47387a',
    border: '#111118',
    specular: 'rgba(167, 139, 250, 0.18)',
    accent: '#a78bfa',
    accentSoft: 'rgba(139, 92, 246, 0.22)',
    text: '#f4f4f8',
    textSub: '#8e8ea4',
  },
  'coffee-dark': {
    key: 'coffee-dark',
    label: 'Кофейная',
    canvas: '#140e0a',
    rail: '#110c08',
    orb1: 'transparent',
    orb2: 'transparent',
    orb3: 'transparent',
    glass: '#1f1610',
    glassStrong: 'rgba(31, 22, 16, 0.96)',
    glassInput: '#2c1f17',
    bubbleOut: '#744827',
    bubbleIn: '#261b14',
    hoverBg: '#281c15',
    activeRow: '#5c391f',
    border: '#120c08',
    specular: 'rgba(245, 158, 11, 0.18)',
    accent: '#e09f5a',
    accentSoft: 'rgba(224, 159, 90, 0.2)',
    text: '#f8eee6',
    textSub: '#a68c79',
  },
  moss: {
    key: 'moss',
    label: 'Изумруд',
    canvas: '#0b1410',
    rail: '#09110d',
    orb1: 'transparent',
    orb2: 'transparent',
    orb3: 'transparent',
    glass: '#122019',
    glassStrong: 'rgba(18, 32, 25, 0.96)',
    glassInput: '#1c2f25',
    bubbleOut: '#1c5c40',
    bubbleIn: '#16281f',
    hoverBg: '#192b22',
    activeRow: '#1e543c',
    border: '#0a120e',
    specular: 'rgba(52, 211, 153, 0.18)',
    accent: '#4ade80',
    accentSoft: 'rgba(74, 222, 128, 0.2)',
    text: '#edf7f1',
    textSub: '#7ea892',
  },
};

export const CHAT_WALLPAPERS: Array<{ key: ChatWallpaperKey; label: string }> = [
  { key: 'stars', label: 'Паттерн Telegram' },
  { key: 'aurora', label: 'Градиент' },
  { key: 'bubbles', label: 'Сферы' },
  { key: 'mesh', label: 'Сетка' },
  { key: 'grid', label: 'Точки' },
  { key: 'none', label: 'Однотонный' },
];
