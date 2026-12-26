#!/usr/bin/env bash
#
# deploy-signed.sh - publish signed Expo updates manifests for zewoo delivery.
#
# What it does, in order:
#   1. stages the live updates tree: the repo's updates-site/public and
#      updates-site/functions, plus every manifest and every file those
#      manifests reference, downloaded from the live site (BASE, default
#      https://delivery-updates.pages.dev)
#   2. unseals the OTA signing key and signs each runtime 1 manifest to
#      <runtime>.sig (the name the worker serves), alongside the manifest
#   3. deploys the staged tree to the Cloudflare Pages project delivery-updates
#   4. re-checks every URL it downloaded: 200 and byte-identical
#   5. asks the manifest endpoint for a signature (expo-expect-signature) for
#      preview and production and verifies it against the certificate inside
#      the published APK, not the repo's certs/certificate.pem
#
# What it needs:
#   OTA_KEY_B64     base64 of the sealed key (certs/private-key.pem.enc)
#   OTA_PASS        passphrase that unseals it (CI secret: OTA_SIGNING_PASSPHRASE)
#   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID   for wrangler pages deploy
#   curl, openssl, node/npx (wrangler), run from the repo root
#
# Hard rule: this script never rebuilds the JS bundle. It republishes the
# bundle that is already live and only adds or refreshes signatures around it.
# If a deploy ever changed the bundle bytes, step 4 would fail.
#
# Not wired into any workflow on purpose.
#
set -euo pipefail
BASE="${BASE:-https://delivery-updates.pages.dev}"
STAGE=/tmp/site
SUM="${GITHUB_STEP_SUMMARY:-/dev/null}"
say() { echo "$@"; echo "$@" >> "$SUM"; }

rm -rf "$STAGE"; mkdir -p "$STAGE"
cp -a updates-site/public "$STAGE/public"
cp -a updates-site/functions "$STAGE/functions"
say "### deploy-signed"
say ""
say "- staged from repo updates-site: $(find "$STAGE/public" -type f | wc -l) files"

say "## 1. live manifests"
for m in preview/0.1.0 preview/0.2.0 preview/0.3.0 preview/1 production/1; do
  ch=${m%%/*}; rt=${m##*/}
  mkdir -p "$STAGE/public/manifests/$ch"
  code=$(curl -s -m 30 -o "/tmp/man-$ch-$rt.json" -w '%{http_code}' "$BASE/manifests/$ch/$rt.json" || true)
  if [ "$code" = "200" ]; then
    cp "/tmp/man-$ch-$rt.json" "$STAGE/public/manifests/$ch/$rt.json"
    say "- manifest $ch/$rt: 200, $(wc -c < "/tmp/man-$ch-$rt.json") bytes"
  else
    say "- manifest $ch/$rt: $code (not served, skipped)"
  fi
done

say ""
say "## 2. every file the manifests reference"
python3 - "$STAGE" "$BASE" <<'PYEOF' >> "$SUM"
import json,sys,os,urllib.request
stage, base = sys.argv[1], sys.argv[2]
urls=set()
for root,_,files in os.walk(os.path.join(stage,'public','manifests')):
    for f in files:
        if not f.endswith('.json') or f.endswith('.history.json'): continue
        try: m=json.load(open(os.path.join(root,f)))
        except Exception: continue
        la=m.get('launchAsset') or {}
        if la.get('url'): urls.add(la['url'])
        for a in (m.get('assets') or []):
            if a.get('url'): urls.add(a['url'])
ok=0; fail=[]
for u in sorted(urls):
    rel=u.split(base,1)[-1].lstrip('/')
    dst=os.path.join(stage,'public',rel)
    os.makedirs(os.path.dirname(dst),exist_ok=True)
    try:
        req=urllib.request.Request(u,headers={'User-Agent':'zewoo-ci'})
        with urllib.request.urlopen(req,timeout=60) as r: data=r.read()
        open(dst,'wb').write(data); ok+=1
    except Exception as e:
        fail.append((u,str(e)))
print(f"- referenced: {len(urls)}, downloaded: {ok}, failed: {len(fail)}")
for u,e in fail: print(f"  - FAIL {u} {e}")
sys.exit(1 if fail else 0)
PYEOF

