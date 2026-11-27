/** Only the shell's own frame can ask; role and access come from the shell, never the message. */
export const APP_SHELL_JS = String.raw`(function () {
  var boot = window.__HOMIE_PLAY || window.__HOMIE_APP || window.__HOMIE_WATCH;
  if (!boot || boot.kind !== 'app') return;
  var frame = boot.direct ? {contentWindow:window} : document.querySelector('iframe.game') || document.querySelector('iframe');
  var params = new URLSearchParams(location.search);
  // Authorized shell responses have already set the HttpOnly role handoff.
  if(params.has('access')) {
    params.delete('access');
    history.replaceState(null,'',location.pathname+(params.size?'?'+params:'')+(location.hash||''));
  }
  // Share short-lived reads across same-origin screens with the same role and browser cookies.
  // No records are persisted. Writes always reach the Worker and invalidate all views.
  var recent = new Map(), failures = new Map(), pending = new Map();
  var channel; try { channel = new BroadcastChannel('homie-app-records-v1'); } catch (_) {}
  function accept(m) { if (m?.invalidate) { recent.clear(); failures.clear(); } else if (m?.path && m?.entry) recent.set(m.path, m.entry); }
  if (channel) channel.onmessage = function(e) { accept(e.data); };
  function share(m) { accept(m); if (channel) channel.postMessage(m); }
  function locked(run) { return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('homie-app-records-v1', run) : run(); }
  async function request(path, m) {
    var read = m.type!=='homie-app-tool' && m.method === 'GET';
    if (read && pending.has(path)) return pending.get(path);
    var job = locked(async function() {
      var cached = recent.get(path);
      if (read && cached && cached.until > Date.now()) return cached.result;
      var result;
      try {
        var res = await fetch(path, { method: m.type==='homie-app-tool'?'POST':m.method, headers: { 'content-type': 'application/json' }, body: m.type==='homie-app-tool'?JSON.stringify({name:m.name,input:m.input}):read ? undefined : JSON.stringify({ data: m.data, version: m.version }), signal: AbortSignal.timeout(8000) });
        result = await res.json();
        if (res.status === 429 || res.status >= 500) throw new Error('reconnect');
        failures.delete(path);
        if (read && result.ok) share({path: path, entry: {result: result, until: Date.now() + 1500}});
        if (!read && result.ok) share({invalidate: true});
      } catch (_) {
        result = {ok: false, error: 'Reconnecting. Your saved updates will appear shortly.'};
        if (read) { var count = (failures.get(path) || 0) + 1; failures.set(path, count); share({path: path, entry: {result: result, until: Date.now() + Math.min(30000, 1000 * Math.pow(2, count - 1))}}); }
      }
      return result;
    });
    if (read) { pending.set(path, job); job.finally(function() { pending.delete(path); }); }
    return job;
  }
  var live, collections=new Set(), presence=0, clock=null;
  function query() {
    var q=new URLSearchParams();
    ['role','surface','room'].forEach(function(k){var v=params.get(k);if(v)q.set(k,v);});
    if(boot.screen&&!q.has('role'))q.set('surface','wall');
    return q;
  }
  function context() {var room=new URLSearchParams(location.search).get('room');return {app:boot.game,origin:location.origin,url:location.origin+'/'+boot.game+'/open'+(room&&/^[A-Za-z0-9_-]{1,32}$/.test(room)?'?room='+encodeURIComponent(room):''),presence:presence,now:clock};}
  function sendContext(){frame?.contentWindow?.postMessage({type:'homie-app-context',context:context()},'*');}
  var delay=5000,stopped=false,renewTimer=null,steadyTimer=null,failed=0,opened=false;
  // A socket that opens and closes at once is not healthy: the backoff starts over only after it has stayed open this
  // long. Two failed handshakes in a row are said on the page, and a wall screen says it in words rather than retrying
  // silently twice a minute (a refused handshake closes 1006, which is not a reason to stop).
  var STEADY=20000,SAY_AFTER=2;
  function say(state,why,retryIn){
    var shell=window.__shell||(window.__shell={});
    shell.live={state:state,why:why||'',attempts:failed,retryIn:retryIn||0,at:Date.now()};
    try{document.documentElement.setAttribute('data-live',state);}catch(e){}
    try{if(typeof CustomEvent==='function'&&typeof dispatchEvent==='function')dispatchEvent(new CustomEvent('homie-live',{detail:shell.live}));}catch(e){}
    try{
      var el=document.getElementById('homie-live');
      if(state!=='reconnecting'){if(el&&el.parentNode)el.parentNode.removeChild(el);return;}
      if(failed<SAY_AFTER)return;
      if(!el){el=document.createElement('div');el.id='homie-live';el.setAttribute('role','status');el.style.cssText='position:fixed;left:12px;bottom:12px;z-index:2147483647;pointer-events:none;max-width:70vw;padding:6px 10px;border-radius:999px;background:rgba(16,21,28,.86);color:#fff;font:13px system-ui;box-shadow:0 2px 10px rgba(0,0,0,.3)';document.body.appendChild(el);}
      el.textContent='Reconnecting\u2026 retrying in '+Math.round((retryIn||delay)/1000)+'s';
    }catch(e){}
  }
  function connect(){
    if(stopped)return;
    try{if(live){live.onclose=null;live.close();}}catch(e){}
    var q=query();collections.forEach(function(c){q.append('collection',c);});
    var origin=boot.site||location.origin||'';
    var http=(origin?origin:'')+'/'+boot.game+'/api/app/live?'+q;
    // A hibernating socket. An idle page does not poll this object. The role cookie is renewed by an ordinary request.
    opened=false;
    live=new WebSocket(/^https?:/.test(http)?http.replace(/^http/,'ws'):http);
    live.onopen=function(){opened=true;failed=0;say('online','open');if(typeof setTimeout==='function'){if(steadyTimer)clearTimeout(steadyTimer);steadyTimer=setTimeout(function(){delay=5000;},STEADY);}};
    live.onmessage=function(e){var value=JSON.parse(e.data);if(presence!==value.presence){presence=value.presence;sendContext();}if(value.collections?.length){share({invalidate:true});Promise.allSettled([...pending.values()]).then(function(){share({invalidate:true});frame?.contentWindow?.postMessage({type:'homie-app-changed',collections:value.collections},'*');});}};
    live.onclose=function(e){if(steadyTimer){clearTimeout(steadyTimer);steadyTimer=null;}if(stopped)return;if(e&&e.code===4403){say('closed','role');return;}failed++;if(typeof setTimeout==='function'){var wait=Math.round(delay*(0.8+Math.random()*0.4));say('reconnecting',opened?'lost':'handshake',wait);setTimeout(connect,wait);delay=Math.min(delay*2,120000);}};
    if(!renewTimer&&typeof setInterval==='function')renewTimer=setInterval(function(){fetch((boot.site||'')+'/'+boot.game+'/api/app/live?renew=1&'+query()).catch(function(){});},240000);
  }
  window.homieApp=Object.freeze({get context(){return context();},setTestClock:function(value){if(!boot.test)throw new Error('Local proof session required');if(value!==null&&!Number.isFinite(value))throw new Error('Invalid clock');clock=value;sendContext();}});
  addEventListener('pagehide',function(){stopped=true;if(renewTimer)clearInterval(renewTimer);if(steadyTimer)clearTimeout(steadyTimer);try{live&&live.close();}catch(e){}});
  addEventListener('message', async function (e) {
    var m = e.data;
    if(frame&&e.source===frame.contentWindow&&m?.type==='homie-app-context'){sendContext();return;}
    if(frame&&e.source===frame.contentWindow&&m?.type==='homie-app-subscribe'){
      if(!Array.isArray(m.collections)||m.collections.some(c=>!/^[a-z][a-z0-9-]{0,39}$/.test(c)))return;
      m.collections.forEach(c=>collections.add(c));connect();return;
    }
    if (frame && e.source === frame.contentWindow && m?.type === 'homie-app-ticket' && /^[a-f0-9]{32}$/.test(m.ticket)) { params.set('ticket', m.ticket); history.replaceState(null, '', location.pathname + '?' + params); return; }
    if (!frame || e.source !== frame.contentWindow || !m || !['homie-app','homie-app-tool'].includes(m.type) || !/^[a-f0-9]{32}$/.test(m.id || '')) return;
    if (m.type==='homie-app' && (!/^[a-z][a-z0-9-]{0,39}$/.test(m.collection || '') || !['GET','POST','PUT','DELETE'].includes(m.method) || (m.record !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(m.record)))) return;
    var q = new URLSearchParams();
    ['role','surface'].forEach(function (k) { var v = params.get(k); if (v) q.set(k, v); });
    if (boot.screen && !q.has('role')) q.set('surface', 'wall');
    var path = (boot.site || '') + '/' + boot.game + '/api/app/records/' + m.collection + (m.record ? '/' + m.record : '') + '?' + q;
    if(m.type==='homie-app-tool')path=(boot.site||'')+'/'+boot.game+'/api/app/tools?'+q;
    var result = await request(path, m);
    e.source.postMessage({ type: 'homie-app-result', id: m.id, result: result }, '*');
  });
})();`;
