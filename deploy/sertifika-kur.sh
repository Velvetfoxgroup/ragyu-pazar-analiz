#!/usr/bin/env bash
# IT'nin verdiği .pfx (PKCS#12) sertifikasını Caddy için hazırlar ve devreye alır.
# Kullanım (sunucuda, /srv/ragyu-pazar-analiz içinde):  ./deploy/sertifika-kur.sh /yol/sertifika.pfx
# Şifre komut satırına yazılmaz; sorulduğunda gizli girilir. pfx dosyası ve şifre depoya girmez.
set -euo pipefail
cd "$(dirname "$0")/.."

PFX="${1:-}"
[ -n "$PFX" ] && [ -f "$PFX" ] || { echo "Kullanım: ./deploy/sertifika-kur.sh /yol/sertifika.pfx"; exit 1; }
command -v openssl >/dev/null || { echo "openssl yok: sudo apt install -y openssl"; exit 1; }
[ -f .env ] || { echo ".env bulunamadı (sunucuda /srv/ragyu-pazar-analiz içinde çalıştırın)"; exit 1; }

CERTS=deploy/certs
mkdir -p "$CERTS"
read -rsp "pfx şifresi (yazarken görünmez): " PW; echo
export PFX_PW="$PW"; unset PW

# Eski şifreleme kullanan pfx'ler için OpenSSL 3'te -legacy gerekebilir.
run() { openssl pkcs12 -in "$PFX" -passin env:PFX_PW "$@" 2>/dev/null || openssl pkcs12 -legacy -in "$PFX" -passin env:PFX_PW "$@"; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"; unset PFX_PW' EXIT
run -nodes -nocerts -out "$TMP/key.pem" || { echo "pfx açılamadı: şifre yanlış olabilir."; exit 1; }
run -clcerts -nokeys -out "$TMP/leaf.pem"
run -cacerts -nokeys -out "$TMP/chain.pem" || true
cat "$TMP/leaf.pem" "$TMP/chain.pem" > "$TMP/cert.pem" 2>/dev/null || cp "$TMP/leaf.pem" "$TMP/cert.pem"

# Anahtar sertifikaya uyuyor mu?
A=$(openssl x509 -in "$TMP/leaf.pem" -noout -pubkey | openssl sha256)
B=$(openssl pkey -in "$TMP/key.pem" -pubout | openssl sha256)
[ "$A" = "$B" ] || { echo "HATA: anahtar ile sertifika eşleşmiyor."; exit 1; }

install -m 644 "$TMP/cert.pem" "$CERTS/cert.pem"
install -m 600 "$TMP/key.pem" "$CERTS/key.pem"

echo "---- Sertifika bilgisi ----"
openssl x509 -in "$CERTS/cert.pem" -noout -subject -enddate
openssl x509 -in "$CERTS/cert.pem" -noout -ext subjectAltName 2>/dev/null || true
echo "---------------------------"

# .env: TLS_MODE satırını güncelle
LINE='TLS_MODE=tls /certs/cert.pem /certs/key.pem'
if grep -q '^TLS_MODE=' .env; then sed -i "s|^TLS_MODE=.*|$LINE|" .env; else echo "$LINE" >> .env; fi

docker compose up -d proxy
sleep 3
docker compose logs --tail=15 proxy
echo
echo "Tamam. APP_DOMAIN sertifikadaki adla AYNI olmalı (şu an: $(grep '^APP_DOMAIN=' .env))."
echo "Tarayıcıda https://<alan adı> açın; kilit simgesi uyarısız olmalı."
echo "Pfx dosyasını kopyaladıysanız (Mac'te / sunucuda) güvenli bir yere taşıyıp indirilenlerden silin."
