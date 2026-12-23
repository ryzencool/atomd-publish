// The page the 小红书 cards are laid out in (a web view of the plugin's):
// the blocks poured onto 360 × 480 cards, a block that doesn't fit moved to
// the next card or cut there (a list between its items, text between its
// words, code between its lines), and each card drawn as a 1080 × 1440
// picture: its HTML through an SVG image, its pictures drawn over it.
//
// What it answers (`window.__*`): `__set(doc)`, `__img(key, url)`,
// `__scroll(at)`, `__count()`, `__ready()`, `__png(i)` (the picture's length; the data
// URL then in `__chunk(from, size)`). It posts `{scroll}` and `{cards}`.

const SCRIPT = String.raw`
var D=null,imgs={},cards=[],root=document.getElementById('cards'),wrap=document.getElementById('wrap'),scale=1;
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function post(m){if(window.nsh)window.nsh.postMessage(JSON.stringify(m));}
function fits(b){return b.scrollHeight<=b.clientHeight+1;}
function card(kind){var c=document.createElement('div');c.className='card'+(kind?' '+kind:'');var b=document.createElement('div');b.className='body';c.appendChild(b);root.appendChild(c);var r={el:c,body:b};cards.push(r);return r;}
function fillImgs(scope){var l=(scope||document).querySelectorAll('img[data-k]');for(var i=0;i<l.length;i++){var u=imgs[l[i].getAttribute('data-k')];if(u&&l[i].getAttribute('src')!==u)l[i].setAttribute('src',u);}}
function texts(el){var w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),out=[],n,t=0;while((n=w.nextNode())){out.push([n,t]);t+=n.data.length;}return {nodes:out,total:t};}
function at(tx,k){for(var i=tx.nodes.length-1;i>=0;i--){if(tx.nodes[i][1]<=k)return [tx.nodes[i][0],k-tx.nodes[i][1]];}return [tx.nodes[0][0],0];}
function part(full,tx,from,to){var r=document.createRange();if(from===0)r.setStart(full,0);else{var a=at(tx,from);r.setStart(a[0],a[1]);}if(to>=tx.total)r.setEnd(full,full.childNodes.length);else{var b=at(tx,to);r.setEnd(b[0],b[1]);}return r.cloneContents();}
function soft(s,k,code){var lo=Math.max(1,k-(code?400:24));for(var i=k;i>lo;i--){var ch=s.charAt(i-1);if(code?ch==='\n':/[\s。！？；，、,.!?;:：）)」』]/.test(ch))return i;}return k;}
// Cuts el (the last of body, too tall) where body is full: el keeps the head, the tail is returned (null: it can't be cut).
function cut(el,body){
  if(el.tagName==='TABLE'||el.tagName==='IMG')return null;
  var full=el.cloneNode(true),tx=texts(full);if(!tx.total)return null;
  var s=tx.nodes.map(function(x){return x[0].data;}).join(''),code=el.tagName==='PRE';
  var lo=0,hi=tx.total;
  while(lo<hi){var mid=(lo+hi+1)>>1;el.replaceChildren(part(full,tx,0,mid));if(fits(body))lo=mid;else hi=mid-1;}
  if(lo<=0){el.replaceChildren.apply(el,Array.prototype.slice.call(full.cloneNode(true).childNodes));return null;}
  var k=soft(s,lo,code);
  el.replaceChildren(part(full,tx,0,k));
  var tail=full.cloneNode(false);tail.removeAttribute('data-b');tail.removeAttribute('data-break');
  tail.appendChild(part(full,tx,k,tx.total));
  if(el.tagName==='OL'){var n=el.querySelectorAll(':scope>li').length,last=el.lastElementChild,open=last&&tx.total>k&&s.charAt(k-1)!=='\n';tail.setAttribute('start',String((parseInt(el.getAttribute('start')||'1',10))+n-(open?1:0)));}
  // A cut item shows once: its tail has no marker.
  var first=tail.firstElementChild;if(first&&first.tagName==='LI'&&k>0&&s.charAt(k-1)!=='\n'){first.style.listStyle='none';}
  return tail;
}
function place(state,b){
  var c=state.cur;c.body.appendChild(b);if(fits(c.body))return;
  if(c.body.children.length>1){c.body.removeChild(b);c=state.cur=card('');c.body.appendChild(b);if(fits(c.body))return;}
  var rest=cut(b,c.body),guard=0;
  while(rest&&guard++<60){c=state.cur=card('');c.body.appendChild(rest);if(fits(c.body))return;rest=cut(rest,c.body);}
}
function foot(){var n=cards.length;for(var i=0;i<n;i++){var c=cards[i];if(c.el.classList.contains('photo'))continue;var f=document.createElement('div');f.className='foot';f.innerHTML='<span>'+esc(D.signature||'')+'</span><span>'+(D.pageNumbers?(i+1)+' / '+n:'')+'</span>';c.el.appendChild(f);}}
function layout(){
  if(!D)return;var keep=last;
  root.innerHTML='';cards=[];
  if(D.photoCover&&D.coverKey){var p=card('photo');p.body.innerHTML='<img data-k="'+esc(D.coverKey)+'">';}
  else{var cv=card('cover');cv.body.innerHTML='<h1><span class="h">'+esc(D.title)+'</span></h1>'+(D.sub?'<p class="sub">'+esc(D.sub)+'</p>':'');}
  var src=document.createElement('div');src.innerHTML=D.html;fillImgs(src);
  var state={cur:null},blocks=Array.prototype.slice.call(src.children);
  for(var i=0;i<blocks.length;i++){var b=blocks[i];if(!state.cur||(b.hasAttribute('data-break')&&state.cur.body.children.length))state.cur=card('');place(state,b);}
  fillImgs(root);foot();fit();post({cards:cards.length});
  if(keep>-2)window.__scroll(keep);
}
var pend=0;function relayout(){clearTimeout(pend);pend=setTimeout(function(){pend=0;layout();},60);}
// Resolves with the cards' count once every picture is in and laid out.
window.__ready=function(){return new Promise(function(ok){var n=0;(function tick(){var l=root.querySelectorAll('img'),done=true;for(var i=0;i<l.length;i++){if(!l[i].getAttribute('src')||!l[i].complete){done=false;break;}}if((done&&!pend&&D)||n++>150)setTimeout(function(){ok(cards.length);},80);else setTimeout(tick,100);})();});};
function fit(){scale=Math.min(1,(window.innerWidth-32)/360);root.style.transform='scale('+scale+')';wrap.style.height=Math.ceil(root.offsetHeight*scale)+'px';}
window.addEventListener('resize',fit);
window.__set=function(d){D=d;document.getElementById('look').textContent=d.css;layout();};
window.__img=function(k,u){imgs[k]=u;var im=new Image();im.onload=relayout;im.src=u;};
window.__count=function(){return cards.length;};
var driving=0,pending=false,last=-2;
function marks(){return root.querySelectorAll('[data-b]');}
function topOf(e){return e.getBoundingClientRect().top+window.scrollY;}
window.__scroll=function(v){var l=marks(),n=l.length,y;
  if(v<0||!n)y=0;else if(v>=n)y=document.scrollingElement.scrollHeight;else{var i=Math.floor(v),t=topOf(l[i]),e=i+1<n?topOf(l[i+1]):t+l[i].getBoundingClientRect().height;y=t+(v-i)*Math.max(0,e-t)-16;}
  driving=Date.now();last=v;window.scrollTo(0,Math.max(0,y));};
function report(){pending=false;var l=marks(),n=l.length;if(!n)return;var s=document.scrollingElement,y=window.scrollY+16,v;
  if(window.scrollY<=0)v=-1;else if(window.innerHeight+window.scrollY>=s.scrollHeight-2)v=n;
  else{var lo=0,hi=n-1;while(lo<hi){var m=(lo+hi+1)>>1;if(topOf(l[m])<=y)lo=m;else hi=m-1;}var t=topOf(l[lo]),e=lo+1<n?topOf(l[lo+1]):t+1;v=lo+(e>t?Math.min(1,Math.max(0,(y-t)/(e-t))):0);}
  if(Math.abs(v-last)<0.01)return;last=v;post({scroll:v});}
window.addEventListener('scroll',function(){if(Date.now()-driving<250)return;if(!pending){pending=true;setTimeout(report,40);}},{passive:true});
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(a)e.preventDefault();},true);
function xml(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;');}
function load(u){return new Promise(function(ok,no){var im=new Image();im.onload=function(){ok(im);};im.onerror=no;im.src=u;});}
window.__png=async function(i){
  var stage=document.getElementById('stage');stage.innerHTML='';
  var c=cards[i].el.cloneNode(true);stage.appendChild(c);
  var base=c.getBoundingClientRect(),list=Array.prototype.slice.call(c.querySelectorAll('img')),shots=[];
  for(var k=0;k<list.length;k++){var im=list[k],r=im.getBoundingClientRect(),cs=getComputedStyle(im);
    if(im.getAttribute('src'))shots.push({src:im.getAttribute('src'),x:r.left-base.left,y:r.top-base.top,w:r.width,h:r.height,cover:cs.objectFit==='cover',radius:parseFloat(cs.borderTopLeftRadius)||0});
    im.style.width=r.width+'px';im.style.height=r.height+'px';im.style.visibility='hidden';im.removeAttribute('src');}
  var svg='<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440"><foreignObject x="0" y="0" width="1080" height="1440"><div xmlns="http://www.w3.org/1999/xhtml" style="width:360px;height:480px;transform:scale(3);transform-origin:0 0"><style>'+xml(document.getElementById('look').textContent)+'</style>'+new XMLSerializer().serializeToString(c)+'</div></foreignObject></svg>';
  stage.innerHTML='';
  var page=await load('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg));
  var cv=document.createElement('canvas');cv.width=1080;cv.height=1440;var g=cv.getContext('2d');
  g.drawImage(page,0,0,1080,1440);
  for(var j=0;j<shots.length;j++){var o=shots[j],pic=await load(o.src),x=o.x*3,y=o.y*3,w=o.w*3,h=o.h*3,sx=0,sy=0,sw=pic.naturalWidth,sh=pic.naturalHeight;
    if(o.cover){var want=w/h,have=sw/sh;if(have>want){var nw=sh*want;sx=(sw-nw)/2;sw=nw;}else{var nh=sw/want;sy=(sh-nh)/2;sh=nh;}}
    g.save();if(o.radius){g.beginPath();g.roundRect(x,y,w,h,o.radius*3);g.clip();}g.drawImage(pic,sx,sy,sw,sh,x,y,w,h);g.restore();}
  window.__out=cv.toDataURL('image/png');return window.__out.length;
};
window.__chunk=function(from,size){return window.__out.slice(from,from+size);};
`;

export const CARDS_PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;padding:0;background:#ededed;-webkit-text-size-adjust:100%}
@media (prefers-color-scheme: dark){html,body{background:#1e1e1e}}
#wrap{padding:16px 0 32px;overflow:hidden}
#cards{width:360px;margin:0 auto;transform-origin:top center;display:flex;flex-direction:column;gap:16px}
#cards .card{box-shadow:0 2px 14px rgba(0,0,0,.12);border-radius:6px}
#stage{position:fixed;left:-2000px;top:0;width:360px;height:480px;overflow:hidden}
#stage .card{border-radius:0;box-shadow:none}
</style><style id="look"></style></head><body><div id="wrap"><div id="cards"></div></div><div id="stage"></div>
<script>${SCRIPT}</script></body></html>`;

/** A card's picture is pulled back in slices this long: a web view answers
 * at most 1 MiB at once. */
export const SLICE = 512 * 1024;
