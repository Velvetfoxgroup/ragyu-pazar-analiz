-- Aynı rakip adresi için biriken yinelenen "Fiyat sıçraması" uyarılarını tek satıra indirir.
-- Her (rakip adresi + mesaj = aynı fiyat çifti) grubunda EN YENİ açık uyarı kalır; diğerleri kapatılır
-- (kapatılan uyarıların gözlemlerine dokunulmaz, hiçbir fiyat "kabul edilmiş" sayılmaz, hiçbir kayıt silinmez).
UPDATE alerts a SET status='resolved', resolved_at=now()
 WHERE a.type='price_jump' AND a.status='open'
   AND EXISTS (
     SELECT 1 FROM price_observations o1 JOIN price_observations o2 ON o2.tracked_url_id=o1.tracked_url_id
       JOIN alerts b ON b.ref_id=o2.id AND b.type='price_jump' AND b.status='open' AND b.org_id=a.org_id AND b.message=a.message
      WHERE o1.id=a.ref_id AND b.id <> a.id AND (b.created_at, b.id) > (a.created_at, a.id));
