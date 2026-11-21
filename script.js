/* Page behaviour: reveal on scroll, nav shadow, payment details, team, contact. */
(function(){
'use strict';
var d=window.projectData||{},doc=document,root=doc.documentElement;root.classList.add('js');
function $(i){return doc.getElementById(i)}
function t(i,v){var el=$(i);if(el&&v)el.textContent=v}
// reveal
var rv=[].slice.call(doc.querySelectorAll('.rv'));
if('IntersectionObserver' in window){var io=new IntersectionObserver(function(es){es.forEach(function(x){if(x.isIntersecting){x.target.classList.add('in');io.unobserve(x.target)}})},{threshold:.12,rootMargin:'0px 0px -6% 0px'});
 rv.forEach(function(el){io.observe(el)});
 new MutationObserver(function(ms){ms.forEach(function(m){[].slice.call(m.addedNodes).forEach(function(n){if(n.classList&&n.classList.contains('rv'))io.observe(n);if(n.querySelectorAll)[].slice.call(n.querySelectorAll('.rv')).forEach(function(el){io.observe(el)})})})}).observe($('main')||doc.body,{childList:true,subtree:true});
}else rv.forEach(function(el){el.classList.add('in')});
// nav
var nav=$('nav');function sc(){nav&&nav.classList.toggle('on',window.scrollY>8)}addEventListener('scroll',sc,{passive:true});sc();
t('year',String(new Date().getFullYear()));
// payment
var p=d.payment||{};t('payName',p.accountName?p.method+' \u00b7 '+p.accountName:'');t('payId',p.accountId);
var q=$('payQr');if(q&&p.qrImage)q.src=p.qrImage;
var cb=$('copyId'),cs=$('copyStatus'),ct;
if(cb&&p.accountId)cb.addEventListener('click',function(){
 function ok(){cb.textContent='Copied';cs.textContent='Account number copied.'}
 function no(){cb.textContent='Press and hold to copy';cs.textContent='Could not copy automatically.'}
 if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(p.accountId).then(ok,no);else no();
 clearTimeout(ct);ct=setTimeout(function(){cb.textContent='Copy';cs.textContent=''},2200)});
else if(cb)cb.hidden=true;
// team
var tl=$('teamList');if(tl)(d.team||[]).forEach(function(m){if(m&&m.name){var li=doc.createElement('li');li.textContent=m.name;tl.appendChild(li)}});
if(tl&&!tl.children.length&&tl.parentNode)tl.parentNode.parentNode.hidden=true;
// contact
var c=d.contact||{},ce=$('contact'),bits=[];
if(c.email)bits.push(['mailto:'+c.email,c.email]);
if(c.instagram){var u=String(c.instagram).replace(/^@/,'');bits.push(['https://www.instagram.com/'+encodeURIComponent(u)+'/','@'+u])}
if(ce)bits.forEach(function(b,i){if(i)ce.appendChild(doc.createTextNode(' \u00b7 '));var a=doc.createElement('a');a.href=b[0];a.textContent=b[1];ce.appendChild(a)});
// homepage field teaser (hidden until you publish a report)
var C=((window.evidenceData||{}).collections||[]).slice().sort(function(a,b){return b.date.localeCompare(a.date)}).slice(0,3),hf=$('homeField');
if(hf&&C.length){C.forEach(function(x,i){var li=doc.createElement('li');li.className='rv';li.style.setProperty('--d',i*.08+'s');var a=doc.createElement('a');a.href='evidence.html?c='+encodeURIComponent(x.slug);
 var ph=(x.photos||[])[0];if(ph){var im=doc.createElement('img');im.src=ph.src;im.alt=ph.alt||'';im.loading='lazy';im.decoding='async';im.width=800;im.height=600;a.appendChild(im)}
 var h=doc.createElement('h2');h.textContent=x.title;a.appendChild(h);if(x.amount){var pm=doc.createElement('p');pm.className='meta';pm.textContent='Rs. '+Math.round(x.amount).toLocaleString('en-US');a.appendChild(pm)}li.appendChild(a);hf.appendChild(li)});
 var all=(window.evidenceData||{}).collections||[],tot=all.reduce(function(t,x){return t+(Number(x.amount)||0)},0);if(tot)t('fieldSum','Rs. '+Math.round(tot).toLocaleString('en-US')+' spent across '+all.length+(all.length==1?' project':' projects')+', each with photographs and records.');$('field').hidden=false}
})();
