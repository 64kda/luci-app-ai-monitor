'use strict';
'require view';
'require rpc';
'require poll';
'require ui';
var status = rpc.declare({object:'ai-monitor',method:'status'});
var history = rpc.declare({object:'ai-monitor',method:'history'});
var check = rpc.declare({object:'ai-monitor',method:'check'});
var settings = rpc.declare({object:'ai-monitor',method:'settings',params:['interval','egress']});
var labels = {https:'HTTPS отвечает',redirect:'Перенаправление',auth:'Требуется авторизация',restricted:'Доступ ограничен (403)',rate_limit:'Лимит запросов (429)',client_error:'Ошибка HTTP 4xx',server_error:'Ошибка HTTP 5xx',dns_error:'Ошибка DNS',tcp_error:'Ошибка TCP',timeout:'Тайм-аут',tls_error:'Ошибка TLS / сертификата',transport_error:'Ошибка передачи',unknown:'Не определено'};
var colors = {https:'#16803b',redirect:'#a66b00',auth:'#a66b00',restricted:'#c93b36',rate_limit:'#a66b00',client_error:'#c93b36',server_error:'#c93b36',dns_error:'#c93b36',tcp_error:'#c93b36',timeout:'#c93b36',tls_error:'#c93b36',transport_error:'#c93b36',unknown:'#777'};
var names = {chatgpt:'ChatGPT',qwen:'Qwen Chat',claude:'Claude',gemini:'Gemini',grok:'Grok',deepseek:'DeepSeek',perplexity:'Perplexity',kimi:'Kimi'};
function time(n) { return n ? new Date(n*1000).toLocaleString() : '—'; }
function isReachable(s) { return s && ['https','auth','redirect','restricted','rate_limit','client_error','server_error'].indexOf(s.state)!==-1; }
function info(s) { return labels[s] || labels.unknown; }
function notify(msg) { ui.addNotification(null,E('p',{},[msg])); }
function cell(t,tag) { return E(tag||'td',{class:tag==='th'?'th':'td'},[String(t)]); }
function empty(el) { while(el.firstChild) el.removeChild(el.firstChild); }
function diagnosis(d) {
 if(!d.result) return 'Нет завершённых проверок.';
 if(!d.daemon) return 'Служба мониторинга не подтверждена. Результаты могут быть устаревшими.';
 if(d.now-d.result.updated > d.interval+240 || d.now<d.result.updated) return 'Результаты устарели или изменилось системное время.';
 var a=d.result.services||[], controls=a.filter(function(s){return s.id.indexOf('control')===0;}), ai=a.filter(function(s){return s.id.indexOf('control')!==0;});
 if(controls.length && controls.every(function(s){return !isReachable(s);})) return 'Оба контрольных сайта не ответили по HTTPS с роутера. Возможен общий сбой DNS, маршрута или соединения.';
 if(ai.some(function(s){return s.state==='dns_error';})) return 'Есть ошибки разрешения доменов. Проверьте DNS; причина блокировки пока не установлена.';
 if(ai.some(function(s){return s.state==='tls_error'||s.state==='tcp_error'||s.state==='timeout';})) return 'Есть транспортные ошибки нейросетей при доступе с роутера. Проверьте Podkop, маршрут и подключение. Причина VPN не доказана.';
 if(ai.some(function(s){return s.state==='restricted'||s.state==='rate_limit'||s.state==='server_error';})) return 'HTTPS достигнут, но часть сервисов отвечает ограничением или ошибкой. Это не доказывает блокировку по стране.';
 return 'Сетевые ответы получены. Авторизация, генерация ответов и клиентский маршрут не проверены.';
}
return view.extend({
 load:function(){ return Promise.all([status(),history()]); },
 render:function(data){
  var current=data[0]||{}, samples=(data[1]||{}).samples||[], lastHistory=0, busy=false, dirty=false;
  var headline=E('p'), summary=E('p'), diag=E('p'), body=E('tbody'), graph=E('div'), settingsNote=E('p');
  var interval=E('select',{class:'cbi-input-select'},[300,900,1800,3600].map(function(v){return E('option',{value:String(v)},[String(v/60)+' мин']);}));
  var egress=E('input',{type:'checkbox'}), manual=E('button',{class:'btn cbi-button cbi-button-action'},['Проверить сейчас']);
  var save=E('button',{class:'btn cbi-button cbi-button-apply'},['Сохранить настройки']);
  interval.addEventListener('change',function(){dirty=true;}); egress.addEventListener('change',function(){dirty=true;});
  function drawHistory(){
   empty(graph); if(!samples.length){ graph.appendChild(E('p',{},['История пока отсутствует.'])); return; }
   var recent=samples.slice(-48); Object.keys(names).forEach(function(id){
    graph.appendChild(E('div',{style:'display:flex;align-items:center;gap:8px;margin:.45em 0;'},[
     E('span',{style:'min-width:100px'},[names[id]]), E('div',{style:'display:flex;gap:2px;flex:1;min-width:0'},recent.map(function(p){var st=(p.states||{})[id]||'unknown'; return E('span',{title:time(p.at)+' — '+info(st),'aria-label':info(st),style:'display:block;flex:1;min-width:2px;height:13px;border-radius:2px;background:'+ (colors[st]||colors.unknown)});}))]));
   }); graph.appendChild(E('p',{class:'cbi-value-description'},['Последние '+recent.length+' из '+samples.length+' проверок: '+time(recent[0].at)+' — '+time(recent[recent.length-1].at)+'. Зелёный: HTTPS, жёлтый: неоднозначный ответ, красный: ошибка или ограничение.']));
  }
  function update(d){
   current=d||{}; var r=current.result, a=r&&r.services||[], ai=a.filter(function(s){return s.id.indexOf('control')!==0;}), transport=ai.filter(isReachable).length;
   headline.textContent=(current.daemon?'Служба запущена':'Служба не подтверждена')+(current.running?' · Проверка выполняется':current.queued?' · Запрос в очереди':'')+' · '+(r?'Обновлено: '+time(r.updated):'Ожидание первой проверки');
   summary.textContent='HTTPS-ответ у '+transport+' из '+ai.length+' нейросетей (не означает доступность приложения). Podkop: '+(r?({running:'запущен',not_confirmed:'запуск не подтверждён',not_installed:'не установлен'}[r.podkop]||'неизвестно'):'—')+'. Obhodiq: '+(r&&r.subscription_mtime?'кэш изменён '+time(r.subscription_mtime):'метаданные кэша не найдены')+'.';
   if(r&&r.egress&&r.egress.ip) summary.textContent+=' IP контрольного Cloudflare-запроса: '+r.egress.ip+' ('+(r.egress.country||'—')+'). Не подтверждает маршрут нейросетей.';
   diag.textContent=diagnosis(current); manual.disabled=!current.daemon||!!current.queued||busy;
   if(!dirty){interval.value=String(current.interval||300); egress.checked=current.egress===1;}
   empty(body); a.forEach(function(s){
    var state=E('td',{class:'td'},[E('span',{style:'font-weight:600;color:'+(colors[s.state]||colors.unknown)},[info(s.state)]),E('br'),E('small',{},[s.attempt===2?'Повтор: '+info(s.first)+' → '+info(s.state):'1 попытка'])]);
    if(s.challenge===1) state.appendChild(E('p',{},['Cloudflare: проверка браузера.']));
    if(s.api&&s.api.host) state.appendChild(E('p',{},[s.api.host+': HTTP '+(s.api.http||'—')+(s.api.state==='auth'?' — API отвечает без ключа; для использования нужен ключ.':' — доступ к API не подтверждён.')+' Доступ к веб-чату этим запросом не проверяется.']));
    var host=E('td',{class:'td'},[E('a',{href:'https://'+s.host+'/',target:'_blank',rel:'noopener noreferrer'},[s.host])]);
    body.appendChild(E('tr',{class:'tr'},[cell(s.name),host,state,cell(s.http||'—'),cell(s.exit),cell(s.dns),cell(s.tcp),cell(s.tls),cell(s.ttfb),cell(s.total)]));
   });
   if(!a.length) body.appendChild(E('tr',{class:'tr'},[E('td',{class:'td',colspan:'10'},['Пока нет данных'])]));
  }
  manual.addEventListener('click',function(){busy=true;manual.disabled=true;check().then(function(r){notify(r&&r.accepted?'Проверка поставлена в очередь (не чаще раза в минуту).':'Служба не приняла запрос.');return status();}).then(update).catch(function(e){notify('Не удалось отправить запрос: '+e.message);}).finally(function(){busy=false;manual.disabled=!current.daemon||!!current.queued;});});
  save.addEventListener('click',function(){save.disabled=true;settings(Number(interval.value),egress.checked?1:0).then(function(r){if(!r||!r.saved){notify('Настройки не сохранены.');return;}dirty=false;notify('Настройки сохранены.');return status().then(update);}).catch(function(e){notify('Ошибка сохранения: '+e.message);}).finally(function(){save.disabled=false;});});
  update(current);drawHistory();lastHistory=current.result&&current.result.updated||0;
  poll.add(function(){return status().then(function(d){update(d);var t=d.result&&d.result.updated||0;if(t!==lastHistory)return history().then(function(h){samples=h.samples||[];lastHistory=t;drawHistory();});}).catch(function(){headline.textContent='RPC недоступен. Отображаемые данные могут быть устаревшими.';manual.disabled=true;});},10);
  return E('div',{},[
   E('h2',{},['AI Monitor — v0.2.1']),E('p',{class:'cbi-value-description'},['Сетевые проверки с роутера, без авторизации, без изменения DNS, маршрутов и VPN. Для проверки клиентского пути откройте ссылку сервиса в браузере на нужном устройстве.']),headline,summary,E('h3',{},['Диагностика']),diag,manual,
   E('div',{style:'overflow-x:auto;margin-top:1em'},[E('table',{class:'table'},[E('thead',{},[E('tr',{class:'tr'},['Сервис','Домен','Статус','HTTP','curl','DNS, мс','TCP, мс','TLS, мс','До ответа, мс','Всего, мс'].map(function(t){return cell(t,'th');}))]),body])]),E('p',{class:'cbi-value-description'},['Нули в отдельных этапах могут означать, что этап не достигнут. HTTP 401/302 не гарантируют работу чата. Тайм-аут не локализует этап однозначно.']),
   E('h3',{},['История (в RAM, до 24 ч)']),graph,E('h3',{},['Настройки']),E('p',{},['Интервал: ',interval]),E('p',{},[E('label',{},[egress,' Определять публичный IP контрольного запроса через Cloudflare (опционально)'])]),save,settingsNote
  ]);
 },handleSaveApply:null,handleSave:null,handleReset:null
});
