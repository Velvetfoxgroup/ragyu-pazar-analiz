'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Shell, useMe, can } from '@/components/ui';
import { GROUPS, HELP, type HelpAccess, type HelpGroup, type HelpSection } from '@/help/content';
import { searchHelp } from '@/help/search';

const ORDER: HelpGroup[] = ['start', 'daily', 'products', 'reports', 'data', 'admin'];

function allowed(me: ReturnType<typeof useMe>, a?: HelpAccess) {
  if (!a) return true;
  if (a === 'not-viewer') return me.role !== 'viewer';
  return can(me, a);
}

function Section({ s, focus, openFaq }: { s: HelpSection; focus: boolean; openFaq: number | null }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focus) return;
    ref.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
    // üstteki görseller yüklenip sayfa kayarsa konumu bir kez daha düzelt
    const t = setTimeout(() => ref.current?.scrollIntoView({ behavior: 'auto', block: 'start' }), 900);
    return () => clearTimeout(t);
  }, [focus]);
  return (
    <section id={s.id} ref={ref} className={`card help-sec${focus ? ' flash' : ''}`}>
      <h2>{s.title}</h2>
      <p className="help-sum">{s.summary}</p>
      {s.href && s.href !== '/login' && <p><Link href={s.href} className="btn sm">Sayfayı aç</Link></p>}
      <h3>Ne işe yarar?</h3><p style={{ margin: 0 }}>{s.purpose}</p>
      {s.images.map((im) => (
        <figure key={im.file} className="help-fig">
          <a href={`/yardim/${im.file}`} target="_blank" rel="noreferrer" title="Büyütmek için tıklayın"><img src={`/yardim/${im.file}`} alt={im.alt} decoding="async" style={im.maxWidth ? { maxWidth: im.maxWidth } : undefined} /></a>
          <figcaption>{im.caption}</figcaption>
          {im.marks && im.marks.length > 0 && <ul className="help-marks">{im.marks.map((m, i) => <li key={i}><span className="help-n" aria-hidden>{i + 1}</span><span>{m}</span></li>)}</ul>}
        </figure>
      ))}
      <h3>Nasıl kullanılır?</h3><ol>{s.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
      <h3>Sonucu nasıl okurum?</h3><ul>{s.reading.map((x, i) => <li key={i}>{x}</li>)}</ul>
      <h3>Sık sorulanlar</h3>
      <div className="help-faq">{s.faq.map((f, i) => <details key={i} open={openFaq === i || undefined}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
    </section>
  );
}

function Inner() {
  const me = useMe();
  const sections = useMemo(() => HELP.filter((s) => allowed(me, s.access)), [me]);
  const [q, setQ] = useState(''); const [active, setActive] = useState(-1); const [showList, setShowList] = useState(false);
  const [focus, setFocus] = useState<{ id: string; faq: number | null } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const sugg = useMemo(() => searchHelp(q, { sections, limit: 6 }), [q, sections]);
  const trimmed = q.trim();

  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h && sections.some((s) => s.id === h)) setFocus({ id: h, faq: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const out = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setShowList(false); };
    document.addEventListener('mousedown', out); return () => document.removeEventListener('mousedown', out);
  }, []);
  useEffect(() => { if (!focus) return; const t = setTimeout(() => setFocus(null), 2500); return () => clearTimeout(t); }, [focus]);

  const go = (id: string, faq: number | null) => {
    setShowList(false); setActive(-1);
    window.history.replaceState(null, '', `#${id}`);
    setFocus(null); setTimeout(() => setFocus({ id, faq }), 0);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setShowList(true); setActive((a) => Math.min(sugg.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { const s = sugg[active >= 0 ? active : 0]; if (s) { e.preventDefault(); go(s.sectionId, s.faqIndex); } }
    else if (e.key === 'Escape') { setShowList(false); }
  };

  return (
    <>
      <div className="help-search" ref={boxRef}>
        <input type="search" value={q} placeholder="Merak ettiğinizi yazın, örn. “pazar konumu”, “şifre”, “404”, “toplu onay”" aria-label="Kılavuzda ara" role="combobox" aria-expanded={showList && trimmed.length > 1} aria-controls="help-sugg"
          onChange={(e) => { setQ(e.target.value); setShowList(true); setActive(-1); }} onFocus={() => setShowList(true)} onKeyDown={onKey} />
        {showList && trimmed.length > 1 && (
          <div className="help-sugg" id="help-sugg" role="listbox">
            {sugg.length > 0 ? <>
              <div className="hd">Bunu mu demek istediniz?</div>
              {sugg.map((s, i) => <button key={s.sectionId + ':' + s.faqIndex} role="option" aria-selected={i === active} className={i === active ? 'on' : ''} onMouseEnter={() => setActive(i)} onClick={() => go(s.sectionId, s.faqIndex)}>
                <b>{s.title}</b><small>{s.snippet}</small></button>)}
            </> : <div className="none">Eşleşen bir konu bulunamadı. Başka sözcüklerle deneyin (örn. “rapor”, “eşleşme”, “alarm”) ya da soldaki içindekilerden seçin.</div>}
          </div>
        )}
      </div>
      <div className="help-wrap">
        <nav className="card help-toc" aria-label="İçindekiler">
          {ORDER.map((g) => { const list = sections.filter((s) => s.group === g); if (!list.length) return null; return <div key={g}><h3>{GROUPS[g].title}</h3>{list.map((s) => <a key={s.id} href={`#${s.id}`} onClick={(e) => { e.preventDefault(); go(s.id, null); }}>{s.title.replace(/\s*\(.*\)$/, '')}</a>)}</div>; })}
        </nav>
        <div>
          {ORDER.map((g) => { const list = sections.filter((s) => s.group === g); if (!list.length) return null; return <div key={g}>
            <div className="help-group">{GROUPS[g].title}</div>
            {GROUPS[g].note && <div className="note">{GROUPS[g].note}</div>}
            {list.map((s) => <Section key={s.id} s={s} focus={focus?.id === s.id} openFaq={focus?.id === s.id ? focus.faq : null} />)}
          </div>; })}
        </div>
      </div>
    </>
  );
}
export default function Page() { return <Shell title="Yardım ve kullanım kılavuzu" sub="Her ekranın ne işe yaradığını, nasıl kullanıldığını ve sonuçların nasıl okunacağını burada bulursunuz."><Inner /></Shell>; }
