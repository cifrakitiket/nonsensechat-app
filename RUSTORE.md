# Публикация NonsenseChat в RuStore

## 1. Подготовленные файлы и SDK
В проект полностью интегрированы:
- **RuStore SDK**: `appupdate` (обновления внутри RuStore), `review` (оценка и отзывы), `installreferrer`, `pay` (нативные покупки внутри приложения), `pushclient:7.6.1` (`RuStorePushService`) через `ru.rustore.sdk:bom:2026.10.01`.
- **Покупки внутри приложения (SKU для Консоли RuStore → Монетизация → Товары)**: `pirozhki_50`, `pirozhki_100`, `pirozhki_250`, `pirozhki_500`, `pirozhki_1000`. Укажите `RUSTORE_CONSOLE_APP_ID` в `.env.rustore` (или `-PrustoreConsoleAppId=...`). Без него оплата открывается во встроенном окне внутри приложения (`InAppCheckoutActivity`), без выхода в браузер.
- **Разделение сборок**:
  - `build-rustore.bat [версия]` (`-PrustoreBuild=true`) — удаляет `REQUEST_INSTALL_PACKAGES` из манифеста, подписывает боевым ключом `CN=NonsenseChat` (`rustore/nonsensechat-rustore.jks`) и собирает **APK + AAB** в `dist-rustore\`.
  - `build-and-upload-apk.bat [версия]` — собирает прямой OTA APK для VK Cloud S3.
- **Автоматическая публикация по RuStore Public API**: [server/publish-to-rustore.js](server/publish-to-rustore.js).

## 2. Первичная настройка ключей RuStore API
1. В Консоли разработчика RuStore → **Компания** → **RuStore API** создайте API-ключ.
2. Нажмите **«Скопировать и закрыть»** (важно скопировать через кнопку, а не скриншотом — ключ 1217 байт).
3. Скопируйте `.env.rustore.example` в `.env.rustore` и заполните:
   - `RUSTORE_KEY_ID` — числовой ID ключа из таблицы RuStore.
   - `RUSTORE_PRIVATE_KEY` — полный скопированный ключ в одну строку (или PEM).
   - `RUSTORE_PUSH_PROJECT_ID` — ID проекта из раздела RuStore Push (если используете VKPNS пуши).
4. При первой загрузке `.aab` в Консоли RuStore загрузите сертификат `dist-rustore\rustore-upload-cert.pem` (или используйте `dist-rustore\NonsenseChat-rustore.apk`).

## 3. Команды
- Сборка + проверка APK/AAB: `build-rustore.bat 3.1.8`
- Проверка ключей и метаданных без сети: `node server\publish-to-rustore.js --self-test`
- Сборка + авто-публикация на модерацию в RuStore: `publish-rustore.bat 3.1.8`
