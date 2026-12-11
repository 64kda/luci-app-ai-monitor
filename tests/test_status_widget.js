'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
if (!String.prototype.format) String.prototype.format = function(...args) { let i=0; return this.replace(/%[sd]/g,()=>String(args[i++])); };
let fixture, failStatus = false, checkReply = { accepted:true }, failCheck = false;
const calls = { status:0, check:0 };
const rpc = { declare:({method})=>()=> {
	calls[method]++;
	if (method==='status') return failStatus ? Promise.reject(new Error('offline')) : Promise.resolve(fixture);
	return failCheck ? Promise.reject(new Error('offline')) : Promise.resolve(checkReply);
} };
const E = (tag,attrs,children)=> {
	const node={tag,attrs:attrs||{},children:Array.isArray(children)?children:children==null?[]:[children]};
	Object.defineProperty(node,'textContent',{get(){return text(node);},set(value){this.children=[value];}});
	return node;
};
const source=fs.readFileSync(path.join(__dirname,'../root/www/luci-static/resources/view/status/include/05_ai_monitor.js'),'utf8');
const view=new Function('baseclass','rpc','E','_','L',source)({extend:v=>v},rpc,E,s=>s,{resource:p=>'/luci-static/resources/'+p,url:(...p)=>'/cgi-bin/luci/'+p.join('/')});
function flat(n,out=[]) {
	if(Array.isArray(n)) n.forEach(v=>flat(v,out));
	else if(n&&typeof n==='object'&&n.tag) {out.push(n);flat(n.children,out);}
	else if(n!=null) out.push(String(n));
	return out;
}
function text(n){return flat(n).filter(v=>typeof v==='string').join(' ');}
function hasClass(n,c){return n&&typeof n==='object'&&(n.attrs.class||'').split(' ').includes(c);}
function find(tree,c){return flat(tree).find(n=>hasClass(n,c));}
function cards(tree){return flat(tree).filter(n=>hasClass(n,'aim-card'));}
function make(updated=9990,daemon=true) {
	return {now:10000,interval:300,egress:0,daemon,running:0,queued:false,result:{updated,services:[
		{id:'chatgpt',state:'https'},{id:'qwen',state:'server_error'},
		{id:'claude',state:'auth'},{id:'gemini',state:'timeout'},
		{id:'grok',state:'https'},{id:'deepseek',state:'restricted'},
		{id:'perplexity',state:'unknown'},{id:'kimi',state:'https'}
	]}};
}
async function main(){
	fixture=make();
	const tree=view.render(await view.load());
	assert.match(text(find(tree,'aim-summary')),/6 \/ 8/);
	assert.equal(calls.status,1);
	assert.equal(calls.check,0);
	assert.equal(cards(tree).length,8);
	assert.equal(find(tree,'aim-refresh').attrs.disabled,null);
	assert.match(text(find(tree,'aim-route')),/выключено/);
	const exitFixture=make(); exitFixture.egress=1; exitFixture.result.egress={ip:'203.0.113.1',country:'RU'};
	assert.equal(text(find(view.render(exitFixture),'aim-route')),'Контрольный IP: 203.0.113.1 · RU');
	exitFixture.result.updated=9000;
	assert.match(text(find(view.render(exitFixture),'aim-route')),/нет свежих данных/);
	exitFixture.result.updated=9990;exitFixture.result.egress={ip:'<bad>',country:'<bad>'};
	assert.match(text(find(view.render(exitFixture),'aim-route')),/не определён/);
	exitFixture.result.egress={ip:'2001:db8::1',country:'DE'};
	assert.match(text(find(view.render(exitFixture),'aim-route')),/2001:db8::1 · DE/);
	for(const card of cards(tree)) {
		assert.ok(card.attrs.title);
		assert.equal(card.attrs.role,'listitem');
		assert.equal(card.attrs.tabindex,'0');
		const icon=flat(card).find(n=>n&&n.tag==='img');
		assert.equal(icon.attrs.alt,'');
		assert.ok(fs.existsSync(path.join(__dirname,'../root/www',icon.attrs.src)));
		assert.equal(flat(card).filter(n=>hasClass(n,'aim-dot')).length,1);
	}
	assert.ok(fs.existsSync(path.join(__dirname,'../root/www',flat(tree).find(n=>n&&n.tag==='link').attrs.href)));
	const cases={https:['Доступен','success'],auth:['Нужен вход','warning'],restricted:['HTTP 403','warning'],rate_limit:['HTTP 429','warning'],redirect:['Редирект','warning'],client_error:['HTTP 4xx','warning'],server_error:['HTTP 5xx','error'],dns_error:['Ошибка DNS','error'],tcp_error:['Ошибка TCP','error'],tls_error:['Ошибка TLS','error'],timeout:['Тайм-аут','error'],transport_error:['Нет ответа','error'],unknown:['Неизвестно','neutral'],unexpected:['Неизвестно','neutral']};
	for(const [state,[label,tone]] of Object.entries(cases)){
		const d=make();d.result.services[0].state=state;
		const card=cards(view.render(d))[0];
		assert.match(text(card),new RegExp(label));
		assert.ok(hasClass(card,'aim-card--'+tone));
	}
	const fallback=make(); fallback.result.services[0]={id:'chatgpt',state:'restricted',challenge:1};
	assert.match(text(cards(view.render(fallback))[0]),/Антибот/);
	fallback.result.services[0].api={state:'auth',http:401};
	const apiCard=cards(view.render(fallback))[0];
	assert.match(text(apiCard),/API отвечает/);
	assert.ok(hasClass(apiCard,'aim-card--warning'));
	assert.match(apiCard.attrs.title,/Веб-страница вернула HTTP 403/);
	assert.match(apiCard.attrs.title,/доступ к веб-чату не подтверждён/);
	fallback.result.updated=9000;
	assert.match(text(cards(view.render(fallback))[0]),/Устарело/);
	fallback.result.updated=9990; fallback.result.services[0].api.http=403;
	assert.doesNotMatch(text(cards(view.render(fallback))[0]),/API отвечает/);
	fallback.result.services[0].challenge=0;
	assert.match(text(cards(view.render(fallback))[0]),/HTTP 403/);
	for(const value of [undefined,null,'9990','bad',NaN,0,-1,10001,9459]){
		const d=make(value);d.result.updated=value;
		const rendered=view.render(d);
		assert.match(text(find(rendered,'aim-summary')),/— \/ 8/,'invalid, future or stale timestamp');
		assert.ok(!flat(rendered).some(n=>n&&n.children&&n.children.includes(null)));
	}
	assert.match(text(find(view.render(make(9460)),'aim-summary')),/6 \/ 8/,'exact freshness boundary');
	for(const data of [undefined,null,{}, {daemon:true}, {...make(),result:null}]){
		assert.doesNotThrow(()=>view.render(data));
	}
	for(const services of [undefined,null,{},[null],[]]){
		const d=make();d.result.services=services;
		const rendered=view.render(d);
		assert.equal(cards(rendered).length,8);
		assert.match(text(rendered),/Нет данных/);
	}
	const partial=make();partial.result.services=partial.result.services.slice(0,1);
	assert.match(text(find(view.render(partial),'aim-summary')),/1 \/ 8/);
	for(const busy of [{running:9990},{queued:true},{daemon:false}]){
		assert.equal(find(view.render({...make(),...busy}),'aim-refresh').attrs.disabled,true);
	}
	const stopped=view.render(make(9990,false));
	assert.equal(calls.check,0,'rendering states never starts a probe');
	assert.match(text(find(stopped,'aim-summary')),/— \/ 8/);
	assert.ok(cards(stopped).every(n=>hasClass(n,'aim-card--neutral')));
	for(const mode of ['accepted','refused','missing','rejected']){
		failCheck=mode==='rejected';
		checkReply=mode==='missing'?undefined:{accepted:mode==='accepted'};
		const rendered=view.render(make()), target={disabled:false,textContent:'Обновить'};
		await find(rendered,'aim-refresh').attrs.click({currentTarget:target});
		assert.equal(target.disabled,mode==='accepted');
		assert.match(text(find(rendered,'aim-message')),mode==='accepted'?/в очереди/:mode==='rejected'?/Не удалось/:/не приняла/);
	}
	failStatus=true;
	const unavailable=await view.load();
	assert.equal(unavailable.rpcError,true);
	assert.match(text(view.render(unavailable)),/Не удалось получить данные/);
	assert.match(text(find(view.render(unavailable),'aim-route')),/нет свежих данных/);
	assert.equal(find(view.render(unavailable),'aim-refresh').attrs.disabled,true);
	console.log('Status widget: PASS (14 status classes; timestamp boundaries; partial/malformed data; RPC load/refusal/rejection/recovery; local assets; queue/daemon states)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
