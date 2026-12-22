// ============================================================================
//  draft.js: how a draft becomes a page, and what stops it being approved.
//  GENERATED from index.html (md2html, splitDraft, qaScan) by copying them
//  verbatim, so a Fourge site gets the words exactly as the console sends them.
//  Regenerate when those functions change:
//    python3 supabase/functions/fourge-link/gen-draft.py
// ============================================================================
export function md2html(md){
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
export function splitDraft(md){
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
const QA_STOCK=['we’re your neighbors','we are your neighbors','not a distant call center','no jargon, no runaround','enterprise-grade','small issues never become major outages'];
export function qaScan(text){
  const t=String(text||''), blocking=[], warnings=[];
  const confirms=(t.match(/\[CLIENT TO CONFIRM[^\]]*\]/gi)||[]);
  if(confirms.length) blocking.push(`${confirms.length} unresolved [CLIENT TO CONFIRM] item${confirms.length>1?'s':''} — fill with real facts or delete the claim`);
  const ph=(t.match(/\[(phone|address|email|city|zip|state|street|image|logo|url)[^\]]*\]/gi)||[]);
  if(ph.length) blocking.push(`${ph.length} unfilled placeholder${ph.length>1?'s':''} (${ph.slice(0,3).join(', ')})`);
  if(/["“][^"”]{25,}["”]\s*[—–-]\s*[^,\n<]{0,60}(owner|manager|customer|client|ceo|director)/i.test(t)) blocking.push('fabricated testimonial pattern (quote attributed to an unnamed person) — FTC prohibition');
  if(/what our clients say|client testimonials|^#{1,4}\s*testimonials/im.test(t)) blocking.push('testimonial section — testimonials must come from verified client records (FTC prohibition)');
  if(/trust signals/i.test(t)) blocking.push('“Trust Signals” style block — credentials must come from intake, never generated');
  if(/\b(studies show|research shows|according to (?:industry )?(?:research|studies))\b/i.test(t)) blocking.push('uncited “studies show” claim');
  if(/\b(?:costs?|average of|averages?)\b[^.\n]{0,60}\b(?:thousands|millions|\$\d[\d,]*)\b[^.\n]{0,40}\b(?:per hour|an hour|per day|a day|per year)\b/i.test(t)) blocking.push('uncited cost statistic (e.g. “costs thousands per hour”) — cite a source or cut it');
  const stock=QA_STOCK.filter(p=>t.toLowerCase().includes(p));
  if(stock.length) warnings.push(`agency boilerplate: ${stock.map(s=>'“'+s+'”').join(', ')}`);
  return {blocking, warnings};
}
export const GBP_MAX=1500;
