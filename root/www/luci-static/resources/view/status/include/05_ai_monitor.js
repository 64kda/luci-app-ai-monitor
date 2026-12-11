'use strict';
'require baseclass';
'require rpc';
var getStatus = rpc.declare({ object: 'ai-monitor', method: 'status' });
var runCheck = rpc.declare({ object: 'ai-monitor', method: 'check' });
var services = [
	[ 'chatgpt', 'ChatGPT' ], [ 'qwen', 'Qwen Chat' ],
	[ 'claude', 'Claude' ], [ 'gemini', 'Gemini' ], [ 'grok', 'Grok' ],
	[ 'deepseek', 'DeepSeek' ], [ 'perplexity', 'Perplexity' ], [ 'kimi', 'Kimi' ]
];
var responses = [ 'https', 'redirect', 'auth', 'restricted', 'rate_limit', 'client_error', 'server_error' ];
var states = {
	https: [ 'Доступен', 'success', 'Получен ответ HTTPS. Работа чата и авторизация не проверяются.' ],
	auth: [ 'Нужен вход', 'warning', 'Сервис ответил HTTP 401: требуется авторизация.' ],
	restricted: [ 'HTTP 403', 'warning', 'Сервис ответил HTTP 403: доступ ограничен.' ],
	rate_limit: [ 'HTTP 429', 'warning', 'Сервис ответил HTTP 429: превышен лимит запросов.' ],
	redirect: [ 'Редирект', 'warning', 'Сервис ответил перенаправлением; конечная страница не проверяется.' ],
	client_error: [ 'HTTP 4xx', 'warning', 'Сервис ответил клиентской ошибкой HTTP.' ],
	server_error: [ 'HTTP 5xx', 'error', 'Сервис ответил серверной ошибкой HTTP.' ],
	dns_error: [ 'Ошибка DNS', 'error', 'Не удалось разрешить домен сервиса.' ],
	tcp_error: [ 'Ошибка TCP', 'error', 'Не удалось установить TCP-соединение.' ],
	tls_error: [ 'Ошибка TLS', 'error', 'Ошибка TLS или проверки сертификата.' ],
	timeout: [ 'Тайм-аут', 'error', 'Сервис не ответил за отведённое время.' ],
	transport_error: [ 'Нет ответа', 'error', 'Ошибка передачи данных.' ],
	unknown: [ 'Неизвестно', 'neutral', 'Результат проверки не определён.' ]
};
var scopeNote = 'Проверка с роутера через его текущую маршрутизацию. Учитываются VPN и обходы, применяемые к трафику самого роутера; клиентский маршрут может отличаться. HTTPS-ответ не гарантирует работу чата. IP и страна относятся только к контрольному запросу Cloudflare и не доказывают маршрут конкретной нейросети или отсутствие VPN. DNS отдельно этим запросом не определяется.';
return baseclass.extend({
	title: _('AI мониторинг'),
	load: function() {
		return getStatus().catch(function() { return { rpcError: true }; });
	},
	render: function(data) {
		data = data || {};
		var result = data.result;
		var now = typeof data.now == 'number' ? data.now : Math.floor(Date.now() / 1000);
		var validTime = result && typeof result.updated == 'number' && isFinite(result.updated) && result.updated > 0;
		var stale = !data.daemon || !validTime || now < result.updated || now - result.updated > (data.interval || 300) + 240;
		var byId = Object.create(null);
		(result && Array.isArray(result.services) ? result.services : []).forEach(function(service) {
			if (service && typeof service.id == 'string') byId[service.id] = service;
		});
		var responded = services.filter(function(item) {
			return byId[item[0]] && responses.indexOf(byId[item[0]].state) != -1;
		}).length;
		var blocked = !data.daemon || !!data.running || !!data.queued;
		var egress = result && result.egress || {};
		var validIP = typeof egress.ip == 'string' && egress.ip.length <= 45 && /^[0-9A-Fa-f:.]+$/.test(egress.ip);
		var country = typeof egress.country == 'string' && /^[A-Z]{2}$/.test(egress.country) ? egress.country : '';
		var exitText = data.egress === 0 ? _('Контрольный IP: выключено') : data.egress !== 1 || stale ? _('Контрольный IP: нет свежих данных') : validIP ? _('Контрольный IP: ') + egress.ip + (country ? ' · ' + country : '') : _('Контрольный IP: не определён');
		var message = E('p', { class: 'aim-message', role: 'status', 'aria-live': 'polite' }, [
			data.rpcError ? _('Не удалось получить данные. Обновите страницу или войдите в LuCI заново.') : ''
		]);
		var button = E('button', {
			class: 'aim-refresh cbi-button cbi-button-action', type: 'button',
			disabled: blocked ? true : null,
			click: function(ev) {
				var target = ev.currentTarget;
				target.disabled = true;
				return runCheck().then(function(reply) {
					if (reply && reply.accepted) {
						message.textContent = _('Проверка в очереди; повторный запуск — не чаще раза в минуту.');
						target.textContent = _('В очереди');
					} else {
						message.textContent = _('Служба не приняла запрос. Попробуйте ещё раз.');
						target.disabled = blocked;
					}
				}).catch(function() {
					message.textContent = _('Не удалось отправить запрос. Попробуйте ещё раз.');
					target.disabled = blocked;
				});
			}
		}, [ data.running ? _('Проверяется…') : data.queued ? _('В очереди') : _('Обновить') ]);
		var grid = E('div', { class: 'aim-grid', role: 'list', 'aria-label': _('Нейросети') }, services.map(function(item) {
			var service = byId[item[0]];
			var state = !stale && service ? states[service.state] || states.unknown :
				[ result && stale ? _('Устарело') : _('Нет данных'), 'neutral', _('Нет свежего результата проверки.') ];
			if (!stale && service && service.state == 'restricted') {
				if (service.api && service.api.state == 'auth' && service.api.http === 401)
					state = [ 'API отвечает', 'warning', 'API отвечает ожидаемой ошибкой авторизации HTTP 401 без ключа. Веб-страница вернула HTTP 403; доступ к веб-чату не подтверждён.' ];
				else if (service.challenge === 1)
					state = [ 'Антибот', 'warning', 'Cloudflare запросил проверку браузера (HTTP 403). Сеть отвечает; доступ к веб-чату не подтверждён.' ];
			}
			if (!data.daemon) state = [ _('Нет данных'), 'neutral', _('Служба мониторинга недоступна.') ];
			return E('div', {
				class: 'aim-card aim-card--' + state[1], role: 'listitem', tabindex: '0',
				title: item[1] + ': ' + _(state[2]), 'aria-label': item[1] + ': ' + _(state[2])
			}, [
				E('img', { class: 'aim-logo', src: L.resource('ai-monitor/' + (item[0] == 'chatgpt' ? 'openai' : item[0]) + '.svg'), alt: '', width: 28, height: 28 }),
				E('div', { class: 'aim-card-copy' }, [
					E('strong', { class: 'aim-service-name' }, [ item[1] ]),
					E('span', { class: 'aim-state' }, [ E('span', { class: 'aim-dot', 'aria-hidden': 'true' }), _(state[0]) ])
				])
			]);
		}));
		return E('div', { class: 'aim-widget' }, [
			E('link', { rel: 'stylesheet', href: L.resource('ai-monitor/widget.css') }),
			E('div', { class: 'aim-toolbar' }, [
				E('div', { class: 'aim-summary' + (stale ? ' aim-summary--stale' : responded ? '' : ' aim-summary--empty') }, [
					E('span', { class: 'aim-summary-mark', 'aria-hidden': 'true' }, [ stale ? '·' : responded ? '✓' : '!' ]),
					_('HTTPS-ответы'), ' ', E('strong', {}, [ (stale ? '—' : responded) + ' / ' + services.length ])
				]),
				E('a', { class: 'aim-route', title: _(scopeNote), href: L.url('admin', 'services', 'ai-monitor') }, [ exitText ]),
				E('span', { class: 'aim-time' }, [
					E('span', { 'aria-hidden': 'true' }, [ '◷ ' ]),
					stale ? _('Нет свежих данных') : _('Проверено: ') + new Date(result.updated * 1000).toLocaleTimeString()
				]), button
			]),
			grid, message,
			E('details', { class: 'aim-help' }, [
				E('summary', {}, [ _('С учётом текущей маршрутизации') ]),
				E('p', {}, [ _(scopeNote) ])
			])
		]);
	}
});
