// Captured pages carry their own <link rel="stylesheet"> tags inside the page
// body (20-40 per page), and so do the captured header and footer. When that
// HTML streams in or is swapped in on a client navigation, the browser paints
// it before those stylesheets arrive: a giant SAP logo and bare bullet lists
// for a second or two.
//
// This script runs from <head>, before any body content is parsed, and keeps
// watching for the whole visit. Whenever a stylesheet link appears outside
// <head>, the block that contains it (the captured page, or the link's parent
// for the header/footer) is kept invisible, with its space still reserved,
// until every stylesheet in it has loaded or failed. A time limit makes sure
// a slow or broken stylesheet can never leave the page blank.
//
// The page's CSS stays inside the page (not hoisted to <head>), so it is
// removed with the page on navigation and never restyles other pages.
const MAX_WAIT_MS = 3000;

export const STYLESHEET_GATE_CSS = "[data-css-pending]{visibility:hidden!important}";

export const STYLESHEET_GATE_SCRIPT = `(function(){
var SEL='link[rel~="stylesheet"]',MAX=${MAX_WAIT_MS};
function reveal(box){box.__cssPending=0;clearTimeout(box.__cssTimer);box.__cssTimer=0;box.removeAttribute('data-css-pending');}
function track(link){
if(link.__cssTracked||!link.isConnected||link.closest('head'))return;
link.__cssTracked=1;
if(link.sheet)return;
var box=link.closest('.captured-page')||link.parentElement;
if(!box||box===document.body||box===document.documentElement)return;
box.__cssPending=(box.__cssPending||0)+1;
box.setAttribute('data-css-pending','');
if(!box.__cssTimer)box.__cssTimer=setTimeout(function(){reveal(box);},MAX);
function done(){link.removeEventListener('load',done);link.removeEventListener('error',done);
if(--box.__cssPending<=0)reveal(box);}
link.addEventListener('load',done);link.addEventListener('error',done);
}
function scan(node){
if(node.nodeType!==1)return;
if(node.matches(SEL))track(node);
else if(node.firstElementChild){var l=node.querySelectorAll(SEL);for(var i=0;i<l.length;i++)track(l[i]);}
}
try{new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var a=ms[i].addedNodes;for(var j=0;j<a.length;j++)scan(a[j]);}})
.observe(document.documentElement,{childList:true,subtree:true});}catch(e){}
})();`;
