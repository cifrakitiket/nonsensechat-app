#!/usr/bin/env python3
"""
Generates 4 designer 1080x1920 (9:16) RuStore promo screenshots
using Microsoft Edge headless rendering.
"""
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "dist-rustore" / "screenshots"
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")

COMMON_CSS = """
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1080px;
  height: 1920px;
  overflow: hidden;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #f8fafc;
  background: radial-gradient(circle at 18% 12%, #1d3557 0%, #0b1320 45%, #070b12 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 90px 72px 0 72px;
}
.badge {
  background: rgba(91, 143, 185, 0.22);
  border: 1px solid rgba(91, 143, 185, 0.55);
  color: #7dd3fc;
  font-size: 26px;
  font-weight: 800;
  padding: 12px 28px;
  border-radius: 999px;
  letter-spacing: 0.6px;
  margin-bottom: 28px;
}
h1 {
  font-size: 68px;
  font-weight: 900;
  text-align: center;
  line-height: 1.1;
  margin-bottom: 20px;
  background: linear-gradient(135deg, #ffffff 0%, #bae6fd 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}
.sub {
  font-size: 32px;
  color: #94a3b8;
  text-align: center;
  line-height: 1.35;
  margin-bottom: 58px;
  max-width: 860px;
}
.phone {
  width: 820px;
  flex: 1;
  background: rgba(13, 20, 34, 0.92);
  border: 3px solid rgba(255, 255, 255, 0.16);
  border-bottom: none;
  border-radius: 64px 64px 0 0;
  box-shadow: 0 30px 90px rgba(0, 0, 0, 0.65);
  padding: 28px 30px 0 30px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.notch {
  width: 210px;
  height: 36px;
  background: #05080f;
  border-radius: 20px;
  margin: 0 auto 8px auto;
}
.glass {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 28px;
}
"""