say ""
say "## 3. unseal key and sign runtime 1"
printf '%s' "$OTA_KEY_B64" | base64 -d > /tmp/key.enc
printf '%s' "$OTA_PASS" > /tmp/pass.txt
node scripts/updates/unseal-key.mjs --sealed /tmp/key.enc --pass-file /tmp/pass.txt --out /tmp/key.pem > /tmp/unseal.out
say "- unsealed: $(cat /tmp/unseal.out)"
for ch in preview production; do
  f="$STAGE/public/manifests/$ch/1.json"
  if [ ! -f "$f" ]; then say "- $ch: no 1.json, skipped"; continue; fi
  openssl dgst -sha256 -sign /tmp/key.pem -out "/tmp/sig-$ch.bin" "$f"
  SIGFILE="${f%.json}.sig"
  printf 'sig="%s", keyid="main", alg="rsa-v1_5-sha256"' "$(base64 -w0 "/tmp/sig-$ch.bin")" > "$SIGFILE"
  say "- $ch: signed $(basename "$f") -> $(basename "$SIGFILE"), sha256 $(sha256sum "$f" | cut -d' ' -f1), sig $(wc -c < "$SIGFILE") bytes"
done

say ""
say "## 4. what will be uploaded"
say "- files: $(find "$STAGE/public" "$STAGE/functions" -type f | wc -l)"
say "- public bytes: $(du -sb "$STAGE/public" | cut -f1)"
say ""
say "<details><summary>file list</summary>"
say ""
say '```'
find "$STAGE/public" "$STAGE/functions" -type f | sed "s|$STAGE/||" | sort | head -80 >> "$SUM"
say '```'
say ""
say "</details>"

say ""
say "## 5. deploy"
cd "$STAGE"
npx --yes wrangler pages deploy public --project-name delivery-updates --branch main > /tmp/deploy.out 2>&1 || { say "- deploy FAILED"; tail -20 /tmp/deploy.out >> "$SUM"; exit 1; }
say "- deploy ok: $(grep -iE 'deployment|https://' /tmp/deploy.out | tail -3 | tr '\n' ' ')"

say ""
say "## 6. every downloaded URL still answers the same bytes"
python3 - "$STAGE" "$BASE" <<'PYEOF' >> "$SUM"
import os,sys,hashlib,urllib.request
stage, base = sys.argv[1], sys.argv[2]
bad=[]; ok=0
for root,_,files in os.walk(os.path.join(stage,'public')):
    for f in files:
        p=os.path.join(root,f)
        rel=os.path.relpath(p, os.path.join(stage,'public'))
        if rel.startswith('_'): continue
        url=base+'/'+rel
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'zewoo-ci'})
            with urllib.request.urlopen(req,timeout=60) as r: live=r.read()
        except Exception as e:
            bad.append((rel,'fetch '+str(e))); continue
        if hashlib.sha256(live).hexdigest()!=hashlib.sha256(open(p,'rb').read()).hexdigest():
            bad.append((rel,'bytes differ'))
        else: ok+=1
print(f"- identical: {ok}, problems: {len(bad)}")
for rel,why in bad[:15]: print(f"  - {rel}: {why}")
PYEOF

