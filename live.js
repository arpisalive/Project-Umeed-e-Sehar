/* Live donation counter. Falls back to the last saved figure in data/project.js if the backend is unreachable. */
(function(){
'use strict';
var d=window.projectData||{},doc=document,POLL=30000,total=Number(d.totalRaised)||0,shown=0,live=false,seen=false,opening=null,reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
function $(i){return doc.getElementById(i)}
function n(x){x=Number(x);return isFinite(x)?x:0}
function m(x){return 'Rs. '+Math.round(n(x)).toLocaleString('en-US')}
if(!$('raised'))return;
function tween(to){var el=$('raised'),from=shown,t0=null;shown=to;
 if(reduce||from===to){el.textContent=m(to);return}
 (function step(ts){if(t0===null)t0=ts;var k=Math.min(1,(ts-t0)/1500),e=1-Math.pow(1-k,3);el.textContent=m(from+(to-from)*e);if(k<1)requestAnimationFrame(step)})(performance.now?performance.now():0)}
function paint(){
 var goal=n(d.fundraisingGoal),pct=goal>0?Math.max(0,Math.min(100,total/goal*100)):0;
 $('goal').textContent=m(goal);$('pct').textContent=Math.round(pct)+'%';$('rem').textContent=m(Math.max(0,goal-total));
 $('bar').style.transform='scaleX('+pct/100+')';$('meter').setAttribute('aria-valuenow',String(Math.round(pct)));
 if(seen)tween(total);
 var L=$('live'),od=opening&&new Date(opening.date+'T00:00:00');
 L.textContent=live?(opening?'Includes '+m(opening.amount)+' received before automatic tracking began'+(od&&!isNaN(od)?' on '+od.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'}):'')+'. Every donation since is recorded automatically from payment notifications.':'Updated automatically from our donation account\u2019s payment notifications.'):'Live updates are temporarily unavailable. Showing our last saved figure.';
}
function recent(list){var u=$('recent');u.innerHTML='';if(!live||!list.length){u.hidden=true;return}u.hidden=false;
 list.forEach(function(r){var li=doc.createElement('li'),dt=new Date(r.date+'T00:00:00');
  li.textContent=m(r.amount)+' from a generous supporter \u2014 '+(isNaN(dt)?r.date:dt.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}));u.appendChild(li)})}
function get(){var ctl=window.AbortController?new AbortController():null,to=setTimeout(function(){ctl&&ctl.abort()},6000);
 return fetch('/.netlify/functions/totals',ctl?{signal:ctl.signal}:{}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(j){clearTimeout(to);if(typeof j.totalRaised!=='number'||!isFinite(j.totalRaised))throw 0;return j},function(e){clearTimeout(to);throw e})}
function poll(){if(doc.hidden)return;get().then(function(j){total=j.totalRaised;opening=j.opening||null;live=true;paint();recent(Array.isArray(j.recent)?j.recent:[])},function(){live=false;paint()})}
paint();poll();setInterval(poll,POLL);doc.addEventListener('visibilitychange',function(){if(!doc.hidden)poll()});
// count up the first time the counter scrolls into view
var box=$('raised');
if('IntersectionObserver' in window){new IntersectionObserver(function(es,o){if(es[0].isIntersecting){seen=true;tween(total);o.disconnect()}},{threshold:.4}).observe(box)}else{seen=true;tween(total)}
})();
