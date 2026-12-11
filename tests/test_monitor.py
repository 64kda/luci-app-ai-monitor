#!/usr/bin/env python3
import json, os, pathlib, subprocess, tempfile, unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
MON=ROOT/'root/usr/libexec/ai-monitor'
FAKE='''#!/bin/sh
case "$*" in
 *chatgpt.com*) code=000; rc=6;;
 *qwen.ai*) code=401; rc=0;;
 *claude.ai*) code=403; rc=0;;
 *gemini.google.com*) code=302; rc=0;;
 *grok.com*) code=000; rc=28;;
 *chat.deepseek.com*) code=503; rc=0;;
 *perplexity.ai*) code=404; rc=0;;
 *) code=200; rc=0;;
esac
if [ "$rc" = 6 ]; then printf '%s 0 0 0 0 0.1' "$code"; else printf '%s 0.010 0.030 0.080 0.130 0.200' "$code"; fi
exit "$rc"
'''
class Monitor(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(); self.p=pathlib.Path(self.tmp.name); self.bin=self.p/'bin'; self.bin.mkdir(); self.d=self.p/'runtime'; self.env=dict(os.environ,PATH=str(self.bin)+':'+os.environ['PATH'],AIM_RUNTIME=str(self.d),AIM_RETRY_DELAY='0'); self.fake('curl',FAKE);self.fake('uci','#!/bin/sh\nexit 1\n')
 def tearDown(self): self.tmp.cleanup()
 def fake(self,name,code):
  p=self.bin/name;p.write_text(code);p.chmod(0o755)
 def run_cycle(self):
  subprocess.run(['busybox','ash',str(MON)],env=self.env,check=True,timeout=15); return json.loads((self.d/'results.json').read_text())
 def test_classification_retry_and_scope(self):
  r=self.run_cycle(); self.assertEqual(r['scope'],'router'); self.assertEqual(len(r['services']),10)
  s={x['id']:x for x in r['services']}; expected={'chatgpt':'dns_error','qwen':'auth','claude':'restricted','gemini':'redirect','grok':'timeout','deepseek':'server_error','perplexity':'client_error','kimi':'https','control1':'https','control2':'https'}
  self.assertEqual(s['kimi']['host'],'www.kimi.com')
  self.assertEqual(s['qwen']['host'],'qwen.ai')
  self.assertEqual({k:v['state'] for k,v in s.items()},expected)
  self.assertEqual(s['qwen']['attempt'],1);self.assertEqual(s['chatgpt']['attempt'],2);self.assertEqual(s['chatgpt']['first'],'dns_error');self.assertEqual(s['qwen']['http'],401);self.assertEqual(r['egress']['ip'],'')
  for service in ('claude','gemini','deepseek','perplexity'):
   self.assertEqual(s[service]['attempt'],1,service+' HTTP response must not be retried')
 def test_timings(self):
  s=self.run_cycle()['services'][0]; self.assertEqual(s['dns'],10); self.assertIn(s['tcp'],[19,20]);self.assertEqual(s['tls'],50);self.assertEqual(s['ttfb'],50);self.assertEqual(s['total'],200)
 def test_challenge_and_independent_api_evidence(self):
  self.fake('jsonfilter', '''#!/usr/bin/env python3
import json,sys
try: print(json.load(open(sys.argv[2]))['error']['type'])
except Exception: sys.exit(1)
''')
  template='''#!/bin/sh
headers=''; body=''; prev=''
for arg do
 case "$prev" in -D) headers=$arg;; -o) body=$arg;; esac
 prev=$arg
done
case "$*" in
 *https://api.anthropic.com*)
  echo api >> "$AIM_TEST_CALLS"
  printf 'CONTENT_TYPE\\r\\n' > "$headers"
  printf '%s' 'API_BODY' > "$body"
  printf 'API_CODE'
  exit API_RC;;
 *https://claude.ai*) printf 'cF-Mitigated: challenge\\r\\n' > "$headers";;
esac
'''
  calls=self.p/'calls';self.env['AIM_TEST_CALLS']=str(calls)
  for code,rc,ctype,body,expected in [
   ('401','0','application/json; charset=utf-8','{"error":{"type":"authentication_error"}}','auth'),
   ('401','0','text/html','{"error":{"type":"authentication_error"}}','unconfirmed'),
   ('401','0','application/json','not JSON','unconfirmed'),
   ('403','0','application/json','{"error":{"type":"authentication_error"}}','unconfirmed'),
   ('200','0','application/json','{"error":{"type":"authentication_error"}}','unconfirmed'),
   ('000','28','application/json','','unconfirmed'),
   ('401','18','application/json','{"error":{"type":"authentication_error"}}','unconfirmed')]:
   with self.subTest(code=code,rc=rc,ctype=ctype,body=body):
    script=template.replace('CONTENT_TYPE','Content-Type: '+ctype).replace('API_BODY',body).replace('API_CODE',code).replace('API_RC',rc)
    self.fake('curl',script+FAKE.split('\n',1)[1])
    s=next(x for x in self.run_cycle()['services'] if x['id']=='claude')
    self.assertEqual((s['state'],s['http'],s['challenge']),('restricted',403,1))
    self.assertEqual(s['api'],{'host':'api.anthropic.com','http':int(code),'state':expected})
    self.assertEqual(s['attempt'],1)
  self.assertEqual(len(calls.read_text().splitlines()),7,'one API request per 403, no retry')
  self.fake('curl',template.replace('CONTENT_TYPE','Content-Type: application/json').replace('API_BODY','{}').replace('API_CODE','401').replace('API_RC','0')+FAKE.split('\n',1)[1].replace('code=403; rc=0','code=200; rc=0'))
  self.run_cycle()
  self.assertEqual(len(calls.read_text().splitlines()),7,'no API request after web 200')
 def test_stale_lock_and_history(self):
  self.d.mkdir();(self.d/'lock').mkdir();(self.d/'running').write_text('123');(self.d/'history.log').write_text('1|{}\n'); self.run_cycle(); self.run_cycle(); self.assertFalse((self.d/'running').exists()); lines=(self.d/'history.log').read_text().splitlines();self.assertEqual(len(lines),2); self.assertEqual(json.loads(lines[0].split('|',1)[1])['chatgpt'],'dns_error')
 def test_transient_recovery(self):
  counter=self.p/'counter'; self.fake('curl',FAKE.replace('*chatgpt.com*) code=000; rc=6;;',f'*chatgpt.com*) if [ -f "{counter}" ]; then code=200;rc=0; else touch "{counter}";code=000;rc=6;fi;;')); s=next(x for x in self.run_cycle()['services'] if x['id']=='chatgpt'); self.assertEqual((s['first'],s['state'],s['attempt']),('dns_error','https',2))
 def test_http_rate_limit_is_not_retried(self):
  self.fake('curl',FAKE.replace('code=503; rc=0','code=429; rc=0')); s=next(x for x in self.run_cycle()['services'] if x['id']=='deepseek'); self.assertEqual((s['state'],s['attempt']),('rate_limit',1))
 def test_http_status_survives_body_transfer_error(self):
  self.fake('curl',FAKE.replace('code=403; rc=0','code=200; rc=18')); s=next(x for x in self.run_cycle()['services'] if x['id']=='claude'); self.assertEqual((s['state'],s['attempt']),('https',1))
 def test_tls_and_body_limit(self):
  self.fake('curl',FAKE.replace('code=000; rc=6','code=000; rc=60').replace('code=403; rc=0','code=200; rc=63'));s={x['id']:x for x in self.run_cycle()['services']};self.assertEqual(s['chatgpt']['state'],'tls_error');self.assertEqual(s['claude']['state'],'https')
 def test_egress_opt_in_and_sanitization(self):
  self.fake('uci','#!/bin/sh\necho 1\n');self.fake('curl',FAKE.replace('case "$*" in','case "$*" in\n *"--max-filesize 4096"*) for last do :; done; printf \'ip=203.0.113.1\\nloc=DE\\n\' > "$last";exit 0;;'));self.assertEqual(self.run_cycle()['egress'],{'ip':'203.0.113.1','country':'DE'})
if __name__=='__main__': unittest.main(verbosity=2)