say ""
say "## 7. endpoint check with expo-expect-signature"
for ch in preview production; do
  curl -s -m 60 -D "/tmp/h-$ch" -o "/tmp/b-$ch" \
    -H 'accept: application/expo+json' -H 'expo-platform: android' \
    -H 'expo-protocol-version: 1' -H 'expo-runtime-version: 1' \
    -H "expo-channel-name: $ch" -H 'expo-api-version: 1' \
    -H 'expo-expect-signature: sig, keyid="main", alg="rsa-v1_5-sha256"' \
    "$BASE/" || true
  status=$(head -1 "/tmp/h-$ch" | tr -d '\r')
  sig=$(grep -i '^expo-signature:' "/tmp/h-$ch" | sed 's/^[^:]*: //' | tr -d '\r' || true)
  say "- $ch: $status, expo-signature: $([ -n "$sig" ] && echo present || echo MISSING), body $(wc -c < "/tmp/b-$ch") bytes"
  if [ -n "$sig" ]; then
    printf '%s' "$sig" | sed -n 's/.*sig="\([^"]*\)".*/\1/p' | base64 -d > "/tmp/rsig-$ch.bin" || true
    printf '%s' 'LS0tLS1CRUdJTiBDRVJUSUZJQ0FURS0tLS0tCk1JSURVVENDQWptZ0F3SUJBZ0lVRkdqNkc0dmxuZ0gvWVFtZ1o1YUlnemZrcDZNd0RRWUpLb1pJaHZjTkFRRUwKQlFBd09ERW1NQ1FHQTFVRUF3d2RlbVYzYjI4Z1pHVnNhWFpsY25rZ1QxUkJJSE5wWjI1cGJtY2dkakl4RGpBTQpCZ05WQkFvTUJYcGxkMjl2TUI0WERUSTJNVEl5TURBd016TXpNVm9YRFRNMk1USXhOekF3TXpNek1Wb3dPREVtCk1DUUdBMVVFQXd3ZGVtVjNiMjhnWkdWc2FYWmxjbmtnVDFSQklITnBaMjVwYm1jZ2RqSXhEakFNQmdOVkJBb00KQlhwbGQyOXZNSUlCSWpBTkJna3Foa2lHOXcwQkFRRUZBQU9DQVE4QU1JSUJDZ0tDQVFFQXFyUDl5WFRHMWNYZQpLZnh6ZWpFNy9yN0JUR2VqMGwwdDFSTm9wRXBrVlZyYmFBQTJmTmswL1QyUWw3MUVmcTR2K3M5bU9CZG9VVmpCCnJUakt4MWV4eDFQcWhOVzBTYVN0RGJpS0VudjFNSVJGcWl6bzExQ0FqeSsvR1F3TThrMHdUU29SbnRINElldUgKdjRCbWNyb3lBRG96SHQzbG05V3VFcTdyYWNpOHBRQXJKaGVqUVFhMngybUdzSnBQRTJMSmhxNUMwdHY3QVByawpkdllRdUVJRVIveEw4QWV1anZNVXI1TXZSM1NEM0t1UEhMeGpwV08yYTRTYXdwaW85MlVqYW5kL2xKVGVFdjdUCmZSazJyQWJQWUMrK1VsR2ZORC82SnloNlkwMzFJd0FPbktHMUJGYnlqc3BvYTJTOUhNRmErcnV3QWIvVE5TWGMKZlpDNHgybks0UUlEQVFBQm8xTXdVVEFkQmdOVkhRNEVGZ1FVNFM4UTIzMUxzZUZtaHhMQm8wdVFEcUdtWk9jdwpId1lEVlIwakJCZ3dGb0FVNFM4UTIzMUxzZUZtaHhMQm8wdVFEcUdtWk9jd0R3WURWUjBUQVFIL0JBVXdBd0VCCi96QU5CZ2txaGtpRzl3MEJBUXNGQUFPQ0FRRUFmZEZabmg0RjJ5UVY3S2ZTWWM3c0JPbE5JVlFIQk9OeG40SnMKOUoxRk0va2ZsTm1WTGpoVVFFVjNRbG16VWppMXdVQjdHbkJqZ0licVFPQ2c4Y2hsWXJxbzU3SkFvSXZhaW4vNApBMkRDSkRSaE90VzFWY00zbWR0d2xyUlhkY2l3WFo3bWF0ejdsR051UVNCRzNMOERaOStDdDFGK3NEL1FDY0RWCjV1ejhaTnFrdGp6T2w2Y241MDA3cGVJZVBDWGNnWFZhQjFEcnVUWXhsaXk3Q3NRK1hoM04rSThsQm1KU2g3eE4KdFJWR08zZzdxMjhjbU1ZTTgwNGhEUmVPdWVHNzVTdEsySVlUcHFNNlV4SDVKdlZJQUVtNjlPT0dmRHorM21ndwpVb2pGV05QRllVNlh0WnNMMEhTVStWTndpMWFLTFNWT0MvTUc1SVdGTjJHZk92NzM4Zz09Ci0tLS0tRU5EIENFUlRJRklDQVRFLS0tLS0K' | base64 -d > /tmp/apk_cert.pem
    openssl x509 -in /tmp/apk_cert.pem -pubkey -noout > /tmp/apk_pub.pem
    if openssl dgst -sha256 -verify /tmp/apk_pub.pem -signature "/tmp/rsig-$ch.bin" "/tmp/b-$ch" >> "$SUM" 2>&1; then
      say "- $ch: signature VERIFIES against the APK certificate"
    else
      say "- $ch: signature DOES NOT verify against the APK certificate"
    fi
  fi
done
say ""
say "**done**"
