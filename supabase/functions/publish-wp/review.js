// ============================================================================
//  review.js — builds a "Client preview" item on the server, from a saved draft.
//  GENERATED from index.html (md2html, splitDraft, contentSchema, templateSegments,
//  reviewItemFor) by copying them verbatim, so the page sent from the
//  platform is the same one the console's Client preview button sends.
//  Regenerate when those functions change:
//    python3 supabase/functions/publish-wp/gen-review.py
// ============================================================================
let activeClient = null;
function md2html(md){
  const esc2=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const safeHref=u=>{ u=String(u||'').trim(); return /^(https?:\/\/|\/(?!\/)|#|mailto:|tel:)/i.test(u)?u.replace(/["'<>\s]/g,''):''; };
  const inline=s=>esc2(s)
    // ![alt](https://…) — a photo. Only absolute http(s) sources; alt stays text.
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g,(w,alt,url)=>{ const u=url.replace(/&amp;/g,'&').trim(); return /^https?:\/\//i.test(u)?'<img src="'+esc2(u.replace(/["'<>\s]/g,''))+'" alt="'+alt.replace(/"/g,'&quot;')+'" loading="lazy">':''; })
    .replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^)]*&quot;|\s+"[^"]*")?\)/g,(w,txt,url)=>{ const h=safeHref(url.replace(/&amp;/g,'&')); return h?'<a href="'+esc2(h).replace(/"/g,'')+'">'+txt+'</a>':txt; })
    .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g,'$1<em>$2</em>')
    .replace(/`+/g,''); // stray backticks (model code fences) never belong in client copy
  const out=[]; let para=[], list=null, table=null;
  const flush=()=>{ if(para.length){ out.push('<p>'+inline(para.join(' '))+'</p>'); para=[]; } };
  const flushList=()=>{ if(list){ out.push(`<${list.type}>`+list.items.map(li=>'<li>'+inline(li)+'</li>').join('')+`</${list.type}>`); list=null; } };
  const cells=r=>r.replace(/^\|/,'').replace(/\|$/,'').split('|').map(c=>c.trim());
  const flushTable=()=>{
    if(!table) return;
    const rows=table.filter(r=>!/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(r));   // drop the |---|---| separator
    if(rows.length){
      const [head,...body]=rows;
      out.push('<table><thead><tr>'+cells(head).map(c=>'<th>'+inline(c)+'</th>').join('')+'</tr></thead><tbody>'+
        body.map(r=>'<tr>'+cells(r).map(c=>'<td>'+inline(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table>');
    }
    table=null;
  };
  const flushAll=()=>{ flush(); flushList(); flushTable(); };
  const heading=(lvl,txt)=>{ flushAll(); const h=Math.min(6,Math.max(2,lvl)); out.push(`<h${h}>`+inline(txt.replace(/\s+#+\s*$/,''))+`</h${h}>`); };
  for(const ln of String(md||'').split(/\r?\n/)){
    const t=ln.trim(); let m;
    if(!t){ flushAll(); continue; }
    if(/^[-*_]{3,}$/.test(t)){ flushAll(); continue; }   // '---' separators: headings already delineate sections
    if(/^```/.test(t)){ flushAll(); continue; }          // code-fence lines: never part of the copy
    if(/^!\[[^\]]*\]\([^)\s]+\)$/.test(t)){ flushAll(); const im=inline(t); if(im) out.push('<figure>'+im+'</figure>'); continue; }  // a photo on its own line
    if(/^\|.*\|$/.test(t)){ flush(); flushList(); (table=table||[]).push(t); continue; }
    flushTable();
    if((m=t.match(/^(#{1,6})\s+(.*)/))) heading(m[1].length, m[2]);
    else if((m=t.match(/^H([1-6]):\s*(.*)/i))) heading(+m[1], m[2]);
    else if((m=t.match(/^\*\*(?:Q[:.]\s*)?(.+?\?)\*\*:?$/i))||(m=t.match(/^Q[:.]\s*(.+\?)$/i))) heading(3, m[1].replace(/^\*\*|\*\*$/g,''));
    else if((m=t.match(/^\d+[.)]\s+(.*)/))){ flush(); if(list&&list.type!=='ol') flushList(); (list=list||{type:'ol',items:[]}).items.push(m[1]); }
    else if((m=t.match(/^[-*•+]\s+(.*)/))){ flush(); if(list&&list.type!=='ul') flushList(); (list=list||{type:'ul',items:[]}).items.push(m[1]); }
    else if((m=t.match(/^>\s?(.*)/))){ flushAll(); out.push('<blockquote><p>'+inline(m[1])+'</p></blockquote>'); }
    else { flushList(); para.push(t.replace(/^A[:.]\s+/i,'')); }
  }
  flushAll(); return out.join('\n');
}
function splitDraft(md){
  const out={slug:null,seo_title:null,seo_desc:null,h1:null,body:String(md||'')};
  const lines=out.body.split(/\r?\n/); const meta={}; let i=0;
  // Editing in the Visual editor joins the header into one paragraph
  // ("SLUG: /x TITLE TAG: … META DESCRIPTION: … H1: …"): split it back into
  // one field per line so each field is read on its own.
  if(lines.length&&/^\s*(SLUG|TITLE TAG|META DESCRIPTION|H1)\s*:/i.test(lines[0]))
    lines.splice(0,1,...lines[0].split(/\s+(?=(?:SLUG|TITLE TAG|META DESCRIPTION|H1)\s*:)/i));
  while(i<lines.length){
    const m=lines[i].match(/^(SLUG|TITLE TAG|META DESCRIPTION|H1)\s*:\s*(.+)$/i);
    if(m){ meta[m[1].toUpperCase()]=m[2].replace(/\s*\(\d+\s*chars?\)\s*$/i,'').trim(); i++; continue; }
    if(!lines[i].trim()&&Object.keys(meta).length){ i++; continue; }
    break;
  }
  if(Object.keys(meta).length){
    out.slug=meta['SLUG']||null; out.seo_title=meta['TITLE TAG']||null;
    out.seo_desc=meta['META DESCRIPTION']||null; out.h1=meta['H1']||null;
    out.body=lines.slice(i).join('\n');
  }
  return out;
}
function contentSchema(t, d, bodyMd, when){
  const c=activeClient||{}, iv=c._intake||{}, site='https://'+String(c.url||'').replace(/^https?:\/\//,'').replace(/\/+$/,'');
  const bizId=site+'/#business';
  const slug=(d.slug||String(d.h1||t.title||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')).replace(/^\/+|\/+$/g,'');
  const url=site+'/'+slug+'/';
  const headline=String(d.h1||t.title||'').slice(0,110);
  const out=[];
  const owner=String(iv.owner||'').replace(/\s*[,(–—].*$/,'').trim();
  const author=owner?{'@type':'Person','@id':site+'/#owner',name:owner}:{'@type':'Organization','@id':bizId,name:c.name||''};
  if(t.kind==='blog'||t.kind==='pillar'){
    out.push({'@context':'https://schema.org','@type':t.kind==='blog'?'BlogPosting':'Article',headline,
      // no dates here: the CMS fills datePublished / dateModified from the
      // page's real publish and last-edit dates (connector 1.16+), so a new
      // export never makes the page look freshly modified
      ...(d.seo_desc?{description:d.seo_desc}:{}),
      author, publisher:{'@id':bizId}, mainEntityOfPage:url, ...(t.image?{image:t.image}:{}),
      ...(t.keyword&&t.keyword!=='(manual)'?{keywords:t.keyword}:{})});
  }
  if(t.kind==='landing'||t.kind==='service'){
    out.push({'@context':'https://schema.org','@type':'Service',name:headline, ...(t.keyword&&t.keyword!=='(manual)'?{serviceType:t.keyword}:{}),
      provider:{'@id':bizId}, url, ...(t.town||c.market?{areaServed:{'@type':'City',name:String(t.town||c.market).split(/\s*[\/;|]\s*/)[0]}}:{}),
      ...(d.seo_desc?{description:d.seo_desc}:{})});
  }
  // HowTo: the first numbered list of 3+ steps in a "how to" piece / section.
  const lines=String(bodyMd||'').split(/\r?\n/); let steps=[], inHow=/^how to\b/i.test(headline), cur=[];
  for(const ln of lines){
    const tt=ln.trim();
    if(/^#{1,6}\s/.test(tt)){ if(cur.length>=3&&!steps.length) steps=cur; cur=[]; inHow=inHow||/\b(how to|steps?|process)\b/i.test(tt); continue; }
    const m=tt.match(/^\d+[.)]\s+(.*)/); if(m&&inHow) cur.push(m[1].replace(/\*\*/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1'));
    else if(tt&&cur.length&&!m){ if(cur.length>=3&&!steps.length) steps=cur; cur=[]; }
  }
  if(cur.length>=3&&!steps.length) steps=cur;
  if(steps.length>=3) out.push({'@context':'https://schema.org','@type':'HowTo',name:headline,
    step:steps.slice(0,12).map((x,i)=>({'@type':'HowToStep',position:i+1,name:x.split(/[.:]\s/)[0].slice(0,80),text:x}))});
  // FAQPage: questions the page shows (## …? / ### …? / **…?** / Q: …?) + the paragraph after each.
  const qa=[]; let q=null, a=[];
  const push=()=>{ if(q&&a.length) qa.push({q, a:a.join(' ').replace(/\*\*|\*/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').trim()}); q=null; a=[]; };
  for(const ln of lines){
    const tt=ln.trim(); let m;
    if((m=tt.match(/^#{2,6}\s+(.+\?)\s*$/))||(m=tt.match(/^\*\*(?:Q[:.]\s*)?(.+?\?)\*\*:?$/i))||(m=tt.match(/^Q[:.]\s*(.+\?)$/i))){ push(); q=m[1].trim(); continue; }
    if(/^#{1,6}\s/.test(tt)){ push(); continue; }
    if(q&&tt&&!/^[-*•|]/.test(tt)) a.push(tt.replace(/^A[:.]\s+/i,''));
    else if(q&&!tt&&a.length) push();
  }
  push();
  if(qa.length>=2) out.push({'@context':'https://schema.org','@type':'FAQPage',mainEntity:qa.slice(0,10).map(x=>({'@type':'Question',name:x.q,acceptedAnswer:{'@type':'Answer',text:x.a}}))});
  return out;
}
function templateSegments(md){
  const d=splitDraft(md);
  return String(d.body||'').split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean)
    .map(x=>x.replace(/^#{1,6}\s+/,'').replace(/^-\s+/,'').replace(/^Photo description:\s*/i,'').replace(/\s*\n\s*/g,' '));
}
function reviewItemFor(t){
  const d=splitDraft(t.body);
  const bodyMd=String(d.body||'').replace(/^\s*#\s+[^\n]*\n+/,'');
  let html=md2html(bodyMd);
  if(t.link&&t.keyword&&html.indexOf('href="'+t.link)<0){
    const re=new RegExp('(>[^<]*?)('+String(t.keyword).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','i');
    if(re.test(html)) html=html.replace(re,(m,pre,k)=>pre+'<a href="'+t.link+'">'+k+'</a>');
  }
  return { external_id:t._id, title:d.h1||t.title, body_html:html, schema:contentSchema(t, d, bodyMd, null),
    slug:d.slug, seo_title:d.seo_title, seo_description:d.seo_desc,
    post_type:(t.kind==='landing'||t.kind==='service'||t.kind==='pillar')?'page':'post',
    focus_keyword:t.keyword||'', image_url:t.image||null, image_alt:t.image_alt||null,
    ...(t.template?{template:{url:t.template, segments:templateSegments(t.body)}}:{}) };
}

// t: { _id, title, keyword, kind, body, link, town, image, image_alt }
// client: { url, name, market, _intake }
export function buildReviewItem(t, client) {
  activeClient = client;
  try { return reviewItemFor(t); } finally { activeClient = null; }
}
