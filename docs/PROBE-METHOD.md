# Как уточняется результат HTTP 403

Проверка без аккаунта подтверждает сетевой ответ конкретного адреса. Она не
подтверждает возможность отправить сообщение в авторизованном веб-чате.

## Сравнение похожих проектов

Проверен исходный код, а не только README:

| Проект | Используемые адреса и ограничения |
|---|---|
| [RegionRestrictionCheck](https://github.com/lmc999/RegionRestrictionCheck/blob/b6d4a6f9a87fc6eae6d3e62d0092ececcec8e844/check.sh#L4511) | ChatGPT compliance/iOS; Claude по конечному URL. Отсутствие текста запрета или сохранение URL само по себе не подтверждает доступ к чату |
| [unlock-checker](https://github.com/shenguanqing/unlock-checker/blob/d965fe9819559e4eb56f51c2897469d32e0dfc4e/src/checks/claude.js) | Claude `/cdn-cgi/trace` и список стран. Это косвенная оценка, а не проверка приложения |
| [UnlockTests](https://github.com/oneclickvirt/UnlockTests/blob/a4b01c6e703e5358d7022378601f627ca318027a/transnation/AIStatus.go#L170) | Страницы входа, признаки WAF и отдельный запрос каталога моделей API. Полезно разделять эти свидетельства |

Чужие скрипты не исполнялись и не включались в пакет. Для виджета написана
собственная ограниченная проверка. Прямой фиксированный IP из DeepSeek-проверки
UnlockTests не используется: он меняет DNS-маршрут и не отражает обычный путь пользователя.

## Реальные результаты локальной OpenWrt VM

При проверке 11 декабря 2026 г.:

| Сервис | Веб-страница | Дополнительный адрес | Результат |
|---|---|---|---|
| Claude | `/` и `/login`: 403 Challenge | `https://api.anthropic.com/v1/models` | 401, JSON authentication_error |
| DeepSeek | `/` и `/sign_in`: 403 | `https://api.deepseek.com/models` | 401, JSON authentication_error |
| Perplexity | `/`: 403 Challenge | `https://api.perplexity.ai/v1/models` | 401, JSON invalid_api_key |

У Claude и Perplexity `/robots.txt` возвращал 200 при 403 главной страницы.
Поэтому robots.txt не используется для зелёного статуса чата.
Это снимок сети стенда; физический роутер и его VPN могут дать другой результат.

## Правила виджета

- Основной HTTPS-запрос остаётся направлен на сайт сервиса.
- При 403 определяется Cloudflare Challenge по заголовку `cf-mitigated: challenge`,
  согласно [документации Cloudflare](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/).
- Для трёх указанных сервисов выполняется один дополнительный GET к API без ключа.
  Только успешная передача JSON с HTTP 401 и ожидаемым типом ошибки даёт
  жёлтый статус **«API отвечает»**. Исходный веб-403 сохраняется в подробностях.
- HTML, повреждённый JSON, неожиданный тип ошибки, 2xx/403/429/5xx или ошибка
  передачи не подтверждают API по этому правилу. Нет повторных API-запросов.
- Статус API не подтверждает доступность веб-чата, его географическую доступность
  или совпадение маршрутов API и веб-сайта. Для использования API потребуется ключ.

CAPTCHA, сессионные cookies, браузер на роутере и платные запросы к моделям не нужны.
