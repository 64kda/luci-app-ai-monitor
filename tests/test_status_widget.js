'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

if (typeof String.prototype.format !== 'function') {
	Object.defineProperty(String.prototype, 'format', {
		value: function(...args) {
			let i = 0;
			return this.replace(/%[sd]/g, () => String(args[i++]));
		}
	});
}

const source = fs.readFileSync(path.join(__dirname, '../root/www/luci-static/resources/view/status/include/05_ai_monitor.js'), 'utf8');
let fixture;
const calls = { status: 0, check: 0 };

const rpc = {
	declare: ({ method }) => () => {
		calls[method]++;
		return Promise.resolve(method === 'status' ? fixture : { accepted: true });
	}
};

const baseclass = { extend: (view) => view };
const E = (tag, attrs, children) => ({
	tag,
	attrs: attrs || {},
	children: Array.isArray(children) ? children : children == null ? [] : [children]
});
const translate = (text) => text;
const createView = new Function('baseclass', 'rpc', 'E', '_', 'L', source);
const view = createView(baseclass, rpc, E, translate, { resource: p => '/luci-static/resources/' + p });

function flatten(node, out = []) {
	if (Array.isArray(node)) {
		node.forEach((child) => flatten(child, out));
	} else if (node && typeof node === 'object' && 'tag' in node) {
		out.push(node);
		flatten(node.children, out);
	} else if (node != null) {
		out.push(String(node));
	}
	return out;
}

function renderedText(tree) {
	return flatten(tree).filter((item) => typeof item === 'string').join(' ');
}

function makeFixture(updated, daemon = true) {
	return {
		now: 10000,
		interval: 300,
		daemon,
		running: false,
		queued: false,
		result: {
			updated,
			services: [
				{ id: 'chatgpt', state: 'https' },
				{ id: 'openai', state: 'server_error' },
				{ id: 'claude', state: 'auth' },
				{ id: 'gemini', state: 'timeout' },
				{ id: 'grok', state: 'https' },
				{ id: 'deepseek', state: 'restricted' },
				{ id: 'perplexity', state: 'unknown' }
			]
		}
	};
}

async function main() {
	fixture = makeFixture(9990);
	const loaded = await view.load();
	const fresh = view.render(loaded);
	let text = renderedText(fresh);
	assert.match(text, /Ответ по HTTPS: 5 из 7/);
	assert.match(text, /ChatGPT/);
	assert.match(text, /OpenAI API/);
	assert.match(text, /Claude/);
	assert.match(text, /Gemini/);
	assert.match(text, /Grok/);
	assert.match(text, /DeepSeek/);
	assert.match(text, /Perplexity/);
	assert.match(text, /Ответил · HTTP 403/);
	assert.match(text, /Тайм-аут/);
	assert.equal(calls.status, 1, 'rendering uses the cached RPC result and makes no additional request');
	assert.equal(calls.check, 0);
	const icons = flatten(fresh).filter(item => item && typeof item === 'object' && item.tag === 'img');
	assert.equal(icons.length, 7, 'each service has a local icon');
	for (const icon of icons) {
		assert.match(icon.attrs.src, /^\/luci-static\/resources\/ai-monitor\/[a-z]+\.svg$/);
		assert.ok(fs.existsSync(path.join(__dirname, '../root/www', icon.attrs.src)));
	}
	const freshButton = flatten(fresh).find((item) => item && typeof item === 'object' && item.tag === 'button');
	assert.equal(freshButton.attrs.disabled, null, 'omit the boolean HTML attribute when refresh is enabled; disabled="false" still disables it');
	for (const busy of [{ running: 9990 }, { queued: true }]) {
		const tree = view.render({ ...fixture, ...busy });
		const busyButton = flatten(tree).find((item) => item && typeof item === 'object' && item.tag === 'button');
		assert.equal(busyButton.attrs.disabled, true, 'disable refresh while a check is running or queued');
	}

	fixture = makeFixture(9000);
	const stale = view.render(fixture);
	text = renderedText(stale);
	assert.match(text, /Ответ по HTTPS: нет свежих данных/);
	assert.doesNotMatch(text, /Ответ по HTTPS: 5 из 7/);
	assert.match(text, /Нет свежих данных/);
	assert.ok(!flatten(stale).some(item => item && typeof item === 'object' && item.children.includes(null)), 'no null child may be stringified by LuCI');

	const button = flatten(stale).find((item) => item && typeof item === 'object' && item.attrs.class && item.attrs.class.includes('cbi-button-action'));
	assert.ok(button, 'manual refresh button exists');
	await button.attrs.click({ currentTarget: { disabled: false } });
	assert.equal(calls.check, 1, 'manual refresh calls the existing queued check RPC');

	fixture = makeFixture(9990, false);
	const stopped = view.render(fixture);
	assert.match(renderedText(stopped), /Ответ по HTTPS: нет свежих данных/);
	const stoppedButton = flatten(stopped).find((item) => item && typeof item === 'object' && item.attrs.class && item.attrs.class.includes('cbi-button-action'));
	assert.equal(stoppedButton.attrs.disabled, true, 'manual refresh is disabled when the daemon is unavailable');

	console.log('Status widget offline harness: PASS (fresh, stale, HTTP/error states, manual refresh)');
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
