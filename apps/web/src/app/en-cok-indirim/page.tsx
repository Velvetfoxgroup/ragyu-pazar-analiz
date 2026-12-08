'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Shell, useLoad, Err, Loading } from '@/components/ui';
import { TopDiscountsView, DaysSelect } from '@/components/top-discounts';

export default function Page() {
  const [days, setDays] = useState('30');
  const { data: d, error, loading } = useLoad(() => api<any>('/top-discounts', { query: { days } }), [days]);
  return <Shell title="En çok indirim uygulanan ürünler" sub="Hangi rakip hangi ürüne, ne sıklıkla ve ne oranda indirim yapıyor">
    <div className="card sub">“İndirim”: rakip ürününde yeni başlayan indirim ya da fiyatın en az %5 düşmesi. Bir sitenin ilk okunduğu günde zaten var olan indirimler sayılmaz. Kayıtlar kalıcıdır; veri biriktikçe liste güvenilir olur.
      <div className="row" style={{ marginTop: 8, alignItems: 'center' }}><DaysSelect days={days} setDays={setDays} /></div></div>
    <Err msg={error} />{!d && <Loading on={loading} />}
    {d && <div className="card"><TopDiscountsView data={d} /></div>}
  </Shell>;
}