SCREENS = [
    (
        "screen_1_chats.png",
        "БЕСПОНТОВЫЙ ЧАТ",
        "Общение без границ",
        "Личные чаты, группы, каналы с просмотрами и мгновенные уведомления",
        """
        <div class="glass" style="padding: 18px 26px; border-radius: 999px; display:flex; align-items:center; justify-content:space-between;">
          <div style="font-size:32px; font-weight:900;">NonsenseChat</div>
          <div style="background:rgba(245,158,11,0.2); border:1px solid #f59e0b; color:#fbbf24; padding:8px 18px; border-radius:999px; font-weight:800; font-size:24px;">🥟 1 250</div>
        </div>
        <div class="glass" style="padding: 18px 24px; border-radius: 999px; color:#94a3b8; font-size:26px;">🔍 Поиск по чатам и сообщениям...</div>
        <div style="display:flex; gap:12px;">
          <div style="background:rgba(91,143,185,0.25); border:1px solid #5b8fb9; color:#7dd3fc; padding:12px 24px; border-radius:999px; font-weight:800; font-size:24px;">Все</div>
          <div class="glass" style="padding:12px 24px; border-radius:999px; color:#94a3b8; font-weight:700; font-size:24px;">Личные</div>
          <div class="glass" style="padding:12px 24px; border-radius:999px; color:#94a3b8; font-weight:700; font-size:24px;">Каналы</div>
        </div>
        <div style="display:flex; flex-direction:column; gap:16px;">
          <div class="glass" style="padding:22px; display:flex; align-items:center; gap:20px;">
            <div style="width:84px; height:84px; border-radius:42px; background:linear-gradient(135deg,#38bdf8,#6366f1); display:flex; align-items:center; justify-content:center; font-size:36px; font-weight:900;">А</div>
            <div style="flex:1;"><div style="font-size:29px; font-weight:800;">Алина</div><div style="font-size:24px; color:#94a3b8; margin-top:4px;">🎥 Видеокружок (0:14)</div></div>
            <div style="text-align:right;"><div style="font-size:21px; color:#94a3b8;">20:41</div><div style="margin-top:6px; background:#5b8fb9; color:#000; font-weight:900; font-size:21px; padding:4px 12px; border-radius:999px; display:inline-block;">2</div></div>
          </div>
          <div class="glass" style="padding:22px; display:flex; align-items:center; gap:20px;">
            <div style="width:84px; height:84px; border-radius:42px; background:linear-gradient(135deg,#10b981,#0ea5e9); display:flex; align-items:center; justify-content:center; font-size:36px; font-weight:900;">Н</div>
            <div style="flex:1;"><div style="font-size:29px; font-weight:800;">Новости БЧ</div><div style="font-size:24px; color:#94a3b8; margin-top:4px;">Вышло обновление v3.1.8 🚀</div></div>
            <div style="font-size:21px; color:#94a3b8;">19:15</div>
          </div>
          <div class="glass" style="padding:22px; display:flex; align-items:center; gap:20px;">
            <div style="width:84px; height:84px; border-radius:42px; background:linear-gradient(135deg,#f59e0b,#ef4444); display:flex; align-items:center; justify-content:center; font-size:36px; font-weight:900;">Д</div>
            <div style="flex:1;"><div style="font-size:29px; font-weight:800;">Дизайн-команда</div><div style="font-size:24px; color:#94a3b8; margin-top:4px;">Егор: огонь 🔥</div></div>
            <div style="font-size:21px; color:#94a3b8;">18:02</div>
          </div>
          <div class="glass" style="padding:22px; display:flex; align-items:center; gap:20px;">
            <div style="width:84px; height:84px; border-radius:42px; background:linear-gradient(135deg,#8b5cf6,#ec4899); display:flex; align-items:center; justify-content:center; font-size:36px; font-weight:900;">★</div>
            <div style="flex:1;"><div style="font-size:29px; font-weight:800;">Избранное</div><div style="font-size:24px; color:#94a3b8; margin-top:4px;">Сохранённые заметки и файлы</div></div>
            <div style="font-size:21px; color:#94a3b8;">Вчера</div>
          </div>
        </div>
        """,
    ),
    (
        "screen_2_round_video.png",
        "ВИДЕОКРУЖКИ И ГОЛОС",
        "Живые кружочки",
        "Записывайте видеокружки без рамок и слушайте голосовые с ускорением 1x–2x",
        """
        <div class="glass" style="padding: 18px 26px; border-radius: 999px; display:flex; align-items:center; gap:18px;">
          <div style="font-size:28px; color:#7dd3fc;">←</div>
          <div style="width:58px; height:58px; border-radius:29px; background:linear-gradient(135deg,#38bdf8,#6366f1); display:flex; align-items:center; justify-content:center; font-weight:900; font-size:26px;">А</div>
          <div><div style="font-size:28px; font-weight:800;">Алина</div><div style="font-size:21px; color:#4ade80;">в сети</div></div>
        </div>
        <div style="display:flex; flex-direction:column; gap:22px; padding-top:14px;">
          <div style="align-self:flex-start; background:rgba(255,255,255,0.08); padding:20px 26px; border-radius:26px; max-width:560px; font-size:27px;">
            Привет! Как там новая сборка на телефоне? 👀
            <div style="font-size:20px; color:#94a3b8; text-align:right; margin-top:6px;">20:38</div>
          </div>
          <div style="align-self:flex-end; display:flex; flex-direction:column; align-items:flex-end;">
            <div style="width:340px; height:340px; border-radius:170px; border:6px solid #22c55e; background:radial-gradient(circle at 40% 35%, #38bdf8 0%, #1e293b 70%); position:relative; display:flex; align-items:center; justify-content:center; box-shadow:0 20px 50px rgba(34,197,94,0.28);">
              <div style="font-size:110px;">🎥</div>
              <div style="position:absolute; top:20px; right:34px; background:rgba(0,0,0,0.65); padding:6px 14px; border-radius:14px; font-size:22px; font-weight:900;">1.5x</div>
              <div style="position:absolute; bottom:20px; left:28px; background:rgba(0,0,0,0.65); padding:6px 14px; border-radius:14px; font-size:22px; font-weight:800;">🔊 0:14</div>
            </div>
            <div style="margin-top:8px; background:rgba(15,23,42,0.85); padding:6px 16px; border-radius:14px; font-size:21px; color:#cbd5e1;">👁 12 · 20:40 ✓✓</div>
          </div>
          <div style="align-self:flex-start; background:rgba(91,143,185,0.2); border:1px solid rgba(91,143,185,0.4); padding:18px 24px; border-radius:26px; display:flex; align-items:center; gap:16px;">
            <div style="width:58px; height:58px; border-radius:29px; background:#5b8fb9; color:#000; display:flex; align-items:center; justify-content:center; font-size:26px; font-weight:900;">▶</div>
            <div style="display:flex; gap:6px; align-items:center;">
              <div style="width:6px; height:22px; background:#7dd3fc; border-radius:3px;"></div>
              <div style="width:6px; height:38px; background:#7dd3fc; border-radius:3px;"></div>
              <div style="width:6px; height:28px; background:#7dd3fc; border-radius:3px;"></div>
              <div style="width:6px; height:44px; background:#7dd3fc; border-radius:3px;"></div>
              <div style="width:6px; height:32px; background:rgba(255,255,255,0.35); border-radius:3px;"></div>
              <div style="width:6px; height:24px; background:rgba(255,255,255,0.35); border-radius:3px;"></div>
            </div>
            <div style="font-size:23px; font-weight:800;">0:08</div>
          </div>
        </div>
        """,
    ),
    (
        "screen_3_emoji_giphy.png",
        "ЭМОДЗИ, СТИКЕРЫ И GIF",
        "Свои паки и GIPHY",
        "Единый расширяемый пикер с недавними, личными наборами и поиском GIF",
        """
        <div class="glass" style="padding:20px 26px; display:flex; justify-content:space-between; align-items:center;">
          <div style="font-size:28px; font-weight:800; color:#7dd3fc; border-bottom:4px solid #7dd3fc; padding-bottom:6px;">Эмодзи</div>
          <div style="font-size:28px; font-weight:700; color:#94a3b8;">Стикеры</div>
          <div style="font-size:28px; font-weight:700; color:#94a3b8;">GIF</div>
          <div style="font-size:28px; color:#7dd3fc;">⤢</div>
        </div>
        <div class="glass" style="padding:18px 24px; border-radius:20px; color:#94a3b8; font-size:25px;">🔍 Поиск эмодзи... &nbsp;&nbsp; ❤️ 👍 🎉 🔥 😂</div>
        <div style="font-size:23px; font-weight:800; color:#94a3b8;">НЕДАВНИЕ</div>
        <div class="glass" style="padding:20px; display:grid; grid-template-columns:repeat(6,1fr); gap:18px; text-align:center; font-size:52px;">
          <div>😂</div><div>❤️</div><div>🔥</div><div>🥟</div><div>🥹</div><div>👍</div>
          <div>😎</div><div>🎉</div><div>⚡</div><div>🚀</div><div>💯</div><div>🫶</div>
        </div>
        <div style="font-size:23px; font-weight:800; color:#94a3b8;">СМАЙЛЫ И ЛЮДИ</div>
        <div class="glass" style="padding:20px; display:grid; grid-template-columns:repeat(6,1fr); gap:18px; text-align:center; font-size:52px;">
          <div>😀</div><div>😃</div><div>😄</div><div>😁</div><div>😆</div><div>😅</div>
          <div>🙂</div><div>😉</div><div>😊</div><div>😇</div><div>🥰</div><div>😍</div>
          <div>🤩</div><div>😘</div><div>😋</div><div>😜</div><div>🤪</div><div>🤗</div>
        </div>
        """,
    ),
    (
        "screen_4_calls_profile.png",
        "ПРИВАТНОСТЬ И СКОРОСТЬ",
        "Быстро и безопасно",
        "WebRTC-звонки, темы оформления, C++17 ядро и полное управление аккаунтом",
        """
        <div class="glass" style="padding:32px; text-align:center;">
          <div style="width:130px; height:130px; border-radius:65px; margin:0 auto 16px auto; background:linear-gradient(135deg,#5b8fb9,#10b981); display:flex; align-items:center; justify-content:center; font-size:56px; font-weight:900;">N</div>
          <div style="font-size:36px; font-weight:900;">NonsenseChat</div>
          <div style="font-size:24px; color:#7dd3fc; margin-top:6px;">v3.1.8 · arm64-v8a Native Engine</div>
        </div>
        <div class="glass" style="padding:24px 28px; display:flex; flex-direction:column; gap:24px; font-size:28px; font-weight:700;">
          <div style="display:flex; justify-content:space-between;"><span>🎨 Темы Liquid Glass и обои</span><span style="color:#94a3b8;">›</span></div>
          <div style="display:flex; justify-content:space-between;"><span>🛡️ Приватность и кэш медиа</span><span style="color:#94a3b8;">›</span></div>
          <div style="display:flex; justify-content:space-between;"><span>📞 Аудио- и видеозвонки WebRTC</span><span style="color:#4ade80;">HD</span></div>
          <div style="display:flex; justify-content:space-between;"><span>⭐ Оценить в RuStore</span><span style="color:#94a3b8;">›</span></div>
          <div style="display:flex; justify-content:space-between;"><span>🗑️ Удаление аккаунта (152-ФЗ)</span><span style="color:#ef4444;">›</span></div>
        </div>
        """,
    ),
]


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        for fname, badge, title, sub, body in SCREENS:
            html = f"""<!DOCTYPE html>
<html lang="ru">
<head><meta charset="utf-8"><style>{COMMON_CSS}</style></head>
<body>
  <div class="badge">{badge}</div>
  <h1>{title}</h1>
  <div class="sub">{sub}</div>
  <div class="phone">
    <div class="notch"></div>
    {body}
  </div>
</body>
</html>"""
            html_path = Path(td) / (fname + ".html")
            out_png = OUT_DIR / fname
            html_path.write_text(html, encoding="utf-8")
            cmd = [
                str(EDGE),
                "--headless",
                "--disable-gpu",
                "--hide-scrollbars",
                "--window-size=1080,1920",
                "--force-device-scale-factor=1",
                f"--screenshot={out_png}",
                html_path.as_uri(),
            ]
            subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print(f"[RuStore Screenshots] Generated {out_png} ({out_png.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
