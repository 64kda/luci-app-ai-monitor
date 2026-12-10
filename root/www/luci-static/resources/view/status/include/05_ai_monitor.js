'use strict';
'require baseclass';
'require rpc';

var getStatus = rpc.declare({ object: 'ai-monitor', method: 'status' });
var runCheck = rpc.declare({ object: 'ai-monitor', method: 'check' });

var services = [
	[ 'chatgpt', 'ChatGPT' ],
	[ 'openai', 'OpenAI API' ],
	[ 'claude', 'Claude' ],
	[ 'gemini', 'Gemini' ],
	[ 'grok', 'Grok' ],
	[ 'deepseek', 'DeepSeek' ],
	[ 'perplexity', 'Perplexity' ]
];

var httpResponse = [ 'https', 'redirect', 'auth', 'restricted', 'rate_limit', 'client_error', 'server_error' ];

function statusLabel(state) {
	if (state == 'https')
		return [ _('Доступен'), 'success' ];

	if (state == 'auth')
		return [ _('Ответил · нужна авторизация'), 'notice' ];

	if (state == 'restricted')
		return [ _('Ответил · HTTP 403'), 'notice' ];

	if (state == 'rate_limit')
		return [ _('Ответил · HTTP 429'), 'notice' ];

	if (state == 'redirect')
		return [ _('Ответил · перенаправление'), 'notice' ];

	if (state == 'client_error')
		return [ _('Ответил · HTTP 4xx'), 'notice' ];

	if (state == 'server_error')
		return [ _('Ответил · HTTP 5xx'), 'notice' ];

	if (state == 'dns_error')
		return [ _('Ошибка DNS'), 'error' ];

	if (state == 'tcp_error')
		return [ _('Ошибка TCP'), 'error' ];

	if (state == 'tls_error')
		return [ _('Ошибка TLS'), 'error' ];

	if (state == 'timeout')
		return [ _('Тайм-аут'), 'error' ];

	return [ _('Нет ответа'), 'error' ];
}

return baseclass.extend({
	title: _('Доступность нейросетей'),

	load: function() {
		return getStatus();
	},

	render: function(data) {
		var result = data && data.result;
		var now = data && data.now || Math.floor(Date.now() / 1000);
		var stale = !data || !data.daemon || !result || !isFinite(result.updated) || now < result.updated || now - result.updated > (data.interval || 300) + 240;
		var byId = {};

		(result && result.services || []).forEach(function(service) {
			byId[service.id] = service;
		});

		var responded = stale ? null : services.filter(function(item) {
			return byId[item[0]] && httpResponse.indexOf(byId[item[0]].state) != -1;
		}).length;
		var button = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'disabled': !data || !data.daemon || !!data.running || !!data.queued ? true : null,
			'click': function(ev) {
				ev.currentTarget.disabled = true;
				return runCheck();
			}
		}, [ _('Обновить') ]);

		var grid = E('div', {
			style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(12em,1fr));gap:.5em'
		}, services.map(function(item) {
			var service = byId[item[0]];
			var state = stale || !service ? null : statusLabel(service.state);

			return E('div', {
				class: 'ifacebox',
				style: 'display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:.6em;padding:.65em .8em;text-align:left'
			}, [
				E('img', {
					src: L.resource('ai-monitor/' + (item[0] == 'chatgpt' || item[0] == 'openai' ? 'openai' : item[0]) + '.svg'),
					alt: '', width: 26, height: 26,
					style: 'width:26px;height:26px;flex-shrink:0'
				}),
				E('div', { style: 'min-width:0;display:flex;flex-direction:column;gap:.3em' }, [
				E('strong', {}, [ item[1] ]),
				E('span', {
					class: 'label ' + (state ? state[1] : 'notice'),
					style: 'white-space:normal;text-align:left'
				}, [ state ? state[0] : _('Нет свежих данных') ])
				])
			]);
		}));

		return E('div', {}, [
			E('div', {
				style: 'display:flex;align-items:center;justify-content:space-between;gap:1em;flex-wrap:wrap;margin-bottom:.8em'
			}, [
				E('div', {}, [
					E('strong', {}, [ stale ? _('Ответ по HTTPS: нет свежих данных') : _('Ответ по HTTPS: %d из %d').format(responded, services.length) ]),
					result && !stale ? E('span', { class: 'cbi-value-description' }, [ ' · ' + _('Проверено: %s').format(new Date(result.updated * 1000).toLocaleTimeString()) ]) : ''
				]),
				button
			]),
			grid,
			E('p', {
				class: 'cbi-value-description',
				style: 'margin-top:.7em'
			}, [
				_('Проверка выполняется с роутера через его текущую маршрутизацию; учитываются VPN и обходы, применяемые к исходящему трафику самого роутера. Клиентский маршрут может отличаться.')
			])
		]);
	}
});
